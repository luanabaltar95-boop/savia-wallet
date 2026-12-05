// =========================================================
// COMPROMISSOS COM PRAZO — contas que precisam estar pagas por inteiro
// até uma data (ex.: reserva que cancela se não pagar). Vale para qualquer
// conta marcada "não pode atrasar" que não seja cartão: futuras (pagas em
// partes) e contas a pagar.
//
// Agrupamento pelas ligações dos registros, nunca pelo nome:
//   · futura (seed.pedidos): cada parte carregada de outra semana tem id
//     "<id>@<semana>"; o id base liga todas à mesma obrigação. Total = soma
//     das partes cadastradas.
//   · conta a pagar: cada ocorrência é um compromisso próprio (o aluguel de
//     dezembro não se mistura com o de novembro, nem com outra conta de mesmo nome).
//
// Valores (dinheiro reservado fica separado de dinheiro pago):
//   total · pago · agendado · reservado · noPlano (o que o plano desta semana cobre)
//   falta = total − pago − agendado − reservado − noPlano
//   prazoNaSemana: o prazo cai antes do próximo dinheiro (é agora ou nunca)
// =========================================================
import { allocate, ehAgendado, pagamento } from "./plan.js";
import { fromISO, weekDays, toISO } from "./calendar.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
// "<id>@<semana>" (carregada) e "<id>~r" (resto de parte paga) ligam à mesma obrigação
export const baseId = (id) => String(id).split("@")[0].split("~")[0];
export const ehCompromisso = (i) => !!i.naoAtrasa && !i.cartao;

// Registros ligados à futura (todas as semanas). Juros não abatem a obrigação.
function registrosDe(state, base, hoje) {
  const r = { pago: 0, reservado: 0, agendado: 0 };
  Object.values(state.pagos || {}).forEach((sem) => Object.entries(sem || {}).forEach(([k, p]) => {
    if (baseId(k) !== base || !p || typeof p !== "object") return;
    if (ehAgendado(p, hoje)) r.agendado += n(p.valor);
    else if (p.reserva) r.reservado += n(p.valor);
    else r.pago += n(p.valor);
  }));
  return r;
}

// Último dia das contas pagas com o dinheiro desta semana
const fimDasContas = (iso) => { const d = weekDays(fromISO(iso)); return d[d.length - 1]; };

export function compromissosDaSemana(seed, state, week, cover, hoje = toISO(new Date())) {
  const fim = fimDasContas(week.iso);
  const grupos = new Map();
  week.items.filter(ehCompromisso).forEach((i) => {
    const futura = i.grupo === "pedidos";
    const chave = futura ? baseId(i.id) : i.restoDe || i.id;
    if (!grupos.has(chave)) grupos.set(chave, { futura, partes: [] });
    grupos.get(chave).partes.push(i);
  });
  return [...grupos].map(([chave, { futura, partes }]) => {
    const ped = futura ? (seed.pedidos || []).find((p) => p.id === chave) : null;
    const pend = partes.filter((i) => !i.travado && !i.adiado);
    const noPlano = r2(pend.reduce((a, i) => a + n(cover[i.id]), 0));
    let total, reg;
    if (ped) {
      total = r2(Object.values(ped.parcelas || {}).reduce((a, v) => a + n(v), 0));
      reg = registrosDe(state, chave, hoje);
    } else {
      const i = partes.find((x) => !x.restoDe) || partes[0];
      total = r2(n(i.original ?? i.valor));
      reg = { pago: 0, reservado: 0, agendado: 0 };
      partes.forEach((x) => {
        const p = pagamento(state, week.iso, x.id);
        if (p && p.valor != null) reg[ehAgendado(p, hoje) ? "agendado" : p.reserva ? "reservado" : "pago"] += n(p.valor);
        else if (p) reg.pago += n(x.original ?? x.valor);
      });
    }
    const vence = ped && ped.vence ? fromISO(ped.vence) : partes.map((i) => i.vence).filter(Boolean).sort((a, b) => a - b).pop() || null;
    const falta = r2(Math.max(0, total - reg.pago - reg.agendado - reg.reservado - noPlano));
    // Partes cadastradas que ainda não chegaram ao plano (semanas futuras)
    const aFuturo = r2(Math.max(0, total - reg.pago - reg.agendado - reg.reservado - pend.reduce((a, i) => a + n(i.valor), 0)));
    return {
      id: chave, nome: (ped && ped.nome) || partes[0].nome, vence, futura,
      total, pago: r2(reg.pago), agendado: r2(reg.agendado), reservado: r2(reg.reservado), noPlano, falta, aFuturo,
      prazoNaSemana: !!vence && vence <= fim,
      vencido: !!vence && toISO(vence) < hoje && falta > 0.005,
      partes: partes.map((i) => ({ id: i.id, nome: i.nome, valor: n(i.valor), cover: r2(n(cover[i.id])), origem: i.veioDe || week.iso, travado: !!i.travado, adiado: !!i.adiado })),
      ids: partes.map((i) => i.id),
    };
  });
}

