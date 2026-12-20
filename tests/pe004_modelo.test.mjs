// PE-004 — modelo da reserva de proteção (proposta). Dados fictícios.
import { protecaoDaConta, disponivelParaUsar, impactoDoPagamento, baseDaConta, cicloDoPagamento } from "../prototipos/pe004/modelo.js";

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const AG = Date.parse("2026-12-22T15:00:00Z");
const h = (horas) => new Date(AG - horas * 36e5).toISOString();
const conta = (o) => ({ id: "c", nome: "C", tipo: "corrente", processando: [], automaticos: [], reserva: 0, ...o });

t("exemplo do PE-004: 500 − 200 processando − 50 reserva = 250", () => {
  eq(protecaoDaConta(conta({ banco: { disponivel: 500, recebidoEm: h(1) }, processando: [{ valor: 200 }], reserva: 50 }), AG).livre, 250);
});
t("pagamento já descontado pelo disponível do banco não sai duas vezes", () => {
  const p = protecaoDaConta(conta({ banco: { atual: 560, disponivel: 500, recebidoEm: h(1) }, processando: [{ valor: 60, noBanco: true }, { valor: 200 }], reserva: 50 }), AG);
  eq([p.livre, p.processando, p.jaNoBanco], [250, 200, 60]);
});
t("com saldo manual (o banco não viu), o processando sai", () => {
  eq(protecaoDaConta(conta({ manual: { valor: 500, em: h(1) }, processando: [{ valor: 60, noBanco: true }] }), AG).livre, 440);
});
t("reserva diferente por banco", () => {
  const d = disponivelParaUsar([conta({ id: "a", banco: { disponivel: 300, recebidoEm: h(1) }, reserva: 100 }), conta({ id: "b", manual: { valor: 200, em: h(2) }, reserva: 20 })], AG);
  eq([d.disponivel, d.reservas], [380, 120]);
});
t("débito automático previsto protege o dinheiro", () => {
  eq(protecaoDaConta(conta({ manual: { valor: 180, em: h(1) }, automaticos: [{ valor: 15 }] }), AG).livre, 165);
});
t("pagamento maior que o disponível: avisa, não bloqueia", () => {
  eq(impactoDoPagamento(conta({ manual: { valor: 180, em: h(1) } }), 789.37, AG), { conhecido: true, antes: 180, depois: -609.37, semSaldo: true });
});
t("saldo desatualizado (> 24 h) fica fora do disponível", () => {
  const d = disponivelParaUsar([conta({ manual: { valor: 90, em: h(9 * 24) } })], AG);
  eq([d.disponivel, d.foraDaConta.length, d.foraDaConta[0].base.estado], [0, 1, "desatualizado"]);
});
t("saldo desconhecido nunca vira zero", () => {
  const p = protecaoDaConta(conta({}), AG);
  eq([p.base.valor, p.livre, p.entraNoDisponivel], [null, null, false]);
  eq(impactoDoPagamento(conta({}), 10, AG), { conhecido: false });
});
t("manual mais recente que o dado do banco: vale o manual", () => {
  const b = baseDaConta(conta({ banco: { disponivel: 0, recebidoEm: h(5) }, manual: { valor: 122, em: h(1) } }), AG);
  eq([b.valor, b.fonte], [122, "manual"]);
});
t("banco sem hora própria e manual quase ao mesmo tempo: pede confirmação", () => {
  eq(baseDaConta(conta({ banco: { disponivel: 0, recebidoEm: h(1) }, manual: { valor: 122, em: h(1.5) } }), AG).pergunta, true);
});
t("poupança e cartão não entram no disponível", () => {
  const d = disponivelParaUsar([conta({ tipo: "poupanca", manual: { valor: 1200, em: h(1) } }), conta({ manual: { valor: 100, em: h(1) } })], AG);
  eq([d.disponivel, d.nosBancos], [100, 100]);
});
t("'já tinha pago': o ciclo vem da data do pagamento, não do registro", () => {
  const ciclos = [{ id: "nov", inicio: "2026-11-27", fim: "2026-12-03" }, { id: "dez", inicio: "2026-12-18", fim: "2026-12-24" }];
  eq(cicloDoPagamento("2026-12-02", ciclos).id, "nov");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
