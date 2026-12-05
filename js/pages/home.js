// =========================================================
// PÁGINA HOME — o que merece atenção, em três blocos:
//   1. Objetivo principal (★) com um resumo curto do progresso
//   2. Próximo passo: uma ação concreta que abre o lugar certo
//   3. Jornada: cenário compacto, gatinho, próximo marco e
//      "Ver caminho completo" (#home/caminho)
// Depois, os outros objetivos numa lista curta.
// Tudo vem do Goal Engine e do plano: a Home não calcula nada.
// =========================================================
import { syncNote } from "../core/sync.js";
import { MARCA } from "../config/marca.js";
import { money } from "../core/format.js";
import { esc } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { scene, montarCena } from "../components/scene.js";
import { avaliar, caminho, registrarHistorico } from "../goals/engine.js";
import { migrarSePreciso, todosObjetivos } from "../goals/modelo.js";
import { TIPOS } from "../goals/tipos.js";
import { toISO, semanaAberta } from "../core/calendar.js";
import { recursos } from "../goals/recursos.js";
import { etapaHtml, quandoTexto, fonteTag } from "../components/objetivos.js";
import { contasAtrasadas } from "../core/atrasos.js";
import { buildWeek, allocate, rendaEfetiva } from "../core/plan.js";
import { parte } from "../core/config.js";

