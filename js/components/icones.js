// =========================================================
// ÍCONES — traço fino, mesma espessura, herdam a cor do texto.
// =========================================================
const svg = (d, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONE = {
  salario: svg('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12h18"/>'),
  extra: svg('<path d="M4 16l5-5 4 4 7-7"/><path d="M15 8h5v5"/>'),
  avulsa: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/>'),
  pessoa: svg('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-3.5 4-5 7-5s6 1.5 7 5"/>'),
  mais: svg('<path d="M12 5v14M5 12h14"/>', 16),
  config: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>', 16),
  pontos: svg('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>', 20),
};

// Ícones de ação e de categoria (redesign): sempre acompanhados de rótulo
const s2 = (d, w = 22) => svg(d, w);
export const ICO = {
  banco: s2('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>'),
  gasto: s2('<path d="M6 4h12v16l-3-2-3 2-3-2-3 2z"/><path d="M9 9h6M9 13h4"/>'),
  pagar: s2('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16M9 15l2 2 4-4"/>'),
  cartao: s2('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),
  mais: s2('<path d="M12 5v14M5 12h14"/>'),
  menu: s2('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>'),
  estrela: s2('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>'),
  seta: s2('<path d="M9 5l7 7-7 7"/>', 18),
  copiar: s2('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>', 18),
  transferir: s2('<path d="M4 8h14l-3-3M20 16H6l3 3"/>'),
  importar: s2('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  alerta: s2('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>'),
  objetivo: s2('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  pessoa: s2('<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c1-3.5 4-5 7-5s6 1.5 7 5"/>'),
  moedas: s2('<circle cx="9" cy="9" r="5"/><path d="M15.5 9.2A5 5 0 1 1 9.2 15.5"/>'),
  sair: s2('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>'),
  cadeado: s2('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  lupa: s2('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', 17),
  dados: s2('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>'),
};
export const ICO_CAT = {
  moradia: s2('<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>'),
  carro: s2('<path d="M5 16l1.5-5a2 2 0 0 1 2-1.5h7a2 2 0 0 1 2 1.5L19 16"/><rect x="4" y="16" width="16" height="3" rx="1.5"/>'),
  saude: s2('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
  assinaturas: s2('<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M10 9l4 2-4 2z"/><path d="M8 20h8"/>'),
  investimentos: s2('<path d="M4 16l5-5 4 4 7-7"/><path d="M15 8h5v5"/>'),
  alimentacao: s2('<path d="M4 5h2l2 10h10l2-7H7"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>'),
  outras: s2('<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>'),
};
ICO_CAT.casa = ICO_CAT.moradia; ICO_CAT.transporte = ICO_CAT.carro; ICO_CAT.outros = ICO_CAT.outras;
ICO_CAT.pessoal = ICO.pessoa; ICO_CAT.pessoas = ICO.pessoa;
ICO_CAT.cachorros = s2('<ellipse cx="12" cy="15.5" rx="4" ry="3.5"/><circle cx="6.5" cy="10" r="1.8"/><circle cx="10" cy="6.5" r="1.8"/><circle cx="14" cy="6.5" r="1.8"/><circle cx="17.5" cy="10" r="1.8"/>');
// PE-004.4: no lugar dos "três pontos", um recibo; e serviços (internet, celular, assinaturas)
ICO_CAT.outras = s2('<path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>');
ICO_CAT.outros = ICO_CAT.outras;
ICO_CAT.servicos = s2('<path d="M4.5 9.5a11 11 0 0 1 15 0"/><path d="M7.5 12.8a6.5 6.5 0 0 1 9 0"/><circle cx="12" cy="16.5" r="1.3" fill="currentColor"/>');
ICO_CAT.transferencia = ICO.transferir;
ICO_CAT.cartao = ICO.cartao;
ICO_CAT.animais = ICO_CAT.cachorros;
export const icoCat = (id) => ICO_CAT[id] || ICO_CAT.outras;

// Ícone de uma conta pelo que ela é: cartão, carro, alimentação, transferência, animais,
// moradia, serviços. Nome primeiro (o usuário escreve "Passeador", "BMW", "Tia Lucy"),
// depois a categoria; por fim um recibo. Só visual: não muda categoria nem número.
const PALAVRAS = [
  ["cartao", /cart[aã]o|apple card|visa|master|amex|affirm|klarna|fatura/i],
  ["carro", /\bbmw\b|carro|gasolina|combust|uber|lyft|ped[aá]gio|estaciona|seguro auto|ve[ií]culo|transporte/i],
  ["animais", /cachorr|passeador|\bpet\b|vet|ra[cç][aã]o|dog|gato/i],
  ["alimentacao", /comida|mercado|alimenta|restaurante|supermerc|feira|ifood|delivery|lanche/i],
  ["moradia", /aluguel|condom[ií]nio|\bluz\b|energia|eletric|edesur|[aá]gua|aysa|\bg[aá]s\b|metrogas|storage|filtro|casa|limpeza/i],
  ["servicos", /internet|wi-?fi|celular|telefone|at&t|\batt\b|streaming|netflix|spotify|assinatura|plano de/i],
  ["saude", /sa[uú]de|m[eé]dic|farm[aá]cia|dentista|conv[eê]nio|terapia|seguro de vida/i],
  ["transferencia", /transfer|pix|envio|\btia\b|\bm[aã]e\b|\bpai\b|empr[eé]stimo|pessoal/i],
];
export function iconeDaConta({ nome = "", categoria = "", cartao = false, grupo = "" } = {}) {
  if (cartao) return ICO_CAT.cartao;
  for (const [k, re] of PALAVRAS) if (re.test(nome)) return ICO_CAT[k];
  if (categoria && ICO_CAT[categoria] && categoria !== "outras" && categoria !== "outros") return ICO_CAT[categoria];
  if (grupo === "vida") return ICO_CAT.alimentacao;
  return ICO_CAT.outras;
}

// Ícones das seções da Hoje (mesmo traço e tamanho): PE-004.4
export const ICO_SEC = {
  pagar: s2('<rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14.5 9.5H17M14.5 15.5H17"/>', 18),
  pagas: s2('<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.2l2.5 2.5 4.9-5"/>', 18),
  processando: s2('<path d="M7 3.5h10M7 20.5h10"/><path d="M8 3.5c0 4.5 8 4.5 8 9s-8 4.5-8 8M16 3.5c0 4.5-8 4.5-8 9"/>', 18),
  atencao: s2('<path d="M12 3.5l7 2.8v5.2c0 4.4-3 7.6-7 9-4-1.4-7-4.6-7-9V6.3z"/>', 18),
  anteriores: s2('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 18),
  proximos: s2('<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>', 18),
  entrada: s2('<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>', 18),
  carteira: s2('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2.5"/><circle cx="16" cy="13.5" r="1.2" fill="currentColor"/>', 18),
  banco: s2('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>', 18),
  check: s2('<path d="M5.5 12.5l4 4 9-9"/>', 16),
  alca: s2('<circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/>', 14),
  calculo: s2('<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h1M12 12h1M15.5 12h0M8.5 16h1M12 16h1M15.5 16h0"/>', 18),
  priorizar: s2('<path d="M12 19V6M6.5 11.5L12 6l5.5 5.5"/>', 16),
  adiar: s2('<path d="M5 12h12M13 7l5 5-5 5"/>', 16),
  editar: s2('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 16),
  devolucao: s2('<path d="M9 6L4 11l5 5"/><path d="M4 11h10a5 5 0 0 1 0 10h-3"/>', 16),
  detalhes: s2('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h0"/>', 16),
};

