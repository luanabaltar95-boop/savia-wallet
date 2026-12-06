// Matriz de ambientes (node tests/ambiente.test.mjs): preview nunca vai para o banco real,
// falta de variáveis cai em estado seguro, ?mock não liga demo em produção.
globalThis.location = { hostname: "savia-wallet.vercel.app", search: "" };
globalThis.fetch = async () => { throw new Error("sem rede"); };
const { detectar } = await import("../js/config/ambiente.js");
const { SUPABASE_URL } = await import("../js/config/backend.js");
let ok = 0, falhou = 0;
const t = async (nome, fn) => { try { await fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b) => { if (a !== b) throw new Error(`esperado ${b}, veio ${a}`); };
const resp = (j, status = 200) => async () => ({ ok: status === 200, status, json: async () => j });
const TESTE = "https://projeto-de-teste.supabase.co";

await t("produção sem variáveis → banco real (constantes)", async () => { const a = await detectar(resp({ ambiente: "production" })); eq(a.nome, "production"); eq(a.url, SUPABASE_URL); });
await t("produção com variáveis → as variáveis", async () => { const a = await detectar(resp({ ambiente: "production", supabaseUrl: "https://x.supabase.co", supabaseKey: "k" })); eq(a.url, "https://x.supabase.co"); });
const PREVIEW_HOST = "savia-wallet-git-x-time.vercel.app";
const emPreview = (fn) => async () => { const ant = location.hostname; location.hostname = PREVIEW_HOST; try { await fn(); } finally { location.hostname = ant; } };
await t("preview sem variáveis → demo", emPreview(async () => eq((await detectar(resp({ ambiente: "preview" }))).nome, "demo")));
await t("preview com a URL de produção copiada → demo (nunca o banco real)", emPreview(async () => eq((await detectar(resp({ ambiente: "preview", supabaseUrl: SUPABASE_URL, supabaseKey: "k" }))).nome, "demo")));
await t("preview com banco de teste → preview", emPreview(async () => { const a = await detectar(resp({ ambiente: "preview", supabaseUrl: TESTE, supabaseKey: "k" })); eq(a.nome, "preview"); eq(a.url, TESTE); }));
await t("development (vercel dev) sem variáveis → demo", emPreview(async () => eq((await detectar(resp({ ambiente: "development" }))).nome, "demo")));
await t("DOMÍNIO OFICIAL com a Vercel dizendo preview (configuração errada) → indisponível, nunca demo", async () => eq((await detectar(resp({ ambiente: "preview" }))).nome, "indisponivel"));
await t("DOMÍNIO OFICIAL com a Vercel dizendo development → indisponível", async () => eq((await detectar(resp({ ambiente: "development", supabaseUrl: TESTE, supabaseKey: "k" }))).nome, "indisponivel"));
await t("DOMÍNIO OFICIAL nunca abre demo em nenhum caso", async () => {
  for (const r of [resp({ ambiente: "production" }), resp({ ambiente: "preview" }), resp(null, 404), resp(null, 500), async () => { throw new Error("x"); }]) {
    const a = await detectar(r); if (a.nome === "demo") throw new Error("abriu demo");
  }
});
await t("/api/config fora do ar no domínio oficial → banco real", async () => eq((await detectar(async () => { throw new Error("x"); })).nome, "production"));
const noHost = async (h, fn) => { const ant = location.hostname; location.hostname = h; try { await fn(); } finally { location.hostname = ant; } };
await t("/api/config fora do ar num preview → demo", () => noHost("savia-wallet-git-x-time.vercel.app", async () => eq((await detectar(async () => { throw new Error("x"); })).nome, "demo")));
await t("Vercel diz production, mas o endereço não é o oficial → demo", () => noHost("savia-wallet-abc123-time.vercel.app", async () => eq((await detectar(resp({ ambiente: "production" }))).nome, "demo")));
await t("preview com variáveis de teste continua no banco de teste", () => noHost("savia-wallet-git-x-time.vercel.app", async () => eq((await detectar(resp({ ambiente: "preview", supabaseUrl: TESTE, supabaseKey: "k" }))).nome, "preview")));
await t("localhost sem /api → demo", () => noHost("localhost", async () => eq((await detectar(resp(null, 404))).nome, "demo")));
await t("domínio oficial está na lista", async () => { const { PRODUCAO_HOSTS } = await import("../js/config/backend.js"); eq(PRODUCAO_HOSTS.includes("savia-wallet.vercel.app"), true); });
await t("gosavia.com é produção; www e previews não", async () => { const { PRODUCAO_HOSTS } = await import("../js/config/backend.js"); eq(PRODUCAO_HOSTS.includes("gosavia.com"), true); eq(PRODUCAO_HOSTS.includes("www.gosavia.com"), false); eq(PRODUCAO_HOSTS.some((h) => h.includes("*")), false); });
await t("/api/config 404 no domínio oficial → banco real (não derruba a produção)", async () => eq((await detectar(resp(null, 404))).nome, "production"));
await t("?mock em produção é ignorado", async () => { location.search = "?mock"; eq((await detectar(resp({ ambiente: "production" }))).nome, "production"); location.search = ""; });
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
