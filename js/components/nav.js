// =========================================================
// NAVEGAÇÃO — barra inferior com 4 abas iguais: Home | Hoje | Contas | Mais.
//   Contas → Minhas contas (bancos, gastos, contas a pagar)
//   Mais   → os módulos ligados (na ordem que escolhi) e Ajustes.
//   Adicionar fica onde a coisa mora: "Registrar gasto" e "Adicionar conta a pagar"
//   em Contas e na Hoje, "Outra entrada" na Hoje, "Adicionar cartão" em Dívidas.
// =========================================================
import { ordemMenu, ativo, blocoLiberado } from "../core/modulos.js";
import { ICO } from "./icones.js";
import { parte } from "../core/config.js";
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const PRINCIPAIS = [
  { id: "home", label: "Home", icon: svg('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>') },
  { id: "hoje", label: "Hoje", icon: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>') },
];

const CONTAS = { id: "contas", label: "Contas", desc: "Bancos, gastos e contas a pagar", icon: svg('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>') };
export const MENU = [
  { id: "planejar", label: "Planejar uma compra", desc: "Ver se cabe no meu plano", icon: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>') },
  { id: "dividas", label: "Dívidas", desc: "Quanto falta e por onde começar", icon: svg('<path d="M4 18V9M10 18V5M16 18v-6M22 18H2"/>') },
  { id: "dividir", label: "Dividir", desc: "Acertos, contas divididas e a receber", icon: svg('<circle cx="9" cy="9" r="3"/><circle cx="16" cy="10" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M14 15c3 0 6 1.5 6 4"/>') },
  { id: "ajustes", label: "Ajustes", desc: "Pagamento, objetivos e conta", icon: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>') },
];

// "extra" segue como rota (sem lugar no menu), para links antigos não quebrarem
export const PAGINAS = [...PRINCIPAIS, CONTAS, ...MENU].map((p) => p.id).concat("extra");
export const iconeModulo = (pagina) => (MENU.find((m) => m.id === pagina) || {}).icon || "";
const porId = (id) => MENU.find((m) => m.id === id);

// Menu da pessoa: base + módulos ligados (na ordem dela) + Ajustes
export function menuDe(state) {
  const mods = ordemMenu(state).filter((m) => ativo(state, m.id)).map((m) => porId(m.pagina)).filter(Boolean);
  return [...mods, porId("ajustes")];
}

// Ações do "+" (cartão só com o módulo de dívidas ligado)
export function acoesDe(state) {
  return [
    { id: "gasto", label: "Registrar gasto", desc: "Uma despesa que aconteceu", icon: ICO.gasto },
    { id: "pagar", label: "Adicionar conta a pagar", desc: "Futura ou que se repete", icon: ICO.pagar },
    { id: "banco", label: "Adicionar banco", desc: "Uma conta bancária", icon: ICO.banco },
    ...(blocoLiberado(state, "cartoes") ? [{ id: "cartao", label: "Adicionar cartão", desc: "Cartão de crédito", icon: ICO.cartao }] : []),
    ...(parte(state, "cartoes").length ? [{ id: "pagarCartao", label: "Pagar cartão", desc: "Pago agora ou agendado", icon: ICO.cartao }] : []),
  ];
}

export function renderNav(nav, page, aberto, state) {
  if (page.startsWith("extra-")) page = "extra";
  const menu = menuDe(state);
  const noMais = menu.some((m) => m.id === page);
  const tab = (t) => `<li><a href="/${t.id}" ${t.id === page ? 'aria-current="page"' : ""}>${t.icon}<span>${t.label}</span></a></li>`;
  const folha = aberto === "mais"
    ? `<div class="menu-sheet" id="menu-mais" role="menu" aria-label="Páginas">
        ${menu.map((m) => `<a role="menuitem" href="/${m.id}" class="menu-item ${m.id === page ? "on" : ""}">
          <span class="menu-icon">${m.icon}</span><span><b>${m.label}</b><small>${m.desc}</small></span></a>`).join("")}
      </div>` : "";
  nav.innerHTML = `
    ${aberto === "mais" ? `<div class="menu-backdrop" data-close></div>${folha}` : ""}
    <ul>
      ${tab(PRINCIPAIS[0])}
      ${tab(PRINCIPAIS[1])}
      ${tab(CONTAS)}
      <li><button class="tab-mais ${noMais ? "on" : ""}" id="mais" aria-expanded="${aberto === "mais"}" aria-controls="menu-mais" ${noMais ? 'aria-current="page"' : ""}>${ICO.menu}<span>Mais</span></button></li>
    </ul>`;
}
