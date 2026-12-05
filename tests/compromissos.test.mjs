// Compromissos com prazo integral e o dinheiro da semana em camadas.
// Dados fictícios (uma reserva de hospedagem paga em 3 partes até 17/12).
// Pagamento toda sexta; carteira começa em 20/11/2026.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const { compromissosDaSemana, proporPlano, registrarCompromisso } = await import("../js/core/compromissos.js");
const { dinheiroDaSemana, aReceberDaSemana } = await import("../js/core/caixa.js");

let ok = 0, falhou = 0;
const fila = [];
const t = (nome, fn) => fila.push([nome, fn]);
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const NOV27 = "2026-11-27", DEZ4 = "2026-12-04", DEZ11 = "2026-12-11";
const reserva = { id: "hosp", nome: "Hospedagem", vence: "2026-12-17", naoAtrasa: true, parcelas: { [NOV27]: 200, [DEZ4]: 300, [DEZ11]: 611.66 } };
const carteira = (renda = 500, extra = {}) => ({
  renda: { "2026-11-20": { salario: "500" }, [NOV27]: { salario: "100" }, [DEZ4]: { salario: "100" }, [DEZ11]: { salario: String(renda) } },
  pagos: {}, bancos: [{ id: "chase", banco: "Chase", tipo: "checking" }],
  config: { inicio: "2026-11-20", moeda: "USD", cartoes: [], pedidos: [reserva],
    pontuais: [{ id: "luz", nome: "Luz", valor: 400, semana: DEZ11, acao: "pagar", grupo: "contas" }], ...extra },
});
const semana = (st, iso) => { invalidate(st); const seed = getSeed(st); const w = buildWeek(seed, st, fromISO(iso)); const r = allocate(w, rendaEfetiva(seed, st, iso).valor); return { seed, w, ...r }; };
const HOJE = "2026-12-12";

t("as partes carregadas viram um compromisso só (pelo id de origem, não pelo nome)", () => {
  const st = carteira(500);
  st.config.pontuais.push({ id: "outra", nome: "Hospedagem", valor: 50, semana: DEZ11, acao: "pagar", grupo: "contas", naoAtrasa: true });
  const { seed, w, cover } = semana(st, DEZ11);
  const cs = compromissosDaSemana(seed, st, w, cover, HOJE);
  const h = cs.find((c) => c.id === "hosp");
  eq(h.partes.length, 3, "três partes ligadas");
  eq(h.total, 1111.66, "total = soma das partes cadastradas");
  sim(cs.some((c) => c.id === "outra"), "outra conta com o mesmo nome continua separada");
  sim(h.prazoNaSemana, "17/12 cai antes do próximo dinheiro");
});

t("falta = total − pago − reservado − o que o plano cobre", () => {
  const st = carteira(700);
  const { seed, w, cover } = semana(st, DEZ11);
  const h = compromissosDaSemana(seed, st, w, cover, HOJE).find((c) => c.id === "hosp");
  eq(+(h.noPlano + h.falta).toFixed(2), 1111.66, "coberto + falta = total");
  sim(h.falta > 0, "falta dinheiro");
});

t("reservar não é pagar; pagar depois converte a reserva sem sair dinheiro duas vezes", () => {
  const st = carteira(2000);
  const { seed, w, cover } = semana(st, DEZ11);
  const h = compromissosDaSemana(seed, st, w, cover, HOJE).find((c) => c.id === "hosp");
  registrarCompromisso(st, DEZ11, h, { tipo: "reserva", valor: 500, data: "2026-12-11", banco: "chase", ts: fromISO("2026-12-12").getTime() });
  let s = semana(st, DEZ11);
  let h2 = compromissosDaSemana(s.seed, st, s.w, s.cover, HOJE).find((c) => c.id === "hosp");
  eq([h2.reservado, h2.pago], [500, 0], "reservado separado de pago");
  const din = dinheiroDaSemana(s.seed, st, DEZ11, rendaEfetiva(s.seed, st, DEZ11).valor, 0, fromISO("2026-12-12").getTime());
  eq([din.reservado, din.saiu], [500, 0], "no caixa: reservado, não saiu");
  registrarCompromisso(st, DEZ11, h2, { tipo: "pagamento", valor: 611.66, data: "2026-12-12", banco: "chase", ts: fromISO("2026-12-12").getTime() });
  s = semana(st, DEZ11);
  h2 = compromissosDaSemana(s.seed, st, s.w, s.cover, HOJE).find((c) => c.id === "hosp");
  eq([h2.pago, h2.reservado, h2.falta], [1111.66, 0, 0], "pago por inteiro");
  const d2 = dinheiroDaSemana(s.seed, st, DEZ11, rendaEfetiva(s.seed, st, DEZ11).valor, 0, fromISO("2026-12-12").getTime());
  eq(d2.saiu, 1111.66, "saiu 1.111,66 no total (500 da reserva + 611,66), não 1.611,66");
});

