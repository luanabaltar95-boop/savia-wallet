// =========================================================
// CARTEIRAS EM GRUPO (ex.: "Viagem Orlando") — estilo Splitwise
//   state.grupos = [{ id, nome, participantes: [pessoaId…], criado }]
//     (eu sempre participo; o id "eu" sou eu)
//   state.despesasGrupo = [{ id, grupo, nome, total, data, pagou: "eu"|pessoaId,
//     entre: ["eu", pessoaId…], partes?: { id: valor } (só em "valores") }]
//   state.acertosGrupo = [{ id, grupo, de, para, valor, data }]  (de pagou para)
//   Quem pagou recebe crédito; cada um em `entre` fica com a sua parte.
//   Despesa com `entre` = só quem pagou não cria dívida (gasto que não divide).
//   Centavos inteiros: as partes sempre somam o total.
//   DIV-002.1: ícone do grupo (`icone`), categoria/banco/observação na despesa
//   (só informação: não mexem em saldo de banco nem orçamento) e edição que
//   preserva o id (saldos são recalculados porque derivam das despesas).
// =========================================================
export const EU = "eu";
const cent = (v) => Math.round(Number(v) * 100);
const lista = (state, k) => (Array.isArray(state[k]) ? state[k] : []);
export const grupos = (state) => lista(state, "grupos");
export const grupoPorId = (state, id) => grupos(state).find((g) => g.id === id) || null;
export const membros = (g) => [EU, ...(g?.participantes || [])];

export function criarGrupo(state, { nome, participantes = [], icone = "" }, { id, hoje }) {
  const n = String(nome || "").trim();
  if (!n) return { erro: "Dê um nome para a carteira" };
  if (grupos(state).some((g) => g.nome.trim().toLowerCase() === n.toLowerCase())) return { erro: "Já tenho uma carteira com esse nome" };
  if (grupos(state).some((g) => g.id === id)) return { erro: "Não consegui criar, tente de novo" };
  const g = { id, nome: n, participantes: [...new Set(participantes.filter((p) => p && p !== EU))], criado: hoje, ...(icone ? { icone } : {}) };
  state.grupos = [...grupos(state), g];
  return { grupo: g };
}

// Nome e ícone do grupo
export function editarGrupo(state, id, { nome, icone }) {
  const r = renomearGrupo(state, id, nome);
  if (r.erro) return r;
  state.grupos = grupos(state).map((g) => (g.id === id ? { ...g, ...(icone !== undefined ? { icone } : {}) } : g));
  return { ok: true };
}

// Apagar só grupo sem nenhum registro: nada some do histórico financeiro em silêncio
export const podeApagarGrupo = (state, id) => !despesasDo(state, id).length && !acertosDo(state, id).length;

export function renomearGrupo(state, id, nome) {
  const n = String(nome || "").trim();
  if (!n) return { erro: "Dê um nome para a carteira" };
  if (grupos(state).some((g) => g.id !== id && g.nome.trim().toLowerCase() === n.toLowerCase())) return { erro: "Já tenho uma carteira com esse nome" };
  state.grupos = grupos(state).map((g) => (g.id === id ? { ...g, nome: n } : g));
  return { ok: true };
}

// Entra mais gente a qualquer momento; despesas antigas não mudam
export function adicionarParticipante(state, id, pessoaId) {
  const g = grupoPorId(state, id);
  if (!g || !pessoaId || pessoaId === EU) return { erro: "Escolha a pessoa" };
  if (g.participantes.includes(pessoaId)) return { erro: "Essa pessoa já está na carteira" };
  state.grupos = grupos(state).map((x) => (x.id === id ? { ...x, participantes: [...x.participantes, pessoaId] } : x));
  return { ok: true };
}

