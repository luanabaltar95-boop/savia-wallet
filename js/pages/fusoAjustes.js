// =========================================================
// FUSO HORÁRIO (Ajustes) — em que fuso conto o "dia" do meu dinheiro.
// Trocar não reescreve nada guardado (semanas fechadas ficam iguais).
// =========================================================
import { FUSOS_COMUNS, fusoDe, fusoEscolhido, fusoDoAparelho, fusoValido, definirFuso, hojeNoFuso } from "../core/fuso.js";
import { salvarParte } from "../core/config.js";
import { invalidate } from "../core/plan.js";
import { select, esc, toast } from "../components/ui.js";

const nomeFuso = (tz) => (FUSOS_COMUNS.find((f) => f.value === tz) || {}).label || tz;

export function fusoResumo(state) { return nomeFuso(fusoDe(state)).replace(/\s*\(.*\)$/, ""); }

export function fusoHtml(ctx) {
  const { state } = ctx;
  const escolhido = fusoEscolhido(state), aparelho = fusoDoAparelho();
  const opcoes = [{ id: "", label: `Do aparelho${aparelho ? ` · ${nomeFuso(aparelho)}` : ""}` },
    ...FUSOS_COMUNS.map((f) => ({ id: f.value, label: f.label })),
    ...(escolhido && !FUSOS_COMUNS.some((f) => f.value === escolhido) ? [{ id: escolhido, label: escolhido }] : [])];
  return `<section class="card">
      <p class="bk-tot-lbl">Meu dia começa em</p>
      <b class="bk-tot">${esc(nomeFuso(fusoDe(state)))}</b>
      <p class="hint">Hoje aqui: <span class="num">${esc(hojeNoFuso(Date.now(), fusoDe(state)).split("-").reverse().join("/"))}</span>${!escolhido && !aparelho ? " · aparelho sem fuso: usando UTC" : ""}</p>
      <form id="fz-form" class="nova-cat" novalidate>
        ${select({ id: "fz-fuso", label: "Fuso horário", options: opcoes, value: escolhido || "" })}
        <button class="btn primary" type="submit">Salvar</button>
      </form>
      <p class="hint">Vale para "hoje", para o início dos bancos conectados e para o que é importado. A data de cada compra continua a do banco. Semanas fechadas não mudam.</p>
    </section>`;
}

export function bindFuso(root, ctx) {
  const f = root.querySelector("#fz-form");
  if (!f) return;
  f.onsubmit = (e) => {
    e.preventDefault();
    const v = f.querySelector("#fz-fuso").value;
    if (v && !fusoValido(v)) { toast("Fuso não reconhecido"); return; }
    salvarParte(ctx.state, "fuso", v || null);
    definirFuso(fusoDe(ctx.state));
    invalidate(ctx.state); ctx.persist(); ctx.rerender(); toast("Fuso salvo");
  };
}
