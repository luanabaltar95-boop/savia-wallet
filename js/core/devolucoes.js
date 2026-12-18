// =========================================================
// PAGAMENTOS DEVOLVIDOS — registro rastreável de um pagamento que não se concretizou.
//   state.devolucoes: [{ id, iso, item, nome, valor, total, motivo, voltou, taxa, banco,
//                        destino, isoDestino, isoRegistro, conta: { grupo, vence, cartao, naoAtrasa, semParcial },
//                        processando, data, ts, origem, chave }]
// Regras:
//  · o pagamento original NÃO é apagado nem alterado (state.pagos fica como estava);
//  · a obrigação volta como um item novo "dv:<id>" só com o valor que não foi quitado,
//    no ciclo escolhido, com o vencimento ORIGINAL (atrasada continua atrasada);
//  · semana fechada não é reaberta: o ajuste nasce no ciclo em que registro;
//  · dinheiro só "volta" ao banco com evidência: pagamento que ainda processava
//    (nunca saiu) ou "o dinheiro voltou para a conta" marcado;
//  · taxa de devolução só quando informada;
//  · cartão: a dívida do cartão sobe de novo só pelo valor devolvido (sem duplicar);
//  · chave idempotente: a mesma devolução (manual ou vinda do banco) não entra duas vezes;
//  · desfazer apaga o registro e tudo o que ele gerou (bloqueado se já paguei de novo).
// Módulo puro: não importa o plano (evita ciclo de importação).
// =========================================================
import { hojeNoFuso } from "./fuso.js";
const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

export const MOTIVOS = Object.freeze([
  { id: "saldo", label: "Saldo insuficiente" },
  { id: "recusado", label: "Recusado pelo banco" },
  { id: "cancelado", label: "Cancelado" },
  { id: "outro", label: "Outro motivo" },
  { id: "nao_sei", label: "Não sei o motivo" },
]);
export const DESTINOS = Object.freeze(["este", "proximo", "depois"]);

export const idItemDevolvido = (dvId) => `dv:${dvId}`;
const lista = (state) => state.devolucoes || [];

// Quanto já foi devolvido de um pagamento (semana + item)
export function devolvidoDe(state, iso, item) {
  return r2(lista(state).filter((d) => d.iso === iso && d.item === item).reduce((a, d) => a + n(d.valor), 0));
}
export const devolucoesDe = (state, iso, item) => lista(state).filter((d) => d.iso === iso && d.item === item);

// O que ainda pode ser devolvido de um pagamento registrado
export function devolvivel(state, iso, item) {
  const p = ((state.pagos || {})[iso] || {})[item];
  if (!p || typeof p !== "object" || p.reserva) return 0;
  return r2(Math.max(0, n(p.valor) - devolvidoDe(state, iso, item)));
}

// Registra. dados: { iso, item, valor, motivo, voltou, taxa, destino, isoDestino, isoRegistro, conta, nome, transacao? }
// Devolve { ok, devolucao } ou { ok: false, erro }.
export function registrarDevolucao(state, dados, agora = Date.now()) {
  const { iso, item } = dados;
  const p = ((state.pagos || {})[iso] || {})[item];
  if (!p || typeof p !== "object") return { ok: false, erro: "SEM_PAGAMENTO" };
  if (p.reserva) return { ok: false, erro: "RESERVA" }; // reserva não é pagamento
  const chave = dados.transacao && dados.transacao.chave ? `${dados.transacao.chave}>registrar_devolucao>conta:${item}@${iso}` : null;
  if (chave) { const ja = lista(state).find((d) => d.chave === chave); if (ja) return { ok: true, devolucao: ja, repetida: true }; }
  const pode = devolvivel(state, iso, item);
  const valor = r2(n(dados.valor));
  if (!(valor > 0)) return { ok: false, erro: "VALOR" };
  if (valor > pode + 0.005) return { ok: false, erro: "MAIOR_QUE_PAGO", maximo: pode };
  if (!DESTINOS.includes(dados.destino)) return { ok: false, erro: "DESTINO" };
  if (!dados.isoDestino || !dados.isoRegistro) return { ok: false, erro: "CICLO" };
  const processando = p.agendado === true;
  const id = "dv-" + agora.toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  const motivo = MOTIVOS.some((m) => m.id === dados.motivo) ? dados.motivo : "nao_sei";
  const c = dados.conta || {};
  const d = {
    id, iso, item, nome: dados.nome || p.nome || item, valor,
    total: Math.abs(valor - n(p.valor)) < 0.005 && devolvidoDe(state, iso, item) < 0.005,
    motivo, voltou: processando ? false : !!dados.voltou, processando,
    taxa: n(dados.taxa) > 0 ? r2(n(dados.taxa)) : 0,
    banco: p.banco || null, cartao: c.cartao || null,
    destino: dados.destino, isoDestino: dados.isoDestino, isoRegistro: dados.isoRegistro,
    conta: { grupo: ["minimos", "pedidos"].includes(c.grupo) ? c.grupo : "contas", vence: c.vence || null, naoAtrasa: !!c.naoAtrasa, semParcial: !!c.semParcial },
    data: hojeNoFuso(agora), ts: agora,
    origem: chave ? "integracao" : "manual", chave: chave || `manual>registrar_devolucao>conta:${item}@${iso}>${id}`,
  };
  state.devolucoes = [...lista(state), d];
  // Cartão: a dívida volta a subir pelo valor devolvido (o pagamento original continua no histórico)
  if (d.cartao) state.movs = [...(state.movs || []).filter((m) => m.id !== `dv:${id}`), { id: `dv:${id}`, cartao: d.cartao, tipo: "devolucao", valor, semana: d.isoRegistro, desc: `${d.nome} · devolvido`, data: d.data, ts: agora }];
  // Destino: tentar neste ciclo = incluir; organizar depois = fora do plano (continua visível como risco)
  const idItem = idItemDevolvido(id);
  if (d.destino === "este") state.incluidos = { ...(state.incluidos || {}), [d.isoDestino]: { ...((state.incluidos || {})[d.isoDestino] || {}), [idItem]: true } };
  if (d.destino === "depois") state.adiados = { ...(state.adiados || {}), [d.isoDestino]: { ...((state.adiados || {})[d.isoDestino] || {}), [idItem]: true } };
  return { ok: true, devolucao: d };
}

