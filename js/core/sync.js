// =========================================================
// SINCRONIZAÇÃO — carrega e salva a carteira no Supabase com VERSÃO.
// · Cada gravação diz em que versão do banco este aparelho se baseou; se
//   outro aparelho (ou outra aba) gravou antes, o banco recusa e devolve a
//   versão atual: juntamos as alterações (mesclar.js) e gravamos de novo.
// · O que ainda não foi enviado fica marcado (pendente) e é reenviado ao
//   voltar a internet, ao voltar para a aba e a cada 30 s enquanto falhar.
// · Ao voltar para a aba sem nada pendente, busca a versão nova do banco.
// · Ao sair com tudo enviado, a cópia deste aparelho é apagada.
// =========================================================
import { AMBIENTE } from "../config/ambiente.js";
import { backend, configurado } from "./backend.js";
import { load, save, vazioState, loadSinc, saveSinc, apagarLocal } from "./store.js";
import { mesclar } from "./mesclar.js";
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

const copia = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const sincDe = (ctx) => ctx.sinc || (ctx.sinc = { versao: 0, base: null, pendente: false });
const guardarSinc = (ctx) => saveSinc(ctx.userId, ctx.sinc);

// Uma mudança feita neste aparelho (chamada pelo ctx.persist)
export function mudou(ctx) {
  if (!ctx.userId || ctx.pronta !== ctx.userId) return;
  ctx.state.updatedAt = Date.now();
  save(ctx.state, ctx.userId);
  sincDe(ctx).pendente = true; guardarSinc(ctx);
  agendar(ctx);
}

// Grava a carteira da conta que estava aberta QUANDO a gravação começou.
// Só depois de a carteira ter sido conferida com o banco (ctx.sincronizada):
// nunca grava uma carteira vazia por cima da do banco durante a abertura.
async function escrever(ctx) {
  const id = ctx.userId, g = geracao;
  if (!id || ctx.sincronizada !== id) return;
  if (writing) { again = true; return; }
  writing = true;
  try {
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      const sinc = sincDe(ctx);
      const enviado = copia(ctx.state);
      const r = await backend.salvar(id, enviado, sinc.versao || 0);
      if (g !== geracao) return;
      if (r.ok) {
        // Gravou. Se mudou algo enquanto enviava, continua pendente.
        const mudouDurante = (ctx.state.updatedAt || 0) !== (enviado.updatedAt || 0);
        ctx.sinc = { versao: r.versao ?? sinc.versao, base: enviado, pendente: mudouDurante };
        guardarSinc(ctx);
        setStatus(ctx, "cloud");
        falhas = 0;
        if (mudouDurante) agendar(ctx);
        return;
      }
      // Conflito: outro aparelho gravou antes. Junta e tenta de novo.
      const { dados, conflitos } = mesclar(sinc.base, ctx.state, r.dados);
      ctx.state = copia(dados);
      save(ctx.state, id);
      ctx.sinc = { versao: r.versao || 0, base: copia(r.dados), pendente: true };
      guardarSinc(ctx);
      ctx.juntou = (ctx.juntou || 0) + 1;
      if (conflitos.length) console.info("juntei alterações; mesmo campo nos dois aparelhos:", conflitos.length);
      // Um erro ao desenhar a tela nunca pode impedir a gravação
      try { ctx.rerender(); } catch (e) { console.error("tela", e && e.message); }
    }
    throw new Error("muitas gravações ao mesmo tempo; tento de novo em instantes");
  } catch (err) {
    console.error("salvar", err && err.message);
    if (g === geracao) { ctx.erro = err && err.message; setStatus(ctx, "error"); novaTentativa(ctx, g); }
  } finally {
    writing = false;
    if (again) { again = false; if (g === geracao) escrever(ctx); }
    if (g === geracao && ctx.juntou) { ctx.juntou = 0; toast("Juntei alterações feitas em outro aparelho ✓"); }
  }
}

// Depois de uma falha: tenta de novo em 3 s, 10 s e depois a cada 30 s (a rede pode
// demorar a voltar mesmo depois do aviso "online")
let falhas = 0, retry = null;
function novaTentativa(ctx, g) {
  clearTimeout(retry);
  const espera = [3000, 10000][falhas] || 30000;
  falhas++;
  retry = setTimeout(() => { if (g === geracao && ctx.sinc && ctx.sinc.pendente) escrever(ctx); }, espera);
}

// Reenvio e atualização automáticos (uma vez por página)
let vigia = null;
function vigiar(ctx) {
  if (vigia || typeof window === "undefined") return;
  const tentar = () => { if (ctx.userId && ctx.sinc && ctx.sinc.pendente) escrever(ctx); };
  window.addEventListener("online", tentar);
  const voltou = () => { if (document.visibilityState === "visible") atualizarDoBanco(ctx); };
  document.addEventListener("visibilitychange", voltou);
  window.addEventListener("focus", voltou);
  vigia = setInterval(() => { if (ctx.sync === "error") tentar(); }, 30000);
}

// Voltou para a aba: se não há nada pendente e o banco tem versão nova, busca
export async function atualizarDoBanco(ctx) {
  const id = ctx.userId, g = geracao;
  if (!id || ctx.sincronizada !== id || writing) return;
  const sinc = sincDe(ctx);
  if (sinc.pendente) return escrever(ctx);
  try {
    const v = await backend.versaoNoBanco();
    if (g !== geracao || v == null || v === sinc.versao) return;
    const remoto = await backend.carregar();
    if (g !== geracao || !remoto || sincDe(ctx).pendente) return;
    ctx.state = { ...vazioState(), ...copia(remoto.dados) };
    ctx.sinc = { versao: remoto.versao || 0, base: copia(remoto.dados), pendente: false };
    save(ctx.state, id); guardarSinc(ctx);
    setStatus(ctx, "cloud");
    ctx.rerender();
  } catch { /* sem internet: tenta na próxima */ }
}