// ---------------------------------------------------------
// REVISAR PLANO — antes de aplicar, mostra o que muda.
// Proposta: o que está comprometido continua no topo; depois as despesas da
// semana (comida, casa); depois as prioridades com prazo (na ordem do prazo);
// depois o resto, na ordem atual. Nada é aplicado sem confirmação.
// Conflito: outra conta com prazo nesta semana (cartão ou "não pode atrasar")
// que perde dinheiro com a mudança.
// ---------------------------------------------------------
export function proporPlano(week, renda, prioridadeIds) {
  const ids = new Set(prioridadeIds);
  const antes = allocate(week, renda);
  const ord = week.ordem;
  const t = (d) => (d ? d.getTime() : Infinity);
  const trav = ord.filter((i) => i.travado);
  const vida = ord.filter((i) => !i.travado && i.grupo === "vida");
  const prio = ord.filter((i) => !i.travado && i.grupo !== "vida" && ids.has(i.id)).sort((a, b) => t(a.vence) - t(b.vence));
  const resto = ord.filter((i) => !i.travado && i.grupo !== "vida" && !ids.has(i.id));
  const nova = [...trav, ...vida, ...prio, ...resto];
  const depois = allocate({ ...week, ordem: nova }, renda);
  const fim = fimDasContas(week.iso);
  const mudancas = ord
    .map((i) => ({ id: i.id, item: i, antes: r2(n(antes.cover[i.id])), depois: r2(n(depois.cover[i.id])) }))
    .filter((m) => Math.abs(m.antes - m.depois) > 0.005);
  const conflitos = mudancas.filter((m) => m.depois < m.antes && !ids.has(m.id) && (m.item.cartao || m.item.naoAtrasa) && (!m.item.vence || m.item.vence <= fim));
  const faltaPrioridade = r2(prio.reduce((a, i) => a + Math.max(0, i.valor - n(depois.cover[i.id])), 0));
  return { ordem: nova.filter((i) => !i.travado).map((i) => i.id), mudancas, conflitos, faltaPrioridade, cover: depois.cover };
}

// ---------------------------------------------------------
// REGISTRAR — reservar ou pagar um compromisso de uma vez.
//   tipo "reserva": separa o dinheiro (state.pagos[iso][parte] com reserva: true)
//   tipo "pagamento": paga; o que já estava reservado vira pagamento (sem sair
//   dinheiro de novo) e o valor digitado cobre as partes ainda abertas.
// O valor é distribuído nas partes abertas desta semana, na ordem.
// ---------------------------------------------------------
export function registrarCompromisso(state, iso, comp, { tipo, valor, data, banco, ts = Date.now() }) {
  if (tipo === "pagamento" && comp.futura) {
    Object.entries(state.pagos || {}).forEach(([w, sem]) => Object.entries(sem || {}).forEach(([k, p]) => {
      if (baseId(k) === comp.id && p && typeof p === "object" && p.reserva) state.pagos[w] = { ...state.pagos[w], [k]: { ...p, reserva: false, pagoEm: data } };
    }));
  }
  let resta = r2(n(valor));
  const abertas = comp.partes.filter((p) => !p.travado);
  const novos = {};
  abertas.forEach((p, k) => {
    if (resta <= 0.005) return;
    const ultima = k === abertas.length - 1;
    const v = ultima ? resta : Math.min(p.valor, resta);
    resta = r2(resta - v);
    novos[p.id] = { valor: r2(v), juros: 0, data, banco, ts, nome: p.nome, quitado: v >= p.valor - 0.005, ...(tipo === "reserva" ? { reserva: true } : {}), ...(data > toISO(new Date(ts)) ? { agendado: true } : {}) };
  });
  state.pagos[iso] = { ...(state.pagos[iso] || {}), ...novos };
  return Object.keys(novos).length;
}
