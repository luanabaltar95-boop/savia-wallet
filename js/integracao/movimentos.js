// =========================================================
// TIPOS DE MOVIMENTO BANCÁRIO — nem todo estorno é pagamento devolvido.
// Classifica uma transação normalizada (B1) frente aos pagamentos da carteira
// (estados da PE-003). Só PROPÕE; quem muda a carteira são as operações
// (operacoes.js), aplicadas com confirmação (ou herança de uma ligação já confirmada).
//
//   pagamento_processando       débito PENDENTE de um pagamento do plano (o dinheiro ainda não saiu)
//   pagamento_confirmado        débito confirmado de um pagamento que estava processando (ou pendente ligado)
//   pagamento_cartao_devolvido  o banco desfez um pagamento que fiz (cartão ou conta): sinal de devolução
//                               (descrição/categoria) + um pagamento meu de mesmo valor, em até 15 dias
//   reembolso_compra            crédito do comerciante que corresponde a uma compra (mesmo estabelecimento)
//   estorno_comercial           crédito/ajuste do comerciante sem compra correspondente
//   transacao_cancelada         transação confirmada que o banco removeu
//   pendente_removida           pendente que sumiu sem virar confirmada (cancelada, expirada…)
//   transferencia_revertida     uma transferência entre minhas contas voltou
//
// REGRA DE OURO: nenhuma dívida é restaurada sozinha. Só "pagamento_cartao_devolvido",
// CONFIRMADO pela pessoa, gera a operação registrar_devolucao. Remoção e estorno nunca geram.
// =========================================================
import { r2, dias } from "./modelo.js";
import { operacao } from "./operacoes.js";

export const TIPOS_MOVIMENTO = Object.freeze([
  "pagamento_processando", "pagamento_confirmado", "pagamento_cartao_devolvido", "reembolso_compra",
  "estorno_comercial", "transacao_cancelada", "pendente_removida", "transferencia_revertida",
]);

// Sinais na descrição ou na categoria da Plaid (personal_finance_category)
const DEVOLUCAO = /\b(return(ed)?\s+(payment|pmt|item)|payment\s+(return(ed)?|reversal|reversed)|nsf|insufficient\s+funds|returned\s+ach|reversal\s+of\s+payment|pmt\s+rev)\b/i;
const REEMBOLSO = /\b(refund|return|credit\s+adj|merchant\s+credit|reembolso|devolu[cç][aã]o)\b/i;
const TRANSF_REV = /\b(transfer\s+(reversal|returned|reversed)|returned\s+transfer|reversal)\b/i;
const tolerancia = (v) => Math.max(1, r2(Math.abs(v) * 0.01));
const igualValor = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= tolerancia(b);
const texto = (tx) => `${tx.descricao || ""} ${tx.estabelecimento || ""}`.trim();
const nomeBase = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((p) => p.length >= 3).slice(0, 2).join(" ");
const decisao = (tx, d) => Object.freeze({ chave: tx.chave, valor: tx.valor, data: tx.data, restauraDivida: false, operacoes: [], ...d });

