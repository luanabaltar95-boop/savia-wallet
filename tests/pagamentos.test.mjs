// Pagamentos da semana (Evolução 002): cartão nunca some, comprometido primeiro
// (pago, agendado, débito automático), minha ordem da semana e passar para a próxima.
// Dados fictícios. Pagamento toda sexta; carteira começa em 20/11/2026.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, invalidate, semanaDaData, rendaEfetiva, ehAgendado } = await import("../js/core/plan.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const NOV27 = "2026-11-27", DEZ4 = "2026-12-04", DEZ11 = "2026-12-11";
const carteira = (extra = {}) => ({
  renda: { "2026-11-20": { salario: "500" }, [NOV27]: { salario: "500" }, [DEZ4]: { salario: "500" }, [DEZ11]: { salario: "500" } },
  pagos: {}, bancos: [{ id: "chase", banco: "Chase", tipo: "checking" }],
  config: {
    inicio: "2026-11-20", moeda: "USD",
    cartoes: [{ id: "apple", nome: "Apple Card", dia: 30, minimo: 60, saldo: 2000, apr: 20, limite: 2000, confirmado: true }],
    ...extra,
  },
});
const semana = (st, iso) => { invalidate(st); const seed = getSeed(st); const w = buildWeek(seed, st, fromISO(iso)); return { w, ...allocate(w, rendaEfetiva(seed, st, iso).valor) }; };
const item = (w, re) => w.items.find((i) => re.test(i.id));

t("mínimo de cartão coberto mas não marcado como pago passa adiante como atrasado", () => {
  const st = carteira();
  const { w: w1, cover } = semana(st, NOV27);
  sim(cover["min-apple"] >= 60, "o plano cobria o mínimo de 30/11");
  const { w } = semana(st, DEZ4);
  const a = item(w, /^min-apple@/);
  sim(a, "o mínimo do Apple continua na semana seguinte");
  eq([a.valor, a.atrasado], [60, true]);
});

t("mínimo marcado como pago não passa adiante", () => {
  const st = carteira();
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  sim(!item(semana(st, DEZ4).w, /^min-apple/), "pago: some");
});

t("conta comum coberta continua como antes (não vira atrasada)", () => {
  const st = carteira({ mensais: [{ id: "net", nome: "Internet", valor: 50, dia: 1, freq: "mensal", grupo: "contas" }] });
  sim(!item(semana(st, DEZ4).w, /^net@/), "regra de sempre para o que não é cartão");
});

