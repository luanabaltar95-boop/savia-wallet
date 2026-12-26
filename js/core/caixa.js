// =========================================================
// CAIXA DA SEMANA — quanto tenho disponível em cada conta corrente.
//   entra      salário (dividido entre as contas) + extras na conta principal
//   já paguei  o que marquei como pago, saindo de cada conta (com juros)
//   (ajustesSaldo antigos ficam guardados, mas NÃO entram mais no orçamento:
//    diferença de conferência não é despesa — ver docs/DIAGNOSTICO_TAXAS_AJUSTES.md)
//   state.renda[iso].porBanco  { [bancoId]: valor } parte do salário em outra conta
//   state.pagos[iso][id].banco  de onde saiu o pagamento
//   state.ajustesSaldo  [{ id, iso, banco, valor, data }]  histórico antigo (só leitura)
// =========================================================
import { hojeNoFuso } from "./fuso.js";
import { bancosDe, CONTA } from "./gastos.js";
import { jurosDa, ehAgendado } from "./plan.js";
import { parte } from "./config.js";
import { usaEntradas, entradasDaSemana, avulsas, lista as listaEntradas, regraNova } from "./entradas.js";
import { orcamentoDoCiclo } from "../financeiro/orcamento.js";
import { fromISO } from "./calendar.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

import { contasCorrentes, contaPrincipal } from "./contasCorrentes.js";
export { contasCorrentes, contaPrincipal };

// De qual conta costumo pagar esse item (o último pagamento dele)
export function bancoDoItem(state, itemId) {
  const id = String(itemId).split("@")[0];
  const semanas = Object.keys(state.pagos || {}).sort().reverse();
  for (const s of semanas) {
    const p = (state.pagos[s] || {})[itemId] || Object.entries(state.pagos[s] || {}).find(([k]) => k.split("@")[0] === id)?.[1];
    if (p && p.banco) return p.banco;
  }
  return contaPrincipal(state);
}

export function caixaDaSemana(state, iso, efetivaValor, extraFeito = 0) {
  const contas = contasCorrentes(state);
  const pri = contaPrincipal(state);
  const linha = {};
  contas.forEach((b) => { linha[b.id] = { ...b, entra: 0, paguei: 0, ajuste: 0 }; });
  let fora = 0;
  if (usaEntradas(state, iso)) {
    // Cada entrada cadastrada cai na conta dela (e nas divisões)
    entradasDaSemana({ fontes: parte(state, "fontes") }, state, iso).forEach((e) => e.partes.forEach((p) => {
      if (linha[p.conta] && p.conta !== pri) { linha[p.conta].entra += p.valor; fora += p.valor; }
    }));
  }
  avulsas(state, iso).forEach((a) => { if (linha[a.conta] && a.conta !== pri) { linha[a.conta].entra += n(a.valor); fora += n(a.valor); } });
  if (!usaEntradas(state, iso)) {
    const split = (state.renda[iso] || {}).porBanco || {};
    Object.entries(split).forEach(([id, v]) => { if (linha[id] && id !== pri) { linha[id].entra += n(v); fora += n(v); } });
  }
  // Tudo que entra (antes dos juros) menos o que caiu nas outras contas fica na principal
  linha[pri].entra += efetivaValor + jurosDa(state, iso) - fora;
  Object.values(state.pagos[iso] || {}).forEach((p) => {
    if (!p || typeof p !== "object" || p.anterior) return; // "já tinha pago": saiu em outro ciclo
    const b = linha[p.banco] ? p.banco : pri;
    linha[b].paguei += n(p.valor) + n(p.juros);
  });
  linha[pri].paguei += extraFeito;
  const lista = Object.values(linha).map((l) => ({ ...l, entra: r2(l.entra), paguei: r2(l.paguei), ajuste: r2(l.ajuste), disponivel: r2(l.entra - l.paguei - l.ajuste) }));
  const total = lista.reduce((a, l) => ({ entra: a.entra + l.entra, paguei: a.paguei + l.paguei, ajuste: a.ajuste + l.ajuste, disponivel: a.disponivel + l.disponivel }), { entra: 0, paguei: 0, ajuste: 0, disponivel: 0 });
  // Só mostra contas com movimento (a principal sempre)
  return { contas: lista.filter((l) => l.id === pri || l.entra || l.paguei || l.ajuste), total };
}


