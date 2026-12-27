// =========================================================
// ROTAS — URLs limpas com a History API (Brand Identity 001.1).
//   /hoje, /contas/bancos, /ajustes/ganhos, /perfil, /login…
// Por dentro o app continua usando "pagina/sub" (ex.: "ajustes/ciclo");
// aqui fica a tradução para o endereço público e de volta.
// Links antigos com # (#hoje, #ajustes/ciclo) viram o caminho novo no navegador.
// Fragmentos com "=" (tokens dos links de e-mail) NUNCA passam por aqui:
// core/retornoLink.js lê e limpa antes de tudo.
// Ver docs/ROUTING.md.
// =========================================================

// Telas públicas (sem sessão) → modo do login
export const PUBLICAS = { login: "entrar", signup: "criar", "forgot-password": "esqueci", "reset-password": "nova-senha", "auth/callback": "callback" };
const MODO_PATH = { entrar: "login", criar: "signup", esqueci: "forgot-password" };

// Ajustes: nome interno da tela ↔ nome no endereço
const AJ_URL = { ciclo: "ganhos", financiamentos: "parcelamentos", objetivo: "objetivos", cambio: "moedas" };
const AJ_INT = Object.fromEntries(Object.entries(AJ_URL).map(([a, b]) => [b, a]));

const limpa = (r) => String(r || "").replace(/^[#/]+/, "").replace(/\/+$/, "");

// "ajustes/ciclo" → "/ajustes/ganhos" · "ajustes/perfil" → "/perfil" · "home" → "/home"
export function caminhoDe(rota) {
  const r = limpa(rota);
  if (!r) return "/";
  if (PUBLICAS[r] !== undefined) return `/${r}`;
  const [p, sub] = r.split("/");
  if (p === "ajustes" && sub === "perfil") return "/perfil";
  if (p === "ajustes" && sub === "objetivo") return "/objetivos";
  const s = p === "ajustes" && sub ? AJ_URL[sub] || sub : sub;
  return `/${p}${s ? `/${s}` : ""}`;
}

// "/ajustes/ganhos" → "ajustes/ciclo" · "/perfil" → "ajustes/perfil" · "/login" → { publica: "entrar" }
export function rotaDe(pathname) {
  const r = limpa(decodeURIComponent(pathname || ""));
  if (PUBLICAS[r] !== undefined) return { publica: PUBLICAS[r], rota: "" };
  if (r === "perfil") return { rota: "ajustes/perfil" };
  if (r === "objetivos") return { rota: "ajustes/objetivo" };
  const [p, sub] = r.split("/");
  if (p === "ajustes" && sub) return { rota: `ajustes/${AJ_INT[sub] || sub}` };
  return { rota: r };
}

// Fragmento antigo de rota (#hoje, #contas/bancos). Com "=" é retorno de autenticação: não é rota.
export function rotaDoHash(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h || h.includes("=") || h.includes("&")) return null;
  return limpa(h);
}

// Converte o endereço atual: #rota antiga → /rota (substitui, sem criar histórico)
export function migrarHash() {
  if (typeof location === "undefined") return false;
  const r = rotaDoHash(location.hash);
  if (r === null) return false;
  history.replaceState(history.state, "", caminhoDe(r) + location.search);
  return true;
}

export const rotaAtual = () => rotaDe(location.pathname);

// Navega dentro do app (sem recarregar). Mantém ?mock e afins.
//   Antes de ir, guarda a rolagem da tela atual no histórico (volta para o mesmo lugar).
//   Entradas criadas aqui ficam marcadas como `interno`: o botão de voltar do cabeçalho
//   usa history.back() só quando há uma origem dentro do app (DIV-002.1).
//   substituir: troca o endereço sem criar entrada (abas, destino seguro).
export function ir(rota, { substituir = false } = {}) {
  const url = caminhoDe(rota) + location.search;
  if (url !== location.pathname + location.search) {
    const st = history.state || {};
    if (substituir) history.replaceState({ interno: !!st.interno }, "", url);
    else {
      try { history.replaceState({ ...st, y: window.scrollY || 0 }, ""); } catch { /* sem history */ }
      history.pushState({ interno: true }, "", url);
    }
  }
  window.dispatchEvent(new CustomEvent("savia:rota"));
}

// Voltar do cabeçalho: volta no histórico quando vim de dentro do app; aberto por link
// direto (sem origem interna), vai para um destino seguro sem empilhar histórico.
export function voltar(destino) {
  if ((history.state || {}).interno && history.length > 1) history.back();
  else ir(destino || "hoje", { substituir: true });
}

export const caminhoDoModo = (modo) => `/${MODO_PATH[modo] || "login"}`;

// Título da aba
const TITULOS = {
  home: "", evoluir: "Evoluir", "evoluir/caminho": "Minha jornada", hoje: "Hoje", contas: "Minhas contas", dividas: "Dívidas", dividir: "Dividir", planejar: "Planejar",
  ajustes: "Ajustes", "ajustes/objetivo": "Meus objetivos", "ajustes/perfil": "Perfil", "ajustes/ciclo": "Meus ganhos",
  "ajustes/seguranca": "Segurança", "ajustes/dados": "Meus dados", extra: "Dinheiro extra",
  entrar: "Entrar", criar: "Criar usuário", esqueci: "Esqueci minha senha", "nova-senha": "Nova senha", naoEncontrada: "Página não encontrada",
};
export function tituloDe(chave) {
  const [p] = String(chave).split("/");
  const t = TITULOS[chave] ?? TITULOS[p] ?? "";
  return t ? `${t} | Savia` : "Savia";
}
