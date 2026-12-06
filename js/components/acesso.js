// =========================================================
// TELAS DE ACESSO — moldura comum de login, convite, nova senha
// e links de e-mail (mesma identidade visual, mesmos componentes).
// =========================================================
import { LOGO_INSTITUCIONAL } from "../config/marca.js";

// Logo institucional (com o slogan): login, cadastro, convite, nova senha e links de e-mail
export const LOGO = LOGO_INSTITUCIONAL;

export function telaAcesso({ titulo, sub = "", corpo = "" }) {
  return `<section class="login">${LOGO}<h1>${titulo}</h1>${sub ? `<p class="hint">${sub}</p>` : ""}${corpo}</section>`;
}

// Mensagem dentro do formulário (#id): aviso ou ok
export function avisar(root, id, texto, ok = false) {
  const el = root.querySelector(`#${id}`);
  if (el) el.innerHTML = `<span class="status ${ok ? "ok" : "warn"}">${texto}</span>`;
}
