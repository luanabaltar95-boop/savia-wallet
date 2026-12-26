// =========================================================
// APP — navegação (URLs limpas: core/rotas.js) e ligação entre páginas e estado.
// =========================================================
// 1º: tira da URL os parâmetros dos links de e-mail (antes de tudo)
import { definirFuso, fusoDe } from "./core/fuso.js";
import { retornoPendente, lerRetorno } from "./core/retornoLink.js";
import { SEED } from "./config/seed.js";
import { vazioState } from "./core/store.js";
import { vincularBanco } from "./financeiro/fonteBanco.js";
import { renderHoje } from "./pages/hoje.js";
import { renderEmBreve } from "./pages/emBreve.js";
import { renderDividas } from "./pages/dividas.js";
import { renderExtra } from "./pages/extra.js";
import { renderContas } from "./pages/contas.js";
import { renderPlanejar } from "./pages/planejar.js";
import { renderDividir } from "./pages/dividir.js";
import { invalidate } from "./core/plan.js";
import { iniciar, mudou } from "./core/sync.js";
import { getSeed } from "./core/config.js";
import { setSimbolo } from "./core/format.js";
import { prepararSimbolos, atualizarMercado } from "./core/cambio.js";
import { setCiclo, semanaAberta, toISO, pagamentoSeguinte } from "./core/calendar.js";
import { dataTexto } from "./components/ui.js";
import { renderAjustes } from "./pages/ajustes.js";
import { renderHome } from "./pages/home.js";
import { perfilHtml } from "./components/perfil.js";
import { renderLogin, renderNovaSenha } from "./pages/login.js";
import { renderNav, PAGINAS } from "./components/nav.js";
import { paginaLiberada } from "./core/modulos.js";
import { renderComecar, precisaComecar } from "./pages/comecar.js";
import { AMBIENTE } from "./config/ambiente.js";
import { renderIndisponivel } from "./pages/indisponivel.js";
import { renderLink } from "./pages/linkEmail.js";
import { renderConta } from "./pages/conta.js";
import { linkDe } from "./core/link.js";
import { abrirCadastro, desenharCadastro } from "./pages/cadastros.js";
import { rotaAtual, migrarHash, ir, tituloDe, rotaDe, rotaDoHash } from "./core/rotas.js";

// Link antigo com # (#hoje, #ajustes/ciclo): vira /hoje, /ajustes/ganhos (os tokens de e-mail já saíram da URL)
migrarHash();

// Usuário logado (Supabase) e a carteira dele — preenchidos em iniciar()
let ultimo = "";
try { ultimo = localStorage.getItem("savia-wallet-ultimo") || ""; } catch { /* nada */ }
const ctx = { seed: SEED, usuario: null, userId: null, state: vazioState(), payday: null, ultimoUsuario: ultimo, link: linkDe(retornoPendente()) };
ctx.persist = () => {
  // Só depois que a carteira desta conta foi aberta (nunca na troca de conta)
  if (!ctx.userId || ctx.pronta !== ctx.userId) return;
  invalidate(ctx.state);
  mudou(ctx); // grava neste aparelho, marca pendente e agenda o envio com versão
};

const main = document.getElementById("main");
// Fora da produção, uma faixa deixa claro que os dados são de teste
if (AMBIENTE.nome !== "production" && AMBIENTE.nome !== "indisponivel") {
  const f = document.createElement("div");
  f.className = "faixa-ambiente";
  f.textContent = AMBIENTE.nome === "demo" ? `Teste · dados fictícios${AMBIENTE.semApi ? " · sem /api" : ""}` : "Preview · banco de teste";
  document.body.prepend(f);
  document.body.classList.add("com-faixa");
}
const nav = document.getElementById("nav");

// Rota: "/pagina/sub" (ex.: /contas/pagar, /hoje/atrasadas). A sub fica em ctx.sub.
// Telas públicas (/login, /signup, /forgot-password…) ficam em ctx.publica.
function current() {
  const { rota, publica } = rotaAtual();
  ctx.publica = publica || null;
  ctx.naoEncontrada = false;
  const [h, sub] = rota.split("/");
  ctx.sub = sub || "";
  if (!h) return "hoje";
  // PE-004: a Home virou Evoluir (a jornada); a página inicial é o Hoje
  if (h === "home") { ir(ctx.sub ? `evoluir/${ctx.sub}` : "hoje", { substituir: true }); return current(); }
  if (h === "compartilhado") return "dividir"; // nomes antigos
  if (h === "lyft") return "extra-lyft";
  if (h === "gastos") { ctx.sub = "gastos"; return "contas"; } // Gastos fica em Minhas contas
  if (/^extra-[a-z0-9-]+$/.test(h)) return h;
  if (PAGINAS.includes(h)) return h;
  ctx.naoEncontrada = true;
  return "hoje";
}
const MODOS_LOGIN = ["entrar", "criar", "esqueci"];

