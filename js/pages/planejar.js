// =========================================================
// PÁGINA PLANEJAR UMA COMPRA — ferramenta de decisão.
// Pergunto só o essencial (o quê, quanto, quando) e a Savia responde
// com um de quatro estados (core/pedidos.js avaliarCompra):
//   Cabe no seu plano · Melhor esperar um pouco · Vamos proteger suas contas
//   · Ainda preciso de algumas informações
// Cada estado tem uma ação. As opções e o impacto detalhado continuam
// em "Ver os detalhes". Nada é gravado até eu escolher.
// =========================================================
import { disponivelParaUsar } from "../financeiro/conta.js";
import { bancoAvisosHtml } from "./hojeResumo.js";
import { buildWeek } from "../core/plan.js";
import { semanaAberta } from "../core/calendar.js";
import { ativo } from "../core/modulos.js";
import { syncNote } from "../core/sync.js";
import { avaliarCompra, primeiraDataQueCabe, novoPedido, parcelasTexto } from "../core/pedidos.js";
import { toISO, fromISO, addDays, nextPayday } from "../core/calendar.js";
import { money, fullDate, shortDate, simbolo } from "../core/format.js";
import { MOEDAS, moedaBase, converter } from "../core/cambio.js";
import { field, select, escolhas, esc, toast } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { SIMBOLOS } from "../components/ui.js";

const S = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const CATS_COMPRA = [
  { id: "viagem", label: "Viagem", icon: S('<path d="M2 16l20-6-3-2-7 2-5-4-2 1 3 5-4 1-2-1-1 1z"/><path d="M3 21h18"/>') },
  { id: "compras", label: "Compras", icon: S('<path d="M6 7h12l-1 13H7z"/><path d="M9 7a3 3 0 0 1 6 0"/>') },
  { id: "casa", label: "Casa", icon: S('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/>') },
  { id: "tecnologia", label: "Tecnologia", icon: S('<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>') },
  { id: "presente", label: "Presente", icon: S('<rect x="3" y="9" width="18" height="11" rx="1.5"/><path d="M3 13h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z"/>') },
  { id: "outro", label: "Outro", icon: S('<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>') },
];
const QUANDO = [{ id: "semana", label: "Esta semana" }, { id: "mes", label: "Próximo mês" }, { id: "data", label: "Escolher data" }, { id: "sempressa", label: "Sem pressa" }];
const icoCompra = (id) => (CATS_COMPRA.find((c) => c.id === id) || CATS_COMPRA[5]).icon;

function textoImpacto(im) {
  if (im.dias == null) return "Muda pouco a previsão de quitação dos cartões.";
  if (im.dias <= 0) return `Não atrasa a previsão de quitação dos cartões (${fullDate(im.fimDepois)}).`;
  return `Atrasa a previsão de quitação dos cartões em ${im.dias} dias (${fullDate(im.fimAntes)} → ${fullDate(im.fimDepois)}).`;
}