const GEAR = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>`;
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

// Carteira sem nada cadastrado (a Hoje usa para o estado vazio)
export const carteiraVazia = (s) => !s.cartoes.length && !s.mensais.length && !s.semanais.length && !s.outras.length && !s.parcelas.length && !s.pontuais.length;

// Primeiro uso: opções em linguagem simples (os mesmos tipos do Goal Engine)
const PRIMEIROS = ["organizar", "dividas", "economizar"];
function semObjetivos(root, ctx) {
  const op = (t) => `<button type="button" class="opcao-ob" data-novo-ob="${t.id}"><span class="ob-ic" aria-hidden="true">${t.icone}</span><span><b>${esc(t.label)}</b><small>${esc(t.desc)}</small></span>${ICO.seta}</button>`;
  root.innerHTML = `
    <header class="page-head home-head">
      <div class="brand"><img class="brand-logo" src="icons/icon-192.png" alt="" width="40" height="40">
        <div><p class="eyebrow">${MARCA}</p><h1>O que eu quero primeiro?</h1></div></div>
      <a class="btn icon" href="#ajustes" aria-label="Ajustes">${GEAR}</a>
    </header>
    <section class="card">
      <p class="hint">Escolho um objetivo. A carteira monta o caminho com os meus dados; depois posso ter outros.</p>
      <div class="opcoes-ob">${PRIMEIROS.map((id) => op(TIPOS.find((t) => t.id === id))).join("")}</div>
      <a class="link-centro" href="#ajustes" data-novo-ob="">Ver todos os objetivos</a>
    </section>
    <section class="card jornada-card">${scene(0)}</section>
    ${syncNote(ctx)}`;
  bindNovoObjetivo(root, ctx);
}

function bindNovoObjetivo(root, ctx) {
  root.querySelectorAll("[data-novo-ob]").forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    ctx.openSec = "objetivo";
    if (b.dataset.novoOb) { ctx.obEdit = `novo:${b.dataset.novoOb}`; ctx.obNovo = false; } else ctx.obNovo = true;
    location.hash = "ajustes/objetivo";
  }));
}

// Resumo curto de um objetivo: uma linha, sem selos repetidos
function resumo(a) {
  const feitas = a.etapas.filter((e) => e.ok).length;
  if (a.emBreve) return "Em breve";
  if (a.continuo) return a.etapas.length ? `${feitas} de ${a.etapas.length} cuidados em dia` : "Faltam dados";
  if (!a.etapas.length) return "Faltam dados para montar o caminho";
  if (!a.atual) return "Alcançado 🎉";
  if (a.tipo === "dividas" && a.valor) return `Faltam ${money(a.valor.falta)} para quitar`;
  if (a.valor && a.valor.alvo > 0) return `${money(a.valor.atual)} de ${money(a.valor.alvo)}`;
  return `Etapa ${feitas + 1} de ${a.etapas.length}`;
}

// Próximo passo: a primeira coisa que falta, na ordem em que mais ajuda.
// Cada passo abre a tela, a seção ou o formulário certo.
function proximoPasso(ctx, a) {
  const { seed, state } = ctx;
  const atr = contasAtrasadas(seed, state);
  if (atr.itens.length) return { eyebrow: "Contas atrasadas", texto: `${plural(atr.itens.length, "conta venceu", "contas venceram")} e ainda não ${atr.itens.length === 1 ? "foi paga" : "foram pagas"} (${money(atr.total, true)}).`, botao: "Revisar contas atrasadas", href: "#hoje/atrasadas", pend: true };
  const dividas = a && a.tipo === "dividas";
  if (dividas && !seed.cartoes.length && !seed.outras.length) return { texto: "Para montar o caminho, preciso dos seus cartões.", botao: "Adicionar meu primeiro cartão", cadastro: "cartao" };
  if (!(state.bancos || []).some((b) => b.banco)) return { texto: "Comece pelo banco onde o dinheiro cai.", botao: "Adicionar banco", cadastro: "banco" };
  if (!["mensais", "semanais", "pontuais"].some((k) => parte(state, k).length)) return { texto: "Cadastre o que você paga (aluguel, celular, assinaturas).", botao: "Adicionar conta a pagar", cadastro: "pagar" };
  if (!((state.config || {}).entradas || []).length && !Object.keys(state.renda || {}).length) return { texto: "Conte quando e quanto você recebe; o plano se monta sozinho.", botao: "Cadastrar meu pagamento", sec: "ciclo" };
  // Contas desta semana que já cabem no dinheiro e ainda não foram marcadas
  const payday = semanaAberta(state);
  const w = buildWeek(seed, state, payday);
  const { cover } = allocate(w, rendaEfetiva(seed, state, w.iso).valor);
  const pagos = (state.pagos || {})[w.iso] || {};
  const pagar = w.ordem.filter((i) => i.acao !== "guardar" && i.grupo !== "vida" && (cover[i.id] || 0) > 0.005 && !pagos[i.id]);
  if (pagar.length) return { texto: `${plural(pagar.length, "conta vence", "contas vencem")} nesta semana. Já pagou alguma?`, botao: "Registrar um pagamento", href: "#hoje/semana" };
  const falta = a && a.faltando && a.faltando[0];
  if (falta) return { texto: `Para calcular melhor: ${falta.label.toLowerCase()}.`, botao: "Completar agora", ...(falta.onde.sec ? { sec: falta.onde.sec } : { href: falta.onde.href }) };
  return { texto: "Tudo o que vence nesta semana está marcado.", botao: "Ver o plano da semana", href: "#hoje" };
}

function passoHtml(p) {
  const btn = p.cadastro ? `<button class="btn primary block" type="button" data-cadastro="${p.cadastro}" id="passo-acao">${esc(p.botao)}</button>`
    : p.sec ? `<a class="btn primary block" href="#ajustes" data-abrir-sec="${p.sec}" id="passo-acao">${esc(p.botao)}</a>`
    : `<a class="btn primary block" href="${p.href}" id="passo-acao">${esc(p.botao)}</a>`;
  return `<section class="card passo-card ${p.pend ? "pendente" : ""}" aria-labelledby="passo-tit">
    <p class="eyebrow" id="passo-tit">${p.pend ? `<span class="pend">${esc(p.eyebrow)}</span>` : "Próximo passo"}</p>
    <p class="passo-txt">${esc(p.texto)}</p>
    ${btn}
  </section>`;
}

// Para onde vai o dinheiro deste período (mesmo plano da Hoje), recolhido
function dinheiroSemana(seed, state) {
  if (!((state.config || {}).entradas || []).length && !Object.keys(state.renda || {}).length) return "";
  const r = recursos(seed, state, semanaAberta(state));
  const linha = (label, v, f, cls = "") => `<li class="${cls}"><span>${esc(label)}</span><b class="num">${money(v, true)}</b>${f ? fonteTag(f) : ""}</li>`;
  return `<details class="card recursos-card"><summary class="card-head"><h2>Dinheiro deste período</h2></summary>
    <ul class="recursos">
      ${linha("Entra", r.entra, r.entraFonte, "forte")}
      ${r.baldes.filter((b) => !["objetivos", "pedidos"].includes(b.id) && b.precisa > 0).map((b) => linha(`− ${b.label}`, b.precisa, "")).join("")}
      ${linha(r.faltaParaObrigacoes > 0 ? "Falta para as contas" : "= Sobra para objetivos", r.faltaParaObrigacoes || r.potencialObjetivos, "", "forte")}
      ${r.objetivos.map((o) => linha(`− ${o.nome}${o.recebe < o.pede - 0.005 ? ` (pede ${money(o.pede, true)})` : ""}`, o.recebe, "")).join("")}
      ${r.baldes.find((b) => b.id === "pedidos").precisa > 0 ? linha("− Pedidos e ocasiões", r.baldes.find((b) => b.id === "pedidos").coberto, "") : ""}
      ${linha("= Livre (vai para a dívida que mais custa)", r.livre, "projecao", "forte")}
      ${linha("Já paguei neste período", r.jaPago, "", "sub")}
      ${r.saldoFonte !== "pendente" ? linha("Nas minhas contas agora", r.saldo, r.saldoFonte, "sub") : ""}
    </ul></details>`;
}

export function renderHome(root, ctx) {
  const { seed, state } = ctx;
  // Carteira antiga: grava os objetivos derivados (sem apagar nada) e
  // tira a foto da semana para o histórico (previsão melhorou/piorou)
  const migrou = migrarSePreciso(state);
  const todos = avaliar(seed, state);
  if (registrarHistorico(state, todos, toISO(semanaAberta(state))) || migrou) ctx.persist();
  const av = todos.filter((a) => !a.emBreve);
  if (!av.length) return semObjetivos(root, ctx);

  // Em vista: o principal (o primeiro) ou o que escolhi na lista
  const um = av.find((a) => a.id === ctx.homeVista) || av[0];
  const ehPrincipal = um === av[0];
  const pausados = todosObjetivos(state).filter((g) => g.status === "pausado").length;

  // Caminho completo: a lista de etapas do objetivo em vista (ou de todos)
  if (ctx.sub === "caminho") return caminhoCompleto(root, ctx, av, um);

  const etapas = um.etapas;
  const p = um.progresso;
  // Percentual do objetivo em vista: o mesmo número que move o gatinho na trilha
  const pct = Math.max(0, Math.min(100, Math.round(p * 100)));
  const prox = um.atual;
  const feliz = ctx.gatoFeliz && Date.now() - ctx.gatoFeliz < 60000;
  if (feliz) ctx.gatoFeliz = null; // pula uma vez, na volta para a Home
  const outros = av.filter((a) => a !== um);

  root.innerHTML = `
    <header class="page-head home-head">
      <div class="brand"><img class="brand-logo" src="icons/icon-192.png" alt="" width="40" height="40">
        <div><p class="eyebrow">${MARCA}</p><h1>Meu caminho</h1></div></div>
      <a class="btn icon" href="#ajustes" aria-label="Ajustes">${GEAR}</a>
    </header>

    <section class="card objetivo-card" aria-labelledby="ob-tit">
      <p class="eyebrow">${ehPrincipal ? `<span class="estrela" aria-hidden="true">${ICO.estrela}</span> Objetivo principal` : "Objetivo"}</p>
      <h2 id="ob-tit" class="ob-titulo">${um.icone} ${esc(um.titulo)}</h2>
      <p class="ob-resumo">${esc(resumo(um))}${um.previsao && um.atual && !um.continuo ? ` · <span class="previsto">previsão ${quandoTexto(um.previsao)}</span>` : ""}</p>
      ${!ehPrincipal ? `<button class="link" type="button" data-vista="">Voltar ao principal</button>` : ""}
    </section>

    ${passoHtml(proximoPasso(ctx, um))}

    <section class="card jornada-card" aria-labelledby="jor-tit">
      <h2 id="jor-tit" class="sr-only">Minha jornada</h2>
      ${scene(p, { feliz })}
      ${etapas.length ? `<div class="jornada-prog">
        <p class="jp-nome">${esc(um.titulo)}</p>
        <p><b class="num">${um.continuo ? `${etapas.filter((e) => e.ok).length} de ${etapas.length}` : `${pct}%`}</b> <span>${um.continuo ? "em dia" : "do objetivo"}</span></p>
        <div class="track" role="progressbar" aria-label="Progresso de ${esc(um.titulo)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${pct}% do objetivo"><div class="fill" style="width:${pct}%"></div></div>
      </div>` : (um.faltando || []).length ? `<div class="jornada-prog falta">
        <p class="jp-nome">${esc(um.titulo)}</p>
        <p class="hint">Para calcular o avanço, falta informar: ${um.faltando.map((f) => f.onde && f.onde.sec ? `<a href="#ajustes" data-abrir-sec="${esc(f.onde.sec)}">${esc(f.label)}</a>` : `<a href="${esc((f.onde && f.onde.href) || "#ajustes")}">${esc(f.label)}</a>`).join(", ")}.</p>
      </div>` : ""}
      <div class="jornada-pe">
        ${prox ? `<p><span class="hint">Próximo marco</span><b>${esc(prox.titulo)}</b>${prox.quando ? `<span class="previsto">previsão ${quandoTexto(prox.quando)}</span>` : `<span class="hint">sem previsão ainda</span>`}</p>`
          : `<p><b>${etapas.length ? (um.continuo ? "Tudo em dia ✓" : "Objetivo alcançado 🎉") : "Sem etapas ainda"}</b></p>`}
        ${etapas.length ? `<a class="link-jornada" href="#home/caminho">Ver caminho completo ${ICO.seta}</a>` : ""}
      </div>
    </section>

    <section class="card outros-ob" aria-labelledby="outros-tit">
      <div class="card-head"><h2 id="outros-tit">${outros.length ? "Outros objetivos" : "Meus objetivos"}</h2><a class="link" href="#ajustes" data-abrir-sec="objetivo">Organizar</a></div>
      ${outros.length ? `<ul class="lista-linhas">${outros.slice(0, 4).map((a) => `<li><button type="button" class="linha-item" data-vista="${esc(a.id)}">
          <span class="li-ico" aria-hidden="true">${a === av[0] ? `<span class="estrela">${ICO.estrela}</span>` : a.icone}</span>
          <span class="li-txt"><b>${esc(a.titulo)}${a === av[0] ? " · principal" : ""}</b><small>${esc(resumo(a))}</small></span>
          <span class="li-val num">${a.continuo ? "" : `${Math.round(a.progresso * 100)}%`}</span><span class="li-seta">${ICO.seta}</span></button></li>`).join("")}</ul>`
        : `<p class="hint">Só este por enquanto.</p>`}
      ${pausados ? `<p class="hint">${plural(pausados, "objetivo pausado", "objetivos pausados")}</p>` : ""}
      <button class="btn block" type="button" data-novo-ob="">${ICO.mais} Adicionar objetivo</button>
    </section>

    ${dinheiroSemana(seed, state)}
    ${syncNote(ctx)}
  `;

  montarCena(root, etapas);
  root.querySelectorAll("[data-vista]").forEach((b) => (b.onclick = () => { ctx.homeVista = b.dataset.vista || null; ctx.rerender(); window.scrollTo(0, 0); }));
  root.querySelectorAll("[data-abrir-sec]").forEach((a) => (a.onclick = () => { ctx.openSec = a.dataset.abrirSec; }));
  bindNovoObjetivo(root, ctx);
}

