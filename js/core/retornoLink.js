// =========================================================
// RETORNO DOS LINKS DE E-MAIL (Supabase Auth)
// Convite, confirmação de cadastro, recuperação de senha, troca de
// e-mail e magic link chegam ao app com parâmetros na URL, em um de
// três formatos:
//   1. #token_hash=…&type=…  ou ?token_hash=…   (modelo de e-mail da Savia)
//   2. ?code=…                                  (fluxo PKCE do navegador)
//   3. #access_token=…&refresh_token=…&type=…   (modelo padrão do Supabase)
// e erros: #error=…&error_code=otp_expired&error_description=…
//
// Este módulo é o PRIMEIRO importado por app.js: lê a URL, guarda os
// parâmetros só na memória e tira tudo da barra de endereço e do
// histórico ANTES do roteamento por hash e de qualquer requisição.
// Nada daqui vai para log, analytics ou localStorage.
// =========================================================

const CHAVES = ["token_hash", "type", "code", "access_token", "refresh_token", "expires_in", "expires_at", "token_type",
  "provider_token", "provider_refresh_token", "error", "error_code", "error_description", "message", "sb"];
const TIPOS = ["invite", "signup", "recovery", "email_change", "email", "magiclink"];

// Lê os parâmetros de autenticação de um endereço. Função pura (testada em Node).
export function lerRetorno(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  const frag = u.hash.replace(/^#/, "");
  // Fragmento de rota da Savia (#home, #ajustes…) não tem "=": não é retorno
  const h = frag.includes("=") ? new URLSearchParams(frag) : new URLSearchParams();
  const q = u.searchParams;
  const p = (k) => q.get(k) ?? h.get(k) ?? null;
  if (!CHAVES.some((k) => p(k) !== null && k !== "type" && k !== "sb")) return null;
  const tipo = TIPOS.includes(p("type")) ? p("type") : null;
  const r = { tipo };
  if (p("error") || p("error_code") || p("error_description")) {
    // Nunca exibimos error_description (texto vindo da URL): só o código
    r.erro = p("error_code") === "otp_expired" ? "expirado" : "invalido";
    return r;
  }
  if (p("token_hash")) { r.tokenHash = p("token_hash"); return tipo ? r : { erro: "invalido" }; }
  if (p("code")) { r.code = p("code"); return r; }
  if (p("access_token")) {
    if (!p("refresh_token")) return { tipo, erro: "invalido" };
    r.sessao = { access_token: p("access_token"), refresh_token: p("refresh_token") };
    return r;
  }
  // Troca de e-mail segura: o 1º link aceito só avisa que falta o outro
  if (p("message")) { r.mensagem = "falta_outro_email"; return r; }
  return { tipo, erro: "invalido" };
}

// Mesmo endereço sem os parâmetros de autenticação (mantém ?mock etc.)
export function urlLimpa(href) {
  const u = new URL(href);
  CHAVES.forEach((k) => u.searchParams.delete(k));
  const frag = u.hash.replace(/^#/, "");
  const hash = frag.includes("=") ? "" : u.hash;
  const busca = u.searchParams.toString();
  // Sempre um caminho deste site ("//outro.site" viraria outro endereço)
  const caminho = "/" + u.pathname.replace(/^\/+/, "");
  return caminho + (busca ? `?${busca}` : "") + hash;
}

let pendente = null;
if (typeof location !== "undefined" && typeof history !== "undefined") {
  pendente = lerRetorno(location.href);
  if (pendente) {
    try { history.replaceState(null, "", urlLimpa(location.href)); } catch { /* sem history */ }
  }
}

// Entrega o retorno uma única vez (quem pegar processa)
export function retornoPendente() {
  const r = pendente;
  pendente = null;
  return r;
}
