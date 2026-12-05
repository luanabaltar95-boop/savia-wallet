// =========================================================
// MEU MENU (Ajustes) — ligar e desligar módulos e a ordem deles no menu Mais.
// (A barra de baixo é fixa: Home, Hoje, Contas, Mais.)
// =========================================================
import { MODULOS, ativo, ligar, ordemMenu, moverMenu } from "../core/modulos.js";
import { esc, toast } from "../components/ui.js";

const CIMA = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 15l6-6 6 6"/></svg>`;
const BAIXO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>`;

export function meuMenuHtml(ctx) {
  const { state } = ctx;
  const ordem = ordemMenu(state).filter((m) => ativo(state, m.id));
  const linha = (m) => `<li class="mod ${m.emBreve ? "off" : ""}">
      <label class="mod-sw">
        <input type="checkbox" data-mod="${m.id}" ${ativo(state, m.id) ? "checked" : ""} ${m.emBreve ? "disabled" : ""}>
        <span class="sw" aria-hidden="true"></span>
        <span class="mod-txt"><b>${esc(m.label)}</b><small>${m.emBreve ? "em breve" : esc(m.desc)}</small></span>
      </label>
    </li>`;
  return `<details class="card sec" data-sec="menu" ${ctx.openSec === "menu" ? "open" : ""}>
    <summary class="sec-head"><h2>Meu menu</h2><span class="total">${MODULOS.filter((m) => ativo(state, m.id)).length}</span></summary>
    <div class="sec-body">
      <p class="hint">Ligo só o que eu uso. Desligar esconde, não apaga.</p>
      <ul class="mods">${MODULOS.map(linha).join("")}</ul>
      ${ordem.length > 1 ? `<h4 class="sub-h">Ordem no menu Mais</h4>
        <div class="rows">${ordem.map((m, i) => `<div class="ordem-row"><div class="ordem-info"><span class="name">${esc(m.label)}</span></div>
          <button class="btn icon" data-ordem="${m.id}|-1" aria-label="Subir" ${i === 0 ? "disabled" : ""}>${CIMA}</button>
          <button class="btn icon" data-ordem="${m.id}|1" aria-label="Descer" ${i === ordem.length - 1 ? "disabled" : ""}>${BAIXO}</button></div>`).join("")}</div>` : ""}

    </div>
  </details>`;
}

export function bindMeuMenu(root, ctx) {
  const { state, persist } = ctx;
  const salvar = (t) => { ctx.openSec = "menu"; persist(); ctx.rerender(); if (t) toast(t); };
  root.querySelectorAll("[data-mod]").forEach((c) => c.addEventListener("change", () => { ligar(state, c.dataset.mod, c.checked); salvar(); }));
  root.querySelectorAll("[data-ordem]").forEach((b) => (b.onclick = () => { const [id, d] = b.dataset.ordem.split("|"); moverMenu(state, id, Number(d)); salvar(); }));

}
