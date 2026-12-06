// =========================================================
// MARCA — nome, slogan e logos oficiais (Brand Identity 001.1).
// Arquivos em /assets/brand (recortes da arte aprovada; não redesenhar).
// O slogan é assinatura institucional: só no logo institucional
// (login, cadastro, página pública). Nunca no dia a dia.
// =========================================================
export const MARCA = "Savia";
export const SLOGAN = "Sua vida, florescendo.";
const B = "/assets/brand";
// Cabeçalho, carregamento e telas do app: flor + savia., sem slogan
export const LOGO_HORIZONTAL = (altura = 32) =>
  `<img class="marca-logo" src="${B}/savia-logo-horizontal.png" alt="${MARCA}" height="${altura}" width="${Math.round(altura * 727 / 240)}">`;
// Login, cadastro e página pública: com slogan (não repetir a frase na mesma tela)
export const LOGO_INSTITUCIONAL = `<img class="marca-inst" src="${B}/savia-logo-institucional.png" alt="${MARCA} — ${SLOGAN}" width="189" height="214">`;
// Só a flor (favicon, ícone, redes sociais)
export const SIMBOLO = (tam = 40) => `<img class="marca-simbolo" src="${B}/savia-simbolo.png" alt="" width="${tam}" height="${Math.round(tam * 277 / 286)}">`;