function render(opts = {}) {
  // Folha de cadastro só existe com uma conta aberta: ao sair ou trocar de conta ela some
  // antes de qualquer tela (o rascunho é da conta anterior e não pode aparecer no login)
  if (document.getElementById("cadastro") && (!ctx.usuario || !ctx.cadastro)) { ctx.cadastro = null; desenharCadastro(ctx); }
  // Produção sem configuração ou sem serviço: tela segura, sem operações
  if (AMBIENTE.nome === "indisponivel" || ctx.indisponivel) return renderIndisponivel(main, nav);
  // Cadeado: carregando a conta → espera; sem usuário → criar; sem sessão → entrar
  // Links de e-mail e contas por configurar vêm antes de qualquer página
  if (ctx.link) { nav.hidden = true; document.title = "Savia"; return renderLink(main, ctx); }
  if (ctx.recuperar) { nav.hidden = true; document.title = tituloDe("nova-senha"); return renderNovaSenha(main, ctx); }
  if (ctx.conta) { nav.hidden = true; document.title = "Savia"; return renderConta(main, ctx); }
  let page = current();
  if (!ctx.usuario) {
    nav.hidden = true;
    if (ctx.sync === "loading") { main.innerHTML = `<p class="foot">Carregando…</p>`; return; }
    // O endereço diz qual tela de acesso (/login, /signup, /forgot-password). Página protegida
    // (/dividir…) mostra o login e fica no endereço: depois de entrar, abre a página pedida.
    if (MODOS_LOGIN.includes(ctx.publica)) ctx.loginModo = ctx.publica;
    document.title = tituloDe(ctx.loginModo || "entrar");
    return renderLogin(main, ctx);
  }
  // Com sessão: telas de acesso e a raiz levam para /hoje
  if (ctx.publica || location.pathname === "/") { ir("hoje", { substituir: true }); page = current(); }
  nav.hidden = false;
  // Página de um módulo desligado: volta para o Hoje
  if (!paginaLiberada(ctx.state, page.startsWith("extra-") ? "extra" : page)) page = "hoje";
  definirFuso(fusoDe(ctx.state)); // fuso financeiro da pessoa ("que dia é hoje")
  setSimbolo(prepararSimbolos(ctx.state)); // código (USD, BRL…) quando há mais de uma moeda
  ctx.seed = getSeed(ctx.state);
  vincularBanco(ctx.state, ctx.bank && ctx.bank.dados); // FC-001: toda página lê o mesmo saldo do banco
  atualizarMercado(ctx);
  // Contas no dia do pagamento (ciclo "11 a 17"): vale a partir do ciclo aberto quando a
  // carteira abre pela primeira vez com esta versão; semanas anteriores continuam como eram.
  if (ctx.userId && ctx.pronta === ctx.userId && !(ctx.state.cicloContas && ctx.state.cicloContas.desde)) {
    setCiclo(ctx.seed.ciclo);
    ctx.state.cicloContas = { desde: toISO(semanaAberta(ctx.state)) };
    ctx.persist();
  }
  const cicloCompleto = { ...(ctx.seed.ciclo || {}), contasDesde: (ctx.state.cicloContas || {}).desde || null };
  // Ciclo de pagamento: se mudou, volta para o próximo pagamento
  const assinatura = JSON.stringify(cicloCompleto);
  if (assinatura !== ctx.cicloAtual) {
    setCiclo(cicloCompleto);
    if (ctx.cicloAtual) ctx.payday = semanaAberta(ctx.state);
    ctx.cicloAtual = assinatura;
  }
  if (!ctx.payday) ctx.payday = semanaAberta(ctx.state);
  // FC-001 (F6): entrada fixa só vira recebida quando confirmada, a partir do PRÓXIMO ciclo depois
  // de a carteira abrir com esta versão. Gravado uma vez (reexecutável); ciclos anteriores não mudam.
  if (ctx.userId && ctx.pronta === ctx.userId && !(ctx.state.fc001 && ctx.state.fc001.desde)) {
    ctx.state.fc001 = { desde: toISO(pagamentoSeguinte(semanaAberta(ctx.state))), em: Date.now() };
    ctx.persist();
  }
  renderNav(nav, page);
  // Página atual no <main> (o CSS usa para as colunas no desktop)
  main.dataset.pagina = `${page}${ctx.sub ? `/${ctx.sub}` : ""}`;
  document.title = tituloDe(ctx.naoEncontrada ? "naoEncontrada" : main.dataset.pagina);
  if (ctx.naoEncontrada) {
    main.innerHTML = `<section class="card nao-encontrada"><h1>Página não encontrada</h1><p class="hint">Este endereço não existe no app.</p><a class="btn primary" href="/hoje">Ir para o Hoje</a></section>`;
    return;
  }

  // Primeira vez: monto o app com poucas perguntas
  if (page === "hoje" && precisaComecar(ctx)) { nav.hidden = true; renderComecar(main, ctx); }
  else if (page === "evoluir") renderHome(main, ctx);
  else if (page === "hoje") renderHoje(main, ctx);
  else if (page === "dividas") renderDividas(main, ctx);
  else if (page === "extra" || page.startsWith("extra-")) renderExtra(main, ctx, page);
  else if (page === "planejar") renderPlanejar(main, ctx);
  else if (page === "contas") renderContas(main, ctx);
  else if (page === "dividir") renderDividir(main, ctx);
  else if (page === "ajustes") renderAjustes(main, ctx);
  else renderEmBreve(main, page);
  // Perfil e Ajustes do aplicativo: canto superior direito de toda página (menos na própria)
  if (!nav.hidden && !(page === "ajustes" && ["perfil", ""].includes(ctx.sub)) && !main.querySelector(".perfil-topo")) main.insertAdjacentHTML("afterbegin", perfilHtml(ctx));
  // Folha de cadastro aberta: continua aberta (e com o que já foi digitado) em qualquer redesenho
  if (!!ctx.cadastro !== !!document.getElementById("cadastro")) desenharCadastro(ctx);

  if (opts.focus) {
    const el = document.getElementById(opts.focus);
    if (el) { el.focus(); const v = el.value; el.value = ""; el.value = v; }
  }
}

