// =========================================================
// CONTEXTO DA CARTEIRA PARA A CONCILIAÇÃO (B5)
// Junta, só para leitura, o que a carteira sabe (entradas previstas, contas do plano,
// pagamentos e seus estados, transferências, conciliações já feitas) com as transações
// que o banco mandou (bank_transacoes, lidas com RLS). Decide cada transação:
//   1. já conciliada → "feito"
//   2. tipos especiais (movimentos.js: processando, devolvido, reembolso, cancelada…)
//   3. conciliação comum da B1 (entrada prevista, conta do plano, transferência, cartão, gasto)
// Nada aqui grava; quem grava é core/conciliar.js depois da confirmação.
// =========================================================
import { buildWeek } from "../core/plan.js";
import { toISO, fromISO, semanaAberta, pagamentoAnterior, pagamentoSeguinte } from "../core/calendar.js";
import { entradasDaSemana, usaEntradas } from "../core/entradas.js";
import { contaPrincipal, bancoDoItem } from "../core/caixa.js";
import { estadoPagamento } from "../core/estadoPagamento.js";
import { devolvidoDe } from "../core/devolucoes.js";
import { conciliacaoDe, ligacoes, alvosConciliados } from "../core/conciliar.js";
import { decidir } from "./conciliacao.js";
import { classificarMovimento } from "./movimentos.js";

const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));

// Linha de bank_transacoes → transação normalizada da B1
export function transacaoDaLinha(l) {
  return Object.freeze({
    chave: `plaid:${l.conexao_id}:${l.id_externo}`, linha: l.id, provedor: "plaid", conexao: l.conexao_id, idExterno: l.id_externo,
    conta: l.conta_id, valor: Number(l.valor), data: l.data || null, moeda: l.moeda || null,
    descricao: l.descricao || null, estabelecimento: l.estabelecimento || null, categoriaProvedor: l.categoria_provedor || null,
    pendente: !!l.pendente, removidaEm: l.motivo_remocao || (l.removida_em ? "banco" : null), idPendenteOrigem: l.id_pendente_origem || null,
    revisar: !!l.revisar,
  });
}

// Ciclos olhados: 3 anteriores, o aberto e o seguinte
function ciclos(state, agora) {
  const atual = semanaAberta(state, new Date(agora));
  const out = [atual];
  let p = atual;
  for (let k = 0; k < 3; k++) { p = pagamentoAnterior(p); out.unshift(p); }
  out.push(pagamentoSeguinte(atual));
  return out;
}

export function contextoCarteira(seed, state, { contas = [], transacoes = [], regras = [] } = {}, agora = Date.now()) {
  const pri = contaPrincipal(state);
  const vinculos = {};
  contas.forEach((c) => { if (c.vinculo) vinculos[c.id] = { tipo: c.vinculo.tipo, id: c.vinculo.id, moeda: c.moeda || null, principal: c.vinculo.tipo === "banco" && c.vinculo.id === pri }; });
  const entradas = [], planejadas = [], pagamentos = [];
  const hoje = toISO(new Date(agora));
  for (const p of ciclos(state, agora)) {
    const iso = toISO(p);
    if (iso < seed.inicio) continue;
    const week = buildWeek(seed, state, p);
    const pagos = (state.pagos || {})[iso] || {};
    if (usaEntradas(state, iso)) entradasDaSemana(seed, state, iso, agora).filter((e) => !e.confirmado)
      .forEach((e) => entradas.push({ id: e.id, nome: e.nome, valor: n(e.valor), data: e.data, banco: (e.partes && e.partes[0] && e.partes[0].conta) || pri, periodo: iso, moeda: null }));
    week.items.filter((i) => i.acao === "pagar" && !pagos[i.id] && !i.debito).forEach((i) => planejadas.push({
      id: i.id, nome: i.nome, valor: n(i.valor), vence: i.vence ? toISO(i.vence) : null, banco: bancoDoItem(state, i.id), cartao: i.cartao || null, periodo: iso, iso, grupo: i.grupo, naoAtrasa: !!i.naoAtrasa,
    }));
    const porId = new Map(week.items.map((i) => [i.id, i]));
    Object.entries(pagos).forEach(([id, pg]) => {
      if (!pg || typeof pg !== "object" || pg.reserva) return;
      const it = porId.get(id) || {};
      pagamentos.push({ iso, id, nome: pg.nome || it.nome || id, valor: n(pg.valor) || 0, data: pg.data || null, banco: pg.banco || pri, cartao: it.cartao || null,
        estado: estadoPagamento(state, iso, id, hoje).estado, devolvido: devolvidoDe(state, iso, id), transacoes: pg.transacoes || [],
        grupo: it.grupo, vence: it.vence ? toISO(it.vence) : null, naoAtrasa: !!it.naoAtrasa });
    });
  }
  const vivas = transacoes.filter((t) => !t.removidaEm);
  return {
    vinculos, entradas, contas: planejadas, planejadas, pagamentos,
    transferencias: (state.transferencias || []).map((t) => ({ id: t.id, de: t.de, para: t.para, valor: n(t.saiu), data: t.data })),
    compras: vivas.filter((t) => !t.pendente && t.valor < 0),
    recentes: vivas,
    ligacoes: ligacoes(state), conciliados: alvosConciliados(state), regras,
  };
}

