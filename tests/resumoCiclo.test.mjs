// PE-004.3 — Resumo do ciclo da Hoje: previsto antes de cair, o que resta depois,
// sexta-feira com vários pagamentos seguidos (inclusive processando), sem contar duas vezes.
// Dados fictícios (mesmo cenário de tests/protecao.test.mjs).
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { setCiclo } = await import("../js/core/calendar.js");
const { invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const { dinheiroDaSemana } = await import("../js/core/caixa.js");
const { getSeed } = await import("../js/core/config.js");
const EP = await import("../js/core/estadoPagamento.js");
const DV = await import("../js/core/devolucoes.js");
const P = await import("../js/core/protecao.js");
const { numerosDoCiclo } = await import("../js/pages/hojeResumo.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const DEZ11 = "2026-12-11", DEZ4 = "2026-12-04";
const QUI = Date.parse("2026-12-10T15:00:00Z"); // quinta: ainda não caiu
const SEX = Date.parse("2026-12-11T17:00:00Z"); // sexta, dia do pagamento
const carteira = () => ({
  renda: Object.fromEntries(["2026-11-27", DEZ4, DEZ11, "2026-12-18"].map((iso) => [iso, { salario: "500" }])),
  pagos: {},
  bancos: [{ id: "chase", banco: "Chase", tipo: "checking", saldo: 500, saldoEm: Date.parse("2026-12-11T16:00:00Z") }],
  config: { inicio: "2026-11-27", moeda: "USD", pedidos: [],
    mensais: [
      { id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" },
      { id: "att", nome: "AT&T", valor: 67.38, dia: 14, grupo: "contas" },
      { id: "luz", nome: "Luz", valor: 40, dia: 13, grupo: "contas" },
    ] },
});
const num = (st, agora) => { invalidate(st); const sd = getSeed(st); return numerosDoCiclo(dinheiroDaSemana(sd, st, DEZ11, rendaEfetiva(sd, st, DEZ11).valor, 0, agora)); };
const pagar = (st, id, modo, valor, agora, extra = {}) => { st.pagos[DEZ11] = { ...(st.pagos[DEZ11] || {}), [id]: EP.registroDePagamento({ modo, valor, banco: "chase", ...extra }, agora) }; };

t("antes de cair: destaque é o previsto; resta = previsto − já pago − em curso", () => {
  const din = { previsto: 1550, aReceber: 1550, recebido: 0, saiu: 0, agendado: 200, reservado: 0 };
  const c = numerosDoCiclo(din);
  eq([c.antes, c.base, c.emCurso, c.resta], [true, 1550, 200, 1350]);
});
t("depois de cair: destaque é o que resta do recebido", () => {
  const c = numerosDoCiclo({ previsto: 1550, aReceber: 0, recebido: 1550, saiu: 107.38, agendado: 200, reservado: 0 });
  eq([c.antes, c.resta], [false, 1242.62]);
});
// Regra mudou (ADR-042): o plano usa o previsto; antes, resta contava só o que caiu (450).
t("recebido em parte: resta usa o previsto; o que falta cair fica 'a receber'", () => {
  const c = numerosDoCiclo({ previsto: 1000, aReceber: 400, recebido: 600, saiu: 100, agendado: 0, reservado: 50 });
  eq([c.antes, c.base, c.resta, c.aReceber], [false, 1000, 850, 400]);
});
t("previsto cobre as contas: semana fecha em zero mesmo com extras a receber", () => {
  const c = numerosDoCiclo({ previsto: 900, aReceber: 400, recebido: 500, saiu: 350.5, agendado: 0, reservado: 0 });
  eq([c.base, c.resta], [900, 549.5]);
});
t("passar do que caiu fica negativo (não esconde)", () => {
  eq(numerosDoCiclo({ previsto: 500, aReceber: 0, recebido: 500, saiu: 520, agendado: 0, reservado: 0 }).resta, -20);
});

t("sexta-feira: quinta mostra previsto; na sexta vários pagamentos seguidos atualizam o resta", () => {
  const st = carteira();
  const q = num(st, QUI);
  eq([q.antes, q.resta], [true, 500], "quinta");
  const s0 = num(st, SEX);
  eq([s0.antes, s0.resta], [false, 500], "sexta sem pagar");
  pagar(st, "luz", "agora", 40, SEX);
  eq(num(st, SEX).resta, 460, "1º pagamento");
  pagar(st, "net", "processando", 55, SEX);
  const s2 = num(st, SEX);
  eq([s2.jaPago, s2.processando, s2.resta], [40, 55, 405], "2º processando");
  pagar(st, "att", "agora", 67.38, SEX);
  eq(num(st, SEX).resta, 337.62, "3º pagamento");
});
t("processando que confirma não é descontado de novo", () => {
  const st = carteira();
  pagar(st, "net", "processando", 55, SEX);
  const antes = num(st, SEX).resta;
  EP.confirmarSaida(st, DEZ11, "net", SEX + 3600e3);
  const c = num(st, SEX + 7200e3);
  eq([antes, c.resta, c.processando, c.jaPago], [445, 445, 0, 55]);
});
t("'já tinha pago' não tira do ciclo", () => {
  const st = carteira();
  pagar(st, "att", "anterior", 67.38, SEX, { data: "2026-12-05" });
  const c = num(st, SEX);
  eq([c.jaPago, c.resta], [0, 500]);
});
t("pagamento devolvido volta para o resta", () => {
  const st = carteira();
  pagar(st, "luz", "agora", 40, SEX);
  DV.registrarDevolucao(st, { iso: DEZ11, item: "luz", valor: 40, motivo: "saldo", voltou: true, destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11 }, SEX + 1000);
  const c = num(st, SEX + 2000);
  eq(c.resta, 500, `resta ${c.resta}`);
});
t("o resta do ciclo não se mistura com o livre no banco", () => {
  const st = carteira();
  pagar(st, "net", "processando", 55, SEX);
  invalidate(st);
  const c = num(st, SEX);
  const d = P.disponivelParaUsar(st, { week: { iso: DEZ11, items: [] }, extDe: () => null, agora: SEX });
  eq([c.resta, d.vaiSair], [445, 55]);
  eq(d.disponivel, 445, "banco 500 − 55 processando (o saldo do banco ainda tem os 55)");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
