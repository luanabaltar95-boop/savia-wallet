// =========================================================
// MOEDA E CÂMBIO (Ajustes) — moeda principal e cotação de cada
// moeda que uso. A cotação se atualiza sozinha com meus pagamentos.
// =========================================================
import { MOEDAS, moedaBase, moedasUsadas, cotacao, definirCotacao } from "../core/cambio.js";
import { invalidate } from "../core/plan.js";
import { shortDate } from "../core/format.js";
import { field, select, esc, toast } from "../components/ui.js";

const num = (v) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 });

const FONTE_CURTA = { pagamento: "Registrada num pagamento", manual: "Manual", mercado: "Mercado" };
const ANTIGA_MS = 7 * 86400000; // mais de 7 dias: não é apresentada como atual
const nomeMoeda = (id) => ((MOEDAS.find((m) => m.id === id) || {}).label || id).replace(/\s*\([A-Z]{3}\)$/, "");

export function cambioHtml(ctx) {
  const { state } = ctx;
  const base = moedaBase(state);
  const usadas = moedasUsadas(state);
  const linha = (m) => {
    const c = cotacao(state, m);
    const antiga = c && c.em && Date.now() - c.em > ANTIGA_MS;
    const aberta = ctx.cbAberta === m;
    return `<li class="cx2">
      <button type="button" class="cx2-linha" data-cb-abrir="${m}" aria-expanded="${aberta}">
        <span class="cx2-cod" aria-hidden="true">${m}</span>
        <span class="bk-txt"><b>${esc(nomeMoeda(m))}</b><small>${c ? `${FONTE_CURTA[c.fonte] || ""}${c.em ? ` · ${shortDate(new Date(c.em))}` : ""}${antiga ? " · pode estar desatualizada" : ""}` : `<span class="pend">falta dado</span> sem cotação`}</small></span>
        <span class="cx2-taxa num">${c ? `1 ${base} = ${num(c.taxa)} ${m}` : "—"}</span>
      </button>
      ${aberta ? `<div class="cx2-det">
        <form class="inline cb-form" data-cb="${m}" novalidate>
          ${field({ id: `cb-${m}`, label: `Cotação manual: quantos ${m} por 1 ${base}`, value: "", placeholder: c ? num(c.taxa) : "0", attrs: 'inputmode="decimal"' })}
          <button class="btn" type="submit">Salvar</button>
        </form>
        ${c && c.fonte !== "mercado" ? `<button class="link" type="button" data-cb-mercado="${m}">Usar a cotação do mercado</button>` : ""}
        <p class="hint">Quando pago uma conta nessa moeda, a cotação do pagamento passa a valer.</p>
      </div>` : ""}
    </li>`;
  };
  return `<section class="card cx2-card" aria-labelledby="cx2-base">
      <p class="bk-tot-lbl" id="cx2-base">Moeda principal</p>
      <div class="cx2-principal"><span class="cx2-cod forte" aria-hidden="true">${base}</span><b>${esc(nomeMoeda(base))}</b>
        <button type="button" class="link" id="cb-mudar" aria-expanded="${!!ctx.cbMudar}">${ctx.cbMudar ? "Cancelar" : "Mudar"}</button></div>
      ${ctx.cbMudar ? `<form id="cb-base" class="nova-cat" novalidate>
        ${select({ id: "cb-moeda", label: "Minha moeda principal", options: MOEDAS, value: base })}
        <button class="btn primary" type="submit">Salvar</button>
      </form><p class="hint">Os valores guardados não são convertidos sozinhos ao trocar a moeda principal.</p>` : ""}
    </section>
    <section class="card cx2-card" aria-labelledby="cx2-outras"><h2 id="cx2-outras" class="mm-h">Outras moedas que uso</h2>
      ${usadas.length ? `<ul class="cx2-lista">${usadas.map(linha).join("")}</ul>` : `<p class="hint">Para uma conta em outra moeda, escolha a moeda na própria conta.</p>`}
    </section>`;
}

export function bindCambio(root, ctx) {
  const { state } = ctx;
  const salvar = (t) => { ctx.openSec = "cambio"; ctx.cbMudar = false; invalidate(state); ctx.persist(); ctx.rerender(); if (t) toast(t); };
  const mudar = root.querySelector("#cb-mudar");
  if (mudar) mudar.onclick = () => { ctx.cbMudar = !ctx.cbMudar; ctx.rerender(); document.querySelector(ctx.cbMudar ? "#cb-moeda" : "#cb-mudar")?.focus(); };
  root.querySelectorAll("[data-cb-abrir]").forEach((b) => (b.onclick = () => { ctx.cbAberta = ctx.cbAberta === b.dataset.cbAbrir ? null : b.dataset.cbAbrir; ctx.rerender(); document.querySelector(`[data-cb-abrir="${b.dataset.cbAbrir}"]`)?.focus(); }));
  const fb = root.querySelector("#cb-base");
  if (fb) fb.addEventListener("submit", (e) => {
    e.preventDefault();
    state.config = { ...(state.config || {}), moeda: fb.querySelector("#cb-moeda").value };
    delete state.mercado; // busca de novo na moeda nova
    salvar("Salvo ✓");
  });
  root.querySelectorAll("[data-cb]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = Number(f.querySelector("input").value.replace(",", "."));
    if (!(v > 0)) { f.querySelector("input").setAttribute("aria-invalid", "true"); toast("Digite uma cotação maior que zero"); return; }
    definirCotacao(state, f.dataset.cb, v);
    salvar("Salvo ✓");
  }));
  root.querySelectorAll("[data-cb-mercado]").forEach((b) => (b.onclick = () => { definirCotacao(state, b.dataset.cbMercado, 0); salvar(); }));
}
