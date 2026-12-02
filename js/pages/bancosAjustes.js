// =========================================================
// MEUS BANCOS (Ajustes) — as mesmas contas de Minhas contas.
// O que eu cadastro aqui aparece em entradas, pagamentos e transferências.
// Adicionar e editar usam a mesma folha "Adicionar banco" (pages/cadastros.js).
// =========================================================
import { TIPOS, mascara } from "../core/bancos.js";
import { chip, esc } from "../components/ui.js";
import { abrirCadastro } from "./cadastros.js";
import { ICO } from "../components/icones.js";

export function bancosAjustesHtml(ctx) {
  const { state } = ctx;
  const bancos = state.bancos || [];
  const linha = (b) => `<li class="share">
      <div><div class="name">${esc(b.banco)}</div>
        <div class="meta">${chip(TIPOS.find((t) => t.id === b.tipo)?.label || b.tipo)}${b.conta ? chip(mascara(b.conta)) : ""}</div></div>
      <button class="link" type="button" data-bc-edit="${esc(b.id)}" aria-label="Editar ${esc(b.banco)}">editar</button>
    </li>`;
  return `<details class="card sec" data-sec="bancos" ${ctx.openSec === "bancos" ? "open" : ""}>
    <summary class="sec-head"><h2><span class="sec-ico" aria-hidden="true">${ICO.banco}</span>Meus bancos</h2><span class="total">${bancos.length}</span></summary>
    <div class="sec-body">
      ${bancos.length ? `<ul class="shares">${bancos.map(linha).join("")}</ul>` : `<p class="hint">Cadastro as contas onde o dinheiro cai e sai.</p>`}
      <button class="btn primary add-btn" type="button" data-cadastro="banco">+ Adicionar banco</button>
    </div>
  </details>`;
}

export function bindBancosAjustes(root, ctx) {
  root.querySelectorAll("[data-bc-edit]").forEach((b) => (b.onclick = () => { ctx.openSec = "bancos"; abrirCadastro(ctx, "banco", { onde: b.dataset.bcEdit }); }));
}
