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
//   assinatura_no_cartao        cobrança de uma assinatura que já cadastrei "cobrada no cartão"
//                               (a Savia já conta essa cobrança no cartão): só liga, sem 2ª despesa
//   juros_taxas                 juros, multa ou tarifa (despesa que aumenta a dívida do cartão / sai da conta)
//   ja_registrado               débito de um pagamento ou gasto que eu já registrei à mão: só liga
//                               (protege a primeira conexão de uma carteira antiga contra duplicação)
//
// REGRA DE OURO: nenhuma dívida é restaurada sozinha. Só "pagamento_cartao_devolvido",
// CONFIRMADO pela pessoa, gera a operação registrar_devolucao. Remoção e estorno nunca geram.
// =========================================================
import { r2, dias } from "./modelo.js";
import { operacao } from "./operacoes.js";

export const TIPOS_MOVIMENTO = Object.freeze([
  "pagamento_processando", "pagamento_confirmado", "pagamento_cartao_devolvido", "reembolso_compra",
  "estorno_comercial", "transacao_cancelada", "pendente_removida", "transferencia_revertida",
  "assinatura_no_cartao", "juros_taxas", "ja_registrado",
]);
const JUROS = /\b(interest\s+charge|finance\s+charge|late\s+(fee|charge)|annual\s+fee|overdraft|nsf\s+fee|service\s+(fee|charge)|monthly\s+maintenance|juros|multa|tarifa|anuidade)\b/i;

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
  // Categoria por palavra inteira: "TRANSFER" contém "NSF" (achado no Sandbox real, B5.1)
  const palavrasCat = new Set(cat.split(/[^A-Z]+/).filter(Boolean));
  const sinalDevolucao = DEVOLUCAO.test(sinal) || palavrasCat.has("RETURNED") || palavrasCat.has("NSF");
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
    // Mais antigo que 15 dias (ou valor diferente): não sugiro sozinha, mas deixo escolher (até 90 dias)
    const antigos = direcaoOk ? pagamentos.filter((x) => (vinc.tipo === "cartao" ? x.cartao === vinc.id : daConta(x)) && ["pago", "processando", "devolvido_parcial"].includes(x.estado) && perto(x.data, 90))
      .sort((a, b) => Math.abs(Math.abs(tx.valor) - a.valor) - Math.abs(Math.abs(tx.valor) - b.valor)).slice(0, 5) : [];
    return decisao(tx, { tipo: "pagamento_cartao_devolvido", nivel: "confirmar", alvo: null, candidatosPagamento: antigos.map((x) => ({ iso: x.iso, id: x.id, nome: x.nome, valor: x.valor, data: x.data })),
      motivo: antigos.length ? "o banco fala em pagamento devolvido: escolho qual pagamento foi" : "o banco fala em pagamento devolvido, mas não achei o pagamento correspondente" });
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
  const parFatura = vinc.tipo === "cartao" && (ctx.recentes || []).some((o) => o.chave !== tx.chave && o.conta !== tx.conta && !o.pendente && Math.abs(o.valor + tx.valor) < 0.005 && perto(o.data, 4) && (ctx.vinculos || {})[o.conta]);
  // No cartão: o texto "refund/return" vale mais que a categoria genérica TRANSFER_IN (a Plaid usa essa
  // categoria também para reembolso — visto no Sandbox real); texto de pagamento ("payment", "thank you") não.
  const textoPagamento = /\b(payment|pymt|pmt|thank\s+you|autopay|pagamento)\b/i.test(sinal);
  const creditoComerciante = vinc.tipo === "cartao"
    ? !textoPagamento && ((REEMBOLSO.test(sinal)) || (!palavrasCat.has("TRANSFER") && !palavrasCat.has("PAYMENT") && !palavrasCat.has("PAYMENTS") && !palavrasCat.has("LOAN")))
    : REEMBOLSO.test(sinal);
  if (tx.valor > 0 && !parFatura && creditoComerciante) {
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

  if (tx.valor < 0) {
    // Assinatura cadastrada como "cobrada no cartão": a Savia já conta a cobrança — só ligo
    if (vinc.tipo === "cartao") {
      const ass = (ctx.assinaturas || []).filter((a) => a.cartao === vinc.id && igualValor(tx.valor, a.valor) && perto(a.data, 5));
      const porNome = ass.filter((a) => nomeBase(a.nome) && texto(tx).toLowerCase().includes(nomeBase(a.nome).split(" ")[0]));
      const a = porNome.length === 1 ? porNome[0] : ass.length === 1 ? ass[0] : null;
      if (a) {
        const alvo = { tipo: "assinatura", id: a.id, periodo: a.periodo };
        return decisao(tx, { tipo: "assinatura_no_cartao", nivel: "sugerida", alvo, motivo: `é ${a.nome}, que já cobro neste cartão: não vira outra despesa`,
          operacoes: [operacao("reconhecer_assinatura", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
      }
    }
    // Juros, multa ou tarifa: despesa (e dívida, se for no cartão), separada das compras
    if (JUROS.test(sinal) || cat.includes("INTEREST") || cat.includes("BANK_FEES")) {
      const alvo = vinc.tipo === "cartao" ? { tipo: "cartao", id: vinc.id } : { tipo: "banco", id: vinc.id };
      return decisao(tx, { tipo: "juros_taxas", nivel: "sugerida", alvo, motivo: vinc.tipo === "cartao" ? "juros ou tarifa do cartão: aumenta a dívida" : "tarifa ou juros da conta",
        operacoes: [operacao(vinc.tipo === "cartao" ? "registrar_compra_cartao" : "registrar_gasto", { alvo, valor: Math.abs(tx.valor), data: tx.data, descricao: tx.descricao || "Juros/tarifa", categoria: "juros" }, tx)] });
    }
    // Já registrei à mão (pagamento marcado ou gasto): só ligo, sem contar de novo
    const jaPago = pagamentos.filter((p) => p.estado === "pago" && !(p.transacoes || []).length && daConta(p) && igualValor(tx.valor, p.valor) && perto(p.data, 5));
    if (jaPago.length === 1) {
      const alvo = { tipo: "conta", id: jaPago[0].id, periodo: jaPago[0].iso };
      return decisao(tx, { tipo: "ja_registrado", nivel: "sugerida", alvo, motivo: `é o pagamento de ${jaPago[0].nome} que já registrei: só ligo, sem contar de novo`,
        operacoes: [operacao("ligar_pagamento", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
    }
    const jaGasto = (ctx.gastos || []).filter((g) => !g.transacao && g.conta === vinc.id && igualValor(tx.valor, g.valor) && perto(g.data, 3));
    if (jaGasto.length === 1) {
      const alvo = { tipo: "gasto", id: jaGasto[0].id };
      return decisao(tx, { tipo: "ja_registrado", nivel: "sugerida", alvo, motivo: `é o gasto "${jaGasto[0].desc || "gasto"}" que já registrei: só ligo`,
        operacoes: [operacao("ligar_gasto", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx)] });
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
