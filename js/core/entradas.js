// =========================================================
// ENTRADAS — de onde vem o meu dinheiro, cadastrado uma vez.
//   state.config.entradas: [{
//     id, nome, tipo: "fixo" | "variavel",
//     valor        fixo: o valor · variável: estimativa (se não somar da calculadora)
//     dia          dia da semana em que cai (0–6); vazio = no dia do pagamento
//     conta        conta que recebe
//     divisao      [{ conta, valor }] parte que cai em outras contas (fixo)
//     calc         id da calculadora de Extra que soma o previsto (variável)
//   }]
//   state.renda[iso].entradas: { [id]: { valor, confirmado, ts } }  exceções e confirmações da semana
// Fixo entra sozinho no dia. Variável fica "previsto" até eu confirmar.
// Semanas antigas (só com renda[iso].salario digitado) continuam como eram.
// =========================================================
import { toISO, fromISO, addDays, pagamentoAnterior, getCiclo } from "./calendar.js";
import { liquidoFonte } from "./extra.js";
import { contasCorrentes, contaPrincipal } from "./contasCorrentes.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

export const lista = (state) => ((state.config || {}).entradas || []);
export const temEntradas = (state) => lista(state).length > 0;

// Semana usa as entradas cadastradas? (semana antiga com salário digitado fica como era)
export function usaEntradas(state, iso) {
  if (!temEntradas(state)) return false;
  const r = state.renda[iso] || {};
  return !!r.entradas || !(Number(r.salario) > 0);
}

// Dia em que a entrada cai dentro do período do pagamento (anterior, pagamento]
export function dataNaSemana(entrada, payday) {
  const p = typeof payday === "string" ? fromISO(payday) : payday;
  if (entrada.dia === "" || entrada.dia == null || getCiclo().tipo !== "semanal") return p;
  const w = Number(entrada.dia);
  const ini = pagamentoAnterior(p);
  for (let d = addDays(ini, 1); d <= p; d = addDays(d, 1)) if (d.getDay() === w) return d;
  return p;
}

// Momento em que o dinheiro conta como "caiu" (fixo: 6h do dia)
const tsDoDia = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6).getTime();

// FC-001 (F6): a partir do ciclo state.fc001.desde (gravado uma vez: o próximo ciclo depois da
// publicação), entrada fixa NÃO vira recebida sozinha no dia — só confirmada (por mim ou pela
// conciliação). Ciclos antes disso continuam com a regra antiga (o fixo caía às 6h do dia).
export const regraNova = (state, iso) => !!(state.fc001 && state.fc001.desde && iso >= state.fc001.desde);

// Como cada entrada fica na semana
//   situacao  previsto (antes do dia) · aguardando (o dia chegou, nada confirmado) ·
//             parcial (fixo: recebi menos que o previsto, sem marcar como valor final) · recebido
export function entradasDaSemana(seed, state, iso, agora = Date.now()) {
  const r = state.renda[iso] || {};
  const reg = r.entradas || {};
  const pri = contaPrincipal(state);
  const nova = regraNova(state, iso);
  return lista(state).map((e) => {
    const data = dataNaSemana(e, iso);
    const ts = tsDoDia(data);
    const x = reg[e.id] || {};
    const fonte = e.calc && (seed.fontes || []).find((f) => f.id === e.calc);
    // Variável com calculadora: o que já registrei; sem nada ainda, o valor de sempre
    const daCalc = fonte ? r2(liquidoFonte(state, fonte, iso)) : 0;
    const previsto = e.tipo === "fixo" ? n(e.valor) : daCalc > 0 ? daCalc : n(e.valor);
    const valor = x.valor != null && x.valor !== "" ? n(x.valor) : previsto;
    const confirmado = e.tipo === "fixo" && !nova ? (x.confirmado !== false && agora >= ts) : !!x.confirmado;
    const situacao = confirmado
      ? (e.tipo === "fixo" && nova && valor < previsto - 0.005 && !x.final ? "parcial" : "recebido")
      : agora >= ts ? "aguardando" : "previsto";
    const quando = confirmado && x.ts ? x.ts : ts;
    // Para onde vai: divisão (fixo) e o resto na conta da entrada. Cada parte pode ter a sua hora
    // (x.tsPartes: confirmação depois de conferir o saldo de uma das contas); null = incerta.
    const conta = e.conta || pri;
    const partes = [];
    let fora = 0;
    const tsParte = (c) => (x.tsPartes && Object.prototype.hasOwnProperty.call(x.tsPartes, c) ? x.tsPartes[c] : undefined);
    const parte = (c, v) => { const t = tsParte(c); return { conta: c, valor: v, ...(t === null ? { incerto: true } : t != null ? { ts: t } : {}) }; };
    (e.tipo === "fixo" ? e.divisao || [] : []).forEach((d) => { if (d.conta && n(d.valor) > 0 && d.conta !== conta) { partes.push(parte(d.conta, n(d.valor))); fora += n(d.valor); } });
    partes.unshift(parte(conta, r2(valor - fora)));
    return { ...e, iso, data: toISO(data), ts: quando, previsto, valor, confirmado, situacao, regraNova: nova, mudou: x.valor != null && x.valor !== "", partes,
      pendente: (e.tipo === "variavel" || nova) && !confirmado && agora >= ts, conferir: !!x.conferir };
  });
}

export const totalEntradas = (l) => r2(l.reduce((a, e) => a + e.valor, 0));
// Variáveis ligadas a calculadoras já incluem o Extra Money delas
export const calcsUsadas = (state) => lista(state).filter((e) => e.tipo === "variavel" && e.calc).map((e) => e.calc);

