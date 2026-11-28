// =========================================================
// TELAS DE ACESSO — moldura comum de login, convite, nova senha
// e links de e-mail (mesma identidade visual, mesmos componentes).
// =========================================================
import { MARCA } from "../config/marca.js";

export const LOGO = `<img class="login-logo" src="icons/icon-192.png" alt="" width="72" height="72">`;

export function telaAcesso({ titulo, sub = MARCA, corpo = "" }) {
  return `<section class="login">${LOGO}<h1>${titulo}</h1><p class="hint">${sub}</p>${corpo}</section>`;
}

// Mensagem dentro do formulário (#id): aviso ou ok
export function avisar(root, id, texto, ok = false) {
  const el = root.querySelector(`#${id}`);
  if (el) el.innerHTML = `<span class="status ${ok ? "ok" : "warn"}">${texto}</span>`;
}
