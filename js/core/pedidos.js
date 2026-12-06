// =========================================================
// PEDIDOS DE ORÇAMENTO — "quero $X para tal data".
// Monta opções de como guardar e mede o impacto no plano:
// quanto atrasa a quitação dos cartões e se fecha até a data.
// =========================================================
import { toISO, fromISO, addDays, nextPayday, pagamentoSeguinte } from "./calendar.js";
import { serieAtaque, projetar, buildWeek, allocate, rendaEfetiva } from "./plan.js";
import { simularCartoes } from "./debts.js";

const r2 = (n) => Math.round(n * 100) / 100;

// Sextas de pagamento entre a próxima e a data do pedido
export function sextasAte(dataISO) {
  const out = [];
  for (let d = nextPayday(); toISO(d) <= dataISO && out.length < 52; d = pagamentoSeguinte(d)) out.push(toISO(d));
  return out.length ? out : [toISO(nextPayday())];
}

function dividir(valor, sextas) {
  const base = r2(valor / sextas.length);
  const p = Object.fromEntries(sextas.map((s) => [s, base]));
  p[sextas[sextas.length - 1]] = r2(valor - base * (sextas.length - 1));
  return p;
}

export function opcoes(valor, dataISO) {
  const sextas = sextasAte(dataISO);
  const ops = [{ id: "igual", label: `Dividir igual em ${sextas.length} sexta${sextas.length > 1 ? "s" : ""}`, parcelas: dividir(valor, sextas) }];
  if (sextas.length >= 3) {
    const fim = sextas.slice(-2);
    ops.push({ id: "final", label: "Guardar nas 2 últimas sextas", parcelas: dividir(valor, fim) });
  }
  if (sextas.length >= 4) {
    const inicio = sextas.slice(0, Math.ceil(sextas.length / 2));
    ops.push({ id: "metade", label: `Guardar só nas ${inicio.length} primeiras`, parcelas: dividir(valor, inicio) });
  }
  return ops;
}

// Fim da quitação dos cartões e alertas com um estado qualquer
function cenario(seed, state) {
  const from = nextPayday();
  const sim = simularCartoes(seed, serieAtaque(seed, state, from));
  const proj = projetar(seed, state, from, 20);
  return { fim: sim.fim, alertas: proj.alertas };
}

export function impacto(seed, state, pedido) {
  const antes = cenario(seed, state);
  const depois = cenario(seed, { ...state, pedidos: [...(state.pedidos || []), pedido] });
  const dias = antes.fim && depois.fim ? Math.round((depois.fim - antes.fim) / 86400000) : null;
  const naoFecha = depois.alertas.some((a) => a.nome === pedido.nome);
  return { fimAntes: antes.fim, fimDepois: depois.fim, dias, naoFecha };
}

export function novoPedido({ nome, valor, data }, op) {
  return { id: "p-" + Date.now().toString(36), nome: nome.trim(), valor: Number(valor), data, parcelas: op.parcelas, criado: toISO(new Date()) };
}

export const parcelasTexto = (p, fmt) =>
  Object.entries(p.parcelas).map(([s, v]) => `${fmt.date(fromISO(s))}: ${fmt.money(v)}`).join(" · ");

// ---------------------------------------------------------
// "Cabe no meu plano?" — junta o que já existe (opções, impacto e o plano
// de cada semana) numa resposta só. Não muda nenhuma regra do plano: o
// pedido entra com a mesma prioridade de sempre e nada é gravado aqui.
//   cabe       uma opção fecha até a data e as contas e prioridades seguem cobertas
//   esperar    não fecha até a data; dataSugerida = primeira data que fecha (se houver)
//   proteger   há contas ou prioridades sem cobertura nessas semanas (fechando ou não)
//   faltaDado  sem entradas cadastradas não há como responder
// ---------------------------------------------------------
const GRUPOS_OBRIGACAO = ["contas", "minimos", "investimento"];

