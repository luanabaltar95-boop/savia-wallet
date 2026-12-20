// =========================================================
// DESLIZAR (PE-004.2) — linhas com ações escondidas: o gesto REVELA, o toque CONFIRMA.
//   [data-dz] > .dz-frente e .dz-acoes (botões reais). PE-004.3: sem "⋯" na linha; a alternativa
//   sem gesto é tocar na linha (detalhes com as mesmas ações). [data-dz-abrir] continua opcional.
//   · só abre com movimento horizontal claro (|dx| > 40 px e > 1,5 × |dy|): rolar a página não abre
//   · uma aberta por vez; tocar fora fecha
//   · Esc fecha
//   · as ações nunca rodam só por deslizar
// =========================================================
export function ativarDeslizar(root) {
  const linhas = [...root.querySelectorAll("[data-dz]")];
  if (!linhas.length) return;
  const fechar = (exceto) => linhas.forEach((l) => { if (l !== exceto) abrir(l, false); });
  const abrir = (l, on) => {
    l.classList.toggle("aberta", on);
    const b = l.querySelector("[data-dz-abrir]"); if (b) b.setAttribute("aria-expanded", String(on));
    l.querySelectorAll(".dz-acoes button").forEach((x) => (x.tabIndex = on ? 0 : -1));
  };
  linhas.forEach((l) => {
    abrir(l, false);
    let x0 = null, y0 = null;
    l.addEventListener("pointerdown", (e) => { if (e.target.closest(".dz-acoes, [data-dz-abrir]")) return; x0 = e.clientX; y0 = e.clientY; });
    l.addEventListener("pointerup", (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) { fechar(l); abrir(l, dx < 0); }
    });
    l.addEventListener("pointercancel", () => { x0 = null; }); // o navegador assumiu a rolagem
    l.querySelector("[data-dz-abrir]")?.addEventListener("click", () => { const on = !l.classList.contains("aberta"); fechar(l); abrir(l, on); if (on) l.querySelector(".dz-acoes button")?.focus(); });
    l.addEventListener("keydown", (e) => { if (e.key === "Escape" && l.classList.contains("aberta")) { abrir(l, false); l.querySelector("[data-dz-abrir]")?.focus(); } });
  });
  const fora = (e) => { if (!e.target.closest("[data-dz]")) fechar(null); };
  document.removeEventListener("pointerdown", root.__dzFora || (() => {}));
  root.__dzFora = fora;
  document.addEventListener("pointerdown", fora);
}