t("reservar só uma parte de conta que não pode atrasar: o resto fica na mesma semana (não passa do prazo)", () => {
  const st = carteira(2000);
  const s0 = semana(st, DEZ11);
  const h = compromissosDaSemana(s0.seed, st, s0.w, s0.cover, HOJE).find((c) => c.id === "hosp");
  registrarCompromisso(st, DEZ11, { ...h, partes: h.partes.filter((p) => p.id === "hosp") }, { tipo: "reserva", valor: 100, data: "2026-12-11", banco: "chase", ts: fromISO("2026-12-12").getTime() });
  const s = semana(st, DEZ11);
  const resto = s.w.items.find((i) => i.id === "hosp~r");
  sim(resto && Math.abs(resto.valor - 511.66) < 0.01, "o resto (511,66) continua nesta semana");
  const h2 = compromissosDaSemana(s.seed, st, s.w, s.cover, HOJE).find((c) => c.id === "hosp");
  eq([h2.reservado, +(h2.reservado + h2.noPlano + h2.falta).toFixed(2)], [100, 1111.66], "reservado + no plano + falta = total");
  const prox = semana(st, "2026-12-18");
  sim(!prox.w.items.some((i) => i.id.startsWith("hosp@") && i.temResto), "a parte reservada não é carregada de novo");
});

t("revisar plano: prioridade com prazo antes das outras contas; mostra quem perde", () => {
  const st = carteira(700);
  st.ordem = { [DEZ11]: ["luz"] }; // a pessoa pôs a luz primeiro
  const s = semana(st, DEZ11);
  const h = compromissosDaSemana(s.seed, st, s.w, s.cover, HOJE).find((c) => c.id === "hosp");
  const p = proporPlano(s.w, rendaEfetiva(s.seed, st, DEZ11).valor, h.ids);
  sim(p.mudancas.some((m) => m.id === "luz" && m.depois < m.antes), "a luz perde dinheiro");
  eq(+(1111.66 - 700).toFixed(2), p.faltaPrioridade, "mesmo no topo, faltam 411,66");
});

t("disponível agora só conta entrada recebida", () => {
  const st = carteira(500);
  const seed = getSeed(st);
  const antes = fromISO("2026-12-10").getTime(), depois = fromISO("2026-12-12").getTime();
  eq(aReceberDaSemana(seed, st, DEZ11, antes), 500, "antes do dia: salário ainda a receber");
  eq(aReceberDaSemana(seed, st, DEZ11, depois), 0, "depois do dia: recebido");
  const d = dinheiroDaSemana(seed, st, DEZ11, 500, 0, antes);
  eq([d.previsto, d.recebido, d.disponivel], [500, 0, 0]);
});

t("conta cobrada no cartão: entra na fatura, não sai do caixa na data (sem dupla saída)", async () => {
  const { salvarContaPagar } = await import("../js/core/contasPagar.js");
  const { cobrancasNoCartao } = await import("../js/core/config.js");
  const st = carteira(500, { cartoes: [{ id: "amex", nome: "Amex", dia: 25, minimo: 40, saldo: 100, apr: 25, confirmado: true }] });
  salvarContaPagar(st, { nome: "Streaming", valor: "20", moeda: "USD", vence: "2026-12-10", repete: true, freq: "mensal", categoria: "assinaturas", cobraEm: "amex" }, null, fromISO("2026-12-01"));
  const r = st.config.mensais.find((m) => m.nome === "Streaming");
  eq([r.cobraEm, r.cobraDesde], ["amex", "2026-12-01"], "vínculo gravado uma vez");
  const s = semana(st, DEZ4);
  sim(!s.w.items.some((i) => i.nome === "Streaming"), "não aparece como saída de caixa na semana do vencimento");
  const cob = cobrancasNoCartao(st, st.config.cartoes[0], fromISO("2026-12-20").getTime());
  eq(cob.map((c) => c.valor), [20], "uma cobrança de 20 na fatura (10/12)");
  const cob2 = cobrancasNoCartao(st, st.config.cartoes[0], fromISO("2027-01-20").getTime());
  eq(cob2.length, 2, "e a de janeiro segue o mesmo vínculo");
});

for (const [nome, fn] of fila) { try { await fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } }
console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
