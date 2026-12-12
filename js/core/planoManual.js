// =========================================================
// PLANO FLEXÍVEL — a pessoa decide onde cada conta entra; a Savia recalcula.
// Reaproveita o que o plano já entende (nada de estado paralelo):
//   state.ordem[iso]       minha ordem do ciclo (ids)
//   state.adiados[iso]     passei para depois (no ciclo não recebe dinheiro; segue adiante)
//   state.incluidos[iso]   trouxe uma pendência anterior para este ciclo
//   state.antecipados[iso] { "<id>^<cicloDeOrigem>": { id, de, em } } conta de um ciclo futuro
//                          trazida para este; o vencimento original não muda
// Mover para "ciclos posteriores" = adiar em cada ciclo até o destino (o id da conta
// carregada é "<id>@<ciclo em que nasceu>", o mesmo que o plano usa).
// Precisa de atenção é classificação de risco (core/ciclo.js): mover não apaga o risco.
// Toda mudança devolve um retrato para DESFAZER, e "restaurar sugestões" limpa as
// minhas decisões do ciclo. O próximo recálculo nunca desfaz uma decisão minha.
// =========================================================
import { buildWeek, baseItems, invalidate } from "./plan.js";
import { toISO, fromISO, pagamentoSeguinte } from "./calendar.js";

const CHAVES = ["ordem", "adiados", "incluidos", "antecipados"];
const GRUPOS_FUTUROS = ["contas", "minimos", "pedidos"];
const clonar = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// ---------- Desfazer ----------
export const retrato = (state) => Object.fromEntries(CHAVES.map((k) => [k, clonar(state[k])]));
export function restaurarRetrato(state, r) {
  CHAVES.forEach((k) => { if (r[k] === undefined) delete state[k]; else state[k] = clonar(r[k]); });
  invalidate(state);
}

const marcar = (state, chave, iso, id, on) => {
  const m = { ...((state[chave] || {})[iso] || {}) };
  if (on) m[id] = true; else delete m[id];
  state[chave] = { ...(state[chave] || {}), [iso]: m };
};
// Sem nenhuma decisão salva para o ciclo: some a chave (deixa o estado limpo)
const limparVazios = (state) => CHAVES.forEach((k) => {
  if (!state[k]) return;
  Object.keys(state[k]).forEach((iso) => {
    const v = state[k][iso];
    if (!v || (Array.isArray(v) ? !v.length : !Object.keys(v).length)) delete state[k][iso];
  });
});

// Ciclos seguintes (dia de pagamento → iso)
export function ciclosSeguintes(payday, n = 4) {
  const out = [];
  let p = payday;
  for (let k = 0; k < n; k++) { p = pagamentoSeguinte(p); out.push({ payday: p, iso: toISO(p) }); }
  return out;
}

// ---------- Minha ordem ----------
// Põe `ids` antes de `antesDe` (null = no fim) na ordem do ciclo
export function reordenar(seed, state, iso, ids, antesDe) {
  const week = buildWeek(seed, state, fromISO(iso));
  const lista = week.ordem.filter((i) => !i.travado).map((i) => i.id).filter((x) => !ids.includes(x));
  const k = antesDe ? lista.indexOf(antesDe) : -1;
  lista.splice(k >= 0 ? k : lista.length, 0, ...ids);
  state.ordem = { ...(state.ordem || {}), [iso]: lista };
  invalidate(state);
}
export const primeiro = (seed, state, iso, ids) => {
  const week = buildWeek(seed, state, fromISO(iso));
  const prim = week.ordem.find((i) => !i.travado && !ids.includes(i.id));
  reordenar(seed, state, iso, ids, prim ? prim.id : null);
};

// ---------- Mover entre ciclos ----------
// Adia `id` do ciclo `iso` até o ciclo `isoDestino` (exclusive): em cada ciclo do caminho a conta
// fica fora do plano; no destino ela entra normalmente (com o vencimento original).
export function moverPara(seed, state, iso, id, isoDestino) {
  if (!isoDestino || isoDestino <= iso) return false;
  let p = fromISO(iso), atual = id;
  for (let k = 0; k < 60 && toISO(p) < isoDestino; k++) {
    const sem = toISO(p);
    const item = buildWeek(seed, state, p).items.find((i) => i.id === atual);
    if (!item) break;
    marcar(state, "incluidos", sem, atual, false);
    marcar(state, "adiados", sem, atual, true);
    invalidate(state);
    // Nome que a conta terá no ciclo seguinte (o plano carrega como "<id>@<ciclo>")
    atual = item.veioDe ? item.id : `${item.id}@${sem}`;
    p = pagamentoSeguinte(p);
  }
  limparVazios(state);
  invalidate(state);
  return true;
}
export const paraProximo = (seed, state, iso, id) => moverPara(seed, state, iso, id, toISO(pagamentoSeguinte(fromISO(iso))));

