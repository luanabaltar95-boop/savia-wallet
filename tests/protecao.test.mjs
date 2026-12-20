// PE-004.2 — Disponível para usar, reserva por banco e os três jeitos de registrar pagamento.
// Dados fictícios. Mesmo cenário de tests/planoFlexivel.test.mjs (Chase, ciclo semanal na sexta).
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, rendaEfetiva, invalidate } = await import("../js/core/plan.js");
const { saldoAtual, conferir } = await import("../js/core/saldo.js");
const { dinheiroDaSemana, caixaDaSemana } = await import("../js/core/caixa.js");
const EP = await import("../js/core/estadoPagamento.js");
const DV = await import("../js/core/devolucoes.js");
const P = await import("../js/core/protecao.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const NOV27 = "2026-11-27", DEZ4 = "2026-12-04", DEZ11 = "2026-12-11", DEZ18 = "2026-12-18";
const AG = Date.parse("2026-12-12T15:00:00Z"); // sábado 12/12, ciclo de 11 aberto
const carteira = () => ({
  renda: Object.fromEntries(["2026-11-20", NOV27, DEZ4, DEZ11, DEZ18].map((iso) => [iso, { salario: "500" }])),
  pagos: {},
  bancos: [
    { id: "chase", banco: "Chase", tipo: "checking", saldo: 500, saldoEm: Date.parse("2026-12-12T12:00:00Z") },
    { id: "boa", banco: "BofA", tipo: "checking", saldo: 180, saldoEm: Date.parse("2026-12-12T10:00:00Z") },
    { id: "poup", banco: "Poupança", tipo: "savings", saldo: 1200, saldoEm: Date.parse("2026-12-11T10:00:00Z") },
  ],
  config: { inicio: "2026-11-20", moeda: "USD", pedidos: [],
    mensais: [
      { id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" },
      { id: "att", nome: "AT&T", valor: 67.38, dia: 14, grupo: "contas" },
      { id: "stream", nome: "Streaming", valor: 15, dia: 16, grupo: "contas", debito: "boa" },
    ] },
});
const sd = (st) => getSeed(st);
const sem = (st, iso = DEZ11) => { invalidate(st); return buildWeek(sd(st), st, fromISO(iso)); };
const disp = (st, extDe = () => null) => P.disponivelParaUsar(st, { week: sem(st), extDe, agora: AG });
const conta = (r, id) => r.contas.find((c) => c.id === id);
const registrar = (st, iso, id, dados) => { st.pagos[iso] = { ...(st.pagos[iso] || {}), [id]: EP.registroDePagamento({ banco: "chase", nome: id, ...dados }, AG) }; invalidate(st); };

t("exemplo do pedido: 500 no banco − 200 processando − 50 de reserva = 250", () => {
  const st = carteira(); st.bancos[0].reserva = 50;
  registrar(st, DEZ11, "net", { modo: "processando", valor: 200 });
  const c = conta(disp(st), "chase");
  eq([c.base.valor, c.vaiSair, c.reserva, c.livre], [500, 200, 50, 250]);
});
t("1. pagamento processando com débito atrasado: continua protegido até confirmar; confirmado, sai do saldo uma vez", () => {
  const st = carteira();
  registrar(st, DEZ11, "net", { modo: "processando", valor: 55 });
  eq(conta(disp(st), "chase").livre, 445, "protegido");
  eq(saldoAtual(st, st.bancos[0], AG), 500, "o saldo do banco ainda não mudou");
  EP.confirmarSaida(st, DEZ11, "net", AG + 36e5 * 48); invalidate(st);
  const depois = P.disponivelParaUsar(st, { week: sem(st), agora: AG + 36e5 * 49 });
  eq([conta(depois, "chase").vaiSair, conta(depois, "chase").base.valor, conta(depois, "chase").livre], [0, 445, 445], "saiu: deixa de estar 'vai sair' e entra no saldo, uma vez");
});
t("2. pagamento já descontado pelo disponível do banco (pendente da integração): não sai duas vezes", () => {
  const st = carteira();
  registrar(st, DEZ11, "net", { modo: "processando", valor: 60 });
  st.pagos[DEZ11].net.origem = { fonte: "integracao", chave: "tx-pendente" };
  const ext = (id) => (id === "chase" ? { atual: 560, disponivel: 500, em: AG - 6e5, dataDoBanco: false } : null);
  const st2 = { ...st, bancos: st.bancos.map((b) => (b.id === "chase" ? { ...b, saldoEm: AG - 36e5 * 3 } : b)) }; // banco mais recente que a conferência
  const c = conta(disp(st2, ext), "chase");
  eq([c.base.fonte, c.base.valor, c.vaiSair, c.refletidos.length, c.livre], ["banco", 500, 0, 1, 500]);
  // o mesmo pagamento informado à mão (não veio do banco) sai do disponível
  delete st2.pagos[DEZ11].net.origem;
  eq(conta(disp(st2, ext), "chase").livre, 440);
});
t("3. pagamento devolvido (total e parcial): só o que não voltou fica protegido", () => {
  const st = carteira();
  registrar(st, DEZ11, "net", { modo: "processando", valor: 55 });
  DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 20, motivo: "nao_sei", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: {} }, AG); invalidate(st);
  eq(conta(disp(st), "chase").vaiSair, 35, "parcial");
  DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 35, motivo: "nao_sei", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: {} }, AG); invalidate(st);
  eq(conta(disp(st), "chase").vaiSair, 0, "total");
});
t("4. reserva diferente por banco e débito automático protegido na conta dele", () => {
  const st = carteira(); st.bancos[0].reserva = 100; st.bancos[1].reserva = 20;
  const r = disp(st);
  eq([conta(r, "chase").livre, conta(r, "boa").auto, conta(r, "boa").livre, r.disponivel, r.reservas, r.automaticos], [400, 15, 145, 545, 120, 15]);
});
t("5. pagamento maior que o disponível: avisa (sem bloquear) e diz a conta", () => {
  const st = carteira();
  const i = P.impactoDoPagamento(st, "boa", 789.37, { automaticos: P.automaticosDaSemana(st, sem(st)).boa, agora: AG });
  eq([i.conhecido, i.conta, i.antes, i.depois, i.semSaldo], [true, "BofA", 165, -624.37, true]);
  const j = P.impactoDoPagamento(st, "chase", 67.38, { agora: AG });
  eq([j.depois, j.semSaldo], [432.62, false]);
});
t("6. 'já tinha pago' (caso AT&T): quita sem usar o dinheiro do ciclo nem descontar do banco de novo", () => {
  const st = carteira();
  const rendaAntes = rendaEfetiva(sd(st), st, DEZ11).valor;
  const livreAntes = dinheiroDaSemana(sd(st), st, DEZ11, rendaAntes, 0, AG).disponivel;
  registrar(st, DEZ11, "att", { modo: "anterior", valor: 67.38, data: "2026-12-02" }); // pago em 2/12, saldo conferido em 12/12
  const w = sem(st);
  const att = w.items.find((x) => x.id === "att");
  eq([att.valor, att.pagoAntes.valor, att.pagoAntes.data], [0, 67.38, "2026-12-02"], "no plano com valor 0 e o pagamento guardado");
  eq(allocate(w, rendaEfetiva(sd(st), st, DEZ11).valor).cover.att || 0, 0, "não consome a renda do ciclo");
  eq(dinheiroDaSemana(sd(st), st, DEZ11, rendaEfetiva(sd(st), st, DEZ11).valor, 0, AG).disponivel, livreAntes, "o dinheiro do ciclo é o mesmo");
  eq(saldoAtual(st, st.bancos[0], AG), 500, "o banco (conferido depois do pagamento) não perde de novo");
  eq(caixaDaSemana(st, DEZ11, rendaEfetiva(sd(st), st, DEZ11).valor).contas.find((c) => c.id === "chase").paguei, 0);
  eq(EP.estadoPagamento(st, DEZ11, "att", "2026-12-12"), { estado: "pago", valor: 67.38, data: "2026-12-02", anterior: true });
  eq(sem(st, DEZ18).items.some((x) => String(x.id).startsWith("att@")), false, "não passa para o próximo ciclo");
});
t("6b. 'já tinha pago' depois da última conferência: a saída ainda não estava no saldo, então desconta (uma vez)", () => {
  const st = carteira();
  registrar(st, DEZ11, "att", { modo: "anterior", valor: 67.38, data: "2026-12-12" });
  st.bancos[0].saldoEm = Date.parse("2026-12-11T10:00:00Z"); // conferido antes de pagar
  eq(saldoAtual(st, st.bancos[0], AG), 432.62);
});
t("6c. datas separadas: pagamento, registro e débito", () => {
  const r = EP.registroDePagamento({ modo: "processando", valor: 10, data: "2026-12-10" }, AG);
  eq([r.data, r.registradoEm, r.agendado, r.processando, r.saiuEm], ["2026-12-10", AG, true, true, undefined]);
  const f = EP.registroDePagamento({ modo: "agora", valor: 10, data: "2026-12-20" }, AG);
  eq([f.agendado, f.data], [true, "2026-12-20"], "data futura = agendado");
  eq(EP.registroDePagamento({ modo: "anterior", valor: 10, data: "2027-01-01" }, AG).data, "2026-12-12", "'já tinha pago' nunca no futuro");
});
t("7. conciliação com pagamento registrado: a transação confirmada não cria outro pagamento", () => {
  const st = carteira();
  registrar(st, DEZ11, "net", { modo: "processando", valor: 55 });
  EP.aplicarTransacao(st, { iso: DEZ11, id: "net", nome: "Internet", banco: "chase", isoRegistro: DEZ11 }, { chave: "tx-1", pendente: false, valor: -55, data: "2026-12-13" });
  invalidate(st);
  eq(Object.keys(st.pagos[DEZ11]).length, 1, "um registro só");
  eq(EP.estadoPagamento(st, DEZ11, "net", "2026-12-13").estado, "pago");
  eq(conta(P.disponivelParaUsar(st, { week: sem(st), agora: AG + 864e5 * 2 }), "chase").vaiSair, 0);
});
t("14. saldo desatualizado fica fora do Disponível e é avisado", () => {
  const st = carteira(); st.bancos[1].saldoEm = Date.parse("2026-12-01T10:00:00Z");
  const r = disp(st);
  eq([conta(r, "boa").base.estado, conta(r, "boa").livre, r.fora.map((c) => c.id), r.disponivel], ["desatualizado", null, ["boa"], 500]);
});
t("15. saldo desconhecido nunca vira zero", () => {
  const st = carteira(); delete st.bancos[1].saldo;
  const r = disp(st);
  eq([conta(r, "boa").base.valor, conta(r, "boa").livre, r.fora.length], [null, null, 1]);
  const st2 = carteira(); st2.bancos.forEach((b) => delete b.saldo);
  eq([disp(st2).disponivel, disp(st2).nosBancos], [null, null], "sem nenhum saldo: — (não 0)");
  eq(P.impactoDoPagamento(st2, "chase", 10, { agora: AG }).conhecido, false);
});
t("16. saldo informado à mão mais recente que o dado do banco: vale o informado", () => {
  const st = carteira(); st.bancos[0].saldo = 122; st.bancos[0].saldoEm = AG - 6e5;
  const ext = (id) => (id === "chase" ? { atual: 0, disponivel: 0, em: AG - 5 * 36e5, dataDoBanco: false } : null);
  const c = conta(disp(st, ext), "chase");
  eq([c.base.fonte, c.base.valor], ["savia", 122]);
});
t("banco sem a hora dele e conferência quase junto: pede confirmação", () => {
  const st = carteira(); st.bancos[0].saldoEm = AG - 30 * 6e4;
  const ext = (id) => (id === "chase" ? { disponivel: 0, em: AG - 50 * 6e4, dataDoBanco: false } : null);
  eq(disp(st, ext).confirmar.map((c) => c.id), ["chase"]);
});
t("poupança não entra no Disponível; aparece como guardado", () => {
  const r = disp(carteira());
  eq([r.disponivel, r.nosBancos, r.guardado.map((c) => c.id)], [665, 680, ["poup"]]);
});
t("dinheiro previsto (salário que ainda não caiu) não entra no Disponível", () => {
  const st = carteira(); st.renda[DEZ11].salario = "5000";
  eq(disp(st).disponivel, 665);
});
t("13. semana fechada intacta: 'já tinha pago' grava só no ciclo do compromisso", () => {
  const st = carteira(); st.fechadas = { [DEZ4]: { em: 1 } }; const antes = JSON.stringify(st.pagos[DEZ4] || null);
  registrar(st, DEZ11, "att", { modo: "anterior", valor: 67.38, data: "2026-12-02" });
  eq(JSON.stringify(st.pagos[DEZ4] || null), antes);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
