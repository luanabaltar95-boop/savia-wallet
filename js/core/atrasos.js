// =========================================================
// ATRASOS — fonte única das "contas atrasadas" (Home e Hoje).
// Uma conta está atrasada no período quando o vencimento já passou e
// ela ainda não foi paga: as cadastradas em atraso e as que passaram
// de um pagamento anterior sem pagar (plan.buildWeek marca as duas).
// O recorte é sempre o mesmo: o pagamento em aberto (semanaAberta),
// a não ser que a tela mostre outro período (a Hoje navega entre eles).
// =========================================================
import { buildWeek } from "./plan.js";
import { semanaAberta } from "./calendar.js";

const r2 = (v) => Math.round(v * 100) / 100;

export function contasAtrasadas(seed, state, payday = semanaAberta(state)) {
  const week = buildWeek(seed, state, payday);
  const pagos = (state.pagos || {})[week.iso] || {};
  const itens = week.items.filter((i) => i.atrasado && !pagos[i.id]);
  return { itens, total: r2(itens.reduce((a, i) => a + (Number(i.valor) || 0), 0)), payday, iso: week.iso };
}
