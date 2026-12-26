// =========================================================
// EVIDÊNCIA DO BANCO (FC-001) — a transação do banco prova que um pagamento já está no saldo?
// Mesma régua da conciliação (integracao/movimentos.js): US$ 1 ou 1%, conta certa, janela de dias.
// Uma transação explica um pagamento só (usadas). Ligação feita na conciliação vale primeiro.
// Puro: não grava nada.
// =========================================================
const r2 = (v) => Math.round(v * 100) / 100;
export const tolerancia = (v) => Math.max(1, r2(Math.abs(v) * 0.01));
export const igualValor = (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) <= tolerancia(b);
const dia = (iso) => Date.parse(`${iso}T12:00:00Z`);
export const diasEntre = (a, b) => Math.round((dia(b) - dia(a)) / 864e5);

// Janela: o banco pode mostrar o débito até 3 dias antes da data informada (agendei com data
// errada) e até 10 depois (ACH e pagamento de cartão demoram).
export const JANELA = Object.freeze({ antes: 3, depois: 10 });

// tipoSaldo "disponivel": pendente e confirmada já estão no saldo; "atual": só a confirmada.
export function debitoQueMostra(transacoes, pagamento, { usadas = new Set(), tipoSaldo = "disponivel" } = {}) {
  const ligadas = new Set(pagamento.transacoes || []);
  const valor = Math.abs(Number(pagamento.valor) || 0);
  if (!(valor > 0)) return null;
  const vale = (t) => t && t.valor < 0 && !t.removidaEm && (tipoSaldo === "disponivel" || !t.pendente);
  const ligada = (transacoes || []).find((t) => vale(t) && ligadas.has(t.chave));
  if (ligada) return ligada;
  const perto = (t) => {
    if (!t.data || !pagamento.data) return false;
    const d = diasEntre(pagamento.data, t.data);
    return d >= -JANELA.antes && d <= JANELA.depois;
  };
  return (transacoes || [])
    .filter((t) => vale(t) && !usadas.has(t.chave) && igualValor(t.valor, valor) && perto(t))
    .sort((a, b) => Math.abs(diasEntre(pagamento.data, a.data)) - Math.abs(diasEntre(pagamento.data, b.data)) || (a.pendente === b.pendente ? 0 : a.pendente ? 1 : -1))[0] || null;
}
