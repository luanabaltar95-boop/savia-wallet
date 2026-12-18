// =========================================================
// CONCILIAR (B5) — aplica na carteira o que a pessoa confirmou (ou o que uma regra
// autorizada / a herança de uma pendente decidiu). Único caminho de um dado do banco
// mudar a carteira; usa os MESMOS registros do app (pagos, entradas, gastos, movs,
// transferências, devoluções), nunca um sistema paralelo.
//   state.conciliacoes: [{ id, transacao, tipo, alvo, por, regra, em, desfeitaEm,
//                          ops: [{ tipo, idempotencia, desfazer }], servidor }]
// Garantias:
//  · idempotente: uma operação (chave transação>tipo>alvo) só é aplicada uma vez;
//    uma transação só tem uma conciliação válida; um alvo de período só uma vez;
//  · desfazer: cada operação guarda o que precisa para voltar exatamente ao anterior;
//  · nada de despesa por diferença de saldo; crédito nunca vira renda sem eu dizer;
//  · pagamento devolvido só entra se a decisão veio confirmada pela pessoa.
// =========================================================
import { confirmar as confirmarEntrada } from "./entradas.js";
import { addMov, removeMov } from "./config.js";
import { comoProcessando, confirmarSaida } from "./estadoPagamento.js";
import { registrarDevolucao, desfazerDevolucao } from "./devolucoes.js";
import { toISO, fromISO, pagamentoSeguinte } from "./calendar.js";

const n = (v) => Number(v) || 0;
const clonar = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const tsDe = (data) => (data ? Date.parse(`${data}T12:00:00Z`) : Date.now());
const lista = (state) => state.conciliacoes || [];
const validas = (state) => lista(state).filter((c) => !c.desfeitaEm);
export const chaveAlvo = (a) => (a ? `${a.tipo}:${a.id}${a.periodo ? `@${a.periodo}` : ""}` : null);

export const conciliacaoDe = (state, chaveTx) => validas(state).find((c) => c.transacao === chaveTx) || null;
export const opsAplicadas = (state) => new Set(validas(state).flatMap((c) => c.ops.map((o) => o.idempotencia)));
export const alvosConciliados = (state) => new Set(validas(state).map((c) => chaveAlvo(c.alvo)).filter(Boolean));
// Pendente ligada (transação → pagamento), para a confirmada herdar
export const ligacoes = (state) => new Map(validas(state).filter((c) => c.alvo && c.alvo.tipo === "conta").map((c) => [c.transacao, { iso: c.alvo.periodo, id: c.alvo.id }]));

const reg = (state, iso, id) => { const p = ((state.pagos || {})[iso] || {})[id]; return p && typeof p === "object" ? p : null; };
const setPago = (state, iso, id, v) => {
  const sem = { ...((state.pagos || {})[iso] || {}) };
  if (v === undefined || v === null) delete sem[id]; else sem[id] = v;
  state.pagos = { ...(state.pagos || {}), [iso]: sem };
};