function caminhoCompleto(root, ctx, av, um) {
  const todos = ctx.caminhoTodos && av.length > 1;
  const c = todos ? caminho(av) : { etapas: um.etapas, atual: um.atual, progresso: um.progresso };
  const feitas = c.etapas.filter((e) => e.ok).length;
  root.innerHTML = `
    <a class="voltar" href="#home">‹ Home</a>
    <header class="page-head"><p class="eyebrow">${todos ? "Todos os objetivos" : esc(um.titulo)}</p><h1>Caminho completo</h1></header>
    ${av.length > 1 ? `<div class="filtros" role="group" aria-label="Qual caminho"><button type="button" class="filtro ${!todos ? "on" : ""}" aria-pressed="${!todos}" data-cam="um">${esc(um.titulo)}</button><button type="button" class="filtro ${todos ? "on" : ""}" aria-pressed="${todos}" data-cam="todos">Todos os objetivos</button></div>` : ""}
    <section class="card jornada-card">${scene(c.progresso)}
      <div class="jornada-pe"><p><b>${feitas} de ${c.etapas.length} etapas</b><span class="hint">${Math.round(c.progresso * 100)}% do caminho</span></p></div></section>
    <section class="card"><ol class="cam-lista">${c.etapas.map((e, i) => etapaHtml(e, i, c.atual)).join("")}</ol>
      <p class="hint">Datas marcadas como previsão podem mudar conforme o que entra e o que é pago.</p></section>
    ${syncNote(ctx)}`;
  montarCena(root, c.etapas);
  root.querySelectorAll("[data-cam]").forEach((b) => (b.onclick = () => { ctx.caminhoTodos = b.dataset.cam === "todos"; ctx.rerender(); }));
}