// Antes de trocar de conta: grava o que estava pendente (da conta anterior,
// com a sessão dela ainda válida) e esquece tudo dela na memória.
const DO_APARELHO = new Set(["seed", "rerender", "persist", "ultimoUsuario", "sync", "link", "loginModo", "indisponivel", "conta", "recuperar", "avisoSaida"]);
export async function limparSessao(ctx) {
  if (timer) { clearTimeout(timer); timer = null; await escrever(ctx); }
  while (writing) await new Promise((r) => setTimeout(r, 50));
  geracao++; again = false; falhas = 0; clearTimeout(retry);
  for (const k of Object.keys(ctx)) if (!DO_APARELHO.has(k)) delete ctx[k];
  ctx.usuario = null; ctx.userId = null; ctx.state = vazioState(); ctx.payday = null;
  ctx.pronta = null; ctx.sincronizada = null; ctx.sinc = null;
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
  ctx.sinc = loadSinc(sessao.id) || { versao: 0, base: null, pendente: false, novo: true };
  ctx.pronta = sessao.id; // a partir daqui as mudanças vão para a cópia local desta conta
  vigiar(ctx);
  try {
    await backend.reivindicar();
    const remoto = await backend.carregar();
    if (g !== geracao) return; // outra conta foi aberta enquanto carregava
    const sinc = ctx.sinc;
    const temLocal = (ctx.state.updatedAt || 0) > 0;
    if (!remoto) {
      // Banco sem carteira: o que houver neste aparelho é enviado (base 0)
      ctx.sinc = { versao: 0, base: null, pendente: temLocal };
    } else if (sinc.novo) {
      // 1ª abertura nesta versão do app: sem base conhecida. Se este aparelho
      // tem algo mais novo que o banco, soma os dois (nada é apagado).
      if (temLocal && (ctx.state.updatedAt || 0) > (remoto.dados.updatedAt || 0)) {
        ctx.state = copia(mesclar(null, ctx.state, remoto.dados).dados);
        ctx.sinc = { versao: remoto.versao || 0, base: copia(remoto.dados), pendente: true };
      } else {
        ctx.state = { ...vazioState(), ...copia(remoto.dados) };
        ctx.sinc = { versao: remoto.versao || 0, base: copia(remoto.dados), pendente: false };
      }
    } else if (sinc.pendente) {
      // Mudanças deste aparelho ainda não enviadas: junta com o banco se ele mudou
      if ((remoto.versao || 0) !== (sinc.versao || 0)) {
        ctx.state = copia(mesclar(sinc.base, ctx.state, remoto.dados).dados);
        ctx.sinc = { versao: remoto.versao || 0, base: copia(remoto.dados), pendente: true };
      }
    } else {
      ctx.state = { ...vazioState(), ...copia(remoto.dados) };
      ctx.sinc = { versao: remoto.versao || 0, base: copia(remoto.dados), pendente: false };
    }
    save(ctx.state, ctx.userId);
    saveSinc(ctx.userId, ctx.sinc);
    ctx.sincronizada = sessao.id;
    // Cópia da versão antiga com alterações não salvas: só volta com prova de dono
    const antigo = recuperarLegado(sessao, ctx.state, remoto && remoto.dados);
    if (antigo) { ctx.state = { ...vazioState(), ...antigo }; save(ctx.state, ctx.userId); ctx.sinc.pendente = true; saveSinc(ctx.userId, ctx.sinc); ctx.recuperado = true; }
    if (ctx.sinc.pendente) await escrever(ctx);
    setStatus(ctx, ctx.sync === "error" ? "error" : "cloud");
  } catch (err) { console.error("carregar", err && err.message); ctx.erro = err && err.message; setStatus(ctx, "error"); }
  if (g !== geracao) return;
  ctx.rerender();
  if (ctx.recuperado) { ctx.recuperado = false; toast("Recuperei alterações deste aparelho que ainda não estavam salvas ✓"); }
}

export async function sairDaConta(ctx) {
  const id = ctx.userId;
  // Envia o que estiver pendente antes de sair
  if (ctx.sinc && ctx.sinc.pendente && ctx.sincronizada === id) { clearTimeout(timer); timer = null; await escrever(ctx); }
  const ficou = !!(ctx.sinc && ctx.sinc.pendente);
  await limparSessao(ctx);
  await backend.sair();
  // Tudo enviado: nada desta conta fica neste aparelho
  if (id && !ficou) apagarLocal(id);
  ctx.avisoSaida = ficou ? "Ficaram alterações deste aparelho que ainda não foram enviadas. Entre de novo com internet para enviá-las." : null;
  ctx.conta = null; ctx.recuperar = false;
  ctx.bank = null; // Bank Connect: dados e liberação são da sessão (a próxima conta pergunta de novo)
}

// Troca de conta neste aparelho (link de e-mail de outra pessoa): guarda o
// que estava pendente, esquece a carteira aberta e sai só daqui.
export async function trocarDeConta(ctx) {
  await limparSessao(ctx);
  await backend.sairLocal();
  ctx.conta = null; ctx.recuperar = false;
  ctx.bank = null;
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
