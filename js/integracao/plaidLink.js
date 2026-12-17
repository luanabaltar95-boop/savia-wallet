// =========================================================
// Plaid Link no navegador — carregado SÓ quando a pessoa toca em "Conectar"/"Reconectar".
// A senha do banco é digitada na tela da Plaid/do banco; a Savia nunca a vê.
// O link_token vem da função `banco` (servidor); o public_token volta para ela.
// OAuth: o banco devolve a pessoa para /contas/bancos?oauth_state_id=…; o Link é reaberto
// com o mesmo link_token e a URL recebida. No celular o banco (app ou Safari) pode devolver numa
// ABA NOVA: por isso o pedido pendente fica no localStorage deste site por no máximo 30 minutos
// (link_token sozinho não dá acesso a dados; é apagado ao terminar) — com a vaga reservada (0017).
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
const guardar = (v) => { for (const s of [localStorage, sessionStorage]) { try { s.setItem(CHAVE, v); } catch { /* sem armazenamento */ } } };
const apagar = () => { for (const s of [localStorage, sessionStorage]) { try { s.removeItem(CHAVE); } catch { /* nada */ } } };
const ler = () => { for (const s of [sessionStorage, localStorage]) { try { const v = s.getItem(CHAVE); if (v) return JSON.parse(v); } catch { /* nada */ } } return null; };

export async function abrirLink({ token, modo, conexao = null, vaga = null, receivedRedirectUri = null, em = null }) {
  // Retomada do OAuth mantém a hora do início (o limite de 30 minutos não se renova)
  guardar(JSON.stringify({ token, modo, conexao, vaga, em: em || Date.now() }));
  const P = await carregarPlaid();
  return new Promise((ok) => {
    let h = null;
    const fim = (r) => { apagar(); try { h?.destroy?.(); } catch { /* nada */ } ok(r); };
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
  const p = ler();
  if (p && p.token && Date.now() - p.em < 30 * 60 * 1000) return { ...p, receivedRedirectUri: url };
  if (p) apagar(); // vencido: a reserva de vaga (se houver) fica com o servidor até a dona conferir
  return null;
}