function resultadoHtml(ctx) {
  const d = ctx.planDraft;
  if (!d || !d.res) return "";
  const r = d.res;
  const fmt = { date: shortDate, money: (v) => money(v, true) };
  const ate = fullDate(fromISO(d.data));
  const opcaoHtml = (o, k) => {
    const vals = Object.values(o.parcelas);
    return `<li class="pl-op">
      <b>${esc(o.label)}</b>
      <p class="hint">${vals.length > 1 && vals.every((v) => Math.abs(v - vals[0]) < 0.01) ? `−${money(vals[0], true)} em ${vals.length} pagamentos` : `até −${money(Math.max(...vals), true)} por pagamento`} · ${parcelasTexto(o, fmt)}</p>
      <p class="hint">${o.im.naoFecha ? "Não fecha até a data." : textoImpacto(o.im)}</p>
      ${!o.im.naoFecha && r.estado === "cabe" ? `<button class="btn mini" type="button" data-aprovar="${k}">Escolher esta</button>` : ""}
    </li>`;
  };
  const det = (r.ops || []).length ? `<details class="mais-det pl-det"><summary>Ver os detalhes</summary>
      <p class="hint">Quanto custa: <b>${money(Number(d.valor), true)}</b>${d.moeda && d.moeda !== moedaBase(ctx.state) ? ` (${esc(d.valorMoeda)} ${esc(d.moeda)} convertidos)` : ""}. Formas de guardar até ${ate}:</p>
      <ul class="pl-ops">${r.ops.map(opcaoHtml).join("")}</ul></details>` : "";
  const casca = (cls, ico, titulo, texto, acoes) => `<section class="card pl-res ${cls}" aria-live="polite" aria-labelledby="pl-res-tit">
      <div class="pl-res-topo"><span class="pl-res-ico" aria-hidden="true">${ico}</span><h2 id="pl-res-tit">${titulo}</h2></div>
      <p class="pl-res-txt">${texto}</p>
      <div class="pl-res-acoes">${acoes}</div>
      ${det}
    </section>`;
  const nome = `<b>${esc(d.nome)}</b>`;
  if (r.estado === "faltaDado") return casca("info", ICO.alerta, "Ainda preciso de algumas informações",
    `Para dizer se ${nome} cabe, preciso saber quanto e quando você recebe.`,
    `<a class="btn primary" href="/ajustes/ganhos">Cadastrar meus ganhos</a>`);
  if (r.estado === "cabe") {
    const o = r.melhor, k = r.ops.indexOf(o);
    const vals = Object.values(o.parcelas);
    return casca("ok", ICO.estrela, "Cabe no seu plano",
      `Guardando ${vals.length > 1 ? `${money(vals[0], true)} por pagamento (${vals.length} vezes)` : money(vals[0], true)}, ${nome} fica pronto até ${ate}, sem descobrir nenhuma conta. ${textoImpacto(o.im)}`,
      `<button class="btn primary" type="button" data-aprovar="${k}">Guardar para isso</button><button class="btn" type="button" id="cancelar">Agora não</button>`);
  }
  if (r.estado === "proteger") {
    const a = r.afetadas[0];
    return casca("proteger", SIMBOLOS.prioridade.svg, "Vamos proteger suas contas",
      `Até ${ate}, ${a.prioridade ? "a prioridade" : "a conta"} <b>${esc(a.nome)}</b> ainda não está coberta (falta ${money(a.falta, true)} na semana de ${shortDate(fromISO(a.semana))})${r.afetadas.length > 1 ? ` e mais ${r.afetadas.length - 1}` : ""}${a.jaAntes ? ", mesmo sem esta compra" : ""}. Antes de ${nome}, ela vem primeiro.`,
      `<a class="btn primary" href="/hoje">Ver minhas contas</a><button class="btn" type="button" data-pl-outra>Escolher outra data</button>`);
  }
  // esperar
  return casca("esperar", ICO.pagar, "Melhor esperar um pouco",
    r.dataSugerida ? `Até ${ate}, ${nome} não cabe sem apertar a semana. Por volta de <span class="previsto">${fullDate(fromISO(r.dataSugerida))}</span> deve caber (estimativa).`
      : `Até ${ate}, ${nome} não cabe sem apertar a semana, e nos próximos meses não encontrei uma data em que caiba com o que entra hoje.`,
    r.dataSugerida ? `<button class="btn primary" type="button" data-pl-data="${r.dataSugerida}">Planejar para ${shortDate(fromISO(r.dataSugerida))}</button><button class="btn" type="button" data-pl-outra>Escolher outra data</button>`
      : `<button class="btn" type="button" data-pl-outra>Mudar valor ou data</button>`);
}

const CICLOS_HTML = `<section class="card pl-ciclos" aria-labelledby="pl-ciclos-t"><h2 id="pl-ciclos-t">Meus ciclos</h2>
      <p class="hint">Organizar as próximas semanas, mover e adiar contas.</p>
      <a class="btn block" href="/hoje">Organizar no Hoje</a></section>`;