// Contas e prioridades que ficam sem cobertura até a data, com o pedido no plano
export function descobertasAte(seed, state, dataISO) {
  const out = [];
  for (const iso of sextasAte(dataISO)) {
    const w = buildWeek(seed, state, fromISO(iso));
    const { cover } = allocate(w, rendaEfetiva(seed, state, w.iso).valor);
    w.items.filter((i) => (GRUPOS_OBRIGACAO.includes(i.grupo) || (i.grupo === "pedidos" && (i.protegido || i.naoAtrasa))) && i.valor - (cover[i.id] || 0) > 0.005)
      .forEach((i) => { if (!out.some((x) => x.nome === i.nome)) out.push({ nome: i.nome, semana: iso, falta: r2(i.valor - (cover[i.id] || 0)), prioridade: !!(i.naoAtrasa || i.protegido) }); });
  }
  return out;
}

// O pedido fica todo guardado até a data? Soma o que o plano cobre dele (e das
// sobras que ele carrega) semana a semana, até a data. É a resposta de "fecha".
export function fechaAte(seed, state, pedido) {
  const st = { ...state, pedidos: [...(state.pedidos || []), pedido] };
  let coberto = 0;
  for (const iso of sextasAte(pedido.data)) {
    const w = buildWeek(seed, st, fromISO(iso));
    const { cover } = allocate(w, rendaEfetiva(seed, st, w.iso).valor);
    w.items.filter((i) => i.id === pedido.id || String(i.id).startsWith(`${pedido.id}@`)).forEach((i) => { coberto += cover[i.id] || 0; });
  }
  return coberto >= pedido.valor - 0.01;
}

export function avaliarCompra(seed, state, { nome, valor, data }) {
  const temEntradas = ((state.config || {}).entradas || []).length || Object.keys(state.renda || {}).length;
  if (!temEntradas) return { estado: "faltaDado", falta: "entradas" };
  const ops = opcoes(valor, data).map((o) => {
    const p = novoPedido({ nome, valor, data }, o);
    const im = impacto(seed, state, p);
    return { ...o, im: { ...im, naoFecha: im.naoFecha || !fechaAte(seed, state, p) } };
  });
  const boa = ops.find((o) => !o.im.naoFecha);
  const pedido = novoPedido({ nome, valor, data }, boa || ops[0]);
  // Contas ou prioridades sem cobertura até a data (com o pedido no plano): aí não "cabe"
  const sem = descobertasAte(seed, state, data);
  const desc = descobertasAte(seed, { ...state, pedidos: [...(state.pedidos || []), pedido] }, data).filter((x) => x.nome !== nome)
    .map((x) => ({ ...x, jaAntes: sem.some((y) => y.nome === x.nome) }));
  if (boa && !desc.length) return { estado: "cabe", ops, melhor: boa };
  if (boa) return { estado: "proteger", ops, melhor: boa, afetadas: desc, dataSugerida: null };
  // Primeira data (de 2 em 2 semanas, até ~6 meses) em que dividir igual fecha
  let dataSugerida = null;
  for (let k = 1; k <= 13 && !dataSugerida; k++) {
    const d = toISO(addDays(fromISO(data), 14 * k));
    const o = opcoes(valor, d)[0];
    if (fechaAte(seed, state, novoPedido({ nome, valor, data: d }, o))) dataSugerida = d;
  }
  return { estado: desc.length ? "proteger" : "esperar", ops, afetadas: desc, dataSugerida };
}

// "Sem pressa": a primeira data (até ~6 meses) em que cabe
export function primeiraDataQueCabe(seed, state, { nome, valor }) {
  for (let k = 1; k <= 13; k++) {
    const d = toISO(addDays(nextPayday(), 14 * k - 7));
    const o = opcoes(valor, d)[0];
    if (fechaAte(seed, state, novoPedido({ nome, valor, data: d }, o))) return d;
  }
  return null;
}