// Decisão para uma transação (nada grava)
export function decidirMovimento(state, tx, ctx) {
  const feita = conciliacaoDe(state, tx.chave);
  // Conciliada e depois removida pelo banco: vira pergunta (nada muda sozinho)
  if (feita && tx.removidaEm && tx.removidaEm !== "confirmada") {
    const d = classificarMovimento(tx, ctx);
    if (d) return Object.freeze({ ...d, tx, conciliacao: feita });
  }
  if (feita) return Object.freeze({ chave: tx.chave, tx, nivel: "feito", tipo: feita.tipo, alvo: feita.alvo, conciliacao: feita, operacoes: [] });
  // Confirmada que nasceu de uma pendente que liguei a um pagamento: herda a ligação
  let t = tx;
  if (tx.idPendenteOrigem) {
    const lig = ctx.ligacoes.get(`plaid:${tx.conexao}:${tx.idPendenteOrigem}`);
    if (lig) t = { ...tx, pendenteLigada: lig };
  }
  const especial = classificarMovimento(t, ctx);
  const d = especial || (t.removidaEm ? null : decidir(t, ctx));
  if (!d) return Object.freeze({ chave: tx.chave, tx, nivel: "informativo", tipo: null, operacoes: [] });
  return Object.freeze({ ...d, tx });
}

// Dados da carteira sobre o alvo (para aplicar a operação no lugar certo)
export function infoDoAlvo(ctx, dec) {
  const a = dec.alvo || {};
  const vinc = ctx.vinculos[dec.tx.conta] || {};
  if (a.tipo === "conta") {
    const k = ctx.planejadas.find((x) => x.id === a.id && x.periodo === a.periodo) || ctx.pagamentos.find((x) => x.id === a.id && x.iso === a.periodo) || {};
    return { banco: k.banco || (vinc.tipo === "banco" ? vinc.id : null), cartao: k.cartao || null, nome: k.nome || a.id,
      conta: { grupo: k.grupo, vence: k.vence || null, cartao: k.cartao || null, naoAtrasa: !!k.naoAtrasa } };
  }
  if (a.tipo === "cartao") return { nome: "cartão", banco: vinc.tipo === "banco" ? vinc.id : null };
  return { banco: vinc.tipo === "banco" ? vinc.id : null };
}

// Resumo para a tela: o que precisa de mim, o que já foi, o que espera o banco
export function agrupar(decisoes) {
  const g = { sugeridas: [], perguntas: [], automaticas: [], pendentes: [], feitas: [], informativas: [], semLigacao: [] };
  decisoes.forEach((d) => {
    if (d.nivel === "feito") g.feitas.push(d);
    else if (d.nivel === "automatica") g.automaticas.push(d);
    else if (d.nivel === "sugerida") g.sugeridas.push(d);
    // Conta do banco que não liguei: fica de fora (só a contagem), sem uma pergunta por movimento
    else if (d.tipo === "conta_nao_vinculada") g.semLigacao.push(d);
    else if (d.nivel === "confirmar") g.perguntas.push(d);
    else if (d.nivel === "aguardar") g.pendentes.push(d);
    else g.informativas.push(d);
  });
  return g;
}
