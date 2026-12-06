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
import { dinheiroDaSemana } from "../core/caixa.js";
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
  if (atr.itens.length) return { eyebrow: "Precisa de atenção", texto: `${plural(atr.itens.length, "conta precisa", "contas precisam")} de atenção: ${atr.itens.length === 1 ? "venceu e ainda não foi paga" : "venceram e ainda não foram pagas"} (${money(atr.total, true)}).`, botao: "Organizar pagamentos", href: "#hoje/atrasadas", pend: true };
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
    <p class="eyebrow" id="passo-tit">${p.pend ? `<span class="pend">${esc(p.eyebrow)}</span>` : "Minha próxima ação"}</p>
    <p class="passo-txt">${esc(p.texto)}</p>
    ${btn}
  </section>`;
}

// Meu planejamento: um resumo; ao tocar, os mesmos números de antes (nada some, só fica recolhido)
function meuPlanejamento(ctx, oc) {
  const { seed, state } = ctx;
  if (!((state.config || {}).entradas || []).length && !Object.keys(state.renda || {}).length) return "";
  const r = recursos(seed, state, semanaAberta(state));
  const linha = (label, v, f, cls = "") => `<li class="${cls}"><span>${esc(label)}</span><b class="num">${oc(money(v, true))}</b>${f ? fonteTag(f) : ""}</li>`;
  const pedidos = r.baldes.find((b) => b.id === "pedidos");
  const resumoTxt = r.faltaParaObrigacoes > 0 ? `Faltam ${oc(money(r.faltaParaObrigacoes, true))} para as contas`
    : `Livre ${oc(money(r.livre, true))}${r.objetivosRecebem > 0 ? ` · objetivos ${oc(money(r.objetivosRecebem, true))}` : ""}`;
  return `<details class="card recursos-card plan-card" ${ctx.planAberto ? "open" : ""}>
    <summary class="card-head"><span class="plan-sum"><h2>Meu planejamento</h2><small class="${r.faltaParaObrigacoes > 0 ? "falta" : ""}">${resumoTxt}</small></span></summary>
    <ul class="recursos">
      ${linha("Entradas", r.entra, r.entraFonte, "forte")}
      ${r.baldes.filter((b) => !["objetivos", "pedidos"].includes(b.id) && b.precisa > 0).map((b) => linha(`− ${b.label}`, b.precisa, "")).join("")}
      ${linha(r.faltaParaObrigacoes > 0 ? "Falta para as contas" : "= Sobra para objetivos", r.faltaParaObrigacoes || r.potencialObjetivos, "", "forte")}
      ${r.objetivos.map((o) => linha(`− ${o.nome}${o.recebe < o.pede - 0.005 ? ` (pede ${money(o.pede, true)})` : ""}`, o.recebe, "")).join("")}
      ${pedidos && pedidos.precisa > 0 ? linha("− Compras planejadas", pedidos.coberto, "") : ""}
      ${linha("= Livre (vai para a dívida que mais custa)", r.livre, "projecao", "forte")}
    </ul>
    <p class="hint">Previsão do período: muda conforme o que entra e o que é pago.</p></details>`;
}

// Resumo do dinheiro: só valores registrados; previsto aparece com o nome de previsto
function meuDinheiro(ctx, oc, oculto) {
  const { seed, state } = ctx;
  const temEntradas = ((state.config || {}).entradas || []).length || Object.keys(state.renda || {}).length;
  const r = recursos(seed, state, semanaAberta(state));
  const din = temEntradas ? dinheiroDaSemana(seed, state, r.iso, rendaEfetiva(seed, state, r.iso).valor) : null;
  const bancos = (state.bancos || []).filter((b) => b.banco);
  const col = (rot, val, nota) => `<div class="hr-c"><small>${rot}</small><b class="num">${val}</b>${nota ? `<small class="hr-nota">${nota}</small>` : ""}</div>`;
  return `<section class="card home-resumo" aria-labelledby="hr-tit">
    <div class="hr-topo"><h2 id="hr-tit">Meu dinheiro</h2>
      <button type="button" class="btn icon hr-olho" id="ocultar" aria-pressed="${oculto}" aria-label="${oculto ? "Mostrar valores" : "Ocultar valores"}">${oculto ? OLHO_FECHADO : OLHO}</button></div>
    <div class="hr-cols">
      ${col("Nos bancos", bancos.length && r.saldoFonte !== "pendente" ? oc(money(r.saldo, true)) : "—", !bancos.length ? "nenhum banco" : r.saldoFonte === "confirmado" ? "saldo registrado" : r.saldoFonte === "estimativa" ? "parte a conferir" : "a conferir")}
      ${col("Entradas", din ? oc(money(din.recebido, true)) : "—", din ? (din.aReceber > 0.005 ? `recebido · ${oc(money(din.aReceber, true))} previsto` : "recebido no período") : "sem entradas")}
      ${col("Já paguei", oc(money(din ? din.saiu : r.jaPago, true)), din && din.agendado + din.reservado > 0.005 ? `+ ${oc(money(din.agendado + din.reservado, true))} agendado ou reservado` : "neste período")}
    </div>
  </section>`;
}

const OLHO = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const OLHO_FECHADO = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;
// Preferência deste aparelho (privacidade ao abrir o app em público)
const lerOculto = () => { try { return localStorage.getItem("savia-ocultar-valores") === "1"; } catch { return false; } };
const gravarOculto = (v) => { try { localStorage.setItem("savia-ocultar-valores", v ? "1" : "0"); } catch {} };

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

  const oculto = lerOculto();
  const oc = (txt) => (oculto ? `<span class="oculto" aria-label="valor oculto">•••••</span>` : txt);
  const feitas = etapas.filter((e) => e.ok);
  const nome = String(ctx.usuario || "").replace(/^@/, "");

  root.innerHTML = `
    <header class="page-head home-head2">
      <div><h1>Olá${nome ? `, ${esc(nome)}` : ""}</h1><p class="home-sub">Um passo de cada vez.</p></div>
      <a class="btn icon" href="#ajustes" aria-label="Ajustes">${GEAR}</a>
    </header>

    ${meuDinheiro(ctx, oc, oculto)}

    ${passoHtml(proximoPasso(ctx, um))}

    <section class="card jornada-card" aria-labelledby="jor-tit">
      <div class="objetivo-card jor-topo">
        <p class="eyebrow" id="jor-tit">Minha jornada</p>
        <h2 class="ob-titulo">${ehPrincipal ? `<span class="estrela" aria-label="Minha meta">${ICO.estrela}</span>` : ""}${esc(um.titulo)}</h2>
        <p class="ob-resumo">${ehPrincipal ? "Minha meta · " : ""}${esc(resumo(um))}</p>
        ${!ehPrincipal ? `<button class="link" type="button" data-vista="">Voltar para minha meta</button>` : ""}
      </div>
      ${scene(p, { feliz })}
      ${etapas.length ? `<div class="jornada-prog">
        <p><b class="num">${um.continuo ? `${feitas.length} de ${etapas.length}` : `${pct}%`}</b> <span>${um.continuo ? "em dia" : "do objetivo"}</span></p>
        <div class="track" role="progressbar" aria-label="Progresso de ${esc(um.titulo)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="${pct}% do objetivo"><div class="fill" style="width:${pct}%"></div></div>
      </div>` : (um.faltando || []).length ? `<div class="jornada-prog falta">
        <p class="hint">Para calcular o avanço, falta informar: ${um.faltando.map((f) => f.onde && f.onde.sec ? `<a href="#ajustes" data-abrir-sec="${esc(f.onde.sec)}">${esc(f.label)}</a>` : `<a href="${esc((f.onde && f.onde.href) || "#ajustes")}">${esc(f.label)}</a>`).join(", ")}.</p>
      </div>` : ""}
      <div class="jornada-pe">
        ${prox ? `<p class="jp-prox"><span class="hint">Próximo passo</span><b>${esc(prox.titulo)}</b>${prox.quando ? `<span class="previsto">previsão ${quandoTexto(prox.quando)}</span>` : ""}</p>`
          : `<p><b>${etapas.length ? (um.continuo ? "Tudo em dia ✓" : "Objetivo alcançado 🎉") : "Sem etapas ainda"}</b></p>`}
        ${feitas.length ? `<p class="jp-feitos"><span class="ok-mark" aria-hidden="true">✓</span> ${plural(feitas.length, "marco concluído", "marcos concluídos")} · último: ${esc(feitas[feitas.length - 1].titulo)}</p>` : ""}
        ${etapas.length ? `<a class="link-jornada" href="#home/caminho">Ver caminho completo ${ICO.seta}</a>` : ""}
      </div>
      <div class="metas-outras">
        ${outros.length ? `<div class="metas-chips" role="group" aria-label="Ver outra meta">${outros.slice(0, 4).map((a) => `<button type="button" class="meta-chip" data-vista="${esc(a.id)}"><span aria-hidden="true">${a === av[0] ? ICO.estrela : a.icone}</span><span>${esc(a.titulo)}</span>${a.continuo ? "" : `<b class="num">${Math.round(a.progresso * 100)}%</b>`}</button>`).join("")}</div>` : ""}
        <div class="metas-acoes"><a class="link" href="#ajustes" data-abrir-sec="objetivo">Organizar metas</a>${pausados ? `<span class="hint">${plural(pausados, "pausada", "pausadas")}</span>` : ""}<button class="link" type="button" data-novo-ob="">${ICO.mais} Nova meta</button></div>
      </div>
    </section>

    ${meuPlanejamento(ctx, oc)}
    ${syncNote(ctx)}
  `;

  montarCena(root, etapas);
  const ol = root.querySelector("#ocultar");
  if (ol) ol.onclick = () => { gravarOculto(!lerOculto()); ctx.rerender(); document.querySelector("#ocultar")?.focus(); };
  const pl = root.querySelector(".plan-card");
  if (pl) pl.addEventListener("toggle", () => { ctx.planAberto = pl.open; });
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