// ---------- Uma operação: aplica e devolve como desfazer ----------
function aplicarOp(seed, state, op, dec, info) {
  const a = op.alvo || {};
  const tx = dec.tx || {};
  const origem = { fonte: "integracao", chave: tx.chave };
  switch (op.tipo) {
    case "confirmar_entrada": {
      const sem = (state.renda || {})[a.periodo];
      const antes = clonar((sem || {}).entradas?.[a.id]);
      const marcas = { tinhaSemana: !!sem, tinhaEntradas: !!(sem && sem.entradas) };
      if (!state.renda) state.renda = {};
      confirmarEntrada(state, a.periodo, a.id, n(op.valor), tsDe(op.data)); // entrou no dia do depósito, não no dia da conferência
      return { tipo: "entrada", periodo: a.periodo, id: a.id, antes, ...marcas };
    }
    case "marcar_paga": case "marcar_processando": {
      const antes = clonar(reg(state, a.periodo, a.id));
      if (antes && op.tipo === "marcar_paga" && antes.agendado === true) { confirmarSaida(state, a.periodo, a.id, tsDe(op.data)); return { tipo: "pago", periodo: a.periodo, id: a.id, antes, depois: clonar(reg(state, a.periodo, a.id)) }; }
      if (antes) { setPago(state, a.periodo, a.id, { ...antes, transacoes: [...new Set([...(antes.transacoes || []), tx.chave])] }); return { tipo: "pago", periodo: a.periodo, id: a.id, antes, depois: clonar(reg(state, a.periodo, a.id)) }; }
      const base = { valor: n(op.valor), juros: 0, data: op.data, quitado: true, banco: info.banco || null, ts: tsDe(op.data), nome: info.nome || a.id, origem, transacoes: [tx.chave] };
      setPago(state, a.periodo, a.id, op.tipo === "marcar_processando" ? comoProcessando(base) : { ...base, saiuEm: tsDe(op.data) });
      if (info.cartao) addMov(state, { id: `pg:${a.periodo}:${a.id}`, cartao: info.cartao, tipo: "pagamento", valor: n(op.valor), semana: a.periodo, desc: info.nome || a.id, data: op.data });
      return { tipo: "pago", periodo: a.periodo, id: a.id, antes: null, depois: clonar(reg(state, a.periodo, a.id)), mov: info.cartao ? `pg:${a.periodo}:${a.id}` : null };
    }
    case "ligar_pendente": {
      const antes = clonar(reg(state, a.periodo, a.id));
      if (!antes) throw Object.assign(new Error("pagamento não encontrado"), { codigo: "SEM_PAGAMENTO" });
      setPago(state, a.periodo, a.id, { ...antes, transacoes: [...new Set([...(antes.transacoes || []), tx.chave])] });
      return { tipo: "pago", periodo: a.periodo, id: a.id, antes, depois: clonar(reg(state, a.periodo, a.id)) };
    }
    case "confirmar_saida": {
      const antes = clonar(reg(state, a.periodo, a.id));
      if (!antes) throw Object.assign(new Error("pagamento não encontrado"), { codigo: "SEM_PAGAMENTO" });
      if (antes.agendado === true) confirmarSaida(state, a.periodo, a.id, tsDe(op.data));
      const atual = reg(state, a.periodo, a.id);
      setPago(state, a.periodo, a.id, { ...atual, transacoes: [...new Set([...(atual.transacoes || []), tx.chave])] });
      return { tipo: "pago", periodo: a.periodo, id: a.id, antes, depois: clonar(reg(state, a.periodo, a.id)) };
    }
    case "registrar_gasto": case "registrar_compra_cartao": {
      const id = `bk:${tx.chave}`;
      const conta = op.tipo === "registrar_compra_cartao" ? a.id : a.id || info.banco;
      state.gastos = [...(state.gastos || []).filter((g) => g.id !== id), { id, data: op.data, valor: n(op.valor), desc: op.descricao || "Gasto", cat: op.categoria || info.categoria || "outros", conta, ts: tsDe(op.data), origem, transacao: tx.chave }];
      if (op.tipo === "registrar_compra_cartao") addMov(state, { id: `gs:${id}`, cartao: a.id, tipo: "compra", valor: n(op.valor), data: op.data, desc: op.descricao || (op.categoria === "juros" ? "Juros/tarifa" : "Compra") });
      return { tipo: "gasto", id, mov: op.tipo === "registrar_compra_cartao" ? `gs:${id}` : null };
    }
    case "registrar_reembolso": {
      // Reembolso reduz o gasto (gasto negativo na mesma conta) e, no cartão, a dívida. Nunca é renda.
      const id = `bk:${tx.chave}`;
      state.gastos = [...(state.gastos || []).filter((g) => g.id !== id), { id, data: op.data, valor: -n(op.valor), desc: `Reembolso${tx.estabelecimento ? ` · ${tx.estabelecimento}` : ""}`, cat: "outros", conta: a.id, ts: tsDe(op.data), origem, reembolso: true }];
      if (a.tipo === "cartao") addMov(state, { id: `rb:${id}`, cartao: a.id, tipo: "reembolso", valor: n(op.valor), data: op.data, desc: "Reembolso" });
      return { tipo: "gasto", id, mov: a.tipo === "cartao" ? `rb:${id}` : null };
    }
    case "registrar_transferencia": {
      const id = `bk:${tx.chave}`;
      const de = op.de || {};
      if (a.tipo === "cartao") {
        // Pagamento da fatura: sai do banco (transferência) e baixa a dívida do cartão (uma vez só)
        state.transferencias = [...(state.transferencias || []).filter((t) => t.id !== id), { id, de: de.id, para: a.id, saiu: n(op.valor), chegou: n(op.valor), data: op.data, ts: tsDe(op.data), paraNome: info.nome || "cartão", origem }];
        addMov(state, { id: `tf:${id}`, cartao: a.id, tipo: "pagamento", valor: n(op.valor), data: op.data, desc: "Pagamento da fatura" });
        return { tipo: "transferencia", id, mov: `tf:${id}` };
      }
      state.transferencias = [...(state.transferencias || []).filter((t) => t.id !== id), { id, de: de.id, para: a.id, saiu: n(op.valor), chegou: n(op.valor), data: op.data, ts: tsDe(op.data), origem }];
      return { tipo: "transferencia", id };
    }
    case "reverter_transferencia": {
      const t = (state.transferencias || []).find((x) => x.id === a.id);
      if (!t) throw Object.assign(new Error("transferência não encontrada"), { codigo: "SEM_TRANSFERENCIA" });
      state.transferencias = (state.transferencias || []).filter((x) => x.id !== a.id);
      return { tipo: "transferencia_removida", antes: clonar(t) };
    }
    case "registrar_devolucao": {
      if (dec.confirmadoPelaPessoa !== true) throw Object.assign(new Error("devolução só com confirmação da pessoa"), { codigo: "SEM_CONFIRMACAO" });
      const isoReg = info.isoRegistro || a.periodo;
      const r = registrarDevolucao(state, {
        iso: a.periodo, item: a.id, valor: n(op.valor), motivo: info.motivo || "recusado", voltou: !!op.voltou,
        destino: info.destino || "proximo", isoDestino: info.destino === "este" ? isoReg : toISO(pagamentoSeguinte(fromISO(isoReg))), isoRegistro: isoReg,
        conta: info.conta || {}, nome: info.nome, transacao: tx,
      }, tsDe(op.data));
      if (!r.ok) throw Object.assign(new Error(r.erro), { codigo: r.erro });
      return { tipo: "devolucao", id: r.devolucao.id };
    }
    case "reconhecer_assinatura": return { tipo: "nada" }; // a cobrança já é contada no cartão (config.cobrancasNoCartao)
    case "ligar_pagamento": {
      const antes = clonar(reg(state, a.periodo, a.id));
      if (!antes) throw Object.assign(new Error("pagamento não encontrado"), { codigo: "SEM_PAGAMENTO" });
      setPago(state, a.periodo, a.id, { ...antes, transacoes: [...new Set([...(antes.transacoes || []), tx.chave])] });
      return { tipo: "pago", periodo: a.periodo, id: a.id, antes, depois: clonar(reg(state, a.periodo, a.id)) };
    }
    case "ligar_gasto": {
      const g = (state.gastos || []).find((x) => x.id === a.id);
      if (!g) throw Object.assign(new Error("gasto não encontrado"), { codigo: "SEM_GASTO" });
      state.gastos = state.gastos.map((x) => (x.id === a.id ? { ...x, transacao: tx.chave } : x));
      return { tipo: "gasto_ligado", id: a.id, antes: clonar(g) };
    }
    case "somar_entrada": {
      // Entrada recebida em partes: a segunda parte soma no valor recebido (a previsão original fica)
      const sem = (state.renda || {})[a.periodo] || {};
      const antes = clonar((sem.entradas || {})[a.id]);
      if (!antes || !antes.confirmado) throw Object.assign(new Error("entrada ainda não confirmada"), { codigo: "SEM_ENTRADA" });
      confirmarEntrada(state, a.periodo, a.id, Math.round((n(antes.valor) + n(op.valor)) * 100) / 100, tsDe(op.data));
      return { tipo: "entrada", periodo: a.periodo, id: a.id, antes, tinhaSemana: true, tinhaEntradas: true };
    }
    case "atualizar_saldo": return { tipo: "nada" }; // feito pela folha do banco (salvarSaldo), não aqui
  }
  throw Object.assign(new Error(`operação desconhecida: ${op.tipo}`), { codigo: "OPERACAO" });
}

