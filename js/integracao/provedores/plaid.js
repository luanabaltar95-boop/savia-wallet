// =========================================================
// PLAID → modelo da Savia (só conversão de dados; sem rede, sem chaves).
// A chamada à API fica na Edge Function (etapa B3); aqui entra o JSON que a
// Plaid devolve e sai o formato normalizado de ../modelo.js.
//
// Diferenças tratadas:
//  - amount da Plaid: positivo = saiu dinheiro. Na Savia: negativo = saiu.
//  - Conta de crédito: balances.current = quanto devo (dívida), available = crédito
//    disponível (nunca dinheiro).
//  - Moeda: iso_currency_code; sem ela, unofficial_currency_code não é ISO → null.
//  - Campos ausentes continuam null.
// Referências: plaid.com/docs/api/products/transactions (/transactions/sync),
// plaid.com/docs/api/products/liabilities, plaid.com/docs/api/accounts.
// =========================================================
import { contaExterna, transacao, passivoCartao, loteSync } from "../modelo.js";

export const NOME = "plaid";

// HSA/FSA (dinheiro restrito a saúde) nunca entra como dinheiro livre: vira "outro" (fora da soma),
// com o subtipo preservado para a tela mostrar "restrito".
export const RESTRITOS = Object.freeze(["hsa", "fsa", "health reimbursement arrangement"]);
const TIPO = {
  depository: (s) => (RESTRITOS.includes(String(s || "").toLowerCase()) ? "outro" : s === "savings" || s === "money market" || s === "cd" ? "poupanca" : "corrente"),
  credit: () => "cartao",
  loan: () => "emprestimo",
  investment: () => "investimento",
};

export function conta(conexao, a) {
  const tipo = (TIPO[a.type] || (() => "outro"))(a.subtype);
  const b = a.balances || {};
  const base = {
    provedor: NOME, conexao, idExterno: a.account_id, tipo, subtipo: a.subtype,
    nome: a.official_name || a.name, final: a.mask, moeda: b.iso_currency_code, limite: b.limit,
    saldoEm: b.last_updated_datetime || null,
  };
  if (tipo === "cartao" || tipo === "emprestimo") return contaExterna({ ...base, divida: b.current, creditoDisponivel: b.available });
  return contaExterna({ ...base, saldoAtual: b.current, saldoDisponivel: b.available });
}

export function transacaoPlaid(conexao, t) {
  const amount = t.amount === null || t.amount === undefined ? null : Number(t.amount);
  return transacao({
    provedor: NOME, conexao, idExterno: t.transaction_id, conta: t.account_id,
    data: t.date, dataAutorizada: t.authorized_date,
    valor: amount === null ? null : -amount, // Plaid: + saiu → Savia: − saiu
    moeda: t.iso_currency_code,
    descricao: t.name || t.original_description,
    estabelecimento: t.merchant_name,
    categoriaProvedor: (t.personal_finance_category && t.personal_finance_category.primary) || null,
    pendente: t.pending, idPendenteOrigem: t.pending_transaction_id,
  });
}

// Resposta de /transactions/sync → lote normalizado
export function lote(conexao, cursorAnterior, r) {
  return loteSync({
    conexao, cursorAnterior, proximoCursor: r.next_cursor,
    adicionadas: (r.added || []).map((t) => transacaoPlaid(conexao, t)),
    modificadas: (r.modified || []).map((t) => transacaoPlaid(conexao, t)),
    removidas: (r.removed || []).map((x) => x.transaction_id),
  });
}

// Resposta de /liabilities/get → passivos de cartão e de empréstimo (estudantil, imobiliário).
// Só o que a instituição informa: campo ausente fica null (a pessoa completa à mão).
export function passivos(conexao, r, agora = null) {
  const l = r.liabilities || {};
  const credit = l.credit || [];
  const emprestimo = (x, juros) => passivoCartao({
    provedor: NOME, conexao, conta: x.account_id,
    saldoUltimaFatura: null, dataUltimaFatura: null,
    minimo: x.minimum_payment_amount ?? x.next_monthly_payment ?? null, vencimento: x.next_payment_due_date ?? null,
    aprs: juros != null ? [{ tipo: x.interest_rate && x.interest_rate.type ? `juros_${x.interest_rate.type}` : "juros", percentual: juros }] : [],
    ultimoPagamento: { valor: x.last_payment_amount ?? null, data: x.last_payment_date ?? null },
    emAtraso: x.is_overdue ?? (x.past_due_amount != null ? Number(x.past_due_amount) > 0 : null), atualizadoEm: agora,
  });
  const estudantil = (l.student || []).map((x) => emprestimo(x, x.interest_rate_percentage ?? null));
  const imobiliario = (l.mortgage || []).map((x) => emprestimo(x, x.interest_rate ? x.interest_rate.percentage ?? null : null));
  return [...credit.map((c) => passivoCartao({
    provedor: NOME, conexao, conta: c.account_id,
    saldoUltimaFatura: c.last_statement_balance, dataUltimaFatura: c.last_statement_issue_date,
    minimo: c.minimum_payment_amount, vencimento: c.next_payment_due_date,
    aprs: (c.aprs || []).map((a) => ({ tipo: a.apr_type, percentual: a.apr_percentage })),
    ultimoPagamento: { valor: c.last_payment_amount, data: c.last_payment_date },
    emAtraso: c.is_overdue, atualizadoEm: agora,
  })), ...estudantil, ...imobiliario];
}
