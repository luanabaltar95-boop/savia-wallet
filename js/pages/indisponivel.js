// =========================================================
// INDISPONÍVEL — no domínio oficial, quando a configuração falha ou o
// serviço não responde. Não mostra dados fictícios, não deixa fazer
// operações e não apaga nada guardado neste aparelho.
// =========================================================
import { MARCA } from "../config/marca.js";

export function renderIndisponivel(main, nav) {
  if (nav) nav.hidden = true;
  main.innerHTML = `
    <section class="login indisp" aria-live="polite">
      <img class="brand-logo" src="icons/icon-192.png" alt="" width="64" height="64">
      <p class="hint">${MARCA}</p>
      <div class="card">
        <h1>Volto já</h1>
        <p>A carteira está temporariamente indisponível. Meus dados continuam guardados.</p>
        <button class="btn primary block" type="button" id="indisp-tentar">Tentar de novo</button>
      </div>
    </section>`;
  main.querySelector("#indisp-tentar").onclick = () => location.reload();
}
