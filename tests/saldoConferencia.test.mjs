// Atualizar saldo do banco não é despesa (correção de dez/2026, docs/DIAGNOSTICO_TAXAS_AJUSTES.md).
// Dados fictícios. Pagamento toda sexta; semana de 5 a 11/12/2026 (pagamento 11/12).
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const { dinheiroDaSemana, caixaDaSemana } = await import("../js/core/caixa.js");
const { conferir, saldoAtual } = await import("../js/core/saldo.js");
const { addAvulsa, editAvulsa } = await import("../js/core/entradas.js");

let ok = 0, falhou = 0;
const fila = [];
const t = (nome, fn) => fila.push([nome, fn]);
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const DEZ11 = "2026-12-11";
const AGORA = new Date(2026, 11, 6, 10).getTime(); // domingo, 6/12
const ts = (d) => new Date(d + "T12:00:00").getTime();
const carteira = () => ({
  renda: {}, pagos: {}, gastos: [], movs: [], recebimentos: [], transferencias: [],
  bancos: [{ id: "citi", banco: "Banco A", tipo: "checking", saldo: 1000, saldoEm: new Date(2026, 11, 1).getTime() }],
  config: { inicio: "2026-11-20", moeda: "USD", cartoes: [],
    entradas: [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "citi" }],
    pontuais: [{ id: "luz", nome: "Luz", valor: 400, semana: DEZ11, acao: "pagar", grupo: "contas" }] },
});
const din = (st) => { invalidate(st); const seed = getSeed(st); return dinheiroDaSemana(seed, st, DEZ11, rendaEfetiva(seed, st, DEZ11).valor, 0, AGORA); };
const plano = (st) => { invalidate(st); const seed = getSeed(st); const w = buildWeek(seed, st, fromISO(DEZ11)); return allocate(w, rendaEfetiva(seed, st, DEZ11).valor); };

t("atualizar saldo guarda o saldo real e a data, sem criar ajuste nem despesa", () => {
  const st = carteira();
  const b = st.bancos[0];
  const antes = JSON.stringify({ pagos: st.pagos, gastos: st.gastos, movs: st.movs });
  conferir(st, b, 700);
  eq(st.bancos[0].saldo, 700, "saldo real");
  sim(st.bancos[0].saldoEm > 0, "data da atualização");
  eq(st.ajustesSaldo, undefined, "nenhum ajuste novo");
  eq(JSON.stringify({ pagos: st.pagos, gastos: st.gastos, movs: st.movs }), antes, "nenhum gasto, pagamento ou movimento criado");
  eq(st.conferencias.length, 1, "histórico da conferência");
  eq([st.conferencias[0].real, st.conferencias[0].banco], [700, "citi"]);
  eq(saldoAtual(st, st.bancos[0]), 700, "saldo do banco = o informado");
});

t("diferenças antigas (ajustesSaldo) ficam guardadas, mas não descontam o orçamento", () => {
  const st = carteira();
  st.ajustesSaldo = [{ id: "aj-1", iso: DEZ11, banco: "citi", valor: 1180.41, data: "2026-12-05" }];
  const d = din(st);
  eq(d.ajuste, 0, "ajuste fora do orçamento");
  eq(d.disponivel, Math.round((d.recebido - d.saiu - d.agendado - d.reservado) * 100) / 100, "disponível sem o ajuste");
  eq(st.ajustesSaldo.length, 1, "registro antigo preservado");
  const pb = caixaDaSemana(st, DEZ11, rendaEfetiva(getSeed(st), st, DEZ11).valor);
  eq(pb.total.ajuste, 0, "por conta também ignora");
});

t("mudar a data de uma entrada move recebido ↔ previsto sem deixar negativo fantasma", () => {
  const st = carteira();
  addAvulsa(st, DEZ11, { nome: "Extra", valor: 300, conta: "citi", data: "2026-12-04" });
  conferir(st, st.bancos[0], 1000); // atualizo o saldo depois de lançar a entrada
  const a = din(st);
  const id = st.renda[DEZ11].avulsas[0].id;
  editAvulsa(st, DEZ11, id, { nome: "Extra", valor: 300, conta: "citi", data: "2026-12-11" });
  const b = din(st);
  eq(Math.round((a.recebido - b.recebido) * 100) / 100, 300, "a entrada sai do recebido");
  eq(Math.round((b.aReceber - a.aReceber) * 100) / 100, 300, "e vai para o previsto");
  eq(b.previsto, a.previsto, "o plano continua com o mesmo dinheiro");
  sim(b.disponivel >= 0, `sem negativo vindo da conferência (veio ${b.disponivel})`);
});

t("mudar o valor de uma entrada recalcula o plano na hora", () => {
  const st = carteira();
  addAvulsa(st, DEZ11, { nome: "Extra", valor: 100, conta: "citi", data: "2026-12-11" });
  const p1 = din(st).previsto;
  const id = st.renda[DEZ11].avulsas[0].id;
  editAvulsa(st, DEZ11, id, { nome: "Extra", valor: 250, conta: "citi", data: "2026-12-11" });
  eq(Math.round((din(st).previsto - p1) * 100) / 100, 150, "previsto acompanha o valor");
  const r = plano(st);
  eq(r.cover.luz, 400, "a conta continua coberta pelo previsto");
});

t("taxa bancária verdadeira (registrada como gasto) sai do saldo uma vez só", async () => {
  const st = carteira();
  conferir(st, st.bancos[0], 1000);
  const base = saldoAtual(st, st.bancos[0]);
  await new Promise((r) => setTimeout(r, 5));
  st.gastos.push({ id: "tx", data: "2026-12-06", valor: 15, desc: "Taxa do banco", cat: "outros", conta: "citi", ts: Date.now() });
  await new Promise((r) => setTimeout(r, 5));
  eq(Math.round((base - saldoAtual(st, st.bancos[0])) * 100) / 100, 15, "o saldo cai 15");
  await new Promise((r) => setTimeout(r, 5));
  conferir(st, st.bancos[0], saldoAtual(st, st.bancos[0])); // atualizo com o valor que o banco mostra
  eq((st.ajustesSaldo || []).length, 0, "nenhum ajuste");
  eq(saldoAtual(st, st.bancos[0]), Math.round((base - 15) * 100) / 100, "taxa não conta duas vezes");
});

t("semanas antigas (salário digitado) continuam iguais", () => {
  const st = carteira();
  st.config.entradas = [];
  st.renda[DEZ11] = { salario: "800" };
  const d = din(st);
  eq(d.previsto, 800, "previsto = salário digitado");
  eq(d.ajuste, 0);
});

for (const [nome, fn] of fila) {
  try { await fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); }
}
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
