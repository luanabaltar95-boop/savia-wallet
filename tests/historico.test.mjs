// B6.2 — Consistência carteira × histórico do servidor, com um servidor FALSO controlado
// (falha de rede, sessão expirada, app fechado no meio, outro aparelho, repetição, concorrência,
// desfazer depois de falha parcial). Sem rede; dados fictícios.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const H = await import("../js/integracao/historico.js");
const { mesclar } = await import("../js/core/mesclar.js");

let ok = 0, falhou = 0;
const t = async (nome, fn) => { try { await fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const clone = (x) => JSON.parse(JSON.stringify(x));

// Servidor falso com as regras do banco real: uma conciliação válida por transação (23505 se repetir)
function servidor() {
  const s = { regs: [], fora: false, sessao: true, chamadas: 0, regras: { r1: { ativa: true } } };
  const disponivel = () => { s.chamadas++; if (s.fora) throw new Error("rede"); if (!s.sessao) return { ok: false, codigo: "42501" }; return null; };
  s.registrarConciliacao = async (linha, tipo, alvo, ops) => {
    const e = disponivel(); if (e) return e;
    const ja = s.regs.find((r) => r.linha === linha && !r.desfeita);
    if (ja) return { ok: true, id: ja.id, jaExistia: true, tipoExistente: ja.tipo };
    const r = { id: "srv-" + (s.regs.length + 1), linha, tipo, alvo, ops, origem: "manual", desfeita: false };
    s.regs.push(r); return { ok: true, id: r.id };
  };
  s.desfazerConciliacaoServidor = async (id) => {
    const e = disponivel(); if (e) return e;
    const r = s.regs.find((x) => x.id === id);
    if (!r || r.desfeita) return { ok: false, codigo: "P0002" };
    r.desfeita = true; return { ok: true };
  };
  s.conciliarPorRegra = async (linha, regra, periodo, ops) => {
    const e = disponivel(); if (e) return e;
    if (!s.regras[regra] || !s.regras[regra].ativa) return { ok: false, codigo: "22023" };
    const ja = s.regs.find((r) => r.linha === linha && !r.desfeita);
    if (ja) return ja.origem === "regra" && ja.regra === regra ? { ok: true, id: ja.id, jaExistia: true } : { ok: false, codigo: "23505" };
    const r = { id: "srv-" + (s.regs.length + 1), linha, tipo: "entrada", origem: "regra", regra, periodo, ops, desfeita: false };
    s.regs.push(r); return { ok: true, id: r.id };
  };
  s.ativas = () => s.regs.filter((r) => !r.desfeita);
  return s;
}
const conc = (id, linha, tipo = "gasto", extra = {}) => ({ id, transacao: `plaid:cx:${linha}`, linha, tipo, alvo: { tipo: "banco", id: "chase" }, por: "pessoa", em: 1, desfeitaEm: null,
  ops: [{ tipo: "registrar_gasto", idempotencia: `plaid:cx:${linha}>gasto` }], servidor: null, ...extra });

await t("rede caiu ao salvar: fica pendente NA carteira e não aparece como concluída", async () => {
  const sv = servidor(); sv.fora = true;
  const st = { conciliacoes: [conc("c1", "L1")] };
  const r = await H.registrar(st, "c1", sv);
  eq([r.ok, r.estado, H.estadoHistorico(st.conciliacoes[0]), H.pendencias(st).total], [false, "pendente", "pendente", 1]);
  eq(st.conciliacoes[0].tentativas, 1, "tentativa anotada");
});

await t("app fechado no meio: a marca de pendente viaja com a carteira e a próxima abertura recupera", async () => {
  const sv = servidor(); sv.fora = true;
  const st = { conciliacoes: [conc("c1", "L1")] };
  await H.registrar(st, "c1", sv);
  const reaberta = JSON.parse(JSON.stringify(st)); // o que ficou salvo
  sv.fora = false;
  const r = await H.reconciliarHistorico(reaberta, sv);
  eq([r.feitos, r.total, sv.ativas().length, reaberta.conciliacoes[0].servidor], [1, 0, 1, "srv-1"]);
});

await t("sessão expirada: nada é perdido; entrar de novo recupera", async () => {
  const sv = servidor(); sv.sessao = false;
  const st = { conciliacoes: [conc("c1", "L1")] };
  eq((await H.reconciliarHistorico(st, sv)).pendente, 1);
  sv.sessao = true;
  eq((await H.reconciliarHistorico(st, sv)).total, 0);
});

await t("repetir a mesma operação (duplo toque / nova tentativa depois de resposta perdida): um registro só", async () => {
  const sv = servidor();
  const st = { conciliacoes: [conc("c1", "L1")] };
  await H.registrar(st, "c1", sv);
  // resposta perdida: a carteira não guardou o id e tenta de novo
  st.conciliacoes[0].servidor = null;
  const r = await H.registrar(st, "c1", sv);
  eq([r.ok, sv.regs.length, st.conciliacoes[0].servidor, st.conciliacoes[0].adotado], [true, 1, "srv-1", true]);
  eq((await H.registrar(st, "c1", sv)).estado, "ok", "terceira vez: nada a fazer");
  eq(sv.regs.length, 1);
});

await t("outro aparelho, mesma decisão: adota (um registro, sem divergência)", async () => {
  const sv = servidor();
  const a = { conciliacoes: [conc("cA", "L1")] }, b = { conciliacoes: [conc("cB", "L1")] };
  await H.registrar(a, "cA", sv); await H.registrar(b, "cB", sv);
  eq([sv.regs.length, b.conciliacoes[0].servidor, H.estadoHistorico(b.conciliacoes[0])], [1, "srv-1", "ok"]);
});

await t("conciliação concorrente com decisões DIFERENTES: a segunda fica divergente (para revisar), nunca 'concluída'", async () => {
  const sv = servidor();
  const a = { conciliacoes: [conc("cA", "L1", "gasto")] }, b = { conciliacoes: [conc("cB", "L1", "reembolso_compra")] };
  await Promise.all([H.registrar(a, "cA", sv), H.registrar(b, "cB", sv)]);
  eq(sv.regs.length, 1, "servidor guarda uma só");
  const estados = [H.estadoHistorico(a.conciliacoes[0]), H.estadoHistorico(b.conciliacoes[0])].sort();
  eq(estados, ["divergente", "ok"]);
  eq(H.pendencias(b).divergente, 1);
});

await t("desfazer com a rede fora: desfeita na carteira, 'desfazer pendente' persistente até conseguir", async () => {
  const sv = servidor();
  const st = { conciliacoes: [conc("c1", "L1")] };
  await H.registrar(st, "c1", sv);
  st.conciliacoes[0].desfeitaEm = 2; sv.fora = true;
  eq((await H.desfazerNoServidor(st, "c1", sv)).estado, "desfazer_pendente");
  eq(H.pendencias(st).desfazer_pendente, 1);
  sv.fora = false;
  eq((await H.reconciliarHistorico(st, sv)).total, 0);
  eq([sv.ativas().length, st.conciliacoes[0].desfeitaNoServidor], [0, true]);
});

await t("desfazer depois de falha parcial (nunca chegou ao servidor): não registra mais nada", async () => {
  const sv = servidor(); sv.fora = true;
  const st = { conciliacoes: [conc("c1", "L1")] };
  await H.registrar(st, "c1", sv);
  st.conciliacoes[0].desfeitaEm = 2; sv.fora = false;
  await H.reconciliarHistorico(st, sv);
  eq([sv.regs.length, H.estadoHistorico(st.conciliacoes[0])], [0, "ok"]);
});

await t("desfazer que o servidor já tinha desfeito (P0002) conta como feito", async () => {
  const sv = servidor();
  const st = { conciliacoes: [conc("c1", "L1")] };
  await H.registrar(st, "c1", sv);
  sv.regs[0].desfeita = true; st.conciliacoes[0].desfeitaEm = 2;
  eq((await H.desfazerNoServidor(st, "c1", sv)).ok, true);
});

await t("regra: sem o aval do servidor não há automático; com aval, registra uma vez; app fechado depois do aval: adota", async () => {
  const sv = servidor();
  const dec = { tx: { linha: "L9" }, regra: { id: "r1", versao: 1 }, alvo: { tipo: "entrada", id: "sal", periodo: "2026-12-11" }, operacoes: [{ idempotencia: "k" }] };
  sv.regras.r1.ativa = false;
  eq((await H.autorizarPorRegra(dec, sv)).ok, false, "regra desligada no servidor");
  sv.regras.r1.ativa = true; sv.fora = true;
  eq((await H.autorizarPorRegra(dec, sv)).ok, false, "sem rede: não automatiza");
  sv.fora = false;
  const a = await H.autorizarPorRegra(dec, sv);
  eq([a.ok, sv.regs[0].origem], [true, "regra"]);
  const b = await H.autorizarPorRegra(dec, sv); // reabriu antes de gravar a carteira
  eq([b.ok, b.id, sv.regs.length], [true, a.id, 1]);
});

await t("conferências só locais (demonstração, herança do banco) não viram pendência", async () => {
  const st = { conciliacoes: [conc("c1", null), conc("c2", "L2", "pagamento_confirmado", { por: "heranca" })] };
  eq(H.pendencias(st).total, 0);
});

await t("dois aparelhos ao juntar a carteira: a marca de histórico (servidor) não se perde", async () => {
  const base = { conciliacoes: [conc("c1", "L1")] };
  const a = clone(base), b = clone(base);
  a.conciliacoes[0].servidor = "srv-1";
  b.gastos = [{ id: "g", valor: 1 }];
  const { dados } = mesclar(base, a, b);
  eq(dados.conciliacoes[0].servidor, "srv-1");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
