// F5 (FC-001) — orçamento × gastos: dinheiro que ainda existe × dinheiro que já tem destino.
// Dados fictícios, relógio fixo. Uso: node tests/f5_orcamento.test.mjs
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, rendaEfetiva, invalidate } = await import("../js/core/plan.js");
const { dinheiroDaSemana } = await import("../js/core/caixa.js");
const { distribuicao } = await import("../js/core/ciclo.js");
const { numerosDoCiclo } = await import("../js/pages/hojeResumo.js");
const S = await import("../js/core/saldo.js");
const EN = await import("../js/core/entradas.js");
const EP = await import("../js/core/estadoPagamento.js");
const O = await import("../js/financeiro/orcamento.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const perto = (a, b, m = "") => { if (!(a != null && Math.abs(a - b) < 0.005)) throw new Error(`${m} esperado ${b}, veio ${a}`); };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const ISO = "2026-12-11", AG = Date.parse("2026-12-12T15:00:00Z");
const carteira = () => {
  const st = {
    renda: { "2026-12-04": { salario: "0" }, [ISO]: {} }, pagos: {}, gastos: [], conferencias: [],
    fc001: { desde: "2026-12-04" },
    bancos: [{ id: "bc", banco: "Banco C", tipo: "checking", saldo: 0, saldoEm: Date.parse("2026-12-10T12:00:00Z") }],
    config: { inicio: "2026-12-04", moeda: "USD", pedidos: [],
      entradas: [{ id: "sal", nome: "Salário (fictício)", tipo: "fixo", valor: 1500, conta: "bc" }],
      semanais: [{ id: "alim", nome: "Alimentação", valor: 100, grupo: "vida", categoriaGasto: "alimentacao" }],
      mensais: [{ id: "contas", nome: "Contas do ciclo", valor: 1000, dia: 14, grupo: "contas" }],
      cartoes: [{ id: "visa", nome: "Cartão V", saldo: 0, limite: 1000, apr: 0, dia: 20, minimo: 25 }],
    },
  };
  EN.confirmar(st, ISO, "sal", 1500, Date.parse("2026-12-11T13:00:00Z"));
  return st;
};
const gasto = (st, id, valor, cat = "alimentacao", conta = "bc", extra = {}) => { st.gastos.push({ id, data: "2026-12-12", valor, desc: id, cat, conta, ts: AG - 60e3, ...extra }); invalidate(st); };
// Os números como a Hoje calcula
const ciclo = (st) => {
  invalidate(st);
  const seed = getSeed(st), week = buildWeek(seed, st, fromISO(ISO));
  const efetiva = rendaEfetiva(seed, st, ISO).valor;
  const din = dinheiroDaSemana(seed, st, ISO, efetiva, 0, AG);
  const { cover } = allocate(week, efetiva);
  const pagos = st.pagos[ISO] || {};
  const aPagar = week.items.filter((i) => !pagos[i.id]).reduce((a, i) => a + (cover[i.id] || 0), 0);
  const dist0 = distribuicao(din.previsto, din.saiu + din.agendado + din.reservado, aPagar);
  const orc = O.orcamentoDoCiclo(seed, st, ISO, { planejadoDe: (o) => (week.items.find((i) => i.id === o.id) || {}).valor });
  const livre = O.livreAposPlanejamento(dist0, orc).livre;
  const alim = orc.categorias.find((c) => c.id === "alim");
  return { recebido: din.recebido, resta: numerosDoCiclo(din).resta, livre, alim, orc, banco: S.saldoAtual(st, st.bancos[0], AG) };
};

t("exemplo obrigatório: recebi 1.500 · contas 1.000 · alimentação 100 → livre 400", () => {
  const c = ciclo(carteira());
  perto(c.recebido, 1500); perto(c.livre, 400, "livre"); perto(c.alim.restante, 100, "orçamento"); perto(c.resta, 1500, "restante do recebimento");
});
t("gasto 30 em alimentação: banco −30 · orçamento 70 · livre 400 · restante do recebimento −30", () => {
  const st = carteira(); const antes = ciclo(st).banco; gasto(st, "mercado", 30);
  const c = ciclo(st);
  perto(c.banco, antes - 30, "saldo do banco"); perto(c.alim.restante, 70, "orçamento"); perto(c.livre, 400, "livre"); perto(c.resta, 1470, "restante bruto");
});
t("gastos 130 em alimentação: orçamento usado inteiro · excedente 30 · livre 370", () => {
  const st = carteira(); gasto(st, "m1", 100); gasto(st, "m2", 30);
  const c = ciclo(st);
  perto(c.alim.restante, 0); perto(c.alim.excedente, 30); perto(c.livre, 370); perto(c.resta, 1370);
});
t("gasto fora do plano no débito (Zelle 45, sem orçamento) reduz o livre e o restante", () => {
  const st = carteira(); gasto(st, "zelle", 45, "pessoas");
  const c = ciclo(st);
  perto(c.livre, 355); perto(c.resta, 1455); perto(c.alim.restante, 100);
});
t("gasto no cartão em alimentação: usa o orçamento, mas o dinheiro continua no banco (restante igual)", () => {
  const st = carteira(); gasto(st, "mercado-cartao", 30, "alimentacao", "visa");
  const c = ciclo(st);
  perto(c.alim.restante, 70); perto(c.livre, 400); perto(c.resta, 1500);
});
t("cartão além do orçamento (130): excedente no cartão, sem descontar do livre de novo (a fatura entra no plano)", () => {
  const st = carteira(); gasto(st, "c1", 130, "alimentacao", "visa");
  const c = ciclo(st);
  perto(c.alim.excedenteCartao, 30); perto(c.alim.excedenteCaixa, 0); perto(c.livre, 400); perto(c.orc.excedenteCartao, 30);
});
t("compra no cartão + pagamento da fatura nunca viram duas despesas", () => {
  const st = carteira(); gasto(st, "c1", 80, "pessoal", "visa");
  st.pagos[ISO] = { "min-visa": EP.registroDePagamento({ valor: 80, banco: "bc", nome: "Fatura Cartão V", data: "2026-12-12" }, AG) };
  const c = ciclo(st);
  perto(c.orc.foraDoPlano.cartao, 80, "a compra fica no cartão"); perto(c.orc.saidaCaixa, 0, "o gasto no cartão não tira dinheiro do ciclo");
  perto(c.resta, 1420, "só o pagamento da fatura (80) sai do restante");
});
t("gasto dividido: no orçamento só a minha parte; a parte da outra pessoa sai do caixa e fica a receber", () => {
  const st = carteira(); gasto(st, "jantar", 60, "alimentacao", "bc", { minhaParte: 30 });
  const c = ciclo(st);
  perto(c.alim.restante, 70); perto(c.orc.aReceberDeOutros, 30); perto(c.resta, 1440); perto(c.livre, 370, "a parte dela ainda não voltou");
});
t("reembolso desconta o gasto da categoria", () => {
  const st = carteira(); gasto(st, "compra", 50); gasto(st, "reembolso", -20);
  perto(ciclo(st).alim.restante, 70);
});
t("apagar ou alterar um gasto recalcula na hora (cancelamento)", () => {
  const st = carteira(); gasto(st, "m1", 130);
  perto(ciclo(st).livre, 370);
  st.gastos = st.gastos.map((g) => (g.id === "m1" ? { ...g, valor: 90 } : g));
  perto(ciclo(st).livre, 400, "alterado para 90");
  st.gastos = [];
  const c = ciclo(st); perto(c.livre, 400); perto(c.alim.restante, 100); perto(c.resta, 1500);
});
t("orçamento marcado como usado (pago 100) + gastos 120: vale o maior, nunca a soma", () => {
  const st = carteira();
  st.pagos[ISO] = { alim: EP.registroDePagamento({ valor: 100, banco: "bc", nome: "Alimentação", data: "2026-12-12" }, AG) };
  gasto(st, "m1", 120);
  const c = ciclo(st);
  perto(c.alim.consumido, 120); perto(c.alim.excedente, 20); perto(c.livre, 380); perto(c.resta, 1380, "1.500 − 100 (já pago) − 20 (o que passou)");
});
t("compatibilidade: ciclo antes de fc001.desde não muda com gastos", () => {
  const st = carteira(); st.fc001 = { desde: "2027-01-01" }; gasto(st, "m1", 130);
  invalidate(st);
  const seed = getSeed(st);
  const din = dinheiroDaSemana(seed, st, ISO, rendaEfetiva(seed, st, ISO).valor, 0, AG);
  eq([din.gastos, numerosDoCiclo(din).resta], [0, din.recebido]);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
