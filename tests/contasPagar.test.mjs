// Contas a pagar: formulário → registro certo, sem perder dados (node tests/contasPagar.test.mjs). Dados fictícios.
const { registroDe, salvarContaPagar, conferir, formDe, listarContasPagar, proximoVencimento } = await import("../js/core/contasPagar.js");
const { setCiclo, semanaAberta, toISO } = await import("../js/core/calendar.js");
setCiclo({ tipo: "semanal", dia: 5 });
let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const HOJE = new Date(2026, 11, 1, 12);
const st = () => ({ config: { moeda: "USD", mensais: [{ id: "m1", nome: "Aluguel", valor: 1000, dia: 1, freq: "mensal", categoria: "moradia", grupo: "contas", desde: "2026-01-01" }], semanais: [], pontuais: [] }, mercado: { base: "USD", em: Date.now(), rates: { USD: 1, BRL: 5 } } });
const f = (x) => ({ nome: "Internet", valor: "60", moeda: "USD", vence: "2026-12-10", repete: true, freq: "mensal", categoria: "assinaturas", ...x });

t("valida perto do campo: nome, valor e vencimento", () => {
  eq(Object.keys(conferir({ nome: "", valor: "0", repete: false })).sort(), ["nome", "valor", "vence"]);
  eq(conferir(f({})), {});
  eq(Object.keys(conferir(f({ repete: true, freq: "semanal", vence: "" }))), []); // semanal não precisa de data
});
t("repete todo mês → mensais com o dia do vencimento e começo na data", () => {
  const { destino, registro } = registroDe(st(), f({}), null, HOJE);
  eq(destino, "mensais"); eq([registro.dia, registro.freq, registro.desde, registro.grupo, registro.diaConfirmar], [10, "mensal", "2026-12-10", "contas", false]);
});
t("não repete, data futura → pontuais no pagamento certo, não atrasada", () => {
  const { destino, registro } = registroDe(st(), f({ repete: false, vence: "2026-12-09" }), null, HOJE);
  eq(destino, "pontuais"); eq([registro.semana, registro.atrasado, registro.venceEm, registro.acao], ["2026-12-04", false, "2026-12-09", "pagar"]);
});
t("já venceu (até antes do começo da carteira) → atrasada no pagamento em aberto, com a data real", () => {
  const { registro } = registroDe(st(), f({ repete: false, vence: "2026-11-17" }), null, HOJE);
  eq([registro.atrasado, registro.venceEm, registro.semana], [true, "2026-11-17", toISO(semanaAberta(st()))]);
});

t("não repete, data que já passou → atrasada", () => {
  eq(registroDe(st(), f({ repete: false, vence: "2026-11-20" }), null, HOJE).registro.atrasado, true);
});
t("toda semana → semanais (grupo vida), sem campos de mês", () => {
  const { destino, registro } = registroDe(st(), f({ freq: "semanal", vence: "", compartilhado: true }), null, HOJE);
  eq(destino, "semanais"); eq([registro.grupo, registro.compartilhado, "dia" in registro], ["vida", true, false]);
});
t("outra moeda: guarda o valor da moeda e o convertido", () => {
  const { registro } = registroDe(st(), f({ moeda: "BRL", valor: "100" }), null, HOJE);
  eq([registro.moeda, registro.valorMoeda, registro.valor], ["BRL", 100, 20]);
});
t("editar não muda o começo nem o id (histórico intacto)", () => {
  const s = st();
  salvarContaPagar(s, { ...formDe(s, "mensais", s.config.mensais[0]), valor: "1100" }, { src: "mensais", i: 0 }, HOJE);
  eq([s.config.mensais.length, s.config.mensais[0].id, s.config.mensais[0].desde, s.config.mensais[0].valor], [1, "m1", "2026-01-01", 1100]);
});
t("mudar de mensal para semanal troca de lista sem duplicar", () => {
  const s = st();
  salvarContaPagar(s, { ...formDe(s, "mensais", s.config.mensais[0]), freq: "semanal" }, { src: "mensais", i: 0 }, HOJE);
  eq([s.config.mensais.length, s.config.semanais.length, s.config.semanais[0].id], [0, 1, "m1"]);
});
t("nova conta não mexe nas outras", () => {
  const s = st(); const antes = JSON.stringify(s.config.mensais[0]);
  salvarContaPagar(s, f({}), null, HOJE);
  eq([s.config.mensais.length, JSON.stringify(s.config.mensais[0]) === antes], [2, true]);
});
t("lista unificada com a categoria e a próxima data", () => {
  const l = listarContasPagar(st());
  eq([l.length, l[0].categoria, l[0].src], [1, "moradia", "mensais"]);
});
t("próximo vencimento: dia 31 em mês curto e virada do ano", () => {
  eq(proximoVencimento(31, new Date(2027, 1, 10)).getDate(), 28);
  eq(proximoVencimento(1, new Date(2026, 11, 15)).getFullYear(), 2027);
});
console.log(`\n${ok} ok, ${falhou} falharam`); process.exit(falhou ? 1 : 0);
