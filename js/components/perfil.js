// =========================================================
// PERFIL (PE-004) — botão no canto superior direito de toda página.
// Leva ao perfil e aos Ajustes do aplicativo (segurança, moedas, fuso, preferências,
// meus dados, conexões). Dinheiro se cadastra e edita em Contas, não aqui.
// =========================================================
import { esc } from "./ui.js";

export function perfilHtml(ctx) {
  const nome = String(ctx.usuario || "").replace(/^@/, "");
  const inicial = (nome.match(/[a-z0-9]/i) || ["?"])[0].toUpperCase();
  return `<a class="perfil-topo" href="/ajustes" aria-label="Perfil e ajustes${nome ? ` de ${esc(nome)}` : ""}"><span aria-hidden="true">${esc(inicial)}</span></a>`;
}
