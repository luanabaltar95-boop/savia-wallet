// B5 — Conciliação inteligente de ponta a ponta (sem rede): linha do banco → decisão →
// aplicar na carteira (idempotente) → desfazer. Dados fictícios.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed, saldoAtual: saldoCartao } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const { saldoAtual } = await import("../js/core/saldo.js");
const { entradasDaSemana } = await import("../js/core/entradas.js");
const { estadoPagamento, comoProcessando } = await import("../js/core/estadoPagamento.js");
const CJ = await import("../js/core/conciliar.js");
const CX = await import("../js/integracao/contexto.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const DEZ11 = "2026-12-11";
const AGORA = Date.parse("2026-12-15T12:00:00Z");
const carteira = () => ({
  renda: {}, pagos: {},
  bancos: [{ id: "chase", banco: "Chase", tipo: "checking", saldo: 1000, saldoEm: Date.parse("2026-12-01T12:00:00Z") }],
  config: { inicio: "2026-11-20", moeda: "USD", pedidos: [],
    entradas: [{ id: "extra", nome: "Entregas", tipo: "variavel", valor: 300, conta: "chase" }],
    cartoes: [{ id: "apple", nome: "Apple Card", saldo: 900, minimo: 35, dia: 16, confirmado: true, saldoEm: Date.parse("2026-12-01T12:00:00Z") }],
    mensais: [{ id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" }] },
});
const CONTAS = [
  { id: "acc-chk", conexao: "cx1", tipo: "corrente", moeda: "USD", vinculo: { tipo: "banco", id: "chase" } },
  { id: "acc-cc", conexao: "cx1", tipo: "cartao", moeda: "USD", vinculo: { tipo: "cartao", id: "apple" } },
];
let seq = 0;
const linha = (conta, valor, data, extra = {}) => ({ id: `row-${++seq}`, conexao_id: "cx1", id_externo: extra.idExterno || `tx-${seq}`, conta_id: conta, valor, data, moeda: "USD",
  descricao: extra.descricao || "MOV", estabelecimento: extra.estabelecimento || null, categoria_provedor: extra.categoria || null, pendente: !!extra.pendente,
  motivo_remocao: extra.removida || null, id_pendente_origem: extra.origem || null });
const decidirTudo = (st, linhas) => {
  invalidate(st);
  const txs = linhas.map(CX.transacaoDaLinha);
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: txs }, AGORA);
  return { ctx, decs: txs.map((t) => CX.decidirMovimento(st, t, ctx)) };
};
const aplicar = (st, ctx, d, extra = {}) => { const r = CJ.aplicarDecisao(getSeed(st), st, { ...d, ...extra }, { ...CX.infoDoAlvo(ctx, d), ...(extra.info || {}) }, AGORA); invalidate(st); return r; };
const banco = (st) => saldoAtual(st, st.bancos[0], AGORA + 864e5);
const cartao = (st) => saldoCartao(st, st.config.cartoes[0]);
const retrato = (st) => JSON.stringify({ pagos: st.pagos, renda: st.renda, gastos: st.gastos || [], movs: st.movs || [], transferencias: st.transferencias || [], devolucoes: st.devolucoes || [] });

t("entrada prevista: depósito sugerido como 'Entregas' → confirma a entrada existente (não cria outra)", () => {
  const st = carteira();
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", 300, "2026-12-11", { descricao: "DELIVERY CO PAYOUT" })]);
  eq([decs[0].nivel, decs[0].tipo], ["sugerida", "entrada"]);
  sim(aplicar(st, ctx, decs[0]).ok);
  const e = entradasDaSemana(getSeed(st), st, DEZ11, AGORA).find((x) => x.id === "extra");
  sim(e.confirmado && e.valor === 300, "entrada confirmada com o valor do banco");
  const again = decidirTudo(st, [linha("acc-chk", 300, "2026-12-11", { idExterno: "tx-1" })]);
  eq(again.decs[0].nivel, "feito", "a mesma transação não é conciliada de novo");
});

t("conta do plano paga pelo banco: marca paga uma vez; saldo desconta uma vez", () => {
  const st = carteira();
  const antes = banco(st);
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", -55, "2026-12-15", { descricao: "ISP INTERNET" })]);
  eq([decs[0].tipo, decs[0].alvo.id], ["pagamento_conta", "net"]);
  aplicar(st, ctx, decs[0]);
  eq(estadoPagamento(st, DEZ11, "net").estado, "pago");
  eq(banco(st), antes - 55, "−55 uma vez");
  const r = aplicar(st, ctx, decs[0]);
  sim(r.repetida && banco(st) === antes - 55, "aplicar de novo não desconta de novo");
});

t("pendente → processando (comprometido, banco intacto) → confirmada herda e vira paga, desconto único", () => {
  const st = carteira();
  const antes = banco(st);
  const pend = linha("acc-chk", -55, "2026-12-14", { pendente: true, idExterno: "p-net" });
  let r = decidirTudo(st, [pend]);
  eq([r.decs[0].tipo, r.decs[0].operacoes[0].tipo], ["pagamento_processando", "marcar_processando"]);
  aplicar(st, r.ctx, r.decs[0]);
  eq(estadoPagamento(st, DEZ11, "net").estado, "processando");
  eq(banco(st), antes, "o banco ainda tem o dinheiro");
  const conf = linha("acc-chk", -55, "2026-12-15", { idExterno: "c-net", origem: "p-net" });
  r = decidirTudo(st, [{ ...pend, motivo_remocao: "confirmada" }, conf]);
  eq([r.decs[1].tipo, r.decs[1].nivel, r.decs[1].por], ["pagamento_confirmado", "automatica", "heranca"]);
  aplicar(st, r.ctx, r.decs[1]);
  eq(estadoPagamento(st, DEZ11, "net").estado, "pago");
  eq(banco(st), antes - 55, "desconta uma vez, quando saiu");
  eq(Object.keys(st.pagos[DEZ11]).length, 1, "um pagamento só");
});

t("processando informado por mim + pendente do banco → só liga (não cria outro pagamento)", () => {
  const st = carteira();
  st.pagos[DEZ11] = { net: comoProcessando({ valor: 55, juros: 0, data: "2026-12-14", quitado: true, banco: "chase", ts: AGORA, nome: "Internet" }) };
  const r = decidirTudo(st, [linha("acc-chk", -55, "2026-12-14", { pendente: true })]);
  eq(r.decs[0].operacoes.map((o) => o.tipo), ["ligar_pendente"]);
  aplicar(st, r.ctx, r.decs[0]);
  eq(st.pagos[DEZ11].net.transacoes.length, 1);
  eq(estadoPagamento(st, DEZ11, "net").estado, "processando");
});

t("pagamento devolvido: sem a minha confirmação não aplica; confirmado registra devolução e a dívida do cartão volta", () => {
  const st = carteira();
  st.pagos[DEZ11] = { "min-apple": { valor: 300, juros: 0, data: "2026-12-12", quitado: true, banco: "chase", ts: Date.parse("2026-12-12T12:00:00Z"), nome: "Apple Card", saiuEm: Date.parse("2026-12-12T12:00:00Z") } };
  st.movs = [{ id: `pg:${DEZ11}:min-apple`, cartao: "apple", tipo: "pagamento", valor: 300, ts: Date.parse("2026-12-12T12:00:00Z") }];
  const divida = cartao(st);
  const r = decidirTudo(st, [linha("acc-chk", 300, "2026-12-16", { descricao: "RETURNED PAYMENT APPLECARD" })]);
  eq([r.decs[0].tipo, r.decs[0].nivel], ["pagamento_cartao_devolvido", "confirmar"]);
  eq(aplicar(st, r.ctx, r.decs[0]).erro, "SEM_CONFIRMACAO", "não restaura sem eu confirmar");
  eq((st.devolucoes || []).length, 0);
  sim(aplicar(st, r.ctx, r.decs[0], { confirmadoPelaPessoa: true, info: { isoRegistro: DEZ11, motivo: "saldo" } }).ok);
  eq(estadoPagamento(st, DEZ11, "min-apple").estado, "devolvido");
  eq(cartao(st), divida + 300, "a dívida do cartão volta uma vez");
  eq(st.devolucoes[0].origem, "integracao");
});

t("reembolso de compra no cartão: reduz a dívida e o gasto; não é renda nem devolução", () => {
  const st = carteira();
  const compra = linha("acc-cc", -80, "2026-12-02", { estabelecimento: "Loja Teste", descricao: "LOJA TESTE" });
  const reemb = linha("acc-cc", 80, "2026-12-10", { estabelecimento: "Loja Teste", descricao: "LOJA TESTE REFUND" });
  const divida = cartao(st), renda = rendaEfetiva(getSeed(st), st, DEZ11).valor;
  const r = decidirTudo(st, [compra, reemb]);
  eq(r.decs[1].tipo, "reembolso_compra");
  aplicar(st, r.ctx, r.decs[1]);
  eq(cartao(st), divida - 80, "dívida menor");
  eq(rendaEfetiva(getSeed(st), st, DEZ11).valor, renda, "renda igual");
  eq((st.devolucoes || []).length, 0, "não é devolução");
});

t("compra no cartão: gasto no cartão + dívida sobe; o banco não muda", () => {
  const st = carteira();
  const b0 = banco(st), d0 = cartao(st);
  const r = decidirTudo(st, [linha("acc-cc", -42, "2026-12-13", { estabelecimento: "Mercado Teste" })]);
  eq(r.decs[0].tipo, "compra_cartao");
  aplicar(st, r.ctx, r.decs[0]);
  eq([cartao(st), banco(st)], [d0 + 42, b0]);
});

t("pagamento da fatura (saída na conta + crédito no cartão): uma transferência só; dívida e banco caem uma vez", () => {
  const st = carteira();
  const b0 = banco(st), d0 = cartao(st);
  const saida = linha("acc-chk", -300, "2026-12-12", { descricao: "APPLECARD PAYMENT" });
  const entra = linha("acc-cc", 300, "2026-12-13", { descricao: "PAYMENT THANK YOU" });
  const r = decidirTudo(st, [saida, entra]);
  eq([r.decs[0].tipo, r.decs[1].tipo], ["pagamento_fatura", "pagamento_fatura"]);
  aplicar(st, r.ctx, r.decs[0]); aplicar(st, r.ctx, r.decs[1]);
  eq([banco(st), cartao(st)], [b0 - 300, d0 - 300], "uma vez de cada lado");
});

t("pendente removida e transação cancelada: nada muda sozinho", () => {
  const st = carteira();
  st.pagos[DEZ11] = { net: comoProcessando({ valor: 55, juros: 0, data: "2026-12-14", quitado: true, banco: "chase", ts: AGORA, nome: "Internet", transacoes: ["plaid:cx1:p-x"] }) };
  st.conciliacoes = [{ id: "cc-1", transacao: "plaid:cx1:p-x", tipo: "pagamento_processando", alvo: { tipo: "conta", id: "net", periodo: DEZ11 }, por: "pessoa", em: AGORA, desfeitaEm: null, ops: [] }];
  const antes = retrato(st);
  const r = decidirTudo(st, [linha("acc-chk", -55, "2026-12-14", { pendente: true, idExterno: "p-x", removida: "banco" })]);
  eq([r.decs[0].tipo, r.decs[0].nivel, r.decs[0].operacoes.length], ["pendente_removida", "confirmar", 0], "vira pergunta, sem operação");
  eq(retrato(st), antes, "nada mudou");
  eq(estadoPagamento(st, DEZ11, "net").estado, "processando");
});

t("desfazer volta a carteira exatamente ao que era (entrada, pagamento, compra, reembolso, fatura, devolução)", () => {
  const st = carteira();
  st.pagos[DEZ11] = { "min-apple": { valor: 300, juros: 0, data: "2026-12-12", quitado: true, banco: "chase", ts: Date.parse("2026-12-12T12:00:00Z"), nome: "Apple Card", saiuEm: Date.parse("2026-12-12T12:00:00Z") } };
  const antes = retrato(st);
  const linhas = [
    linha("acc-chk", 300, "2026-12-11"), linha("acc-chk", -55, "2026-12-15"),
    linha("acc-cc", -42, "2026-12-13", { estabelecimento: "Mercado Teste" }),
    linha("acc-chk", 300, "2026-12-16", { descricao: "RETURNED PAYMENT" }),
  ];
  const r = decidirTudo(st, linhas);
  const ids = r.decs.map((d) => aplicar(st, r.ctx, d, { confirmadoPelaPessoa: true, info: { isoRegistro: DEZ11 } })).filter((x) => x.ok).map((x) => x.conciliacao.id);
  sim(ids.length === 4, "4 aplicadas");
  [...ids].reverse().forEach((id) => sim(CJ.desfazerConciliacao(st, id, AGORA).ok, id));
  invalidate(st);
  eq(retrato(st), antes, "carteira igual à de antes");
  sim(!CJ.desfazerConciliacao(st, ids[0], AGORA).ok, "não desfaz duas vezes");
});

t("mesmo alvo do período não é conciliado duas vezes (segundo depósito igual pede confirmação)", () => {
  const st = carteira();
  let r = decidirTudo(st, [linha("acc-chk", 300, "2026-12-11")]);
  aplicar(st, r.ctx, r.decs[0]);
  r = decidirTudo(st, [linha("acc-chk", 300, "2026-12-12")]);
  sim(r.decs[0].nivel !== "sugerida" || r.decs[0].alvo?.id !== "extra", "não sugere a mesma entrada de novo");
});

t("falha no meio de uma decisão não deixa nada pela metade", () => {
  const st = carteira();
  const antes = retrato(st);
  const r = decidirTudo(st, [linha("acc-chk", -55, "2026-12-15")]);
  const ruim = { ...r.decs[0], operacoes: [...r.decs[0].operacoes, { tipo: "ligar_pendente", idempotencia: "x>ligar_pendente>conta:nada@2026-12-11", alvo: { tipo: "conta", id: "nada", periodo: DEZ11 } }] };
  eq(CJ.aplicarDecisao(getSeed(st), st, ruim, CX.infoDoAlvo(r.ctx, r.decs[0]), AGORA).erro, "SEM_PAGAMENTO");
  eq(retrato(st), antes, "tudo ou nada");
});

t("conta do banco que não liguei: fica de fora (contagem), sem pergunta por movimento", () => {
  const st = carteira();
  invalidate(st);
  const linhas = [linha("acc-sav", -10, "2026-12-12"), linha("acc-sav", 20, "2026-12-12")];
  const txs = linhas.map(CX.transacaoDaLinha);
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: txs }, AGORA);
  const g = CX.agrupar(txs.map((x) => CX.decidirMovimento(st, x, ctx)));
  eq([g.semLigacao.length, g.perguntas.length, g.sugeridas.length], [2, 0, 0]);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
