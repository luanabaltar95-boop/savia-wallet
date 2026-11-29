// Cópia local antiga (versão publicada até a Release 001): só volta com prova de dono.
// node tests/legado.test.mjs
const { chaveLegada, assinatura, decidirLegado } = await import("../js/core/legado.js");
let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const ID = "uuid-da-conta";
const banco = (id, nome) => ({ id, banco: nome, tipo: "checking" });
const servidor = { updatedAt: 100, bancos: [banco("bmi1a2b3c4", "Banco 1"), banco("bmi9z8y7x6", "Banco 2")], gastos: [] };

t("chave antiga = mesma regra da versão publicada", () => {
  eq(chaveLegada({ usuario: "ana", email: "x@y.z" }), "savia-wallet:ana");
  eq(chaveLegada({ usuario: null, email: "Maria.Souza@ex.com" }), "savia-wallet:Maria.Souza");
  eq(chaveLegada({}), null);
});
t("assinatura: só ids gerados, fora das listas divididas", () => {
  const a = assinatura({ bancos: [banco("bmi1a2b3c4")], juntas: [{ id: "jmi5555555" }], compart: { x: { id: "cmi6666666" } }, config: { objetivos: [{ id: "obmi7777abc" }], semanais: [{ id: "colchao" }] } });
  eq([...a].sort(), ["bmi1a2b3c4", "obmi7777abc"]);
});
t("sem cópia antiga → nada", () => eq(decidirLegado({ legado: null, atual: servidor, id: ID }).acao, "nenhuma"));
t("cópia antiga já sincronizada (não é mais nova) → nada", () => eq(decidirLegado({ legado: { ...servidor, updatedAt: 90 }, atual: servidor, id: ID }).motivo, "sem_pendencias"));
t("mais nova e com registros em comum → recupera", () => {
  const legado = { ...servidor, updatedAt: 200, gastos: [{ id: "gmi0000001", valor: 10 }] };
  eq(decidirLegado({ legado, atual: servidor, id: ID }), { acao: "recuperar", motivo: "comprovada", comuns: 2 });
});
t("mais nova, mesma chave, mas sem registros em comum → NÃO importa", () => {
  const legado = { updatedAt: 200, bancos: [banco("bmi4444444", "Outro")] };
  eq(decidirLegado({ legado, atual: servidor, id: ID }), { acao: "guardar", motivo: "sem_prova" });
});
t("só um registro em comum quando a conta tem vários → NÃO importa", () => {
  const legado = { updatedAt: 200, bancos: [banco("bmi1a2b3c4", "x"), banco("bmi4444444", "y")] };
  eq(decidirLegado({ legado, atual: servidor, id: ID }).acao, "guardar");
});
t("conta sem carteira no banco (nada para comparar) → NÃO importa", () => {
  eq(decidirLegado({ legado: { ...servidor, updatedAt: 200 }, atual: { updatedAt: 0 }, id: ID }).motivo, "sem_prova");
});
t("ids só de listas divididas não provam nada", () => {
  const atual = { updatedAt: 100, juntas: [{ id: "jmi5555555" }], bancos: [banco("bmi1a2b3c4")] };
  const legado = { updatedAt: 200, juntas: [{ id: "jmi5555555" }], bancos: [banco("bmi4444444")] };
  eq(decidirLegado({ legado, atual, id: ID }).acao, "guardar");
});
t("já migrada ou de outro dono → nada", () => {
  eq(decidirLegado({ legado: { ...servidor, updatedAt: 200, _migradoPara: ID }, atual: servidor, id: ID }).motivo, "ja_migrada");
  eq(decidirLegado({ legado: { ...servidor, updatedAt: 200, _dono: "outra" }, atual: servidor, id: ID }).motivo, "outro_dono");
});
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
