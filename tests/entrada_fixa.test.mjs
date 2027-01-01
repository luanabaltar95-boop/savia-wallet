// Entrada fixa "Ainda não caiu": não conta como recebida até confirmar. Dados fictícios.
globalThis.location = { hostname: "localhost", hash: "", search: "", pathname: "/" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const E = await import("../js/core/entradas.js");
const C = await import("../js/core/caixa.js");
const { getSeed } = await import("../js/core/config.js");
let ok = 0, falhou = 0;
const t = (n, f) => { try { f(); ok++; console.log("OK   ", n); } catch (e) { falhou++; console.log("FALHA", n, "—", e.message); } };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const iso = "2027-01-01", agora = Date.parse("2027-01-01T16:00:00Z");
const base = () => ({ renda: {}, pagos: {}, bancos: [{ id: "bc", banco: "Banco", tipo: "checking", saldo: 100, saldoEm: agora - 3600e3 }], config: { inicio: "2026-11-20", pagamento: 5, entradas: [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "bc" }], mensais: [], semanais: [] } });
const sal = (st) => E.entradasDaSemana(getSeed(st), st, iso, agora).find((e) => e.id === "sal");
t("fixo conta como recebido no dia (regra publicada)", () => { const e = sal(base()); sim(e.confirmado && !e.pendente && !e.aguardando); });
t("'Ainda não caiu' tira de recebido e deixa para confirmar", () => { const st = base(); E.desconfirmar(st, iso, "sal"); const e = sal(st); sim(!e.confirmado && e.pendente && e.aguardando, JSON.stringify({ c: e.confirmado, p: e.pendente, a: e.aguardando })); });
t("confirmar depois volta a contar", () => { const st = base(); E.desconfirmar(st, iso, "sal"); E.confirmar(st, iso, "sal", 1100, agora); const e = sal(st); sim(e.confirmado && !e.pendente && !e.aguardando); });
t("A receber da semana: 0 → 1100 → 0", () => {
  const st = base(); const r = () => C.aReceberDaSemana(getSeed(st), st, iso, agora);
  const a = r(); E.desconfirmar(st, iso, "sal"); const b = r(); E.confirmar(st, iso, "sal", 1100, agora); const c = r();
  console.log("      a receber:", a, "→", b, "→", c);
  sim(a === 0 && b === 1100 && c === 0, JSON.stringify([a, b, c]));
});
console.log(`\n${ok} ok, ${falhou} falharam`); if (falhou) process.exit(1);