export function renderPlanejar(root, ctx) {
  const { seed, state, persist } = ctx;
  // PE-004: Planejar é da base; "Planejar uma compra" continua um módulo que se liga e desliga
  if (!ativo(state, "planejar")) {
    root.innerHTML = `<header class="page-head"><h1>Planejar</h1></header>${CICLOS_HTML}
      <p class="hint">Planejar uma compra está desligado. <a href="/ajustes/menu">Ligar</a></p>`;
    return;
  }
  const d = ctx.planDraft || {};
  const f = ctx.planForm || { cat: "", quando: "mes", moeda: moedaBase(state) };
  const pedidos = state.pedidos || [];
  const fmt = { date: shortDate, money: (v) => money(v, true) };

  const minhas = pedidos.length ? `<ul class="fin-lista">${pedidos.map((p) => `<li><button type="button" class="fin-linha gs-linha" data-pl-menu="${esc(p.id)}" aria-expanded="${ctx.plMenu === p.id}">
      <span class="fin-ico" aria-hidden="true">${icoCompra(p.cat)}</span>
      <span class="fin-txt"><b>${esc(p.nome)}</b><small class="fin-sub">até ${shortDate(fromISO(p.data))} · ${Object.keys(p.parcelas || {}).length} ${Object.keys(p.parcelas || {}).length === 1 ? "pagamento" : "pagamentos"}</small></span>
      <span class="fin-val num">${money(p.valor, true)}</span></button>
      ${ctx.plMenu === p.id ? `<div class="rcb-det"><p class="hint">${parcelasTexto(p, fmt)}</p><button class="link danger" type="button" data-remover="${esc(p.id)}">Remover esta compra</button></div>` : ""}</li>`).join("")}</ul>`
    : `<p class="hint">Nenhuma compra planejada ainda.</p>`;

  // Compromissos protegidos (não podem atrasar): proteger ≠ estar coberto
  const protegidos = seed.pedidos.map((p) => {
    const total = Object.values(p.parcelas).reduce((a, b) => a + b, 0);
    return `<li><div class="fin-linha estatica"><span class="fin-ico pl-escudo" aria-hidden="true">${SIMBOLOS.prioridade.svg}</span>
      <span class="fin-txt"><b>${esc(p.nome)}</b><small class="fin-sub">Prioridade: não pode atrasar · vence ${shortDate(fromISO(p.vence))}</small></span>
      <span class="fin-val num">${money(total, true)}</span></div></li>`;
  }).join("");

  // FC-001: o mesmo dinheiro por banco da Hoje (financeiro/conta). Antes de planejar, a falta num
  // banco aparece aqui também — o plano do ciclo não pode esconder que um banco não cobre o que vai sair.
  const disp = disponivelParaUsar(state, { week: buildWeek(seed, state, semanaAberta(state)) });
  const avisoBanco = bancoAvisosHtml({ disp: { ...disp, incertos: [] } });

  root.innerHTML = `
    <header class="page-head"><h1>Planejar</h1></header>
    ${avisoBanco}
    ${CICLOS_HTML}
    <h2 class="pl-sec">Planejar uma compra</h2>

    <form class="card pl-form" id="pedido" novalidate>
      <h2 class="pl-q">O que você quer comprar?</h2>
      <div class="pl-cats" role="radiogroup" aria-label="Tipo (opcional)">${CATS_COMPRA.map((c) => `<label class="pl-cat"><input type="radio" name="cat" value="${c.id}" ${f.cat === c.id ? "checked" : ""}><span>${c.icon}${c.label}</span></label>`).join("")}</div>
      <div class="fields stack">
        ${field({ id: "nome", label: "Nome", type: "text", value: d.nome ?? f.nome ?? "", placeholder: "Ex.: passagem, notebook, presente" })}
        <div class="dv-valor-moeda">
          ${field({ id: "valor", label: "Valor", value: d.valorMoeda ?? f.valor ?? "", placeholder: "0,00", attrs: 'inputmode="decimal"' })}
          ${select({ id: "moeda", label: "Moeda", options: MOEDAS, value: f.moeda || moedaBase(state) })}
        </div>
      </div>
      <div class="pl-quando">${escolhas({ name: "quando", label: "Para quando", value: f.quando, cls: "seg4 pl-q4", options: QUANDO })}</div>
      <div id="pl-data-campo" ${f.quando === "data" ? "" : "hidden"}>${field({ id: "data", label: "Data", type: "date", value: f.data || toISO(addDays(new Date(), 21)) })}</div>
      <p class="preview" id="msg"></p>
      <button class="btn primary block" type="submit">Ver se cabe no meu plano</button>
    </form>

    ${resultadoHtml(ctx)}

    <section class="card gs-lista-card" aria-labelledby="pl-minhas"><div class="card-head"><h2 id="pl-minhas">Compras planejadas</h2>${pedidos.length ? `<span class="total num">${money(pedidos.reduce((a, p) => a + p.valor, 0), true)}</span>` : ""}</div>${minhas}</section>
    ${protegidos ? `<section class="card gs-lista-card" aria-labelledby="pl-prot"><div class="card-head"><h2 id="pl-prot">Já no plano</h2></div>
      <ul class="fin-lista">${protegidos}</ul><p class="hint">Protegido quer dizer que não pode atrasar, não que já está coberto. Quanto falta aparece em Hoje.</p></section>` : ""}
    ${syncNote(ctx)}
  `;

  const form = root.querySelector("#pedido");
  const lerForm = () => {
    const q = (form.querySelector('input[name="quando"]:checked') || {}).value || "mes";
    return { cat: (form.querySelector('input[name="cat"]:checked') || {}).value || "", nome: form.nome.value, valor: form.valor.value, moeda: form.querySelector("#moeda").value, quando: q, data: form.data.value };
  };
  form.querySelectorAll('input[name="quando"]').forEach((r) => r.addEventListener("change", () => {
    root.querySelector("#pl-data-campo").hidden = r.value !== "data" || !r.checked;
    if (r.value === "data" && r.checked) form.data.focus();
  }));
  // Tocar de novo no tipo escolhido desmarca (é opcional)
  form.querySelectorAll('input[name="cat"]').forEach((r) => r.addEventListener("click", () => {
    if (r.dataset.era === "1") { r.checked = false; r.dataset.era = ""; } else { form.querySelectorAll('input[name="cat"]').forEach((x) => (x.dataset.era = "")); r.dataset.era = "1"; }
  }));
  form.querySelectorAll('input[name="cat"]:checked').forEach((r) => (r.dataset.era = "1"));

  const calcular = (fm, dataFixa) => {
    const msg = root.querySelector("#msg");
    const digitado = Number(String(fm.valor || "").replace(",", ".").trim());
    if (!fm.nome.trim() || !(digitado > 0)) { msg.innerHTML = `<span class="erro-campo" role="alert">Preencha o nome e o valor.</span>`; (fm.nome.trim() ? form.valor : form.nome).focus(); return; }
    const valor = fm.moeda === moedaBase(state) ? digitado : converter(state, digitado, fm.moeda);
    if (!(valor > 0)) { msg.innerHTML = `<span class="erro-campo" role="alert">Ainda não tenho o câmbio de ${esc(fm.moeda)}. Tente de novo com conexão ou use ${esc(moedaBase(state))}.</span>`; return; }
    msg.textContent = "Calculando…";
    ctx.planForm = fm;
    setTimeout(() => {
      let data = dataFixa || (fm.quando === "semana" ? toISO(nextPayday()) : fm.quando === "mes" ? toISO(addDays(new Date(), 30)) : fm.quando === "data" ? fm.data : null);
      if (fm.quando === "sempressa" && !dataFixa) data = primeiraDataQueCabe(seed, state, { nome: fm.nome, valor }) || toISO(addDays(new Date(), 180));
      if (!data) { msg.innerHTML = `<span class="erro-campo" role="alert">Escolha a data.</span>`; return; }
      const res = avaliarCompra(seed, state, { nome: fm.nome.trim(), valor, data });
      ctx.planDraft = { nome: fm.nome.trim(), valor, valorMoeda: digitado, moeda: fm.moeda, cat: fm.cat, data, res };
      ctx.rerender();
      document.querySelector("#pl-res-tit")?.closest(".pl-res")?.scrollIntoView({ block: "start", behavior: "smooth" });
      document.querySelector(".pl-res-acoes .btn")?.focus({ preventScroll: true });
    }, 10);
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); calcular(lerForm()); });

  root.querySelectorAll("[data-pl-data]").forEach((b) => (b.onclick = () => { const fm = { ...(ctx.planForm || lerForm()), quando: "data", data: b.dataset.plData }; calcular(fm, b.dataset.plData); }));
  root.querySelectorAll("[data-pl-outra]").forEach((b) => (b.onclick = () => {
    ctx.planForm = { ...(ctx.planForm || lerForm()), quando: "data" }; ctx.planDraft = null; ctx.rerender();
    document.querySelector("#data")?.focus();
  }));
  root.querySelectorAll("[data-aprovar]").forEach((b) => (b.onclick = () => {
    const o = d.res.ops[Number(b.dataset.aprovar)];
    const p = novoPedido(d, o);
    if (d.cat) p.cat = d.cat;
    if (d.moeda && d.moeda !== moedaBase(state)) { p.moeda = d.moeda; p.valorMoeda = d.valorMoeda; }
    state.pedidos = [...pedidos, p];
    ctx.planDraft = null; ctx.planForm = null;
    persist(); ctx.rerender(); toast(`Pronto! ${d.nome} entrou no plano.`);
  }));
  const cancelar = root.querySelector("#cancelar");
  if (cancelar) cancelar.onclick = () => { ctx.planDraft = null; ctx.rerender(); };
  root.querySelectorAll("[data-pl-menu]").forEach((b) => (b.onclick = () => { ctx.plMenu = ctx.plMenu === b.dataset.plMenu ? null : b.dataset.plMenu; ctx.rerender(); document.querySelector(`[data-pl-menu="${CSS.escape(b.dataset.plMenu)}"]`)?.focus(); }));
  root.querySelectorAll("[data-remover]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Toque de novo para remover"; return; }
    state.pedidos = pedidos.filter((p) => p.id !== b.dataset.remover);
    ctx.plMenu = null; persist(); ctx.rerender();
  }));
}