function desfazerOp(state, d) {
  switch (d.tipo) {
    case "entrada": {
      // Volta exatamente ao registro anterior (sem registro = a entrada segue a regra dela, ex.: fixa confirma sozinha)
      const r = state.renda[d.periodo] || {};
      const ent = { ...(r.entradas || {}) };
      if (d.antes) ent[d.id] = d.antes; else delete ent[d.id];
      // Sem nada: tira a casca vazia (entradas:{} mudaria como a semana é lida)
      const novo = { ...r, entradas: ent };
      if (!Object.keys(ent).length && !d.tinhaEntradas) delete novo.entradas;
      if (!Object.keys(novo).length && !d.tinhaSemana) delete state.renda[d.periodo]; else state.renda[d.periodo] = novo;
      return;
    }
    case "pago": {
      // Mudou depois (pagamento editado, devolução registrada…): não sobrescrevo a mudança mais nova
      if (d.depois !== undefined && JSON.stringify(reg(state, d.periodo, d.id)) !== JSON.stringify(d.depois)) throw Object.assign(new Error("mudou depois"), { codigo: "MUDOU_DEPOIS" });
      setPago(state, d.periodo, d.id, d.antes); if (d.mov) removeMov(state, d.mov); return;
    }
    case "gasto_ligado": state.gastos = (state.gastos || []).map((x) => (x.id === d.id ? d.antes : x)); return;
    case "nada": return;
    case "gasto": state.gastos = (state.gastos || []).filter((g) => g.id !== d.id); if (d.mov) removeMov(state, d.mov); return;
    case "transferencia": state.transferencias = (state.transferencias || []).filter((t) => t.id !== d.id); if (d.mov) removeMov(state, d.mov); return;
    case "transferencia_removida": state.transferencias = [...(state.transferencias || []), d.antes]; return;
    case "devolucao": { const r = desfazerDevolucao(state, d.id); if (!r.ok) throw Object.assign(new Error(r.erro), { codigo: r.erro }); return; }
  }
}

