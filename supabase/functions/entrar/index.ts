// =========================================================
// Edge Function "entrar" (Supabase). Recebe { acao, login, senha } e
// responde com a sessão do Supabase Auth, sem mostrar o e-mail do @.
// Variáveis (o Supabase já fornece as três primeiras nas funções):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY  (nunca no navegador)
//   ou SAVIA_ANON_KEY / SAVIA_SERVICE_KEY se o projeto usar as chaves novas
//   SAVIA_ORIGENS       ex.: "https://savia-wallet.vercel.app"  (CORS)
//   SAVIA_HMAC_SEGREDO  segredo aleatório (32+ caracteres) só do servidor, para
//                       proteger @, e-mail e IP nos contadores. Sem ele: 503.
//   SAVIA_AUTH_URL / SAVIA_REST_URL  (só para testes locais)
// Publicar: supabase functions deploy entrar --no-verify-jwt
// (a função é pública de propósito: é a porta de entrada; ela mesma valida e limita)
// =========================================================
import { tratar, ipDoPedido, destinoSeguro, type Deps } from "./logica.ts";

const env = (k: string) => Deno.env.get(k) || "";
const BASE = env("SUPABASE_URL").replace(/\/$/, "");
const AUTH = env("SAVIA_AUTH_URL") || `${BASE}/auth/v1`;
const REST = env("SAVIA_REST_URL") || `${BASE}/rest/v1`;
// Chaves no servidor: as injetadas pelo Supabase ou, com as chaves novas
// (sb_publishable / sb_secret), segredos SAVIA_ANON_KEY / SAVIA_SERVICE_KEY.
const ANON = env("SAVIA_ANON_KEY") || env("SUPABASE_ANON_KEY");
const SERVICO = env("SAVIA_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
// Chave antiga (JWT) vai também no Authorization; chave nova só no apikey
const auth = (k: string): Record<string, string> => (k.startsWith("eyJ") ? { Authorization: `Bearer ${k}` } : {});
const ORIGENS = env("SAVIA_ORIGENS").split(",").map((s) => s.trim()).filter(Boolean);
const SEGREDO = env("SAVIA_HMAC_SEGREDO");
let chaveHmac: Promise<CryptoKey> | null = null;
const hmacKey = () => (chaveHmac ??= crypto.subtle.importKey("raw", new TextEncoder().encode(SEGREDO), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));

const cors = (origem: string | null) => ({
  "Access-Control-Allow-Origin": origem && ORIGENS.includes(origem) ? origem : ORIGENS[0] || "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

function deps(ip: string): Deps {
  return {
    async rpc(nome, args) {
      const r = await fetch(`${REST}/rpc/${nome}`, {
        method: "POST",
        headers: { apikey: SERVICO, ...auth(SERVICO), "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      if (!r.ok) throw new Error(`rpc ${nome} ${r.status}`);
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    },
    async senha(email, senha) {
      const r = await fetch(`${AUTH}/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: ANON, "Content-Type": "application/json", "X-Forwarded-For": ip },
        body: JSON.stringify({ email, password: senha }),
      });
      if (!r.ok) { await r.body?.cancel(); return { ok: false }; }
      return { ok: true, sessao: await r.json() };
    },
    async recuperar(email, redirectTo) {
      const url = `${AUTH}/recover${redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : ""}`;
      const r = await fetch(url, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json", "X-Forwarded-For": ip }, body: JSON.stringify({ email }) });
      await r.body?.cancel();
    },
    async hmac(texto) {
      const b = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(texto));
      return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
    },
    agora: () => Date.now(),
    esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    // Só eventos e um pedaço do hash: nada de e-mail, @, senha ou token
    log: (e) => console.log(JSON.stringify({ fn: "entrar", ...e })),
  };
}

Deno.serve(async (req) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origem) });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(origem), "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { erro: "Método não permitido." });
  // Navegador de outra origem: recusa (CORS só autoriza as origens da Savia)
  if (origem && !ORIGENS.includes(origem)) return json(403, { erro: "Origem não autorizada." });
  // Configuração incompleta: falha fechada (sem segredo não há contadores seguros)
  if (!BASE || !ANON || !SERVICO || SEGREDO.length < 32 || !ORIGENS.length) return json(503, { erro: "Login indisponível agora." });
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return json(400, { erro: "Confira os dados e tente de novo." }); }
  const ip = ipDoPedido((h) => req.headers.get(h));
  corpo.redirectTo = destinoSeguro(corpo.redirectTo, ORIGENS);
  try {
    const r = await tratar(corpo, ip, deps(ip));
    return json(r.status, r.body);
  } catch {
    console.log(JSON.stringify({ fn: "entrar", evento: "erro" }));
    return json(503, { erro: "Login indisponível agora. Tente de novo." });
  }
});