// ---- Entradas avulsas da semana (acontecem uma vez; lanço na Hoje) ----
//   state.renda[iso].avulsas: [{ id, nome, valor, conta, data, ts }]
export const avulsas = (state, iso) => ((state.renda[iso] || {}).avulsas || []);
export const totalAvulsas = (state, iso) => r2(avulsas(state, iso).reduce((a, x) => a + n(x.valor), 0));
export function addAvulsa(state, iso, { nome, valor, conta, data }) {
  const r = state.renda[iso] || {};
  const ts = data ? fromISO(data).getTime() + 12 * 3600 * 1000 : Date.now();
  state.renda[iso] = { ...r, avulsas: [...(r.avulsas || []), { id: "av-" + Date.now().toString(36), nome: nome || "Outra entrada", valor: n(valor), conta, data, ts }] };
}
export function editAvulsa(state, iso, id, { nome, valor, conta, data }) {
  const r = state.renda[iso] || {};
  const ts = data ? fromISO(data).getTime() + 12 * 3600 * 1000 : Date.now();
  state.renda[iso] = { ...r, avulsas: (r.avulsas || []).map((x) => (x.id === id ? { ...x, nome: nome || x.nome, valor: n(valor), conta, data, ts } : x)) };
}
export function rmAvulsa(state, iso, id) {
  const r = state.renda[iso] || {};
  state.renda[iso] = { ...r, avulsas: (r.avulsas || []).filter((x) => x.id !== id) };
}

// ---- Ações da semana ----
function setReg(state, iso, id, campos) {
  const r = state.renda[iso] || {};
  state.renda[iso] = { ...r, entradas: { ...(r.entradas || {}), [id]: { ...((r.entradas || {})[id] || {}), ...campos } } };
}
// Confirmar que recebi (FC-001, F3). ts = quando o dinheiro entrou:
//   confirmar(state, iso, id, valor, ts)        número = hora conhecida (data do depósito, conciliação): grava
//   confirmar(state, iso, id, valor, opcoes?)   confirmação da pessoa:
//     · sem "Atualizar saldo" da(s) conta(s) de destino neste ciclo até agora → grava (agora ou opcoes.quando)
//     · com conferência no meio e sem resposta → { perguntar: true, conferencias } e NADA muda
//     · opcoes.refletido "sim" (já aparece no saldo informado) → entrou antes da conferência: não soma de novo
//                         "nao" (entrou depois do saldo informado) → soma agora
//                         "incerto" → recebida, mas não soma no saldo até eu responder (fica para conferir)
//       Entrada dividida: opcoes.refletido pode ser por conta: { contaA: "sim", contaB: "nao" }.
// O valor previsto continua guardado (previsto ↔ recebido ligados pela mesma entrada).
export function confirmar(state, iso, id, valor, ts) {
  if (typeof ts === "number") { setReg(state, iso, id, { valor, confirmado: true, ts }); return true; }
  const o = ts || {};
  const agora = o.agora ?? Date.now();
  const e = lista(state).find((x) => x.id === id);
  const pri = contaPrincipal(state);
  const contas = e ? [e.conta || pri, ...(e.tipo === "fixo" ? (e.divisao || []).map((d) => d.conta).filter(Boolean) : [])] : [pri];
  const inicio = fromISO(toISO(pagamentoAnterior(fromISO(iso)))).getTime();
  const ultimaDe = (c) => (state.conferencias || []).filter((x) => x && x.banco === c && Number(x.ts) > inicio && Number(x.ts) <= agora).sort((a, b) => a.ts - b.ts).pop();
  const confs = Object.fromEntries([...new Set(contas)].map((c) => [c, ultimaDe(c)]).filter(([, cf]) => cf));
  const quando = o.quando ?? agora;
  if (!Object.keys(confs).length) { setReg(state, iso, id, { valor, confirmado: true, ts: quando, registradoEm: agora }); return true; }
  if (!o.refletido) return { perguntar: true, conferencias: Object.entries(confs).map(([conta, cf]) => ({ conta, id: cf.id, ts: cf.ts, valor: cf.real })) };
  const resp = (c) => (typeof o.refletido === "object" ? o.refletido[c] : o.refletido);
  const tsPartes = {}, refletido = {};
  let incerto = false;
  Object.entries(confs).forEach(([c, cf]) => {
    const r = resp(c) || "incerto";
    refletido[cf.id] = r;
    if (r === "sim") tsPartes[c] = cf.ts - 1;
    else if (r === "nao") tsPartes[c] = quando;
    else { tsPartes[c] = null; incerto = true; }
  });
  const conhecidos = Object.values(tsPartes).filter((t) => t != null);
  setReg(state, iso, id, { valor, confirmado: true, ts: conhecidos.length ? Math.min(...conhecidos) : quando, registradoEm: agora, tsPartes, refletido, ...(incerto ? { conferir: true } : {}) });
  return { aplicado: true, conferir: incerto };
}
export const desconfirmar = (state, iso, id) => setReg(state, iso, id, { confirmado: false, ts: null, tsPartes: null, refletido: null, conferir: null });
export const mudarValor = (state, iso, id, valor) => setReg(state, iso, id, { valor });
export const voltarPadrao = (state, iso, id) => {
  const r = state.renda[iso] || {};
  const e = { ...(r.entradas || {}) };
  delete e[id];
  state.renda[iso] = { ...r, entradas: e };
};