// Só sai quem não tem despesa nem acerto na carteira (para não sumir dinheiro)
export function removerParticipante(state, id, pessoaId) {
  const usado = despesasDo(state, id).some((d) => d.pagou === pessoaId || d.entre.includes(pessoaId))
    || acertosDo(state, id).some((a) => a.de === pessoaId || a.para === pessoaId);
  if (usado) return { erro: "Essa pessoa tem despesas aqui — apague-as antes" };
  state.grupos = grupos(state).map((x) => (x.id === id ? { ...x, participantes: x.participantes.filter((p) => p !== pessoaId) } : x));
  return { ok: true };
}

export const despesasDo = (state, id) => lista(state, "despesasGrupo").filter((d) => d.grupo === id);
export const acertosDo = (state, id) => lista(state, "acertosGrupo").filter((a) => a.grupo === id);

// Partes de cada um (em centavos). divisao: "igual" | "valores" (partes digitadas)
export function partesDa({ total, entre, divisao = "igual", partes = {} }) {
  const t = cent(total);
  if (!(t > 0)) return { erro: "Escreva o valor total" };
  const quem = [...new Set(entre || [])];
  if (!quem.length) return { erro: "Escolha com quem dividir" };
  const out = {};
  if (divisao === "valores") {
    let soma = 0;
    for (const p of quem) { const c = cent(partes[p] || 0); if (!(c >= 0)) return { erro: "Valor inválido" }; out[p] = c; soma += c; }
    if (soma !== t) return { erro: `As partes somam ${(soma / 100).toFixed(2)} — o total é ${(t / 100).toFixed(2)}` };
  } else {
    const base = Math.floor(t / quem.length); let resto = t - base * quem.length;
    // O centavo que sobra fica com os outros (do fim da lista para o começo; eu sou o primeiro),
    // como na carteira com uma pessoa: 40,21 entre eu e A → eu 20,10, A 20,11. A soma fecha sempre.
    for (const p of [...quem].reverse()) { out[p] = base + (resto > 0 ? 1 : 0); if (resto > 0) resto--; }
  }
  return { partes: out, total: t };
}

// Valida e monta uma despesa (usada para criar e para editar)
function montarDespesa(state, { grupo, nome, total, data, pagou, entre, divisao, partes, cat, conta, nota }) {
  const g = grupoPorId(state, grupo);
  if (!g) return { erro: "Carteira não encontrada" };
  const n = String(nome || "").trim();
  if (!n) return { erro: "Escreva o que foi" };
  const m = membros(g);
  if (!m.includes(pagou)) return { erro: "Escolha quem pagou" };
  const quem = (entre || []).filter((p) => m.includes(p));
  // ordem estável: na ordem da carteira
  const ordenado = m.filter((p) => quem.includes(p));
  const r = partesDa({ total, entre: ordenado, divisao, partes });
  if (r.erro) return r;
  const extra = {};
  if (cat) extra.cat = String(cat);
  if (conta) extra.conta = String(conta);
  if (String(nota || "").trim()) extra.nota = String(nota).trim().slice(0, 500);
  return { d: { grupo, nome: n, total: r.total / 100, data, pagou, entre: ordenado, ...(divisao === "valores" ? { partes: Object.fromEntries(Object.entries(r.partes).map(([k, c]) => [k, c / 100])) } : {}), ...extra } };
}

export function novaDespesaGrupo(state, dados, { id }) {
  const r = montarDespesa(state, dados);
  if (r.erro) return r;
  const d = { id, ...r.d };
  state.despesasGrupo = [...lista(state, "despesasGrupo"), d];
  return { despesa: d };
}

// Edita sem apagar: mesmo id, mesma posição; acertos já feitos continuam valendo
export function editarDespesaGrupo(state, id, dados, { agora = Date.now() } = {}) {
  const atual = lista(state, "despesasGrupo").find((d) => d.id === id);
  if (!atual) return { erro: "Despesa não encontrada" };
  const r = montarDespesa(state, { ...dados, grupo: atual.grupo });
  if (r.erro) return r;
  const d = { id, ...r.d, editadoEm: agora };
  state.despesasGrupo = lista(state, "despesasGrupo").map((x) => (x.id === id ? d : x));
  return { despesa: d };
}

