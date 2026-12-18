// =========================================================
// RECONHECIMENTO FINANCEIRO — o que um movimento do banco provavelmente É.
// Não confia só na categoria da Plaid nem só no sinal: junta vários sinais
// (texto do banco, categoria, sinal, tipo da conta, contrapartida nas minhas contas,
// entradas que eu cadastrei) e diz o quão forte é a conclusão.
//
//   salario                depósito de salário (fixo ou variável: quem diz é a entrada cadastrada)
//   renda_extra            repasse de app/plataforma (Lyft, Uber, DoorDash, Stripe payout…)
//   compra                 gasto comum
//   reembolso              dinheiro devolvido por compra ou tarifa (nunca renda)
//   pagamento_devolvido    pagamento que fiz e o banco desfez (movimentos.js decide o resto)
//   pagamento_cartao       pagamento de fatura/empréstimo (transferência para dívida, não despesa)
//   transferencia_propria  entre minhas contas
//   remessa_internacional  Remitly, Wise, wire internacional… (o PROPÓSITO é pergunta: nunca despesa
//                          nem transferência interna sozinha)
//   juros_tarifas          juros, multa ou tarifa cobrados
//   juros_recebidos        rendimento pago pelo banco
//   desconhecida           sem sinal suficiente
//
// Os padrões de texto são DADOS (listas abaixo), em inglês e português; país e banco não
// ficam no código. Mais padrões = mais acerto, nunca uma regra para um caso só.
// Puro: não grava nada.
// =========================================================

const P = (lista) => new RegExp(`\\b(${lista.join("|")})\\b`, "i");

export const PADROES = Object.freeze({
  salario: P(["payroll", "direct\\s*dep(osit)?", "dir\\s*dep", "salary", "paycheck", "pay\\s*roll", "adp", "gusto", "paychex", "trinet", "justworks", "rippling", "workday", "sal[aá]rio", "folha\\s+de\\s+pagamento", "pro\\s*labore"]),
  rendaExtra: P(["lyft", "uber", "doordash", "door\\s*dash", "instacart", "grubhub", "postmates", "shipt", "amazon\\s+flex", "upwork", "fiverr", "etsy", "stripe", "payout", "earnings", "ifood", "rappi", "99\\s*app"]),
  remessa: P(["remitly", "wise", "transferwise", "western\\s+union", "moneygram", "xoom", "ria\\s+money", "worldremit", "intl\\s+wire", "international\\s+wire", "foreign\\s+wire", "swift", "wire\\s+(to|from)\\s+[a-z]+\\s+(br|brazil|mx|mexico)", "remessa", "c[aâ]mbio"]),
  pagamentoCartao: P(["payment\\s+to\\s+.*(card|crd)", "credit\\s+(card|crd)\\s+(payment|pmt|autopay)", "card\\s+(payment|pmt)", "epayment", "e-payment", "autopay", "amex", "american\\s+express", "capital\\s+one", "discover\\s+(card|e-?pay|payment)", "citi\\s+card", "chase\\s+credit", "bank\\s+of\\s+america\\s+credit", "synchrony", "barclaycard", "apple\\s+card", "affirm", "klarna", "afterpay", "loan\\s+payment", "pagamento\\s+(de\\s+)?fatura", "fatura\\s+cart[aã]o"]),
  transferenciaPropria: P(["online\\s+transfer", "transfer\\s+(to|from)\\s+(chk|checking|sav|savings|acct|account)", "to\\s+(savings|checking)", "from\\s+(savings|checking)", "internal\\s+transfer", "transfer[eê]ncia\\s+entre\\s+contas"]),
  jurosRecebidos: P(["interest\\s+(paid|payment|earned)", "dividend", "rendimento", "juros\\s+recebidos"]),
  tarifa: P(["fee", "service\\s+charge", "overdraft", "nsf", "interest\\s+charge", "finance\\s+charge", "tarifa", "anuidade", "multa", "juros"]),
  reembolso: P(["refund", "return", "credit\\s+adj", "fee\\s+(reversal|refund)", "reversal\\s+of\\s+fee", "reembolso", "estorno", "devolu[cç][aã]o"]),
  devolucao: P(["return(ed)?\\s+(payment|pmt|item)", "payment\\s+(return(ed)?|reversal|reversed)", "returned\\s+ach", "insufficient\\s+funds"]),
});

const texto = (tx) => `${tx.descricao || ""} ${tx.estabelecimento || ""}`.replace(/\s+/g, " ").trim();
const palavrasCat = (tx) => new Set(String(tx.categoriaProvedor || "").toUpperCase().split(/[^A-Z]+/).filter(Boolean));
const normal = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const r = (natureza, confianca, sinais, extra = {}) => Object.freeze({ natureza, confianca, sinais, ...extra });

