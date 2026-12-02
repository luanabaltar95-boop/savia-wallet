// Juntar alterações de dois aparelhos (node tests/mesclar.test.mjs). Dados fictícios.
const { mesclar } = await import("../js/core/mesclar.js");
let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const g = (id, desc, valor) => ({ id, desc, valor });
const base = { updatedAt: 10, gastos: [g("g1", "Mercado", 50)], config: { moeda: "USD", ciclo: { freq: "semanal", dia: 5 }, objetivos: [{ id: "o1", tipo: "reserva", alvo: 1000 }] } };

t("dois aparelhos lançam gastos diferentes: os dois ficam", () => {
  const a = { ...base, updatedAt: 20, gastos: [...base.gastos, g("gA", "Aba A", 1)] };
  const b = { ...base, updatedAt: 21, gastos: [...base.gastos, g("gB", "Aba B", 2)] };
  const r = mesclar(base, b, a);
  eq(r.dados.gastos.map((x) => x.id).sort(), ["g1", "gA", "gB"]); eq(r.conflitos, []); eq(r.dados.updatedAt, 21);
});
t("um apaga, o outro não mexe: sai", () => {
  const local = { ...base, gastos: [] };
  const r = mesclar(base, local, { ...base, config: { ...base.config, moeda: "BRL" } });
  eq(r.dados.gastos, []); eq(r.dados.config.moeda, "BRL"); eq(r.conflitos, []);
});
t("um edita, o outro apaga: fica a edição (conflito anotado)", () => {
  const local = { ...base, gastos: [g("g1", "Mercado", 55)] };
  const remoto = { ...base, gastos: [] };
  const r = mesclar(base, local, remoto);
  eq(r.dados.gastos, [g("g1", "Mercado", 55)]); eq(r.conflitos, ["gastos[g1]"]);
});
t("campos diferentes do mesmo registro: junta os dois", () => {
  const local = { ...base, gastos: [g("g1", "Mercado do mês", 50)] };
  const remoto = { ...base, gastos: [g("g1", "Mercado", 70)] };
  eq(mesclar(base, local, remoto).dados.gastos, [g("g1", "Mercado do mês", 70)]);
});
t("mesmo campo nos dois: vale este aparelho, com conflito", () => {
  const local = { ...base, gastos: [g("g1", "Mercado", 60)] };
  const remoto = { ...base, gastos: [g("g1", "Mercado", 70)] };
  const r = mesclar(base, local, remoto);
  eq(r.dados.gastos[0].valor, 60); eq(r.conflitos, ["gastos[g1].valor"]);
});
t("configurações aninhadas: cada lado muda uma coisa", () => {
  const local = { ...base, config: { ...base.config, ciclo: { freq: "semanal", dia: 4 } } };
  const remoto = { ...base, config: { ...base.config, objetivos: [{ id: "o1", tipo: "reserva", alvo: 2000 }] } };
  const r = mesclar(base, local, remoto);
  eq(r.dados.config.ciclo.dia, 4); eq(r.dados.config.objetivos[0].alvo, 2000); eq(r.conflitos, []);
});
t("só um lado mudou: fica igual ao lado que mudou", () => {
  const remoto = { ...base, updatedAt: 30, novo: { x: 1 } };
  eq(mesclar(base, base, remoto).dados, remoto);
});
t("sem base (1ª sincronização): soma, não apaga nada", () => {
  const local = { updatedAt: 5, gastos: [g("gL", "Só no aparelho", 3)] };
  const remoto = { updatedAt: 9, gastos: [g("gR", "Só no banco", 4)], config: { moeda: "USD" } };
  const r = mesclar(null, local, remoto);
  eq(r.dados.gastos.map((x) => x.id).sort(), ["gL", "gR"]); eq(r.dados.config.moeda, "USD");
});
t("chaves de mapa (pagamentos por id) juntam", () => {
  const b = { pagos: { s1: { a: 1 } } };
  const r = mesclar(b, { pagos: { s1: { a: 1 }, s2: { b: 2 } } }, { pagos: { s1: { a: 1 }, s3: { c: 3 } } });
  eq(Object.keys(r.dados.pagos).sort(), ["s1", "s2", "s3"]);
});
t("ordem: a do banco primeiro, depois os novos deste aparelho", () => {
  const r = mesclar({ l: [{ id: "1" }] }, { l: [{ id: "1" }, { id: "L" }] }, { l: [{ id: "R" }, { id: "1" }] });
  eq(r.dados.l.map((x) => x.id), ["R", "1", "L"]);
});
t("lista sem ids mudada dos dois lados: vale este aparelho", () => {
  const r = mesclar({ tags: ["a"] }, { tags: ["a", "b"] }, { tags: ["a", "c"] });
  eq(r.dados.tags, ["a", "b"]); eq(r.conflitos, ["tags"]);
});
t("não altera os objetos de entrada", () => {
  const b = JSON.parse(JSON.stringify(base)), l = { ...b, x: 1 }, r = { ...b, y: 2 };
  const antes = JSON.stringify([b, l, r]); mesclar(b, l, r); eq(JSON.stringify([b, l, r]), antes);
});
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
