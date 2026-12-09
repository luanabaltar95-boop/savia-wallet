// =========================================================
// Plaid Link no navegador — carregado SÓ quando a pessoa toca em "Conectar"/"Reconectar".
// A senha do banco é digitada na tela da Plaid/do banco; a Savia nunca a vê.
// O link_token vem da função `banco` (servidor); o public_token volta para ela.
// OAuth: o banco devolve a pessoa para /contas/bancos?oauth_state_id=…; o Link é reaberto
// com o mesmo link_token (guardado só nesta aba, em sessionStorage) e a URL recebida.
// =========================================================
const SCRIPT = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
const CHAVE = "savia-bank-link";
let carregando = null;

export function carregarPlaid() {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  return (carregando ??= new Promise((ok, falha) => {
    const s = document.createElement("script");
    s.src = SCRIPT; s.async = true;
    s.onload = () => (window.Plaid ? ok(window.Plaid) : falha(new Error("PLAID_SCRIPT")));
    s.onerror = () => { carregando = null; falha(new Error("PLAID_SCRIPT")); };
    document.head.appendChild(s);
  }));
}

// Abre o Link. Resolve { ok: true, publicToken, instituicao } ou { ok: false, codigo }
export async function abrirLink({ token, modo, conexao = null, receivedRedirectUri = null }) {
  try { sessionStorage.setItem(CHAVE, JSON.stringify({ token, modo, conexao, em: Date.now() })); } catch { /* aba sem armazenamento: OAuth não retoma */ }
  const P = await carregarPlaid();
  return new Promise((ok) => {
    let h = null;
    const fim = (r) => { try { sessionStorage.removeItem(CHAVE); } catch { /* nada */ } try { h?.destroy?.(); } catch { /* nada */ } ok(r); };
    h = P.create({
      token, ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: (publicToken, meta) => fim({ ok: true, publicToken, instituicao: meta?.institution ? { id: meta.institution.institution_id, nome: meta.institution.name } : null }),
      onExit: (erro) => fim({ ok: false, codigo: erro?.error_code || null }),
    });
    h.open();
  });
}

// Retorno do OAuth: há um Link pendente nesta aba e a URL trouxe oauth_state_id?
export function linkPendente(url = location.href) {
  if (!new URL(url).searchParams.get("oauth_state_id")) return null;
  try {
    const p = JSON.parse(sessionStorage.getItem(CHAVE) || "null");
    return p && p.token && Date.now() - p.em < 30 * 60 * 1000 ? { ...p, receivedRedirectUri: url } : null;
  } catch { return null; }
}