// ctx:
//   vinculos     { [idExterno da conta]: { tipo: "banco"|"cartao", id, moeda } }
//   pagamentos   [{ iso, id, nome, valor, data, banco, cartao, estado, transacoes: [chaves] }]  (pagos da carteira)
//   planejadas   [{ iso, id, nome, valor, vence, banco, cartao }]  contas do plano ainda sem pagamento
//   ligacoes     Map chaveTx → { iso, id }  (conciliações já feitas, inclusive de pendentes)
//   compras      [transações confirmadas de saída nos últimos 120 dias] (para achar a compra de um reembolso)
//   transferencias [{ id, de, para, valor, data }]
export function classificarMovimento(tx, ctx = {}) {
  const vinc = (ctx.vinculos || {})[tx.conta] || null;
  const ligacoes = ctx.ligacoes || new Map();
  const pagamentos = ctx.pagamentos || [];

  // ---- Removidas pelo banco: nunca restauram dívida sozinhas ----
  if (tx.removidaEm) {
    if (tx.removidaEm === "confirmada") return decisao(tx, { tipo: null, nivel: "informativo", motivo: "a pendente virou confirmada" });
    const lig = ligacoes.get(tx.chave);
    if (tx.pendente) {
      return decisao(tx, { tipo: "pendente_removida", nivel: lig ? "confirmar" : "informativo", alvo: lig ? { tipo: "conta", id: lig.id, periodo: lig.iso } : null,
        motivo: lig ? "a cobrança pendente sumiu do banco sem confirmar. O pagamento continua como processando até eu decidir" : "pendente removida pelo banco (sem ligação na carteira)",
        acoes: lig ? ["manter_processando", "foi_cancelado", "ja_saiu"] : [] });
    }
    return decisao(tx, { tipo: "transacao_cancelada", nivel: lig ? "confirmar" : "informativo", alvo: lig ? { tipo: "conta", id: lig.id, periodo: lig.iso } : null,
      motivo: lig ? "o banco removeu um movimento já conciliado: confira antes de mudar qualquer coisa" : "movimento removido pelo banco",
      acoes: lig ? ["manter", "desfazer_conciliacao"] : [] });
  }
  if (!vinc) return decisao(tx, { tipo: "conta_nao_vinculada", nivel: "confirmar", motivo: "conta do banco ainda não ligada a uma conta da Savia" });

  const sinal = texto(tx), cat = String(tx.categoriaProvedor || "").toUpperCase();
  const daConta = (p) => (vinc.tipo === "cartao" ? p.cartao === vinc.id : (p.banco || null) === vinc.id || (!p.banco && vinc.principal));
  const perto = (d, max) => d && tx.data && Math.abs(dias(d, tx.data)) <= max;

  // ---- Pendente ----
  if (tx.pendente) {
    if (tx.valor >= 0) return decisao(tx, { tipo: null, nivel: "aguardar", motivo: "crédito pendente: espera confirmar" });
    const proc = pagamentos.find((p) => p.estado === "processando" && daConta(p) && igualValor(tx.valor, p.valor) && perto(p.data, 7) && !(p.transacoes || []).length);
    if (proc) {
      const alvo = { tipo: "conta", id: proc.id, periodo: proc.iso };
      return decisao(tx, { tipo: "pagamento_processando", nivel: "sugerida", alvo, motivo: `parece o pagamento de ${proc.nome} que informei`,
        operacoes: [operacao("ligar_pendente", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
    }
    const plan = (ctx.planejadas || []).filter((k) => daConta(k) && igualValor(tx.valor, k.valor) && perto(k.vence, 6));
    if (plan.length === 1) {
      const alvo = { tipo: "conta", id: plan[0].id, periodo: plan[0].iso };
      return decisao(tx, { tipo: "pagamento_processando", nivel: "sugerida", alvo, motivo: `parece ${plan[0].nome}: fica processando (o dinheiro já está comprometido)`,
        operacoes: [operacao("marcar_processando", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
    }
    return decisao(tx, { tipo: null, nivel: "aguardar", motivo: "pendente no banco" });
  }

  // ---- Confirmada que nasce de uma pendente já ligada: herda (mesma decisão da pessoa) ----
  if (tx.pendenteLigada) {
    const alvo = { tipo: "conta", id: tx.pendenteLigada.id, periodo: tx.pendenteLigada.iso };
    return decisao(tx, { tipo: "pagamento_confirmado", nivel: "automatica", por: "heranca", alvo, motivo: "o banco confirmou o pagamento que estava processando",
      operacoes: [operacao("confirmar_saida", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
  }

  // ---- Sinal de devolução de pagamento + um pagamento meu igual, recente ----
  const pagMeu = (p) => (p.estado === "pago" || p.estado === "processando" || p.estado === "devolvido_parcial") && igualValor(tx.valor, p.valor - (p.devolvido || 0)) && perto(p.data, 15);
  const sinalDevolucao = DEVOLUCAO.test(sinal) || cat.includes("RETURNED") || cat.includes("NSF");
  if (sinalDevolucao) {
    // No cartão o pagamento devolvido aparece como débito (a dívida volta); na conta, como crédito
    const direcaoOk = vinc.tipo === "cartao" ? tx.valor < 0 : tx.valor > 0;
    const p = direcaoOk ? pagamentos.find((x) => pagMeu(x) && (vinc.tipo === "cartao" ? x.cartao === vinc.id : daConta(x))) : null;
    if (p) {
      const alvo = { tipo: "conta", id: p.id, periodo: p.iso };
      return decisao(tx, { tipo: "pagamento_cartao_devolvido", nivel: "confirmar", alvo, restauraDivida: true,
        motivo: `parece que o pagamento de ${p.nome} foi devolvido. Só registro se eu confirmar`,
        operacoes: [operacao("registrar_devolucao", { alvo, valor: Math.abs(tx.valor), data: tx.data, voltou: vinc.tipo !== "cartao" && tx.valor > 0 }, tx)] });
    }
    return decisao(tx, { tipo: "pagamento_cartao_devolvido", nivel: "confirmar", alvo: null, motivo: "o banco fala em pagamento devolvido, mas não achei o pagamento correspondente" });
  }

  // ---- Transferência entre minhas contas que voltou ----
  if (tx.valor > 0 && vinc.tipo !== "cartao") {
    const tr = (ctx.transferencias || []).find((t) => t.de === vinc.id && igualValor(tx.valor, t.valor) && perto(t.data, 10));
    if (tr && (TRANSF_REV.test(sinal) || cat.includes("TRANSFER_IN"))) {
      const alvo = { tipo: "transferencia", id: tr.id };
      return decisao(tx, { tipo: "transferencia_revertida", nivel: "confirmar", alvo, motivo: "a transferência entre minhas contas voltou: não é renda",
        operacoes: [operacao("reverter_transferencia", { alvo, valor: tx.valor, data: tx.data }, tx)] });
    }
  }

  // ---- Crédito do comerciante: reembolso de compra ou estorno comercial (nunca renda, nunca devolução de pagamento) ----
  // (crédito no cartão que é o outro lado de um pagamento meu fica com a conciliação comum: pagamento da fatura)
  const parFatura = vinc.tipo === "cartao" && (ctx.recentes || []).some((o) => o.chave !== tx.chave && !o.pendente && Math.abs(o.valor + tx.valor) < 0.005 && perto(o.data, 4) && (ctx.vinculos || {})[o.conta]);
  if (tx.valor > 0 && !parFatura && (vinc.tipo === "cartao" ? !cat.startsWith("TRANSFER") && !cat.includes("PAYMENT") : REEMBOLSO.test(sinal))) {
    const base = nomeBase(tx.estabelecimento || tx.descricao);
    const compra = base ? (ctx.compras || []).find((c) => c.conta === tx.conta && c.valor < 0 && Math.abs(c.valor) + 0.005 >= tx.valor && nomeBase(c.estabelecimento || c.descricao) === base && c.data && tx.data && dias(c.data, tx.data) >= 0 && dias(c.data, tx.data) <= 120) : null;
    const alvo = vinc.tipo === "cartao" ? { tipo: "cartao", id: vinc.id } : { tipo: "banco", id: vinc.id };
    if (compra || REEMBOLSO.test(sinal) || vinc.tipo === "cartao") {
      const tipo = compra ? "reembolso_compra" : "estorno_comercial";
      return decisao(tx, { tipo, nivel: compra ? "sugerida" : "confirmar", alvo, compra: compra ? compra.chave : null,
        motivo: compra ? `reembolso da compra em ${compra.estabelecimento || compra.descricao}${vinc.tipo === "cartao" ? ": a dívida do cartão diminui" : ""}` : "crédito do comerciante sem compra correspondente: não é renda",
        operacoes: [operacao("registrar_reembolso", { alvo, valor: tx.valor, data: tx.data, compra: compra ? compra.chave : null }, tx)] });
    }
  }

  // ---- Débito confirmado de um pagamento processando (sem pendente ligada) ----
  if (tx.valor < 0) {
    const proc = pagamentos.filter((p) => p.estado === "processando" && daConta(p) && igualValor(tx.valor, p.valor) && perto(p.data, 10));
    if (proc.length === 1) {
      const alvo = { tipo: "conta", id: proc[0].id, periodo: proc[0].iso };
      return decisao(tx, { tipo: "pagamento_confirmado", nivel: "sugerida", alvo, motivo: `${proc[0].nome}: o dinheiro saiu (estava processando)`,
        operacoes: [operacao("confirmar_saida", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
    }
  }
  return null; // segue para a conciliação comum (conciliacao.decidir)
}
