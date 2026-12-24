// =========================================================
// SEÇÃO EXPANSÍVEL (Design System, PE-004.5) — usada em Precisa de atenção, Processando,
// Pagas, Pendências anteriores, Próximos ciclos e Como a Savia calculou.
//   [ícone]  Título              total ›
//            quantidade / aviso
// Título e quantidade empilhados (não disputam a linha com o total); total sem quebra,
// à direita; seta gira ao abrir. Começa recolhida (o chamador decide `aberto`).
// Abrir/recolher anima a altura do corpo (ligarSecoes); movimento reduzido: sem animação.
// Estilos: styles/savia-componentes.css (.secao*). Documentação: docs/DESIGN_SYSTEM.md
// =========================================================
import { esc } from "./ui.js";

export function secaoHtml({ id, icone, titulo, qtd = "", total = "", corpo = "", aberto = false, tom = "", cls = "", aviso = "" }) {
  return `<details class="secao ${tom ? `secao-${tom}` : ""} ${cls}" id="sec-${esc(id)}" data-dobra="${esc(id)}" ${aberto ? "open" : ""}>
      <summary class="secao-cab card-head">
        <span class="secao-ic" aria-hidden="true">${icone}</span>
        <span class="secao-txt"><h2 class="secao-tit" id="tit-${esc(id)}" tabindex="-1">${titulo}</h2>${qtd ? `<span class="secao-qtd">${qtd}</span>` : ""}${aviso}</span>
        ${total ? `<span class="secao-total num total">${total}</span>` : `<span class="total"></span>`}
        <span class="secao-seta" aria-hidden="true"></span>
      </summary>
      <div class="secao-corpo">${corpo}</div>
    </details>`;
}

// Animação de abrir/recolher. O estado continua sendo o atributo `open` do <details>
// (o evento "toggle" segue funcionando para quem guarda o que está aberto).
export function ligarSecoes(root) {
  const reduz = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.querySelectorAll("details.secao").forEach((d) => {
    const s = d.querySelector(":scope > summary"), corpo = d.querySelector(":scope > .secao-corpo");
    if (!s || !corpo || s.__secao) return;
    s.__secao = true;
    s.addEventListener("click", (e) => {
      if (reduz() || !corpo.animate) return; // padrão do navegador
      e.preventDefault();
      if (d.__anim) d.__anim.cancel();
      if (!d.open) {
        d.open = true;
        const h = corpo.scrollHeight;
        d.__anim = corpo.animate([{ height: "0px", opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 200, easing: "ease-out" });
        d.__anim.onfinish = () => { d.__anim = null; };
      } else {
        const h = corpo.scrollHeight;
        d.classList.add("fechando");
        d.__anim = corpo.animate([{ height: `${h}px`, opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 170, easing: "ease-in" });
        d.__anim.onfinish = () => { d.__anim = null; d.classList.remove("fechando"); d.open = false; };
        d.__anim.oncancel = () => d.classList.remove("fechando");
      }
    });
  });
}
