// Contatos de Dividir (agenda): só nome/@, com e-mail opcional, ou vinculado a uma conta. Dados fictícios.
globalThis.location = { hostname: "localhost", hash: "", search: "" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { criarContato, editarContato, validarContato, emailValido } = await import("../js/core/contatos.js");
let ok = 0, falhou = 0;
const t = (n, f) => { try { f(); ok++; console.log("OK   ", n); } catch (e) { falhou++; console.log("FALHA", n, "—", e.message); } };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const novo = () => ({ pessoas: [{ id: "pe-a", nome: "Ana", inicio: "2026-11-01" }] });
const op = (id) => ({ id, hoje: "2026-12-26" });

t("contato só na agenda, com @ e sem e-mail", () => { const st = novo(); const r = criarContato(st, { nome: "@bia" }, op("pe-b")); sim(!r.erro && st.pessoas.length === 2 && r.pessoa.nome === "@bia" && !r.pessoa.userId && !("email" in r.pessoa)); });
t("contato com e-mail (normalizado), sem vínculo", () => { const st = novo(); const r = criarContato(st, { nome: "Carla", email: "  Carla@Exemplo.COM " }, op("pe-c")); sim(r.pessoa.email === "carla@exemplo.com" && !r.pessoa.userId); });
t("contato vinculado a uma conta", () => { const st = novo(); const r = criarContato(st, { nome: "@dani", userId: "u-1" }, op("pe-d")); sim(r.pessoa.userId === "u-1"); });
t("sem nome não salva", () => { const st = novo(); sim(criarContato(st, { nome: " @ " }, op("x")).erro && st.pessoas.length === 1); });
t("e-mail inválido não salva", () => { const st = novo(); sim(criarContato(st, { nome: "Eva", email: "eva@" }, op("x")).erro && st.pessoas.length === 1); });
t("nome repetido (com ou sem @, maiúsculas) não duplica", () => { const st = novo(); sim(criarContato(st, { nome: "@ana" }, op("x")).erro && st.pessoas.length === 1); });
t("e-mail repetido não duplica", () => { const st = novo(); criarContato(st, { nome: "F", email: "f@x.com" }, op("pe-f")); sim(criarContato(st, { nome: "G", email: "F@x.com" }, op("x")).erro && st.pessoas.length === 2); });
t("conta já nos contatos não duplica", () => { const st = novo(); criarContato(st, { nome: "@h", userId: "u-9" }, op("pe-h")); sim(criarContato(st, { nome: "@h2", userId: "u-9" }, op("x")).erro); });
t("criar contato não mexe em contas, dívidas nem pagamentos", () => { const st = { ...novo(), dividasP: [{ id: 1 }], pagDivisao: [], config: { compartilhadas: [] } }; const antes = JSON.stringify({ d: st.dividasP, p: st.pagDivisao, c: st.config }); criarContato(st, { nome: "I" }, op("pe-i")); sim(JSON.stringify({ d: st.dividasP, p: st.pagDivisao, c: st.config }) === antes); });
t("editar nome e e-mail; tirar o e-mail", () => { const st = novo(); sim(!editarContato(st, "pe-a", { nome: "Ana Lima", email: "ana@x.com" }).erro && st.pessoas[0].email === "ana@x.com" && st.pessoas[0].nome === "Ana Lima"); editarContato(st, "pe-a", { nome: "Ana Lima", email: "" }); sim(!("email" in st.pessoas[0])); });
t("editar não muda o nome de contato vinculado (vem do @)", () => { const st = { pessoas: [{ id: "pe-v", nome: "@vera", userId: "u-2" }] }; editarContato(st, "pe-v", { nome: "Outro", email: "v@x.com" }); sim(st.pessoas[0].nome === "@vera" && st.pessoas[0].userId === "u-2"); });
t("editar pode manter o próprio nome", () => { const st = novo(); sim(!validarContato(st, { nome: "ana" }, "pe-a").erro); });
t("id repetido não cria contato por cima de outro", () => { const st = novo(); sim(criarContato(st, { nome: "Zé" }, op("pe-a")).erro && st.pessoas.length === 1); });
t("emailValido", () => sim(emailValido("a@b.co") && !emailValido("a b@c.com") && !emailValido("")));
console.log(`\n${ok} ok, ${falhou} falharam`); if (falhou) process.exit(1);
