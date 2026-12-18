// Savia Bank Connect — pacote da função entrar, gerado por scripts/empacotar_funcoes.sh a partir de supabase/functions/entrar. Não editar à mão.

// supabase/functions/entrar/logica.ts
var LIMITES = {
  entrar: { idIp: 5, id: 50, ip: 30 },
  recuperar: { idIp: 3, id: 10, ip: 10 },
  disponivel: { ip: 40 }
};
var TEMPO_MINIMO_MS = 700;
function ipDoPedido(h) {
  const cf = (h("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  const real = (h("x-real-ip") || "").trim();
  if (real) return real;
  return (h("x-forwarded-for") || "").split(",")[0].trim();
}
function destinoSeguro(url, origens) {
  if (typeof url !== "string" || !url) return void 0;
  try {
    const u = new URL(url);
    return origens.includes(u.origin) && (u.protocol === "https:" || u.hostname === "127.0.0.1" || u.hostname === "localhost") ? `${u.origin}${u.pathname}` : void 0;
  } catch {
    return void 0;
  }
}
var MSG = {
  invalido: "Usu\xE1rio ou senha incorretos.",
  muitas: "Muitas tentativas. Espere alguns minutos e tente de novo.",
  recuperar: "Se existir uma conta com esses dados, mandei um link para o e-mail cadastrado.",
  dados: "Confira os dados e tente de novo."
};
var ehEmail = (t) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
var USUARIO = /^[a-z0-9._]{3,30}$/;
function normalizar(login) {
  const t = String(login || "").normalize("NFKC").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "").toLowerCase();
  if (ehEmail(t)) return { tipo: "email", valor: t };
  return { tipo: "usuario", valor: t.replace(/^@+/, "") };
}
async function tratar(p, ip, d) {
  const inicio = d.agora();
  const fim = async (r2) => {
    const resta = TEMPO_MINIMO_MS + Math.floor(Math.random() * 120) - (d.agora() - inicio);
    if (resta > 0) await d.esperar(resta);
    return r2;
  };
  const acao = String(p.acao || "");
  if (!LIMITES[acao]) return fim({ status: 400, body: { erro: MSG.dados } });
  const ipHash = "ip:" + await d.hmac("ip|" + (ip || "?"));
  const reservar = async (chaves2, limites) => await d.rpc("wallet_login_tentar", { p_chaves: chaves2, p_acao: acao, p_limites: limites.map((x) => x ?? null), p_janela_min: 15 });
  const concluir = (ids2, ok2) => d.rpc("wallet_login_concluir", { p_ids: ids2, p_ok: ok2 });
  if (acao === "disponivel") {
    const u = String(p.usuario || "").trim().toLowerCase().replace(/^@+/, "");
    if (!USUARIO.test(u)) return fim({ status: 400, body: { erro: MSG.dados } });
    const ids2 = await reservar([ipHash], [LIMITES.disponivel.ip]);
    if (!ids2) return fim({ status: 429, body: { erro: MSG.muitas } });
    const livre = await d.rpc("wallet_usuario_livre", { p_usuario: u });
    await concluir(ids2, false);
    return fim({ status: 200, body: { livre: livre === true } });
  }
  const login = String(p.login || "");
  if (login.length < 3 || login.length > 254) return fim({ status: 400, body: { erro: MSG.dados } });
  if (acao === "entrar" && (!p.senha || String(p.senha).length > 200)) return fim({ status: 400, body: { erro: MSG.dados } });
  const n = normalizar(login);
  const idHash = "id:" + await d.hmac("id|" + n.valor);
  const idIpHash = "ii:" + await d.hmac("ii|" + n.valor + "|" + (ip || "?"));
  const chaves = [idIpHash, ipHash, idHash];
  const lim = LIMITES[acao];
  const ids = await reservar(chaves, [lim.idIp, lim.ip, lim.id]);
  if (!ids) {
    d.log({ evento: "limite", acao, chave: idHash.slice(3, 11) });
    return fim({ status: 429, body: { erro: acao === "recuperar" ? MSG.muitas : MSG.muitas } });
  }
  let email = n.tipo === "email" ? n.valor : null;
  if (!email && USUARIO.test(n.valor)) email = await d.rpc("wallet_email_para_login", { p_usuario: n.valor }) || null;
  if (acao === "recuperar") {
    if (email) {
      try {
        await d.recuperar(email, p.redirectTo);
      } catch {
      }
    }
    await concluir(ids, false);
    d.log({ evento: "recuperar", chave: idHash.slice(3, 11) });
    return fim({ status: 200, body: { ok: true, mensagem: MSG.recuperar } });
  }
  const alvo = email || `nao-existe-${idHash.slice(3, 19)}@login.invalid`;
  let r = { ok: false };
  try {
    r = await d.senha(alvo, String(p.senha));
  } catch {
    r = { ok: false };
  }
  const ok = !!(email && r.ok && r.sessao);
  await concluir(ids, ok);
  d.log({ evento: ok ? "entrou" : "falhou", chave: idHash.slice(3, 11) });
  return fim(ok ? { status: 200, body: { sessao: r.sessao } } : { status: 401, body: { erro: MSG.invalido } });
}

// supabase/functions/entrar/index.ts
var env = (k) => Deno.env.get(k) || "";
var BASE = env("SUPABASE_URL").replace(/\/$/, "");
var AUTH = env("SAVIA_AUTH_URL") || `${BASE}/auth/v1`;
var REST = env("SAVIA_REST_URL") || `${BASE}/rest/v1`;
var ANON = env("SAVIA_ANON_KEY") || env("SUPABASE_ANON_KEY");
var SERVICO = env("SAVIA_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
var auth = (k) => k.startsWith("eyJ") ? { Authorization: `Bearer ${k}` } : {};
var ORIGENS = env("SAVIA_ORIGENS").split(",").map((s) => s.trim()).filter(Boolean);
var SEGREDO = env("SAVIA_HMAC_SEGREDO");
var chaveHmac = null;
var hmacKey = () => chaveHmac ??= crypto.subtle.importKey("raw", new TextEncoder().encode(SEGREDO), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
var cors = (origem) => ({
  "Access-Control-Allow-Origin": origem && ORIGENS.includes(origem) ? origem : ORIGENS[0] || "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
function deps(ip) {
  return {
    async rpc(nome, args) {
      const r = await fetch(`${REST}/rpc/${nome}`, {
        method: "POST",
        headers: { apikey: SERVICO, ...auth(SERVICO), "Content-Type": "application/json" },
        body: JSON.stringify(args)
      });
      if (!r.ok) throw new Error(`rpc ${nome} ${r.status}`);
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    },
    async senha(email, senha) {
      const r = await fetch(`${AUTH}/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: ANON, "Content-Type": "application/json", "X-Forwarded-For": ip },
        body: JSON.stringify({ email, password: senha })
      });
      if (!r.ok) {
        await r.body?.cancel();
        return { ok: false };
      }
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
    log: (e) => console.log(JSON.stringify({ fn: "entrar", ...e }))
  };
}
Deno.serve(async (req) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origem) });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors(origem), "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { erro: "M\xE9todo n\xE3o permitido." });
  if (origem && !ORIGENS.includes(origem)) return json(403, { erro: "Origem n\xE3o autorizada." });
  if (!BASE || !ANON || !SERVICO || SEGREDO.length < 32 || !ORIGENS.length) return json(503, { erro: "Login indispon\xEDvel agora." });
  let corpo = {};
  try {
    corpo = await req.json();
  } catch {
    return json(400, { erro: "Confira os dados e tente de novo." });
  }
  const ip = ipDoPedido((h) => req.headers.get(h));
  corpo.redirectTo = destinoSeguro(corpo.redirectTo, ORIGENS);
  try {
    const r = await tratar(corpo, ip, deps(ip));
    return json(r.status, r.body);
  } catch {
    console.log(JSON.stringify({ fn: "entrar", evento: "erro" }));
    return json(503, { erro: "Login indispon\xEDvel agora. Tente de novo." });
  }
});