// Até que ciclo a conta foi passada (segue a cadeia de adiamentos)
export function destinoDe(seed, state, iso, id) {
  let p = fromISO(iso), atual = id;
  for (let k = 0; k < 60; k++) {
    const sem = toISO(p);
    if (!((state.adiados || {})[sem] || {})[atual]) return k === 0 ? null : sem;
    const item = buildWeek(seed, state, p).items.find((i) => i.id === atual);
    if (!item) return null;
    atual = item.veioDe ? item.id : `${item.id}@${sem}`;
    p = pagamentoSeguinte(p);
  }
  return null;
}

// Trazer de volta para este ciclo: tira o adiamento (e a inclusão fica como estava)
export function voltar(seed, state, iso, id) {
  marcar(state, "adiados", iso, id, false);
  limparVazios(state);
  invalidate(state);
}

// Pendência anterior (atrasada) entra neste ciclo / volta para as pendências
export function incluir(state, iso, id, on = true) {
  marcar(state, "incluidos", iso, id, on);
  if (on) marcar(state, "adiados", iso, id, false);
  limparVazios(state);
  invalidate(state);
}

// ---------- Contas de ciclos futuros ----------
export function futuras(seed, state, payday, n = 4) {
  const ja = new Set(Object.values(state.antecipados || {}).flatMap((m) => Object.values(m || {}).map((a) => `${a.id}^${a.de}`)));
  return ciclosSeguintes(payday, n).flatMap(({ payday: p, iso }) => baseItems(seed, state, p)
    .filter((i) => i.acao === "pagar" && GRUPOS_FUTUROS.includes(i.grupo) && !i.debito && !ja.has(`${i.id}^${iso}`))
    .map((i) => ({ ...i, deIso: iso, dePayday: p, chave: `${i.id}^${iso}` })));
}

// Traz a conta `id` do ciclo futuro `deIso` para o ciclo `iso`
export function antecipar(state, iso, id, deIso, agora = Date.now()) {
  if (!deIso || deIso <= iso) return null;
  const chave = `${id}^${deIso}`;
  state.antecipados = { ...(state.antecipados || {}), [iso]: { ...((state.antecipados || {})[iso] || {}), [chave]: { id, de: deIso, em: agora } } };
  invalidate(state);
  return chave;
}
export function devolverAntecipada(state, iso, chave) {
  const m = { ...((state.antecipados || {})[iso] || {}) };
  delete m[chave];
  state.antecipados = { ...(state.antecipados || {}), [iso]: m };
  if (state.ordem && state.ordem[iso]) state.ordem[iso] = state.ordem[iso].filter((x) => x !== chave);
  limparVazios(state);
  invalidate(state);
}

// ---------- Substituir ----------
// A conta `sai` (no plano deste ciclo) vai para o próximo; `entra` ocupa o lugar dela.
// entra: { tipo: "ciclo" (já está neste ciclo, fora do plano) | "anterior" (pendência) | "futura", id, deIso? }
export function substituir(seed, state, iso, sai, entra) {
  const week = buildWeek(seed, state, fromISO(iso));
  const ordemAntes = week.ordem.filter((i) => !i.travado).map((i) => i.id);
  const k = ordemAntes.indexOf(sai);
  const depois = k >= 0 ? ordemAntes.slice(k + 1).find((x) => x !== entra.id) || null : null;
  let novo = entra.id;
  if (entra.tipo === "futura") novo = antecipar(state, iso, entra.id, entra.deIso);
  else if (entra.tipo === "anterior") incluir(state, iso, entra.id, true);
  else voltar(seed, state, iso, entra.id);
  if (!novo) return false;
  paraProximo(seed, state, iso, sai);
  reordenar(seed, state, iso, [novo], depois && depois !== sai ? depois : null);
  return novo;
}

// ---------- Restaurar sugestões da Savia ----------
// Limpa as minhas decisões deste ciclo (ordem, adiamentos, inclusões e antecipações).
// Os adiamentos em cadeia feitos a partir dele ficam sem efeito sozinhos (a conta volta a ser coberta aqui).
export function restaurarSugestoes(state, iso) {
  CHAVES.forEach((k) => { if (state[k]) delete state[k][iso]; });
  invalidate(state);
}
export const temDecisoes = (state, iso) => CHAVES.some((k) => {
  const v = (state[k] || {})[iso];
  return v && (Array.isArray(v) ? v.length : Object.keys(v).length);
});
