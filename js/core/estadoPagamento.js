// =========================================================
// ESTADOS DE PAGAMENTO — sem estado paralelo: tudo sai de state.pagos[iso][id]
// e de state.devolucoes (core/devolucoes.js).
//   planejado     sem registro (o plano reserva dinheiro para ela)
//   agendado      registro com agendado:true e data futura
//   processando   registro com agendado:true e data que já chegou: informei que paguei,
//                 o banco ainda não debitou. Conta como comprometido no plano, não sai do
//                 saldo do banco (saldo.saindoDaConta) e não pode ser usado de novo
//   reservado     dinheiro separado para um compromisso (não é pagamento)
//   pago          saiu da conta (confirmado; saiuEm quando veio de "processando")
//   devolvido     o pagamento voltou (total ou em parte); o original fica no histórico
// Ponte com o Bank Connect (B5): as transações normalizadas da B1
// ({ chave, pendente, idPendenteOrigem, valor, data }) mudam o MESMO registro, com a
// chave guardada para não aplicar duas vezes (mesma regra de idempotência de operacoes.js).
// =========================================================
import { hojeNoFuso } from "./fuso.js";
import { devolvidoDe, registrarDevolucao } from "./devolucoes.js";
import { contaPrincipal } from "./contasCorrentes.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
const hojeISO = (agora = Date.now()) => hojeNoFuso(agora); // fuso financeiro, não UTC
const reg = (state, iso, id) => { const p = ((state.pagos || {})[iso] || {})[id]; return p && typeof p === "object" ? p : p === true ? {} : null; };

export function estadoPagamento(state, iso, id, hoje = hojeISO()) {
  const p = reg(state, iso, id);
  if (!p) return { estado: "planejado" };
  if (p.reserva) return { estado: "reservado", valor: n(p.valor) };
  const devolvido = devolvidoDe(state, iso, id);
  const valor = n(p.valor);
  if (devolvido > 0.005) return { estado: devolvido >= valor - 0.005 ? "devolvido" : "devolvido_parcial", valor, devolvido, efetivo: r2(valor - devolvido) };
  // Informado como feito (ou pendente no banco) é processando; com data futura e sem essa marca, agendado
  if (p.agendado === true) return { estado: !p.processando && p.data && p.data > hoje ? "agendado" : "processando", valor, data: p.data || null };
  return { estado: "pago", valor, data: p.data || null, ...(p.anterior ? { anterior: true } : {}) };
}

export const ROTULO = Object.freeze({
  planejado: ["A pagar", ""], agendado: ["Agendada", "lilac"], processando: ["Processando", "lilac"],
  reservado: ["Reservado", "ok"], pago: ["Paga", "ok"], devolvido: ["Devolvido", "terra"], devolvido_parcial: ["Devolvido em parte", "terra"],
});

// Confirmar que saiu (FC-001, F2). A hora do toque nunca vira, sozinha, a hora em que o dinheiro saiu:
//   confirmarSaida(state, iso, id, quando)   número = hora conhecida (data do banco, conciliação): grava
//   confirmarSaida(state, iso, id, opcoes?)  confirmação da pessoa:
//     · sem conferência de saldo dessa conta entre o registro e agora → grava (agora ou opcoes.quando)
//     · com conferência no meio e sem resposta → { perguntar: true, conferencia } e NADA muda
//     · opcoes.refletido "sim"     → saiu antes da conferência (já está naquele saldo): não desconta de novo
//     · opcoes.refletido "nao"     → "Não, ainda vai sair": continua processando (a resposta fica guardada;
//                                    a próxima confirmação conta depois da conferência)
//     · opcoes.refletido "incerto" → nada muda; o pagamento fica marcado para conferir
// Devolve false quando não há o que confirmar (não está processando/agendado).
function gravarSaida(state, iso, id, p, quando, extra = {}) {
  const { conferir, ...resto } = p;
  state.pagos[iso] = { ...state.pagos[iso], [id]: { ...resto, ...extra, agendado: false, saiuEm: quando } };
}
export function conferenciasDepois(state, banco, desde, ate) {
  return (state.conferencias || []).filter((c) => c && c.banco === banco && n(c.ts) > desde && n(c.ts) <= ate).sort((a, b) => a.ts - b.ts);
}
export function confirmarSaida(state, iso, id, opcoes) {
  const p = reg(state, iso, id);
  if (!p || p.agendado !== true) return false;
  if (typeof opcoes === "number") { gravarSaida(state, iso, id, p, opcoes); return true; }
  const o = opcoes || {};
  const agora = o.agora ?? Date.now();
  const banco = p.banco || contaPrincipal(state);
  const ultima = conferenciasDepois(state, banco, n(p.registradoEm || p.ts), agora).pop();
  if (!ultima) { gravarSaida(state, iso, id, p, o.quando ?? agora); return true; }
  const guardada = (p.refletido || {})[ultima.id];
  const resp = o.refletido || guardada;
  if (!resp) return { perguntar: true, conferencia: { id: ultima.id, ts: ultima.ts, data: ultima.data, banco, valor: ultima.real } };
  const refletido = { ...(p.refletido || {}), [ultima.id]: resp };
  if (resp === "sim") { gravarSaida(state, iso, id, p, ultima.ts - 1, { refletido }); return { aplicado: true }; }
  if (resp === "nao") {
    // Respondi agora "ainda vai sair": continua processando. Resposta antiga "não": saiu depois da conferência.
    if (o.refletido) { state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, refletido } }; return { aplicado: false, mantido: true }; }
    gravarSaida(state, iso, id, p, o.quando ?? agora, { refletido }); return { aplicado: true };
  }
  state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, conferir: true } };
  return { aplicado: false, conferir: true };
}

