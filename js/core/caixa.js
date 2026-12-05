// =========================================================
// CAIXA DA SEMANA — quanto tenho disponível em cada conta corrente.
//   entra      salário (dividido entre as contas) + extras na conta principal
//   já paguei  o que marquei como pago, saindo de cada conta (com juros)
//   ajuste     diferença para o saldo real do banco (taxas, câmbio, tarifas)
//   state.renda[iso].porBanco  { [bancoId]: valor } parte do salário em outra conta
//   state.pagos[iso][id].banco  de onde saiu o pagamento
//   state.ajustesSaldo  [{ id, iso, banco, valor, data }]  valor > 0 = perdi
// =========================================================
import { bancosDe, CONTA } from "./gastos.js";
import { jurosDa, ehAgendado } from "./plan.js";
import { parte } from "./config.js";
import { usaEntradas, entradasDaSemana, avulsas, lista as listaEntradas } from "./entradas.js";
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
    if (!p || typeof p !== "object") return;
    const b = linha[p.banco] ? p.banco : pri;
    linha[b].paguei += n(p.valor) + n(p.juros);
  });
  linha[pri].paguei += extraFeito;
  (state.ajustesSaldo || []).filter((a) => a.iso === iso).forEach((a) => { const b = linha[a.banco] ? a.banco : pri; linha[b].ajuste += n(a.valor); });
  const lista = Object.values(linha).map((l) => ({ ...l, entra: r2(l.entra), paguei: r2(l.paguei), ajuste: r2(l.ajuste), disponivel: r2(l.entra - l.paguei - l.ajuste) }));
  const total = lista.reduce((a, l) => ({ entra: a.entra + l.entra, paguei: a.paguei + l.paguei, ajuste: a.ajuste + l.ajuste, disponivel: a.disponivel + l.disponivel }), { entra: 0, paguei: 0, ajuste: 0, disponivel: 0 });
  // Só mostra contas com movimento (a principal sempre)
  return { contas: lista.filter((l) => l.id === pri || l.entra || l.paguei || l.ajuste), total };
}

// Saldo real do banco: a diferença vira ajuste (taxas e câmbio) da semana
export function ajustarSaldo(state, iso, banco, disponivelCalculado, real) {
  const valor = r2(disponivelCalculado - real);
  if (Math.abs(valor) < 0.005) return 0;
  state.ajustesSaldo = [...(state.ajustesSaldo || []), { id: "aj-" + Date.now().toString(36), iso, banco, valor, data: new Date().toISOString().slice(0, 10) }];
  return valor;
}
export function desfazerAjustes(state, iso, banco) {
  state.ajustesSaldo = (state.ajustesSaldo || []).filter((a) => !(a.iso === iso && a.banco === banco));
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
//   ajuste      diferença para o banco (taxas, câmbio); > 0 = perdi
//   disponivel  recebido − saiu − agendado − reservado − ajuste   ("Disponível agora")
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
  const hoje = new Date(agora).toISOString().slice(0, 10);
  let saiu = n(extraFeito), agendado = 0, reservado = 0;
  Object.values(state.pagos[iso] || {}).forEach((p) => {
    if (!p || typeof p !== "object") return;
    const v = n(p.valor) + n(p.juros);
    if (ehAgendado(p, hoje)) agendado += v;
    else if (p.reserva) reservado += v;
    else saiu += v;
  });
  const ajuste = r2((state.ajustesSaldo || []).filter((a) => a.iso === iso).reduce((a, x) => a + n(x.valor), 0));
  const recebido = r2(previsto - aReceber);
  return {
    previsto, aReceber: r2(aReceber), recebido, saiu: r2(saiu), agendado: r2(agendado), reservado: r2(reservado), ajuste,
    disponivel: r2(recebido - saiu - agendado - reservado - ajuste),
  };
}
