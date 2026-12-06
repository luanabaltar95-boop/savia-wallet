// =========================================================
// APP — navegação por abas (hash) e ligação entre páginas e estado.
// =========================================================
// 1º: tira da URL os parâmetros dos links de e-mail (antes de tudo)
import { retornoPendente, lerRetorno } from "./core/retornoLink.js";
import { SEED } from "./config/seed.js";
import { vazioState } from "./core/store.js";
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
import { setCiclo, semanaAberta, toISO } from "./core/calendar.js";
import { dataTexto } from "./components/ui.js";
import { renderAjustes } from "./pages/ajustes.js";
import { renderHome } from "./pages/home.js";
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

// Rota: "#pagina/sub" (ex.: #contas/pagar, #hoje/atrasadas). A sub fica em ctx.sub.
function current() {
  const [h, sub] = location.hash.slice(1).split("/");
  ctx.sub = sub || "";
  if (h === "compartilhado") return "dividir"; // nomes antigos
  if (h === "lyft") return "extra-lyft";
  if (h === "gastos") { ctx.sub = "gastos"; return "contas"; } // Gastos fica em Minhas contas
  if (/^extra-[a-z0-9-]+$/.test(h)) return h;
  return PAGINAS.includes(h) ? h : "home";
}

function render(opts = {}) {
  // Folha de cadastro só existe com uma conta aberta: ao sair ou trocar de conta ela some
  // antes de qualquer tela (o rascunho é da conta anterior e não pode aparecer no login)
  if (document.getElementById("cadastro") && (!ctx.usuario || !ctx.cadastro)) { ctx.cadastro = null; desenharCadastro(ctx); }
  // Produção sem configuração ou sem serviço: tela segura, sem operações
  if (AMBIENTE.nome === "indisponivel" || ctx.indisponivel) return renderIndisponivel(main, nav);
  // Cadeado: carregando a conta → espera; sem usuário → criar; sem sessão → entrar
  // Links de e-mail e contas por configurar vêm antes de qualquer página
  if (ctx.link) { nav.hidden = true; return renderLink(main, ctx); }
  if (ctx.recuperar) { nav.hidden = true; return renderNovaSenha(main, ctx); }
  if (ctx.conta) { nav.hidden = true; return renderConta(main, ctx); }
  if (!ctx.usuario) {
    nav.hidden = true;
    if (ctx.sync === "loading") { main.innerHTML = `<p class="foot">Carregando…</p>`; return; }
    return renderLogin(main, ctx);
  }
  nav.hidden = false;
  let page = current();
  // Página de um módulo desligado: volta para a Home
  if (!paginaLiberada(ctx.state, page.startsWith("extra-") ? "extra" : page)) page = "home";
  setSimbolo(prepararSimbolos(ctx.state)); // código (USD, BRL…) quando há mais de uma moeda
  ctx.seed = getSeed(ctx.state);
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
  renderNav(nav, page, ctx.menuAberto, ctx.state);
  // Página atual no <main> (o CSS usa para as colunas no desktop)
  main.dataset.pagina = `${page}${ctx.sub ? `/${ctx.sub}` : ""}`;

  // Primeira vez: monto o app com poucas perguntas
  if (page === "home" && precisaComecar(ctx)) { nav.hidden = true; renderComecar(main, ctx); }
  else if (page === "home") renderHome(main, ctx);
  else if (page === "hoje") renderHoje(main, ctx);
  else if (page === "dividas") renderDividas(main, ctx);
  else if (page === "extra" || page.startsWith("extra-")) renderExtra(main, ctx, page);
  else if (page === "planejar") renderPlanejar(main, ctx);
  else if (page === "contas") renderContas(main, ctx);
  else if (page === "dividir") renderDividir(main, ctx);
  else if (page === "ajustes") renderAjustes(main, ctx);
  else renderEmBreve(main, page);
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
window.addEventListener("hashchange", () => {
  // Link de e-mail colado nesta mesma aba (só o # mudou): recarrega para ser
  // capturado e limpo antes do roteamento, como numa abertura normal
  if (lerRetorno(location.href)) return location.reload();
  ctx.menuAberto = false; render(); window.scrollTo(0, 0);
});

// "Mais" (páginas): abre/fecha sem redesenhar a página
const menu = (estado) => {
  ctx.menuAberto = estado;
  renderNav(nav, current(), estado, ctx.state);
  const alvo = estado && nav.querySelector(".menu-sheet .menu-item");
  if (alvo) alvo.focus();
  else if (!estado && ctx.voltarFoco) { nav.querySelector(`#${ctx.voltarFoco}`)?.focus(); }
};
nav.addEventListener("click", (e) => {
  // não deixa o clique chegar ao "fechar ao tocar fora" (o botão é redesenhado)
  if (e.target.closest("#mais, [data-close]")) e.stopPropagation();
  if (e.target.closest("#mais")) { ctx.voltarFoco = "mais"; menu(ctx.menuAberto === "mais" ? false : "mais"); }
  else if (e.target.closest("[data-close]")) menu(false);
});
// Botões de qualquer página que abrem um cadastro: data-cadastro="gasto|pagar|banco|cartao"
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-cadastro]");
  if (!b || !ctx.usuario) return;
  e.preventDefault();
  abrirCadastro(ctx, b.dataset.cadastro, { categoria: b.dataset.cat || undefined, cartao: b.dataset.cartao || undefined, vence: b.dataset.vence || undefined });
});
document.addEventListener("click", (e) => {
  if (ctx.menuAberto && !e.target.closest("#nav")) { ctx.menuAberto = false; renderNav(nav, current(), false, ctx.state); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ctx.menuAberto) menu(false); });
render();
if (AMBIENTE.nome !== "indisponivel") iniciar(ctx);