// Palavras do nome de uma entrada que aparecem no texto do banco (ex.: nome do empregador)
export function nomeBate(nome, sinal) {
  const ps = normal(nome).split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !["salario", "renda", "extra", "entrada", "semanal", "mensal"].includes(p));
  const t = normal(sinal);
  return ps.some((p) => t.includes(p));
}

// ctx (opcional): { vinculos, recentes, entradas: [{ nome, extra }] }
export function reconhecer(tx, ctx = {}) {
  const s = texto(tx), cat = palavrasCat(tx), sinais = [];
  const vinc = (ctx.vinculos || {})[tx.conta] || null;
  const credito = tx.valor > 0;
  const naConta = vinc ? vinc.tipo : null;
  const tem = (k) => PADROES[k].test(s);

  // Contrapartida exata numa conta minha ligada (±4 dias)
  const par = (ctx.recentes || []).find((o) => o.chave !== tx.chave && o.conta !== tx.conta && !o.pendente && Math.abs(o.valor + tx.valor) < 0.005 &&
    o.data && tx.data && Math.abs((Date.parse(o.data) - Date.parse(tx.data)) / 864e5) <= 4 && (ctx.vinculos || {})[o.conta]);
  if (par) sinais.push("contrapartida_em_conta_minha");

  // Remessa internacional vem antes de "transferência": o propósito é desconhecido
  if (tem("remessa")) { sinais.push("texto_remessa"); return r("remessa_internacional", "alta", sinais, { perguntarProposito: true }); }

  if (tem("devolucao") || cat.has("RETURNED")) { sinais.push("texto_devolucao"); return r("pagamento_devolvido", "media", sinais); }

  if (credito) {
    const comoEntrada = (ctx.entradas || []).find((e) => nomeBate(e.nome, s));
    if (tem("salario") || cat.has("PAYROLL") || cat.has("WAGES") || (comoEntrada && !comoEntrada.extra)) {
      if (tem("salario")) sinais.push("texto_salario");
      if (cat.has("PAYROLL") || cat.has("WAGES")) sinais.push("categoria_salario");
      if (comoEntrada && !comoEntrada.extra) sinais.push("nome_da_entrada");
      return r("salario", sinais.length >= 2 || tem("salario") ? "alta" : "media", sinais);
    }
    if (tem("rendaExtra") || (comoEntrada && comoEntrada.extra)) {
      sinais.push(tem("rendaExtra") ? "texto_plataforma" : "nome_da_entrada");
      // a Plaid às vezes chama repasse de app de TRANSPORTATION: a categoria não decide
      return r("renda_extra", "media", sinais);
    }
    if (tem("reembolso") || cat.has("FEES") || (cat.has("BANK") && cat.has("FEES"))) { sinais.push("credito_de_tarifa_ou_reembolso"); return r("reembolso", "media", sinais); }
    if (tem("jurosRecebidos") || (cat.has("INTEREST") && !cat.has("CHARGE"))) { sinais.push("texto_rendimento"); return r("juros_recebidos", "media", sinais); }
    if (par || tem("transferenciaPropria")) { if (tem("transferenciaPropria")) sinais.push("texto_transferencia"); return r("transferencia_propria", par ? "alta" : "media", sinais); }
    if (naConta === "cartao") { sinais.push("credito_no_cartao"); return r("pagamento_cartao", "baixa", sinais); }
    return r("desconhecida", "baixa", sinais);
  }

  // Saídas
  if (tem("tarifa") && !tem("pagamentoCartao")) { sinais.push("texto_tarifa"); return r("juros_tarifas", "alta", sinais); }
  if (cat.has("INTEREST") || (cat.has("BANK") && cat.has("FEES"))) { sinais.push("categoria_tarifa"); return r("juros_tarifas", "media", sinais); }
  if (naConta !== "cartao" && (tem("pagamentoCartao") || cat.has("LOAN") || (cat.has("CREDIT") && cat.has("CARD") && cat.has("PAYMENT")))) {
    if (tem("pagamentoCartao")) sinais.push("texto_pagamento_cartao");
    if (cat.has("LOAN") || cat.has("CARD")) sinais.push("categoria_pagamento");
    return r("pagamento_cartao", par || sinais.length >= 2 ? "alta" : "media", sinais);
  }
  if (par || tem("transferenciaPropria")) { if (tem("transferenciaPropria")) sinais.push("texto_transferencia"); return r("transferencia_propria", par ? "alta" : "media", sinais); }
  sinais.push("saida_sem_outro_sinal");
  return r("compra", cat.size ? "media" : "baixa", sinais);
}