// Registro novo de pagamento "processando" (a folha de pagar usa o mesmo formato)
export const comoProcessando = (registro) => ({ ...registro, agendado: true, processando: true });

// Pendente removida pelo banco sem confirmar: NADA muda sozinho (o pagamento continua processando,
// visível, até a pessoa decidir: manter, foi cancelado → devolução motivo "cancelado", ou já saiu).
export const aposRemocaoPendente = (state, iso, id) => ({ aplicado: false, estado: estadoPagamento(state, iso, id).estado, perguntar: ["manter_processando", "foi_cancelado", "ja_saiu"] });

// ---------------------------------------------------------
// Bank Connect (B5) — transação do banco ligada a um pagamento do plano.
// pendente → processando · confirmada → pago (sem descontar de novo) ·
// pagamento devolvido CONFIRMADO pela pessoa → devolvido. Qualquer outro crédito: nada.
// Devolve { aplicado, estado } ; aplicar a mesma transação duas vezes não muda nada.
// ---------------------------------------------------------
export function aplicarTransacao(state, { iso, id, nome, banco, conta, isoRegistro, destino = "proximo", isoDestino }, t) {
  if (!t || !t.chave) return { aplicado: false, erro: "SEM_CHAVE" };
  const p = reg(state, iso, id);
  const chaves = (p && p.transacoes) || [];
  if (chaves.includes(t.chave)) return { aplicado: false, repetida: true, estado: estadoPagamento(state, iso, id).estado };
  const valor = r2(Math.abs(n(t.valor)));
  const ts = t.data ? Date.parse(`${t.data}T12:00:00Z`) : Date.now();
  // Crédito ligado a um pagamento: só vira devolução quando a transação foi classificada como
  // pagamento devolvido (integracao/movimentos.js) E a pessoa confirmou. Reembolso, estorno
  // comercial, transferência revertida ou pendente removida NUNCA restauram a obrigação.
  if (n(t.valor) > 0 || t.tipo === "pagamento_cartao_devolvido") {
    if (t.tipo !== "pagamento_cartao_devolvido" || t.confirmado !== true) return { aplicado: false, erro: "NAO_E_DEVOLUCAO", estado: p ? estadoPagamento(state, iso, id).estado : "planejado" };
    if (!p) return { aplicado: false, erro: "SEM_PAGAMENTO" };
    const r = registrarDevolucao(state, { iso, item: id, valor, motivo: t.motivo || "recusado", voltou: t.voltou !== false && n(t.valor) > 0, destino, isoDestino: isoDestino || isoRegistro, isoRegistro, conta, nome, transacao: t }, ts);
    if (!r.ok) return { aplicado: false, erro: r.erro };
    state.pagos[iso] = { ...state.pagos[iso], [id]: { ...reg(state, iso, id), transacoes: [...chaves, t.chave] } };
    return { aplicado: !r.repetida, estado: estadoPagamento(state, iso, id).estado };
  }
  const base = p || { valor, juros: 0, data: t.data || hojeISO(ts), quitado: true, banco: banco || null, ts, nome: nome || id };
  const origem = { fonte: "integracao", chave: t.chave };
  if (t.pendente) {
    state.pagos = { ...(state.pagos || {}), [iso]: { ...((state.pagos || {})[iso] || {}), [id]: { ...comoProcessando(base), origem, transacoes: [...chaves, t.chave] } } };
  } else {
    // Confirmada: se já estava processando (pela pendente ou por mim), só confirma; não cria outro
    const novo = { ...base, agendado: false, saiuEm: base.agendado === true || !p ? ts : base.saiuEm, origem, transacoes: [...chaves, t.chave] };
    state.pagos = { ...(state.pagos || {}), [iso]: { ...((state.pagos || {})[iso] || {}), [id]: novo } };
  }
  return { aplicado: true, estado: estadoPagamento(state, iso, id).estado };
}

// ---------------------------------------------------------
// PE-004.2 — registrar um pagamento de três jeitos, com as datas separadas:
//   data          dia em que eu paguei
//   registradoEm  quando eu contei para a Savia
//   saiuEm        quando o banco debitou (confirmarSaida ou a transação do banco)
//   modo "agora"       paguei agora (data futura = agendado)
//   modo "anterior"    já tinha pago: quita o compromisso deste ciclo SEM usar o dinheiro dele
//                      (plan.buildWeek, caixa e saldo leem p.anterior); a saída conta na data do pagamento
//   modo "processando" ainda vai sair do banco: protegido até confirmar
// O registro continua em state.pagos[iso][id] (mesmo lugar de sempre): conciliação, devoluções
// e semanas fechadas não mudam.
// ---------------------------------------------------------
export const MODOS_PAGAMENTO = ["agora", "anterior", "processando"];
export function registroDePagamento({ modo = "agora", valor, juros = 0, data, quitado = true, banco = null, nome = "" }, agora = Date.now()) {
  const hoje = hojeISO(agora);
  const dia = data || hoje;
  const reg = { valor: n(valor), juros: n(juros), data: dia, quitado, banco, ts: agora, registradoEm: agora, nome };
  if (modo === "anterior") return { ...reg, data: dia > hoje ? hoje : dia, anterior: true };
  if (modo === "processando") return comoProcessando({ ...reg, data: dia > hoje ? hoje : dia });
  return dia > hoje ? { ...reg, agendado: true } : reg;
}
