// =========================================================
// CABEÇALHO DE DETALHE (DIV-002.1) — seta de voltar integrada ao título.
//   Voltar usa o histórico quando a origem é do app; aberto por link direto,
//   vai para `voltarPara` sem empilhar (ver core/rotas.js: voltar).
//   `acoes`: botões à direita do título (ex.: configurações). O perfil continua
//   no canto superior direito (app.js), por isso o título reserva espaço.
// =========================================================
import { esc } from "./ui.js";

const SETA = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`;
export const ICO_AJUSTE = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

export function cabecalhoDetalhe({ titulo, voltarPara, rotuloVoltar = "Voltar", acoes = "" }) {
  return `<header class="page-head ph-detalhe">
    <button type="button" class="ph-voltar" data-voltar="${esc(voltarPara)}" aria-label="${esc(rotuloVoltar)}">${SETA}</button>
    <h1>${esc(titulo)}</h1>
    ${acoes ? `<div class="ph-acoes">${acoes}</div>` : ""}
  </header>`;
}
