// =========================================================
// NAVEGAÇÃO (PE-004) — barra inferior com 4 abas: Hoje | Planejar | Contas | Evoluir.
//   Hoje     dinheiro do dia · Planejar ciclos e compras · Contas bancos, cartões, contas a pagar,
//   ganhos, empréstimos, dividir · Evoluir jornada, objetivos, conquistas.
//   Perfil e Ajustes (só do aplicativo) no canto superior direito (components/perfil.js).
//   Adicionar fica onde a coisa mora: "Registrar gasto" e "Adicionar conta a pagar"
//   em Contas e na Hoje, "Outra entrada" na Hoje, "Adicionar cartão" em Dívidas.
// =========================================================
import { blocoLiberado } from "../core/modulos.js";
import { ICO } from "./icones.js";
import { parte } from "../core/config.js";
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const PRINCIPAIS = [
  { id: "hoje", label: "Hoje", icon: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>') },
  { id: "planejar", label: "Planejar", icon: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>') },
  { id: "contas", label: "Contas", icon: svg('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>') },
  { id: "evoluir", label: "Evoluir", icon: svg('<path d="M12 21v-9"/><path d="M12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 15c0-3-2.5-5.5-6-5.5 0 3.5 2.5 5.5 6 5.5z"/>') },
];
// Páginas que não estão na barra, mas continuam com endereço próprio (abertas a partir de Contas e Evoluir)
const OUTRAS = [
  { id: "dividas", icon: svg('<path d="M4 18V9M10 18V5M16 18v-6M22 18H2"/>') },
  { id: "dividir", icon: svg('<circle cx="9" cy="9" r="3"/><circle cx="16" cy="10" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M14 15c3 0 6 1.5 6 4"/>') },
  { id: "ajustes", icon: svg('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>') },
];

// "home" e "extra" seguem como rotas (sem lugar na barra) para links antigos não quebrarem
export const PAGINAS = [...PRINCIPAIS, ...OUTRAS].map((p) => p.id).concat("home", "extra");
export const iconeModulo = (pagina) => ([...PRINCIPAIS, ...OUTRAS].find((m) => m.id === pagina) || {}).icon || "";
// Qual aba fica acesa para uma página fora da barra
const ABA_DE = { home: "evoluir", dividas: "contas", dividir: "contas", extra: "hoje", ajustes: "" };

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

export function renderNav(nav, page) {
  if (page.startsWith("extra-")) page = "extra";
  const aba = ABA_DE[page] ?? page;
  nav.innerHTML = `<ul>${PRINCIPAIS.map((t) => `<li><a href="/${t.id}" ${t.id === aba ? 'aria-current="page"' : ""}>${t.icon}<span>${t.label}</span></a></li>`).join("")}</ul>`;
}