// ---------------------------------------------------------
// O DINHEIRO DA SEMANA EM CAMADAS (topo da Hoje e "Ver entradas")
//   previsto    tudo o que deve entrar na semana (é o que o plano distribui)
//   aReceber    a parte que ainda não caiu: entrada fixa antes do dia, variável
//               sem confirmar, entrada avulsa com data futura, previsão sem salário
//   recebido    previsto − a receber
//   saiu        pagamentos marcados (com juros) e o extra na dívida
//   agendado    pagamentos com data futura: comprometidos, ainda na conta
//   reservado   dinheiro separado para um compromisso (ex.: reserva do Airbnb):
//               não é pagamento, mas já não está livre
//   ajuste      sempre 0 (diferença de conferência não entra no orçamento; fica em state.conferencias)
//   disponivel  recebido − saiu − agendado − reservado
// Uma entrada futura só entra no disponível quando é recebida.
// ---------------------------------------------------------
export function aReceberDaSemana(seed, state, iso, agora = Date.now()) {
  let v = 0;
  if (usaEntradas(state, iso)) {
    entradasDaSemana({ fontes: parte(state, "fontes") }, state, iso, agora).forEach((e) => { if (!e.confirmado) v += n(e.valor); });
    // Sem entrada fixa, o plano usa o piso como previsão: não é dinheiro recebido
    if (!listaEntradas(state).some((e) => e.tipo === "fixo")) v += n(seed.metas && seed.metas.piso);
  } else {
    const sal = n((state.renda[iso] || {}).salario);
    if (!(sal > 0)) v += n(seed.metas && seed.metas.piso);
    else if (fromISO(iso).getTime() + 6 * 3600 * 1000 > agora) v += sal;
  }
  avulsas(state, iso).forEach((a) => { if (n(a.ts) > agora) v += n(a.valor); });
  return r2(v);
}

export function dinheiroDaSemana(seed, state, iso, efetivaValor, extraFeito = 0, agora = Date.now()) {
  const previsto = r2(efetivaValor + jurosDa(state, iso));
  const aReceber = Math.min(previsto, aReceberDaSemana(seed, state, iso, agora));
  const hoje = hojeNoFuso(agora);
  let saiu = n(extraFeito), agendado = 0, reservado = 0;
  Object.values(state.pagos[iso] || {}).forEach((p) => {
    if (!p || typeof p !== "object" || p.anterior) return; // "já tinha pago": não é dinheiro deste ciclo
    const v = n(p.valor) + n(p.juros);
    if (ehAgendado(p, hoje)) agendado += v;
    else if (p.reserva) reservado += v;
    else saiu += v;
  });
  const recebido = r2(previsto - aReceber);
  // FC-001 (F5): gastos do ciclo no débito que ainda não estão em "Já pago" saem do restante do
  // recebimento (financeiro/orcamento.js). Só a partir do ciclo state.fc001.desde: ciclos anteriores
  // (e semanas fechadas) continuam exatamente como eram.
  const gastos = regraNova(state, iso) ? orcamentoDoCiclo(seed, state, iso).saidaCaixa : 0;
  // Diferenças de conferência com o banco NÃO entram aqui: atualizar saldo não é despesa.
  // Taxas reais são registradas como gasto ou pagamento e já aparecem no saldo do banco.
  return {
    previsto, aReceber: r2(aReceber), recebido, saiu: r2(saiu), agendado: r2(agendado), reservado: r2(reservado), gastos: r2(gastos), ajuste: 0,
    disponivel: r2(recebido - saiu - agendado - reservado - gastos),
  };
}
