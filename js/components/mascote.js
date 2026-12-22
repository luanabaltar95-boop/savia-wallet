// =========================================================
// MASCOTE — o gatinho oficial da Savia (BRAND_GUIDELINES: "o mascote nunca sofre por dívida
// ou atraso"). Usado discretamente onde há progresso: Hoje (resumo do ciclo), semana fechada,
// conquistas. Ele não muda nenhum número; só acompanha o avanço:
//   gatinho({ progresso })  0..1 → o brotinho ao lado cresce (semente, broto, folhas, flor)
// =========================================================
export const GATO_SVG = `<path d="M7 14 L9 3 L17 10 Z M33 14 L31 3 L23 10 Z" fill="#f1a94e"/><ellipse cx="20" cy="20" rx="15" ry="13" fill="#f4b45f"/><circle cx="14.5" cy="19" r="1.8" fill="#3b2f2a"/><circle cx="25.5" cy="19" r="1.8" fill="#3b2f2a"/><path d="M17 24 q3 3 6 0" stroke="#3b2f2a" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="11" cy="23.5" r="2" fill="#f19a8c" opacity=".6"/><circle cx="29" cy="23.5" r="2" fill="#f19a8c" opacity=".6"/>`;
export const GATO_MINI = `<svg class="gato-mini" viewBox="0 0 40 36" aria-hidden="true">${GATO_SVG}</svg>`;

// Brotinho: 0 semente · 1 broto · 2 folhas · 3 flor (cores da marca: sprout e sun)
function broto(fase) {
  const caule = fase >= 1 ? `<path d="M50 34 V${fase >= 2 ? 16 : 24}" stroke="#3D633D" stroke-width="2" stroke-linecap="round"/>` : "";
  const folhas = fase >= 1 ? `<path d="M50 ${fase >= 2 ? 24 : 27} q-7 -1 -8 -7 q7 0 8 7z" fill="#A6BE60"/>` + (fase >= 2 ? `<path d="M50 20 q7 -1 8 -7 q-7 0 -8 7z" fill="#A6BE60"/>` : "") : "";
  const flor = fase >= 3 ? `<g transform="translate(50 13)"><circle r="3.2" cy="-3.4" fill="#F8CF5C"/><circle r="3.2" cx="3.3" cy="0" fill="#F8CF5C"/><circle r="3.2" cy="3.4" fill="#F8CF5C"/><circle r="3.2" cx="-3.3" fill="#F8CF5C"/><circle r="2.2" fill="#3D633D"/></g>` : "";
  return `<ellipse cx="50" cy="35" rx="7" ry="2.2" fill="#3D633D" opacity=".18"/>${fase === 0 ? `<circle cx="50" cy="32.5" r="2" fill="#A6BE60"/>` : ""}${caule}${folhas}${flor}`;
}

export function gatinho({ progresso = 0, cls = "" } = {}) {
  const p = Math.max(0, Math.min(1, Number(progresso) || 0));
  const fase = p >= 0.999 ? 3 : p >= 0.5 ? 2 : p > 0 ? 1 : 0;
  return `<svg class="mascote ${cls}" data-fase="${fase}" viewBox="0 0 62 38" aria-hidden="true"><g class="m-gato" transform="translate(0 2)">${GATO_SVG}</g><g class="m-broto">${broto(fase)}</g></svg>`;
}