ctx.rerender = render;

// Campos de data: atualiza o texto exibido e abre o seletor ao tocar
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.matches && el.matches('input[type="date"]')) {
    const d = el.closest(".date-wrap")?.querySelector(".date-display");
    if (d) d.textContent = dataTexto(el.value);
  }
});
document.addEventListener("click", (e) => {
  const el = e.target;
  if (el.matches && el.matches('.date-wrap input[type="date"]')) { try { el.showPicker(); } catch { /* sem suporte */ } }
});
// Links "abrir a seção X de Ajustes" de qualquer página
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("[data-abrir-sec]");
  if (a) ctx.openSec = a.dataset.abrirSec;
}, true);
// Trocou de página (link, voltar/avançar, ir()): redesenha do topo
const navegou = () => { render(); window.scrollTo(0, 0); };
window.addEventListener("popstate", navegou);
window.addEventListener("savia:rota", navegou);
window.addEventListener("hashchange", () => {
  // Link de e-mail colado nesta mesma aba (só o # mudou): recarrega para ser
  // capturado e limpo antes do roteamento, como numa abertura normal
  if (lerRetorno(location.href)) return location.reload();
  // #rota antiga digitada ou colada: vira o caminho novo
  if (migrarHash()) navegou();
});
// Links internos (<a href="/hoje">): navegam sem recarregar. Nova aba, download e
// teclas de modificação seguem o comportamento normal do navegador.
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest("a[href]");
  if (!a || a.target || a.hasAttribute("download")) return;
  const href = a.getAttribute("href");
  let rota = null;
  if (href.startsWith("#")) rota = rotaDoHash(href);
  else if (href.startsWith("/") && !href.startsWith("//")) {
    const u = new URL(href, location.origin);
    if (/\.[a-z0-9]+$/i.test(u.pathname) || u.pathname.startsWith("/api/")) return; // arquivo ou API
    const r = rotaDe(u.pathname);
    rota = r.publica ? u.pathname : r.rota;
  }
  if (rota === null) return;
  e.preventDefault();
  ir(rota);
});

// Botões de qualquer página que abrem um cadastro: data-cadastro="gasto|pagar|banco|cartao"
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-cadastro]");
  if (!b || !ctx.usuario) return;
  e.preventDefault();
  abrirCadastro(ctx, b.dataset.cadastro, { categoria: b.dataset.cat || undefined, cartao: b.dataset.cartao || undefined, vence: b.dataset.vence || undefined });
});
render();
if (AMBIENTE.nome !== "indisponivel") iniciar(ctx);
