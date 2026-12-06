// =========================================================
// MEU MENU (Ajustes) — ligar e desligar módulos (toggles) e a ordem
// deles no menu Mais (arrastar pela alça, ou ↑/↓ no teclado).
// A barra de baixo é fixa: Home, Hoje, Contas, Mais.
// Desligar só esconde: os dados continuam guardados.
// =========================================================
import { MODULOS, ativo, ligar, ordemMenu, posicionarMenu } from "../core/modulos.js";
import { esc, toast, toggle, GRIP } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { iconeModulo } from "../components/nav.js";
import { ativarArrastar } from "../components/arrastar.js";

const S = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONES = {
  financiamentos: S('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h4M7 14h7"/>'),
  moedas: ICO.moedas,
  metas: S('<path d="M4 20h16"/><path d="M6 20V10M12 20V6M18 20v-7"/>'),
  documentos: S('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>'),
};
const iconeDe = (m) => (m.pagina && iconeModulo(m.pagina)) || ICONES[m.id] || ICO.menu;

export function meuMenuHtml(ctx) {
  const { state } = ctx;
  const ordem = ordemMenu(state).filter((m) => ativo(state, m.id));
  const linha = (m) => `<li class="mm-linha ${m.emBreve ? "off" : ""}">
      <span class="ml-ico" aria-hidden="true">${iconeDe(m)}</span>
      ${toggle({ name: `mod-${m.id}`, id: `mod-${m.id}`, label: m.label, desc: m.emBreve ? "Em breve" : m.desc, checked: ativo(state, m.id), attrs: `data-mod="${m.id}" ${m.emBreve ? "disabled" : ""}` })}
    </li>`;
  return `<section class="card mm-card" aria-labelledby="mm-tit">
      <h2 id="mm-tit" class="sr-only">Funções</h2>
      <p class="mm-intro">Deixe visível só o que você usa. <b>Desativar não apaga seus dados.</b></p>
      <ul class="mm-lista">${MODULOS.map(linha).join("")}</ul>
    </section>
    ${ordem.length > 1 ? `<section class="card mm-card" aria-labelledby="mm-ordem">
      <h2 id="mm-ordem" class="mm-h">Ordem no menu Mais</h2>
      <p class="hint">Segure a alça e arraste. No teclado, use ↑ e ↓ na alça.</p>
      <ul class="mm-ordem" id="mm-ordem-lista">${ordem.map((m, i) => `<li data-id="${m.id}" class="mm-o">
          <button class="pl-alca" type="button" data-alca="${m.id}" aria-label="Mover ${esc(m.label)}, posição ${i + 1} de ${ordem.length}. Segure e arraste, ou use as setas" aria-roledescription="alça de arrastar">${GRIP}</button>
          <span class="ml-ico" aria-hidden="true">${iconeDe(m)}</span><span class="mm-o-nome">${esc(m.label)}</span></li>`).join("")}</ul>
    </section>` : ""}`;
}

export function bindMeuMenu(root, ctx) {
  const { state, persist } = ctx;
  root.querySelectorAll("[data-mod]").forEach((c) => c.addEventListener("change", () => {
    ligar(state, c.dataset.mod, c.checked); persist(); ctx.rerender();
    document.querySelector(`[data-mod="${CSS.escape(c.dataset.mod)}"]`)?.focus();
    toast(c.checked ? "Aparece no menu" : "Escondido do menu (os dados ficam)");
  }));
  const ul = root.querySelector("#mm-ordem-lista");
  ativarArrastar(ul, {
    aoSoltar: (id, antesDe) => { posicionarMenu(state, id, antesDe); persist(); ctx.rerender(); toast("Ordem salva"); },
    aoMoverTeclado: (id, delta) => {
      const vis = [...ul.querySelectorAll("[data-alca]")].map((b) => b.dataset.alca);
      const k = vis.indexOf(id), para = k + delta;
      if (k < 0 || para < 0 || para >= vis.length) return;
      posicionarMenu(state, id, delta < 0 ? vis[para] : vis[para + 1] || null);
      persist(); ctx.rerender();
      requestAnimationFrame(() => document.querySelector(`[data-alca="${CSS.escape(id)}"]`)?.focus());
      toast(`Posição ${para + 1} de ${vis.length}`);
    },
  });
}
