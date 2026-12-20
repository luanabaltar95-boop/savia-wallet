// PE-004 — dados FICTÍCIOS do protótipo (pessoa "Ana"). Nada aqui é real.
export const AGORA = Date.parse("2026-12-22T15:00:00-05:00"); // terça, 22 dez

export const PESSOA = { nome: "Ana", inicial: "A", moeda: "USD", recebe: "toda sexta" };

export const CONTAS = [
  { id: "azul", nome: "Banco Azul", final: "4821", tipo: "corrente", conexao: "conectado",
    banco: { atual: 560, disponivel: 500, saldoEm: null, recebidoEm: "2026-12-22T14:40:00-05:00" },
    processando: [
      { id: "alu", nome: "Aluguel", valor: 200, desde: "2026-12-21", noBanco: false },
      { id: "cartao", nome: "Pagamento do cartão", valor: 60, desde: "2026-12-22", noBanco: true },
    ],
    automaticos: [], reserva: 50 },
  { id: "norte", nome: "Banco Norte", final: "0193", tipo: "corrente", conexao: "manual",
    manual: { valor: 180, em: "2026-12-22T09:10:00-05:00" },
    processando: [], automaticos: [{ id: "stream", nome: "Streaming", valor: 15, dia: "24 dez" }], reserva: 0 },
  { id: "laranja", nome: "Conta Laranja", final: "7710", tipo: "corrente", conexao: "manual",
    manual: { valor: 90, em: "2026-12-13T10:00:00-05:00" }, processando: [], automaticos: [], reserva: 0 },
  { id: "verde", nome: "Poupança Verde", final: "3305", tipo: "poupanca", conexao: "manual",
    manual: { valor: 1200, em: "2026-12-20T10:00:00-05:00" }, processando: [], automaticos: [], reserva: 0 },
];

export const PROXIMO = { dia: "sex, 25 dez", valor: 1550, prevista: true };

// Compromissos do ciclo (vencimento original nunca muda ao reorganizar)
export const COMPROMISSOS = [
  { id: "cond", nome: "Condomínio de dezembro", cat: "moradia", valor: 789.37, vence: "2026-12-10", estado: "atrasada" },
  { id: "cel", nome: "Celular", cat: "assinaturas", valor: 67.38, vence: "2026-12-22", estado: "hoje" },
  { id: "net", nome: "Internet", cat: "assinaturas", valor: 40, vence: "2026-12-23", estado: "amanha" },
  { id: "luz", nome: "Eletricidade", cat: "moradia", valor: 92.47, vence: "2026-12-24", estado: "antes" },
  { id: "pet", nome: "Comida dos cachorros", cat: "cachorros", valor: 62.49, vence: "2026-12-26", estado: "planejada" },
  { id: "carro", nome: "Parcela do carro — outubro", cat: "carro", valor: 663.88, vence: "2026-10-22", estado: "adiada", adiadaPara: "1–7 jan" },
];

export const CICLOS = [
  { id: "c1", periodo: "18–24 dez", inicio: "2026-12-18", fim: "2026-12-24", estado: "Em andamento", atual: true,
    previsto: 1550, recebido: 1550, pago: 724.3, restante: 989.22, itens: ["cond", "cel", "net", "luz"] },
  { id: "c2", periodo: "25–31 dez", inicio: "2026-12-25", fim: "2026-12-31", estado: "Planejado",
    previsto: 1550, recebido: null, pago: 0, restante: 1214.4, itens: ["pet"] },
  { id: "c3", periodo: "1–7 jan", inicio: "2027-01-01", fim: "2027-01-07", estado: "Planejado",
    previsto: 1550, recebido: null, pago: 0, restante: 1702.9, itens: ["carro"] },
  { id: "c4", periodo: "8–14 jan", inicio: "2027-01-08", fim: "2027-01-14", estado: "Planejado",
    previsto: 1550, recebido: null, pago: 0, restante: 1310, itens: [] },
];

export const SEMANA_FECHADA = {
  periodo: "11–17 dez", fechada: "17 dez", recebido: 1550, pago: 1318.4,
  pagamentos: [
    { nome: "Passeador", cat: "cachorros", data: "12 dez", valor: 137.49, estado: "pago" },
    { nome: "Aluguel do apartamento — parcela de dezembro (minha parte)", cat: "moradia", data: "13 dez", valor: 600, estado: "pago" },
    { nome: "Cartão Gold — mínimo", cat: "cartao", data: "14 dez", valor: 55, estado: "pago" },
    { nome: "Mercado", cat: "alimentacao", data: "15 dez", valor: 100, estado: "pago" },
    { nome: "Seguro do carro", cat: "carro", data: "16 dez", valor: 110.66, estado: "proc" },
    { nome: "Academia", cat: "saude", data: "16 dez", valor: 40, estado: "devolvido", devolvido: 40 },
    { nome: "Limpeza", cat: "moradia", data: "17 dez", valor: 54.37, estado: "pago" },
    { nome: "Plano de saúde — restante", cat: "saude", data: "17 dez", valor: 260.88, estado: "pago" },
  ],
  transferidos: [{ nome: "Empréstimo pessoal", valor: 24.31, para: "18–24 dez" }, { nome: "Celular", valor: 67.38, para: "18–24 dez" }],
};

export const EVOLUIR = {
  fase: 0.42, titulo: "Seu jardim está crescendo",
  objetivos: [
    { nome: "Reserva de emergência", feito: 840, meta: 2000 },
    { nome: "Viagem de aniversário", feito: 310, meta: 900 },
  ],
  dividas: { quitadas: 2, total: 5, falta: 6420, proxima: "Cartão Gold", ritmo: "no ritmo atual, livre em ago/2028" },
  marcos: ["Primeira semana fechada", "3 semanas sem atraso", "Primeiro cartão quitado"],
};
