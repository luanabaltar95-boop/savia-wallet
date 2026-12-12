// Hoje por ciclo: contas no dia do pagamento (a partir de uma data) e a separação
// no plano / precisa de atenção / próximos ciclos / pendências anteriores.
// Dados fictícios. Pagamento toda sexta; carteira começa em 20/11/2026.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO, toISO, weekDays, pagamentoSeguinte } = await import("../js/core/calendar.js");
const { buildWeek, invalidate } = await import("../js/core/plan.js");
const { classificarCiclo, distribuicao } = await import("../js/core/ciclo.js");

let ok = 0, falhou = 0;
const fila = [];
const t = (nome, fn) => fila.push([nome, fn]);
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const NOV27 = "2026-11-27", DEZ4 = "2026-12-04", DEZ11 = "2026-12-11", DEZ18 = "2026-12-18";
const HOJE = "2026-12-06";
const dias = (iso) => weekDays(fromISO(iso)).map(toISO);
const ciclo = (desde) => setCiclo({ tipo: "semanal", diaSemana: 5, contasDesde: desde });

const reserva = { id: "hosp", nome: "Hospedagem", vence: "2026-12-17", naoAtrasa: true, parcelas: { [NOV27]: 200, [DEZ4]: 300, [DEZ11]: 611.66 } };
const carteira = (renda = 2190, extra = {}) => ({
  renda: { "2026-11-20": { salario: "0" }, [NOV27]: { salario: "0" }, [DEZ4]: { salario: "0" }, [DEZ11]: { salario: String(renda) } },
  pagos: {}, bancos: [{ id: "chase", banco: "Chase", tipo: "checking" }],
  config: { inicio: "2026-11-20", moeda: "USD", cartoes: [], pedidos: [reserva],
    mensais: [
      { id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" },
      { id: "dia18", nome: "Seguro", valor: 80, dia: 18, grupo: "contas" },
      { id: "dia1", nome: "Celular", valor: 40, dia: 1, grupo: "contas" },
    ], ...extra },
});
const cl = (st) => { invalidate(st); return classificarCiclo(getSeed(st), st, fromISO(DEZ11), HOJE); };

t("sem a regra nova: pagamento de 11 paga as contas de 12 a 18 (como antes)", () => {
  ciclo(null);
  eq([dias(DEZ11)[0], dias(DEZ11).at(-1)], ["2026-12-12", "2026-12-18"]);
});

t("regra nova a partir de 11/12: 4 → 5 a 11 (igual), 11 → 12 a 17, 18 → 18 a 24; sem dia repetido nem pulado", () => {
  ciclo(DEZ11);
  eq([dias(DEZ4)[0], dias(DEZ4).at(-1)], ["2026-12-05", "2026-12-11"], "ciclo anterior intacto");
  eq([dias(DEZ11)[0], dias(DEZ11).at(-1)], ["2026-12-12", "2026-12-17"], "primeiro ciclo novo começa no dia seguinte (o dia 11 já estava no anterior)");
  eq([dias(DEZ18)[0], dias(DEZ18).at(-1)], ["2026-12-18", "2026-12-24"], "depois: do pagamento até a véspera do próximo");
  const todos = [];
  for (let p = fromISO("2026-11-27"); toISO(p) <= "2027-01-29"; p = pagamentoSeguinte(p)) todos.push(...weekDays(p).map(toISO));
  eq(new Set(todos).size, todos.length, "nenhum dia em dois ciclos");
  for (let k = 1; k < todos.length; k++) sim((fromISO(todos[k]) - fromISO(todos[k - 1])) / 86400000 === 1, `dia pulado entre ${todos[k - 1]} e ${todos[k]}`);
});

t("conta do dia 18 sai do ciclo de 11 e vai para o de 18; datas originais intactas", () => {
  ciclo(null);
  const st = carteira();
  invalidate(st);
  sim(buildWeek(getSeed(st), st, fromISO(DEZ11)).items.some((i) => i.id === "dia18"), "regra antiga: no ciclo de 11");
  ciclo(DEZ11); invalidate(st);
  sim(!buildWeek(getSeed(st), st, fromISO(DEZ11)).items.some((i) => i.id === "dia18"), "regra nova: fora do ciclo de 11");
  const it = buildWeek(getSeed(st), st, fromISO(DEZ18)).items.find((i) => i.id === "dia18");
  eq(toISO(it.vence), "2026-12-18", "mesma data de vencimento");
});

t("pagamento registrado numa semana antiga continua lá (histórico não muda)", () => {
  ciclo(DEZ11);
  const st = carteira();
  st.config.mensais.push({ id: "agua", nome: "Água", valor: 30, dia: 11, grupo: "contas" });
  st.pagos[DEZ4] = { agua: { valor: 30, data: "2026-12-05" } };
  invalidate(st);
  sim(buildWeek(getSeed(st), st, fromISO(DEZ4)).items.find((i) => i.id === "agua" && i.travado), "conta de 11/12 paga na semana de 4");
  sim(!buildWeek(getSeed(st), st, fromISO(DEZ11)).items.some((i) => i.id === "agua"), "e não reaparece no ciclo de 11");
});

t("Airbnb por inteiro até 17: aparece em 'Precisa de atenção' com no plano + falta = total", () => {
  ciclo(DEZ11);
  const c = cl(carteira(400));
  const a = c.atencao.find((x) => x.id === "hosp");
  sim(a, "compromisso em atenção");
  eq(+(a.noPlano + a.falta).toFixed(2), 1111.66, "no plano + falta garantir = total");
  sim(a.falta > 0, "reserva parcial não vira pagamento integral");
});

t("o indicador não soma o acumulado: atrasadas vão para pendências anteriores", () => {
  ciclo(DEZ11);
  const st = carteira(400);
  // Conta de 28/11 sem dinheiro na época: chega atrasada ao ciclo de 11
  st.config.mensais.push({ id: "aluguelVelho", nome: "Conta antiga", valor: 900, dia: 28, grupo: "contas" });
  const c = cl(st);
  sim(c.anteriores.length > 0, "há pendências anteriores");
  sim(!c.atencao.some((x) => x.item && x.item.atrasado), "nenhuma atrasada em atenção");
  sim(!c.proximos.some((x) => x.item && x.item.atrasado), "nenhuma atrasada em próximos ciclos");
});

t("conta sem dinheiro que vence antes do próximo pagamento → atenção; passar para a próxima não apaga o risco (PE-003)", () => {
  ciclo(DEZ11);
  const st = carteira(0);
  let c = cl(st);
  sim(c.atencao.some((x) => x.id === "net"), "Internet (15/12) sem dinheiro: atenção");
  st.adiados = { [DEZ11]: { net: true } };
  c = cl(st);
  const a = c.atencao.find((x) => x.id === "net");
  sim(a && a.adiadoPorMim, "adiada mas vence antes do próximo dinheiro: continua em atenção, marcada");
  sim(!c.proximos.some((x) => x.id === "net"), "não aparece duas vezes");
});

t("mais dinheiro cobre a atenção; menos dinheiro reorganiza", () => {
  ciclo(DEZ11);
  const pouco = cl(carteira(300)).totalAtencao;
  const muito = cl(carteira(2190)).totalAtencao;
  const sobra = cl(carteira(5000)).totalAtencao;
  sim(pouco > muito, `com menos renda falta mais (${pouco} > ${muito})`);
  eq(sobra, 0, "com renda suficiente nada fica sem cobertura");
});

t("ordem manual não esconde risco: a conta continua em atenção, com aviso", () => {
  ciclo(DEZ11);
  const st = carteira(700);
  invalidate(st);
  const ids = buildWeek(getSeed(st), st, fromISO(DEZ11)).items.map((i) => i.id).filter((id) => !id.startsWith("hosp"));
  st.ordem = { [DEZ11]: [...ids, "hosp"] };
  const c = cl(st);
  const a = c.atencao.find((x) => x.id === "hosp");
  sim(a, "continua em atenção");
  eq(a.ordemManual, true, "avisa que a minha ordem deixou para depois");
});

t("distribuição do dinheiro previsto: já pago + planejado + livre; nunca negativo", () => {
  eq(distribuicao(2190, 35, 2155), { previsto: 2190, jaPago: 35, planejado: 2155, livre: 0, passa: 0 });
  eq(distribuicao(1000, 100, 600).livre, 300);
  eq(distribuicao(500, 400, 300).passa, 200, "comprometido maior que o previsto");
});

for (const [nome, fn] of fila) {
  try { await fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); }
}
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