t("cartão vem antes das outras contas atrasadas", () => {
  const st = carteira({ pontuais: [{ id: "seguro", nome: "Seguro", valor: 500, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.renda[DEZ4] = { salario: "100" };
  const { w, cover } = semana(st, DEZ4);
  const a = item(w, /^min-apple@/);
  eq([cover[a.id], cover.seguro], [60, 40]);
});

t("pagamento agendado (maior que o mínimo) fica no topo e conta o que saiu", () => {
  const st = carteira({ pontuais: [{ id: "seguro", nome: "Seguro", valor: 500, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  const { w: w0 } = semana(st, DEZ4);
  const id = item(w0, /^min-apple@/).id;
  st.pagos[DEZ4] = { [id]: { valor: 120, data: DEZ4, quitado: true, banco: "chase" } };
  const { w, cover } = semana(st, DEZ4);
  eq([w.ordem[0].id, cover[id], cover.seguro], [id, 120, 380], "120 comprometidos, o resto vai para o seguro");
  sim(!item(semana(st, DEZ11).w, /^min-apple/), "não passa adiante");
});

t("débito automático sai inteiro na data, mesmo sem dinheiro bastante, e mostra a falta", () => {
  const st = carteira({ parcelas: [{ id: "affirm", nome: "Affirm", valor: 332.26, dia: 8, grupo: "minimos", debito: "chase", desde: "2026-11-01" }],
    semanais: [{ id: "comida", nome: "Alimentação", valor: 100, grupo: "vida" }] });
  st.renda[DEZ4] = { salario: "300" };
  const { w, cover, falta } = semana(st, DEZ4);
  eq([w.ordem[0].id, cover.affirm, cover.comida, falta], ["affirm", 332.26, 0, 32.26]);
});

t("minha ordem da semana manda (comprometido continua no topo)", () => {
  const st = carteira({ mensais: [{ id: "net", nome: "Internet", valor: 50, dia: 7, freq: "mensal", grupo: "contas" }],
    semanais: [{ id: "comida", nome: "Alimentação", valor: 100, grupo: "vida" }],
    pontuais: [{ id: "conv", nome: "Convênio", valor: 300, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.renda[DEZ4] = { salario: "400" };
  let r = semana(st, DEZ4);
  eq([r.cover.comida, r.cover.conv, r.cover.net], [100, 300, 0], "ordem sugerida");
  st.ordem = { [DEZ4]: ["net", "comida", "conv"] };
  r = semana(st, DEZ4);
  eq([r.cover.net, r.cover.comida, r.cover.conv], [50, 100, 250], "minha ordem");
});

t("passar para a próxima: não recebe agora e vai inteiro para a semana seguinte", () => {
  const st = carteira({ pontuais: [{ id: "conv", nome: "Convênio", valor: 300, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.adiados = { [DEZ4]: { conv: true } };
  const { cover } = semana(st, DEZ4);
  eq(cover.conv, 0);
  eq(item(semana(st, DEZ11).w, /^conv@/).valor, 300);
});

t("pagamento parcial marcado: compromete só o que saiu e o resto passa adiante", () => {
  const st = carteira({ pontuais: [{ id: "conv", nome: "Convênio", valor: 300, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.pagos[DEZ4] = { conv: { valor: 100, data: DEZ4, quitado: false } };
  const { cover } = semana(st, DEZ4);
  eq(cover.conv, 100);
  eq(item(semana(st, DEZ11).w, /^conv@/).valor, 200);
});

t("conta marcada 'não pode atrasar' vem antes das outras atrasadas e não some sem pagamento marcado", () => {
  const st = carteira({ pontuais: [
    { id: "seguro", nome: "Seguro", valor: 500, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" },
    { id: "aluguel", nome: "Aluguel", valor: 450, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar", naoAtrasa: true } ] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  const { cover } = semana(st, DEZ4);
  eq([cover.aluguel, cover.seguro], [450, 50], "aluguel antes do seguro");
  sim(item(semana(st, DEZ11).w, /^aluguel@/), "coberto mas não marcado: continua na lista");
});

t("incluir atrasada com o orçamento todo comprometido: mantém tudo e mostra a falta exata", () => {
  const st = carteira({ parcelas: [{ id: "debito", nome: "Débito", valor: 1440, dia: 8, grupo: "minimos", debito: "chase", desde: "2026-11-01" }],
    pontuais: [{ id: "net", nome: "Internet", valor: 52.57, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.renda[DEZ4] = { salario: "1440" };
  let r = semana(st, DEZ4);
  eq([r.cover.debito, r.cover.net || 0, r.falta], [1440, 0, 0], "antes: a atrasada não cabe");
  st.incluidos = { [DEZ4]: { net: true } };
  r = semana(st, DEZ4);
  eq([r.cover.debito, r.cover.net, r.falta], [1440, 52.57, 52.57], "incluída: fica no plano e a falta aparece");
  sim(r.w.items.find((i) => i.id === "net").atrasado, "continua atrasada");
  sim(item(semana(st, DEZ11).w, /^net@/), "incluir não é pagar: sem pagamento, segue para a próxima");
  delete st.incluidos[DEZ4];
  r = semana(st, DEZ4);
  eq([r.cover.net || 0, r.falta], [0, 0], "desfazer: volta como antes");
});

t("incluir não tira dinheiro de outra conta (nada passa sozinho para a próxima)", () => {
  const st = carteira({ semanais: [{ id: "comida", nome: "Alimentação", valor: 100, grupo: "vida" }],
    mensais: [{ id: "luz", nome: "Luz", valor: 80, dia: 7, freq: "mensal", grupo: "contas" }],
    pontuais: [{ id: "agua", nome: "Água", valor: 60, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.renda[DEZ4] = { salario: "180" };
  st.ordem = { [DEZ4]: ["comida", "luz", "agua"] };
  st.incluidos = { [DEZ4]: { agua: true } };
  const r = semana(st, DEZ4);
  eq([r.cover.comida, r.cover.luz, r.cover.agua, r.falta], [100, 80, 60, 60]);
});

t("parcial no plano: mostra o que cabe e o resto vai para a próxima", () => {
  const st = carteira({ mensais: [{ id: "luz", nome: "Luz", valor: 80, dia: 7, freq: "mensal", grupo: "contas" }] });
  st.pagos[NOV27] = { "min-apple": { valor: 60, data: "2026-11-30", quitado: true } };
  st.renda[DEZ4] = { salario: "50" };
  const r = semana(st, DEZ4);
  eq(r.cover.luz, 50);
  eq(item(semana(st, DEZ11).w, /^luz@/).valor, 30, "só o resto passa adiante");
});

t("agendado: continua agendado até confirmar, e conta uma vez só", () => {
  sim(ehAgendado({ valor: 1, data: "2026-12-04", agendado: true }, "2026-12-10"), "data passou, sem confirmação: agendado");
  sim(!ehAgendado({ valor: 1, data: "2026-12-04", agendado: false }, "2026-12-01"), "confirmado");
  sim(ehAgendado({ valor: 1, data: "2026-12-04" }, "2026-12-01") && !ehAgendado({ valor: 1, data: "2026-12-04" }, "2026-12-05"), "registro antigo: pela data");
  const st = carteira({ semanais: [{ id: "comida", nome: "Alimentação", valor: 100, grupo: "vida" }] });
  const { w: w0 } = semana(st, DEZ4);
  const id = item(w0, /^min-apple@/).id;
  st.pagos[DEZ4] = { [id]: { valor: 120, data: DEZ4, quitado: true, agendado: true } };
  const r = semana(st, DEZ4);
  eq([r.cover[id], r.cover.comida, r.ataque], [120, 100, 280], "500 − 120 agendado − 100 = 280 (uma vez só)");
});

t("semana de uma data: o último pagamento até ela", () => {
  eq(semanaDaData(fromISO(DEZ4)).toISOString().slice(0, 10), DEZ4);
  eq(semanaDaData(fromISO("2026-12-02")).toISOString().slice(0, 10), NOV27);
});

t("futura que não pode atrasar (reserva) vem antes das atrasadas; sem a marca, depois", () => {
  const extra = (nao) => ({ pontuais: [{ id: "seguro", nome: "Seguro", valor: 500, semana: DEZ4, atrasado: true, grupo: "contas", acao: "pagar" }],
    pedidos: [{ id: "reserva", nome: "Reserva", vence: "2026-12-09", parcelas: { [DEZ4]: 300 }, ...(nao ? { naoAtrasa: true } : {}) }] });
  const st = carteira(extra(true)); st.renda[DEZ4] = { salario: "400" };
  const r = semana(st, DEZ4);
  eq(r.cover.reserva, 300, "marcada: a reserva é paga inteira");
  const st2 = carteira(extra(false)); st2.renda[DEZ4] = { salario: "400" };
  sim((semana(st2, DEZ4).cover.reserva || 0) < 300, "sem a marca: as atrasadas vêm antes");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
