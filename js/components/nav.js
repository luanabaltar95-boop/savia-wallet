// =========================================================
// NAVEGAÇÃO — barra inferior: Home | Hoje | + | (atalho) | Mais.
//   "+"   só ações de adicionar (registrar gasto, conta a pagar, banco, cartão)
//   "Mais" o menu de páginas: Minhas contas, os módulos ligados (na ordem
//          que escolhi) e Ajustes. Atalho e ordem: Ajustes → Meu menu.
// =========================================================
import { ordemMenu, ativo, atalhosDe, blocoLiberado } from "../core/modulos.js";
import { ICO } from "./icones.js";
import { parte } from "../core/config.js";
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const PRINCIPAIS = [
  { id: "home", label: "Home", icon: svg('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>') },
  { id: "hoje", label: "Hoje", icon: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>') },
];

export const MENU = [
  { id: "contas", label: "Minhas contas", desc: "Bancos, gastos e contas a pagar", icon: svg('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>') },
  { id: "planejar", label: "Planejar uma compra", desc: "Quanto custa e como muda a semana", icon: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>') },
  { id: "extra", label: "Dinheiro extra", desc: "Quanto entrou a mais na semana", icon: svg('<path d="M4 16l5-5 4 4 7-7"/><path d="M15 8h5v5"/>') },
  { id: "dividas", label: "Dívidas", desc: "Quanto falta e por onde começar", icon: svg('<path d="M4 18V9M10 18V5M16 18v-6M22 18H2"/>') },
  { id: "dividir", label: "Dividir", desc: "Quem paga e quem recebe", icon: svg('<circle cx="9" cy="9" r="3"/><circle cx="16" cy="10" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M14 15c3 0 6 1.5 6 4"/>') },
  { id: "ajustes", label: "Ajustes", desc: "Pagamento, objetivos e conta", icon: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>') },
];

export const PAGINAS = [...PRINCIPAIS, ...MENU].map((p) => p.id);
const porId = (id) => MENU.find((m) => m.id === id);

// Menu da pessoa: base + módulos ligados (na ordem dela) + Ajustes
export function menuDe(state) {
  const mods = ordemMenu(state).filter((m) => ativo(state, m.id)).map((m) => porId(m.pagina)).filter(Boolean);
  return [porId("contas"), ...mods, porId("ajustes")];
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
  const atalho = atalhosDe(state).map((id) => porId(id)).filter(Boolean)[0];
  const noMais = menu.some((m) => m.id === page) && (!atalho || atalho.id !== page);
  const tab = (t) => `<li><a href="#${t.id}" ${t.id === page ? 'aria-current="page"' : ""}>${t.icon}<span>${t.label}</span></a></li>`;
  const folha = aberto === "mais"
    ? `<div class="menu-sheet" id="menu-mais" role="menu" aria-label="Páginas">
        ${menu.map((m) => `<a role="menuitem" href="#${m.id}" class="menu-item ${m.id === page ? "on" : ""}">
          <span class="menu-icon">${m.icon}</span><span><b>${m.label}</b><small>${m.desc}</small></span></a>`).join("")}
      </div>`
    : aberto === "acoes"
    ? `<div class="menu-sheet acoes" id="menu-acoes" role="menu" aria-label="Adicionar">
        ${acoesDe(state).map((a) => `<button type="button" role="menuitem" class="menu-item" data-acao="${a.id}">
          <span class="menu-icon add">${a.icon}</span><span><b>${a.label}</b><small>${a.desc}</small></span></button>`).join("")}
      </div>` : "";
  nav.innerHTML = `
    ${aberto ? `<div class="menu-backdrop" data-close></div>${folha}` : ""}
    <ul>
      ${tab(PRINCIPAIS[0])}
      ${tab(PRINCIPAIS[1])}
      <li><button class="plus ${aberto === "acoes" ? "open" : ""}" id="plus" aria-expanded="${aberto === "acoes"}" aria-controls="menu-acoes" aria-label="Adicionar">${ICO.mais}</button></li>
      ${atalho ? tab(atalho) : ""}
      <li><button class="tab-mais ${noMais ? "on" : ""}" id="mais" aria-expanded="${aberto === "mais"}" aria-controls="menu-mais" ${noMais ? 'aria-current="page"' : ""}>${ICO.menu}<span>Mais</span></button></li>
    </ul>`;
}
