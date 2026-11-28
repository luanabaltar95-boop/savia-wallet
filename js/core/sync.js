// =========================================================
// SINCRONIZAÇÃO — carrega e salva a carteira no Supabase.
// Vale a versão mais recente (updatedAt). Cópia local para abrir rápido.
// =========================================================
import { AMBIENTE } from "../config/ambiente.js";
import { backend, configurado } from "./backend.js";
import { load, save, vazioState } from "./store.js";
import { prepararLink } from "./link.js";

const DEBOUNCE = 800;
let timer = null, writing = false, again = false;

function setStatus(ctx, s) {
  if (ctx.sync === s) return;
  const carregava = ctx.sync === "loading";
  ctx.sync = s;
  if (carregava) return ctx.rerender();
  const el = document.getElementById("sync-note");
  if (el) el.outerHTML = syncNote(ctx);
}

async function escrever(ctx) {
  if (!ctx.userId) return;
  if (writing) { again = true; return; }
  writing = true;
  try { await backend.salvar(ctx.userId, ctx.state); setStatus(ctx, "cloud"); }
  catch (err) { console.error("salvar", err && err.message); ctx.erro = err && err.message; setStatus(ctx, "error"); }
  finally { writing = false; if (again) { again = false; escrever(ctx); } }
}

export function agendar(ctx) {
  clearTimeout(timer);
  timer = setTimeout(() => escrever(ctx), DEBOUNCE);
}

// Depois do login: confere o perfil (@) e carrega a carteira da pessoa
export async function abrirCarteira(ctx, sessao) {
  ctx.userId = sessao.id;
  ctx.usuario = null;
  ctx.state = vazioState();
  ctx.payday = null;
  // 1) Perfil: o @ do banco é a fonte. Conta sem perfil (convite, cadastro
  //    incompleto) → tela "Configurar minha conta" antes de abrir qualquer dado.
  //    Convite: a senha também é definida nessa tela.
  const anterior = ctx.conta || {};
  let perfil;
  try { perfil = await backend.meuPerfil(); } catch { perfil = undefined; }
  if (perfil === null) {
    let st = "invalido";
    if (sessao.usuario) { try { st = await backend.garantirPerfil(sessao.usuario); } catch { st = "invalido"; } }
    if (st === "ok" || st === "ja_tem") perfil = { usuario: sessao.usuario };
    else {
      ctx.conta = { ...anterior, email: sessao.email || anterior.email || "", sugestao: st === "em_uso" ? "" : (sessao.usuario || ""), emUso: st === "em_uso", perfil: true };
      ctx.sync = "cloud";
      return ctx.rerender();
    }
  }
  if (anterior.senha) {
    ctx.conta = { ...anterior, email: sessao.email || anterior.email || "", perfil: false, usuario: (perfil && perfil.usuario) || sessao.usuario };
    ctx.sync = "cloud";
    return ctx.rerender();
  }
  ctx.conta = null;
  // Sem rede: abre com o @ guardado na conta (a cópia local é pelo id)
  const usuario = (perfil && perfil.usuario) || sessao.usuario;
  if (!usuario) { ctx.sync = "error"; ctx.erro = null; ctx.userId = null; return ctx.rerender(); }
  ctx.usuario = usuario;
  ctx.perfilStatus = "ok";
  ctx.state = load(sessao.id);
  try {
    await backend.reivindicar();
    const remoto = await backend.carregar();
    if (remoto && (remoto.updatedAt || 0) >= (ctx.state.updatedAt || 0)) { ctx.state = { ...ctx.state, ...remoto }; save(ctx.state, ctx.userId); }
    else if ((ctx.state.updatedAt || 0) > ((remoto && remoto.updatedAt) || 0)) await escrever(ctx);
    setStatus(ctx, "cloud");
  } catch (err) { console.error("carregar", err && err.message); ctx.erro = err && err.message; setStatus(ctx, "error"); }
  ctx.rerender();
}

export async function sairDaConta(ctx) {
  if (timer) { clearTimeout(timer); timer = null; await escrever(ctx); }
  await backend.sair();
  ctx.usuario = null; ctx.userId = null; ctx.conta = null; ctx.state = vazioState();
}

// Troca de conta neste aparelho (link de e-mail de outra pessoa): guarda o
// que estava pendente, esquece a carteira aberta e sai só daqui.
export async function trocarDeConta(ctx) {
  if (timer) { clearTimeout(timer); timer = null; await escrever(ctx); }
  await backend.sairLocal();
  ctx.usuario = null; ctx.userId = null; ctx.conta = null; ctx.state = vazioState(); ctx.payday = null;
}

export async function iniciar(ctx) {
  ctx.sync = "loading";
  if (!configurado()) return setStatus(ctx, "config");
  // Chegou por um link de e-mail: a tela do link decide o que abrir
  if (ctx.link) { ctx.sync = "cloud"; await prepararLink(ctx); return ctx.rerender(); }
  try {
    const s = await backend.sessao();
    if (s) await abrirCarteira(ctx, s);
    setStatus(ctx, "cloud");
  } catch {
    setStatus(ctx, "error");
    // Produção sem o serviço de login: tela de indisponível (nada de demo, nada apagado)
    if (AMBIENTE.nome === "production" && !ctx.usuario) ctx.indisponivel = true;
  }
  ctx.rerender();
}

export function syncNote(ctx) {
  if (ctx.sync === "error") return `<p class="foot" id="sync-note">Não consegui falar com o servidor agora. Está salvo neste aparelho.${ctx.erro ? `<br><small>${String(ctx.erro).replace(/[<>&]/g, "")}</small>` : ""}</p>`;
  return `<span id="sync-note" hidden></span>`;
}