// Partes de uma despesa salva (em reais) e o efeito dela no meu saldo
export function detalheDespesa(d) {
  const { partes } = partesDa({ total: d.total, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {} });
  const p = Object.fromEntries(Object.entries(partes || {}).map(([k, c]) => [k, c / 100]));
  const minha = p[EU] || 0;
  const efeito = Math.round(((d.pagou === EU ? Number(d.total) : 0) - minha) * 100) / 100;
  const envolve = d.pagou === EU || d.entre.includes(EU);
  const soMinha = d.pagou === EU && d.entre.length === 1 && d.entre[0] === EU;
  return { partes: p, minha, efeito, envolve, soMinha, naoDivide: d.entre.length === 1 && d.entre[0] === d.pagou };
}

// Quanto cada um está "na frente" (+ recebe) ou "atrás" (− deve), em centavos
export function saldosDoGrupo(state, id) {
  const g = grupoPorId(state, id); if (!g) return {};
  const s = Object.fromEntries(membros(g).map((p) => [p, 0]));
  for (const d of despesasDo(state, id)) {
    const { partes } = partesDa({ total: d.total, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {} });
    if (!partes) continue;
    s[d.pagou] = (s[d.pagou] || 0) + cent(d.total);
    for (const [p, c] of Object.entries(partes)) s[p] = (s[p] || 0) - c;
  }
  for (const a of acertosDo(state, id)) { s[a.de] = (s[a.de] || 0) + cent(a.valor); s[a.para] = (s[a.para] || 0) - cent(a.valor); }
  return s;
}

// Quem paga quem para zerar (o menor número de transferências, guloso)
export function quemPagaQuem(saldos) {
  const dev = Object.entries(saldos).filter(([, v]) => v < 0).map(([p, v]) => [p, -v]).sort((a, b) => b[1] - a[1]);
  const cred = Object.entries(saldos).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const out = []; let i = 0, j = 0;
  while (i < dev.length && j < cred.length) {
    const v = Math.min(dev[i][1], cred[j][1]);
    if (v > 0) out.push({ de: dev[i][0], para: cred[j][0], valor: v / 100 });
    dev[i][1] -= v; cred[j][1] -= v;
    if (!dev[i][1]) i++; if (!cred[j][1]) j++;
  }
  return out;
}

// Por participante: quanto pagou, quanto consumiu (partes) e saldo, em reais
export function porParticipante(state, id) {
  const g = grupoPorId(state, id); if (!g) return [];
  const pagou = {}, parte = {};
  for (const d of despesasDo(state, id)) {
    const { partes } = partesDa({ total: d.total, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {} });
    if (!partes) continue;
    pagou[d.pagou] = (pagou[d.pagou] || 0) + cent(d.total);
    for (const [p, c] of Object.entries(partes)) parte[p] = (parte[p] || 0) + c;
  }
  const s = saldosDoGrupo(state, id);
  return membros(g).map((p) => ({ id: p, pagou: (pagou[p] || 0) / 100, parte: (parte[p] || 0) / 100, saldo: (s[p] || 0) / 100 }));
}

// Gasto meu na carteira (a minha parte de tudo), quanto paguei e total da carteira
export function resumoDoGrupo(state, id) {
  let total = 0, minha = 0, paguei = 0;
  for (const d of despesasDo(state, id)) {
    total += cent(d.total);
    if (d.pagou === EU) paguei += cent(d.total);
    const { partes } = partesDa({ total: d.total, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {} });
    minha += (partes && partes[EU]) || 0;
  }
  const saldos = saldosDoGrupo(state, id);
  return { total: total / 100, minha: minha / 100, paguei: paguei / 100, meuSaldo: (saldos[EU] || 0) / 100, saldos, transferencias: quemPagaQuem(saldos) };
}
