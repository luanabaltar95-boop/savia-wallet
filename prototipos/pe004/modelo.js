// =========================================================
// PE-004 — modelo da RESERVA DE PROTEÇÃO (proposta, puro, testável).
// Por conta bancária:
//   base        = disponível do banco (se recente e conhecido)
//                 senão saldo manual (se mais recente que o banco)
//                 senão null (desconhecido: NÃO entra no "Disponível para usar")
//   − processando ainda NÃO refletido na base (o que o banco já descontou não sai de novo)
//   − débitos automáticos previstos até o próximo recebimento
//   − reserva mínima que a pessoa escolheu para essa conta
//   = livre (pode ficar negativo: mostrado como "falta", nunca escondido)
// Fora da conta: cartão (limite não é dinheiro), poupança/investimento/restrita (só se a pessoa marcar).
// =========================================================

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
export const HORAS_VELHO = 24;

// Qual saldo vale para a conta (nunca inventa; desempata pela hora)
export function baseDaConta(c, agora) {
  const banco = c.banco && (c.banco.disponivel ?? c.banco.atual) != null
    ? { valor: c.banco.disponivel ?? c.banco.atual, em: c.banco.saldoEm || c.banco.recebidoEm, doBanco: !!c.banco.saldoEm, fonte: "banco", jaDescontado: c.banco.disponivel != null }
    : null;
  const manual = c.manual ? { valor: c.manual.valor, em: c.manual.em, fonte: "manual", jaDescontado: false } : null;
  const t = (x) => (x && x.em ? Date.parse(x.em) : -Infinity);
  let base = null, pergunta = false;
  if (banco && manual) {
    // o mais recente vale; um dado do banco antigo nunca passa por cima de um manual mais novo
    base = t(manual) > t(banco) ? manual : banco;
    if (!banco.doBanco && Math.abs(t(manual) - t(banco)) < 36e5) pergunta = true; // ordem incerta: confirmar
  } else base = banco || manual;
  if (!base) return { valor: null, estado: "desconhecido" };
  const idadeH = Number.isFinite(t(base)) ? (agora - t(base)) / 36e5 : Infinity;
  return { ...base, idadeH, estado: idadeH > HORAS_VELHO ? "desatualizado" : "ok", pergunta };
}

export function protecaoDaConta(c, agora) {
  const b = baseDaConta(c, agora);
  const processando = (c.processando || []).filter((p) => !(b.fonte === "banco" && p.noBanco)); // já refletido no disponível do banco
  const proc = r2(processando.reduce((s, p) => s + n(p.valor), 0));
  const auto = r2((c.automaticos || []).reduce((s, p) => s + n(p.valor), 0));
  const reserva = n(c.reserva);
  const seguro = b.valor != null && b.estado === "ok";
  return {
    id: c.id, nome: c.nome, tipo: c.tipo, base: b, processando: proc, automaticos: auto, reserva,
    jaNoBanco: r2((c.processando || []).filter((p) => b.fonte === "banco" && p.noBanco).reduce((s, p) => s + n(p.valor), 0)),
    livre: seguro ? r2(b.valor - proc - auto - reserva) : null,
    entraNoDisponivel: seguro && c.tipo === "corrente",
  };
}

export function disponivelParaUsar(contas, agora) {
  const porConta = contas.map((c) => protecaoDaConta(c, agora));
  const usadas = porConta.filter((x) => x.entraNoDisponivel);
  return {
    porConta,
    disponivel: r2(usadas.reduce((s, x) => s + x.livre, 0)),
    nosBancos: r2(usadas.reduce((s, x) => s + x.base.valor, 0)),
    protegido: r2(usadas.reduce((s, x) => s + x.processando + x.automaticos + x.reserva, 0)),
    processando: r2(usadas.reduce((s, x) => s + x.processando, 0)),
    automaticos: r2(usadas.reduce((s, x) => s + x.automaticos, 0)),
    reservas: r2(usadas.reduce((s, x) => s + x.reserva, 0)),
    foraDaConta: porConta.filter((x) => !x.entraNoDisponivel),
  };
}

// "Depois deste pagamento, você terá $X disponíveis."
export function impactoDoPagamento(conta, valor, agora) {
  const p = protecaoDaConta(conta, agora);
  if (p.livre == null) return { conhecido: false };
  const depois = r2(p.livre - n(valor));
  return { conhecido: true, antes: p.livre, depois, semSaldo: depois < 0 };
}

// Ciclo do pagamento: "já tinha pago" usa a DATA DO PAGAMENTO, não a do registro
export function cicloDoPagamento(data, ciclos) {
  return ciclos.find((c) => data >= c.inicio && data <= c.fim) || null;
}