// ---------- Aplicar uma decisão inteira (tudo ou nada) ----------
// dec: { tx, tipo, alvo, operacoes, nivel, por?, regra?, confirmadoPelaPessoa? }
// info: dados da carteira sobre o alvo { banco, cartao, nome, categoria, conta, destino, motivo, isoRegistro }
export function aplicarDecisao(seed, state, dec, info = {}, agora = Date.now()) {
  const tx = dec.tx || {};
  if (!tx.chave) return { ok: false, erro: "SEM_TRANSACAO" };
  if (conciliacaoDe(state, tx.chave)) return { ok: true, repetida: true, conciliacao: conciliacaoDe(state, tx.chave) };
  const chave = chaveAlvo(dec.alvo);
  if (chave && dec.alvo.periodo && ["entrada", "conta"].includes(dec.alvo.tipo) && alvosConciliados(state).has(chave) && dec.tipo !== "pagamento_confirmado"
    // exceções: 2ª parte de uma entrada; devolução de um pagamento que já foi ligado ao banco (é outro movimento do mesmo pagamento)
    && !((dec.operacoes || []).length && dec.operacoes.every((o) => o.tipo === "somar_entrada" || o.tipo === "registrar_devolucao"))) {
    return { ok: false, erro: "ALVO_JA_CONCILIADO" };
  }
  // Semana fechada: só ligar/confirmar (sem mudar valores); pagar, entrada ou gasto nela, nunca em silêncio
  const fechada = (iso) => !!iso && !!(state.fechadas || {})[iso];
  const MUDA_VALOR = ["marcar_paga", "marcar_processando", "confirmar_entrada", "somar_entrada"];
  if ((dec.operacoes || []).some((o) => MUDA_VALOR.includes(o.tipo) && o.alvo && fechada(o.alvo.periodo))) return { ok: false, erro: "SEMANA_FECHADA" };
  const ja = opsAplicadas(state);
  const copia = clonar(state); // tudo ou nada
  const feitas = [];
  try {
    for (const op of dec.operacoes || []) {
      if (ja.has(op.idempotencia)) continue;
      const d = aplicarOp(seed, state, op, dec, info);
      feitas.push({ tipo: op.tipo, idempotencia: op.idempotencia, desfazer: d });
    }
  } catch (e) {
    Object.keys(state).forEach((k) => delete state[k]); Object.assign(state, copia);
    return { ok: false, erro: e.codigo || "FALHOU" };
  }
  const c = {
    id: "cc-" + agora.toString(36) + Math.random().toString(36).slice(2, 6), transacao: tx.chave, linha: tx.linha || null,
    tipo: dec.tipo || null, alvo: dec.alvo || null, por: dec.por || (dec.regra ? "regra" : "pessoa"), regra: dec.regra || null,
    em: agora, desfeitaEm: null, ops: feitas, servidor: null,
  };
  state.conciliacoes = [...lista(state), c].slice(-2000);
  return { ok: true, conciliacao: c };
}

// "Não é nada para a carteira" (ignorar): registra a decisão, sem operações
export const ignorar = (seed, state, tx, agora) => aplicarDecisao(seed, state, { tx, tipo: "ignorada", alvo: null, operacoes: [] }, {}, agora);

export function desfazerConciliacao(state, id, agora = Date.now()) {
  const c = lista(state).find((x) => x.id === id);
  if (!c || c.desfeitaEm) return { ok: false, erro: "NAO_ENCONTRADA" };
  const copia = clonar(state);
  try { [...c.ops].reverse().forEach((o) => desfazerOp(state, o.desfazer)); }
  catch (e) { Object.keys(state).forEach((k) => delete state[k]); Object.assign(state, copia); return { ok: false, erro: e.codigo || "FALHOU" }; }
  state.conciliacoes = lista(state).map((x) => (x.id === id ? { ...x, desfeitaEm: agora } : x));
  return { ok: true, conciliacao: c };
}