// Já paguei de novo a obrigação devolvida? (em qualquer ciclo, inclusive carregada "dv:x@semana")
export function jaRepagou(state, dvId) {
  const alvo = idItemDevolvido(dvId);
  return Object.values(state.pagos || {}).some((sem) => Object.keys(sem || {}).some((k) => k === alvo || k.split("@")[0] === alvo));
}

export function desfazerDevolucao(state, dvId) {
  const d = lista(state).find((x) => x.id === dvId);
  if (!d) return { ok: false, erro: "NAO_ENCONTRADA" };
  if (jaRepagou(state, dvId)) return { ok: false, erro: "JA_REPAGA" };
  const idItem = idItemDevolvido(dvId);
  state.devolucoes = lista(state).filter((x) => x.id !== dvId);
  state.movs = (state.movs || []).filter((m) => m.id !== `dv:${dvId}`);
  const limpar = (chave) => {
    const out = {};
    Object.entries(state[chave] || {}).forEach(([iso, m]) => {
      const r = Object.fromEntries(Object.entries(m || {}).filter(([k]) => k !== idItem && k.split("@")[0] !== idItem));
      if (Object.keys(r).length) out[iso] = r;
    });
    state[chave] = out;
  };
  ["incluidos", "adiados"].forEach(limpar);
  if (state.ordem) Object.keys(state.ordem).forEach((iso) => { state.ordem[iso] = (state.ordem[iso] || []).filter((k) => k !== idItem); });
  return { ok: true, devolucao: d };
}

// Itens que entram no plano de um ciclo (plan.buildWeek): a obrigação que voltou
export function itensDevolvidos(state, iso) {
  return lista(state).filter((d) => d.isoDestino === iso).map((d) => ({
    id: idItemDevolvido(d.id), nome: d.nome, valor: d.valor, acao: "pagar", grupo: d.conta.grupo,
    vence: d.conta.vence, naoAtrasa: d.conta.naoAtrasa, semParcial: d.conta.semParcial,
    ...(d.cartao ? { cartao: d.cartao } : {}), devolucao: d.id, detalhe: d.total ? "pagamento devolvido" : "parte devolvida",
  }));
}

// Dinheiro que volta a ficar disponível no ciclo em que registro: só com evidência
// (o pagamento ainda processava, então nunca saiu; ou eu confirmei que voltou para a conta).
export function devolvidoAoCaixa(state, isoRegistro) {
  return r2(lista(state).filter((d) => d.isoRegistro === isoRegistro && (d.processando || d.voltou)).reduce((a, d) => a + n(d.valor), 0));
}
export const taxasDevolucao = (state, isoRegistro) => r2(lista(state).filter((d) => d.isoRegistro === isoRegistro).reduce((a, d) => a + n(d.taxa), 0));

// Movimentos no banco: só o que tem evidência. Pagamento que processava: nada (nunca saiu).
export function movimentosDevolucao(state) {
  const out = [];
  lista(state).forEach((d) => {
    if (d.voltou && !d.processando) out.push({ ts: d.ts, valor: d.valor, desc: `${d.nome} · devolvido`, tipo: "devolucao", banco: d.banco, devolucao: d.id });
    if (d.taxa > 0) out.push({ ts: d.ts + 1, valor: -d.taxa, desc: `Taxa de devolução · ${d.nome}`, tipo: "taxa", banco: d.banco, devolucao: d.id });
  });
  return out;
}
