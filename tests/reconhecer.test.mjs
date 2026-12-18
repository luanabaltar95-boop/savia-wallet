// Bank Connect 002 — reconhecimento financeiro, salário variável e fuso financeiro (sem rede). Dados fictícios.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo } = await import("../js/core/calendar.js");
const { invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const { entradasDaSemana } = await import("../js/core/entradas.js");
const CJ = await import("../js/core/conciliar.js");
const CX = await import("../js/integracao/contexto.js");
const { reconhecer } = await import("../js/integracao/reconhecer.js");
const F = await import("../js/core/fuso.js");
const S = await import("../js/integracao/saldos.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

// ---------- Reconhecimento: vários sinais, não só categoria nem só sinal ----------
const V = { "acc-chk": { tipo: "banco", id: "chk" }, "acc-sav": { tipo: "banco", id: "sav" }, "acc-cc": { tipo: "cartao", id: "cc" } };
const tx = (valor, descricao, categoria = null, extra = {}) => ({ chave: `k-${Math.random()}`, conta: "acc-chk", valor, data: "2026-12-11", moeda: "USD", descricao, categoriaProvedor: categoria, ...extra });
const nat = (x, ctx = {}) => reconhecer(x, { vinculos: V, ...ctx }).natureza;
const casos = [
  ["salário com categoria genérica (OTHER)", tx(1468.9, "ACME CORP PAYROLL PPD", "OTHER"), "salario"],
  ["salário por depósito direto", tx(1100, "DIRECT DEP EMPRESA X", null), "salario"],
  ["salário pelo nome da entrada (empregador)", tx(1411, "GLOBEX TRAVEL LLC", "TRANSFER_IN"), "salario", { entradas: [{ nome: "Globex Travel", extra: false }] }],
  ["repasse de app chamado de TRANSPORTATION é renda extra", tx(112.4, "LYFT DRIVER PAYOUT", "TRANSPORTATION"), "renda_extra"],
  ["crédito BANK_FEES é tarifa devolvida (não renda)", tx(15, "SERVICE FEE REVERSAL", "BANK_FEES"), "reembolso"],
  ["reembolso de compra", tx(23.5, "REFUND STORE 123", "GENERAL_MERCHANDISE"), "reembolso"],
  ["rendimento do banco", tx(0.42, "INTEREST PAYMENT", "INCOME"), "juros_recebidos"],
  ["Remitly é remessa internacional (não despesa)", tx(-300, "REMITLY* TRANSFER", "TRANSFER_OUT"), "remessa_internacional"],
  ["wire internacional", tx(-1000, "INTL WIRE OUT REF 001", "TRANSFER_OUT"), "remessa_internacional"],
  ["Wise", tx(-250, "WISE US INC", "TRANSFER_OUT"), "remessa_internacional"],
  ["pagamento de cartão de outro emissor", tx(-200, "AMEX EPAYMENT ACH PMT", "LOAN_PAYMENTS"), "pagamento_cartao"],
  ["pagamento por categoria (sem texto)", tx(-150, "ONLINE PMT 8812", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"), "pagamento_cartao"],
  ["transferência para a poupança", tx(-100, "ONLINE TRANSFER TO SAV 1111", "TRANSFER_OUT"), "transferencia_propria"],
  ["tarifa cobrada", tx(-12, "MONTHLY SERVICE FEE", "BANK_FEES"), "juros_tarifas"],
  ["juros cobrados", tx(-8.1, "INTEREST CHARGE", null), "juros_tarifas"],
  ["pagamento devolvido", tx(60, "RETURNED PAYMENT", null), "pagamento_devolvido"],
  ["compra comum", tx(-18.2, "TRADER JOES 552", "FOOD_AND_DRINK"), "compra"],
  ["café não vira tarifa ('coffee' não tem 'fee')", tx(-4.5, "BLUE BOTTLE COFFEE", "FOOD_AND_DRINK"), "compra"],
  ["'otherwise' não é Wise", tx(-9, "OTHERWISE BOOKS", null), "compra"],
];
for (const [nome, x, esperado, ctx] of casos) t(`reconhece: ${nome}`, () => eq(nat(x, ctx), esperado));
t("contrapartida em conta minha decide transferência (sem texto)", () => {
  const a = tx(-500, "XFER 991"), b = { ...tx(500, "XFER 991"), conta: "acc-sav" };
  eq(nat(a, { recentes: [a, b] }), "transferencia_propria");
});
t("remessa com contrapartida em conta minha continua remessa (propósito é pergunta)", () => {
  const a = tx(-300, "REMITLY"), b = { ...tx(300, "REMITLY"), conta: "acc-sav" };
  eq(nat(a, { recentes: [a, b] }), "remessa_internacional");
});

// ---------- De ponta a ponta: carteira fictícia ----------
const DEZ11 = "2026-12-11";
const AGORA = Date.parse("2026-12-15T12:00:00Z");
const carteira = () => ({
  renda: {}, pagos: {},
  bancos: [{ id: "chk", banco: "Banco A", tipo: "checking", saldo: 1000, saldoEm: Date.parse("2026-12-01T12:00:00Z") }],
  config: { inicio: "2026-11-20", moeda: "USD", pedidos: [],
    entradas: [{ id: "sal", nome: "Operations", tipo: "fixo", valor: 1100, conta: "chk" }, { id: "app", nome: "Corridas", tipo: "variavel", valor: 200, conta: "chk", calc: "lyft" }],
    mensais: [{ id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" }] },
});
const CONTAS = [{ id: "acc-chk", conexao: "cx1", tipo: "corrente", moeda: "USD", vinculo: { tipo: "banco", id: "chk" } }];
let seq = 0;
const linha = (valor, data, descricao, categoria = null) => ({ id: `row-${++seq}`, conexao_id: "cx1", id_externo: `tx-${seq}`, conta_id: "acc-chk", valor, data, moeda: "USD",
  descricao, estabelecimento: null, categoria_provedor: categoria, pendente: false, motivo_remocao: null, id_pendente_origem: null });
const decidir = (st, linhas) => {
  invalidate(st);
  const txs = linhas.map(CX.transacaoDaLinha);
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: txs }, AGORA);
  return { ctx, decs: txs.map((x) => CX.decidirMovimento(st, x, ctx)) };
};
const aplicar = (st, ctx, d) => { const r = CJ.aplicarDecisao(getSeed(st), st, d, CX.infoDoAlvo(ctx, d), AGORA); invalidate(st); return r; };
const retrato = (st) => JSON.stringify({ pagos: st.pagos, renda: st.renda, gastos: st.gastos || [], movs: st.movs || [], transferencias: st.transferencias || [] });

t("salário diferente do previsto: sugere confirmar A MESMA entrada com o valor recebido (1 toque, nunca automático)", () => {
  const st = carteira();
  const { ctx, decs } = decidir(st, [linha(1468.9, "2026-12-11", "ACME PAYROLL", "OTHER")]);
  const d = decs[0];
  eq([d.nivel, d.tipo, d.previsto, d.recebido], ["sugerida", "salario_diferente", 1100, 1468.9]);
  eq(d.operacoes.map((o) => o.tipo), ["confirmar_entrada"]);
  const rendaAntes = rendaEfetiva(getSeed(st), st, DEZ11);
  sim(aplicar(st, ctx, d).ok, "aplicou");
  const es = entradasDaSemana(getSeed(st), st, DEZ11, AGORA).filter((x) => x.id === "sal");
  eq(es.length, 1, "um salário só");
  eq([es[0].valor, es[0].previsto, es[0].confirmado], [1468.9, 1100, true], "recebido real + previsão original guardada");
  sim(rendaEfetiva(getSeed(st), st, DEZ11) !== rendaAntes, "a semana recalculou");
  const de2 = decidir(st, [linha(1468.9, "2026-12-11", "ACME PAYROLL", "OTHER")]).decs[0];
  sim(!de2.operacoes.some((o) => o.tipo === "confirmar_entrada" && o.alvo.id === "sal"), "outro depósito igual não confirma o mesmo salário de novo");
});
t("repasse do app diferente da estimativa: sugere a entrada variável certa", () => {
  const st = carteira();
  const d = decidir(st, [linha(87.3, "2026-12-10", "LYFT PAYOUT", "TRANSPORTATION")]).decs[0];
  eq([d.nivel, d.tipo, d.alvo && d.alvo.id], ["confirmar", "renda_extra", "app"], "reconhecimento médio: pergunta, não sugere");
  sim(d.operacoes.length === 1 && d.operacoes[0].tipo === "confirmar_entrada", "a operação fica pronta, só com o meu sim");
});
t("remessa internacional: pergunta o propósito, sem operação (nem despesa, nem transferência)", () => {
  const st = carteira(), antes = retrato(st);
  const d = decidir(st, [linha(-300, "2026-12-12", "REMITLY TRANSFER", "TRANSFER_OUT")]).decs[0];
  eq([d.nivel, d.tipo, d.operacoes.length], ["confirmar", "remessa_internacional", 0]);
  sim(d.acoes.includes("conta_minha_no_exterior") && d.acoes.includes("despesa"), "opções de propósito");
  eq(retrato(st), antes, "nada mudou");
});
t("pagamento de cartão sem contrapartida: não vira despesa", () => {
  const d = decidir(carteira(), [linha(-200, "2026-12-12", "AMEX EPAYMENT", "LOAN_PAYMENTS")]).decs[0];
  eq([d.tipo, d.operacoes.length], ["pagamento_cartao", 0]);
});
t("tarifa devolvida (BANK_FEES positivo) não é renda", () => {
  const d = decidir(carteira(), [linha(15, "2026-12-12", "FEE REVERSAL", "BANK_FEES")]).decs[0];
  sim(!d.operacoes.some((o) => o.tipo === "confirmar_entrada"), "sem entrada");
  eq(d.tipo, "reembolso");
});

// ---------- Fuso financeiro ----------
t("fuso: 23h em Nova York ainda é o mesmo dia (UTC já virou)", () => {
  const instante = "2026-12-18T04:00:00Z"; // 23h de 17/12 em NY
  eq(F.diaNoFuso(instante, "America/New_York"), "2026-12-17");
  eq(F.diaNoFuso(instante, "America/Sao_Paulo"), "2026-12-18");
  eq(F.diaNoFuso(instante, "UTC"), "2026-12-18");
});
t("fuso: data de calendário do banco não é convertida", () => eq(F.diaNoFuso("2026-12-17", "Asia/Tokyo"), "2026-12-17"));
t("fuso: escolhido > aparelho; inválido é ignorado", () => {
  eq(F.fusoDe({ config: { fuso: "America/Sao_Paulo" } }), "America/Sao_Paulo");
  eq(F.fusoDe({ config: { fuso: "Lua/Base" } }), F.fusoDoAparelho() || "UTC");
  sim(!F.fusoValido("x; drop"), "texto qualquer não é fuso");
});
t("fuso: início da conexão no dia local da pessoa (não no dia UTC)", () => {
  const st = carteira(); st.config.fuso = "America/New_York";
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: [], conexoes: [{ id: "cx1", criadaEm: "2026-12-18T04:00:00Z" }] }, AGORA);
  eq(ctx.inicio["acc-chk"], "2026-12-17");
  st.config.fuso = "Europe/Lisbon";
  eq(CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: [], conexoes: [{ id: "cx1", criadaEm: "2026-12-18T04:00:00Z" }] }, AGORA).inicio["acc-chk"], "2026-12-18");
});
t("fuso: trocar o fuso não mexe em semana fechada", () => {
  const st = carteira(); st.fechadas = { "2026-12-04": { em: 1 } };
  const antes = JSON.stringify(st.fechadas);
  st.config.fuso = "Asia/Tokyo"; invalidate(st);
  eq(JSON.stringify(st.fechadas), antes);
});

// ---------- Saldo: atual, disponível, data e desatualizado ----------
const conta = (o) => ({ tipo: "corrente", moeda: "USD", saldoAtual: null, saldoDisponivel: null, saldoEm: null, saldoObtidoEm: null, saldoFonte: null, ...o });
t("saldo: sem data do banco usa a hora em que a Savia recebeu, e diz a fonte", () => {
  const s = S.situacaoDoSaldo(conta({ saldoAtual: 0, saldoDisponivel: 0, saldoObtidoEm: "2026-12-18T04:00:00Z", saldoFonte: "sincronizacao" }), Date.parse("2026-12-18T05:00:00Z"));
  eq([s.atual, s.disponivel, s.dataDoBanco, s.fonte, s.desatualizado], [0, 0, false, "sincronizacao", false]);
});
t("saldo: desconhecido continua null (nunca zero) e sem data conta como desatualizado", () => {
  const s = S.situacaoDoSaldo(conta({}));
  eq([s.atual, s.disponivel, s.conhecido, s.desatualizado], [null, null, false, true]);
});
t("saldo: mais de 24 h → desatualizado", () => {
  const s = S.situacaoDoSaldo(conta({ saldoAtual: 50, saldoEm: "2026-12-10T00:00:00Z" }), Date.parse("2026-12-12T01:00:00Z"));
  eq([s.dataDoBanco, s.desatualizado], [true, true]);
});
t("saldo: diferença banco × calculado nunca gera operação de despesa", () => {
  const r = S.saldoDaConta(conta({ saldoAtual: 0, saldoObtidoEm: "2026-12-18T04:00:00Z" }), 122, { valor: 122, em: "2026-12-17T00:00:00Z" });
  eq([r.estado, r.diferenca], ["diferente", -122]);
  eq(S.operacaoAtualizarSaldo(conta({ saldoAtual: 0 }), "chk").tipo, "atualizar_saldo");
});

t("hora do saldo: banco × recebida pela Savia nunca se confundem", () => {
  const ag = Date.parse("2026-12-18T06:00:00Z");
  eq(S.horaSaldo(S.situacaoDoSaldo(conta({ saldoAtual: 1, saldoEm: "2026-12-18T04:00:00Z", saldoObtidoEm: "2026-12-18T05:59:00Z" }), ag), ag), "banco: há 2 h");
  eq(S.horaSaldo(S.situacaoDoSaldo(conta({ saldoAtual: 1, saldoObtidoEm: "2026-12-18T04:00:00Z" }), ag), ag), "recebido há 2 h · sem hora do banco");
  eq(S.horaSaldo(S.situacaoDoSaldo(conta({ saldoAtual: 1 }), ag), ag), "sem hora do banco");
});
console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
