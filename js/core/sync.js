// =========================================================
// SINCRONIZAÇÃO — carrega e salva a carteira no Supabase.
// Vale a versão mais recente (updatedAt). Cópia local para abrir rápido.
// =========================================================
import { AMBIENTE } from "../config/ambiente.js";
import { backend, configurado } from "./backend.js";
import { load, save, vazioState } from "./store.js";
import { prepararLink } from "./link.js";
import { recuperarLegado } from "./legado.js";
import { setCiclo } from "./calendar.js";
import { setSimbolo } from "./format.js";
import { toast } from "../components/ui.js";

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

// Cada conta aberta é uma "sessão" do app. Trocar de conta muda o número e
// nada da anterior (gravação, cotação, publicação) mexe na nova.
let geracao = 0;
export const sessaoDoApp = () => geracao;

// Grava a carteira da conta que estava aberta QUANDO a gravação começou.
// Só depois de a carteira ter sido conferida com o banco (ctx.sincronizada):
// nunca grava uma carteira vazia por cima da do banco durante a abertura.
async function escrever(ctx) {
  const id = ctx.userId, st = ctx.state, g = geracao;
  if (!id || ctx.sincronizada !== id) return;
  if (writing) { again = true; return; }
  writing = true;
  try { await backend.salvar(id, st); if (g === geracao) setStatus(ctx, "cloud"); }
  catch (err) { console.error("salvar", err && err.message); if (g === geracao) { ctx.erro = err && err.message; setStatus(ctx, "error"); } }
  finally { writing = false; if (again) { again = false; if (g === geracao) escrever(ctx); } }
}

// Antes de trocar de conta: grava o que estava pendente (da conta anterior,
// com a sessão dela ainda válida) e esquece tudo dela na memória.
const DO_APARELHO = new Set(["seed", "rerender", "persist", "ultimoUsuario", "sync", "link", "loginModo", "indisponivel", "conta", "recuperar"]);
export async function limparSessao(ctx) {
  if (timer) { clearTimeout(timer); timer = null; await escrever(ctx); }
  while (writing) await new Promise((r) => setTimeout(r, 50));
  geracao++; again = false;
  for (const k of Object.keys(ctx)) if (!DO_APARELHO.has(k)) delete ctx[k];
  ctx.usuario = null; ctx.userId = null; ctx.state = vazioState(); ctx.payday = null;
  ctx.pronta = null; ctx.sincronizada = null;
  setCiclo(); setSimbolo();
}

export function agendar(ctx) {
  clearTimeout(timer);
  timer = setTimeout(() => escrever(ctx), DEBOUNCE);
}

// Depois do login: confere o perfil (@) e carrega a carteira da pessoa
export async function abrirCarteira(ctx, sessao) {
  await limparSessao(ctx);
  ctx.userId = sessao.id;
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
  const g = geracao;
  ctx.state = load(sessao.id);
  ctx.pronta = sessao.id; // a partir daqui as mudanças vão para a cópia local desta conta
  try {
    await backend.reivindicar();
    const remoto = await backend.carregar();
    if (g !== geracao) return; // outra conta foi aberta enquanto carregava
    if (remoto && (remoto.updatedAt || 0) >= (ctx.state.updatedAt || 0)) { ctx.state = { ...ctx.state, ...remoto }; save(ctx.state, ctx.userId); }
    ctx.sincronizada = sessao.id;
    // Cópia da versão antiga com alterações não salvas: só volta com prova de dono
    const antigo = recuperarLegado(sessao, ctx.state, remoto);
    if (antigo) { ctx.state = { ...vazioState(), ...antigo }; save(ctx.state, ctx.userId); ctx.recuperado = true; }
    if ((ctx.state.updatedAt || 0) > ((remoto && remoto.updatedAt) || 0)) await escrever(ctx);
    setStatus(ctx, "cloud");
  } catch (err) { console.error("carregar", err && err.message); ctx.erro = err && err.message; setStatus(ctx, "error"); }
  if (g !== geracao) return;
  ctx.rerender();
  if (ctx.recuperado) { ctx.recuperado = false; toast("Recuperei alterações deste aparelho que ainda não estavam salvas ✓"); }
}

export async function sairDaConta(ctx) {
  await limparSessao(ctx);
  await backend.sair();
  ctx.conta = null; ctx.recuperar = false;
}

// Troca de conta neste aparelho (link de e-mail de outra pessoa): guarda o
// que estava pendente, esquece a carteira aberta e sai só daqui.
export async function trocarDeConta(ctx) {
  await limparSessao(ctx);
  await backend.sairLocal();
  ctx.conta = null; ctx.recuperar = false;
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
