// B5.1 — Validação da Conciliação Inteligente: lacunas corrigidas + PRIMEIRA CONEXÃO de uma
// carteira usada há meses (cenário fictício). Sem rede; dados fictícios e arredondados.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed, saldoAtual: saldoCartao } = await import("../js/core/config.js");
const { setCiclo, toISO } = await import("../js/core/calendar.js");
const { invalidate } = await import("../js/core/plan.js");
const { saldoAtual } = await import("../js/core/saldo.js");
const { entradasDaSemana } = await import("../js/core/entradas.js");
const { estadoPagamento } = await import("../js/core/estadoPagamento.js");
const { mesclar } = await import("../js/core/mesclar.js");
const CJ = await import("../js/core/conciliar.js");
const CX = await import("../js/integracao/contexto.js");
const R = await import("../js/integracao/regras.js");
const P = await import("../js/integracao/provedores/plaid.js");
const { totalNosBancos } = await import("../js/integracao/saldos.js");
const { contaDoBanco, ehRestrito } = await import("../js/integracao/painel.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const clone = (x) => JSON.parse(JSON.stringify(x));
setCiclo({ tipo: "semanal", diaSemana: 5 });

const AGORA = Date.parse("2026-12-15T12:00:00Z");
const DEZ11 = "2026-12-11";
const INICIO_CONEXAO = "2026-12-08T15:00:00Z"; // conectei o banco em 08/12

// ---------- Carteira usada há meses (fictícia) ----------
const carteiraAntiga = () => ({
  renda: { "2026-11-27": { entradas: { sal: { valor: 1100, confirmado: true, ts: Date.parse("2026-11-27T15:00:00Z") } } } },
  pagos: {
    // semanas fechadas com histórico manual
    "2026-11-20": { aluguel: { valor: 800, data: "2026-11-21", ts: Date.parse("2026-11-21T12:00:00Z") } },
    "2026-11-27": { luz: { valor: 90, data: "2026-11-28", ts: Date.parse("2026-11-28T12:00:00Z") } },
    // semana aberta: internet já paga à mão; água processando
    [DEZ11]: { net: { valor: 55, data: "2026-12-12", ts: Date.parse("2026-12-12T12:00:00Z") }, agua: { valor: 40, data: "2026-12-13", agendado: true, processando: true, ts: Date.parse("2026-12-13T12:00:00Z") } },
  },
  fechadas: { "2026-11-20": { em: Date.parse("2026-11-27T12:00:00Z") }, "2026-11-27": { em: Date.parse("2026-12-04T12:00:00Z") } },
  gastos: [{ id: "g-mercado", data: "2026-12-12", valor: 62.5, desc: "Mercado", cat: "mercado", conta: "chase", ts: Date.parse("2026-12-12T12:00:00Z") }],
  bancos: [{ id: "chase", banco: "Chase", tipo: "checking", saldo: 2000, saldoEm: Date.parse("2026-11-20T12:00:00Z") }],
  config: { inicio: "2026-11-13", moeda: "USD", pedidos: [],
    entradas: [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "chase" }, { id: "extra", nome: "Entregas", tipo: "variavel", valor: 300, conta: "chase" }],
    cartoes: [{ id: "amex", nome: "Amex", saldo: 1500, minimo: 40, dia: 20, confirmado: true, saldoEm: Date.parse("2026-12-01T12:00:00Z") }],
    mensais: [
      { id: "aluguel", nome: "Aluguel", valor: 800, dia: 21, grupo: "contas" },
      { id: "luz", nome: "Luz", valor: 90, dia: 28, grupo: "contas" },
      { id: "net", nome: "Internet", valor: 55, dia: 12, grupo: "contas" },
      { id: "agua", nome: "Água", valor: 40, dia: 13, grupo: "contas" },
      { id: "netflix", nome: "Netflix", valor: 15.49, dia: 10, grupo: "assinaturas", cobraEm: "amex", cobraDesde: "2026-11-01" },
      { id: "seguro", nome: "Seguro", valor: 120, dia: 16, grupo: "contas" },
    ] },
});
const CONEXOES = [{ id: "cx1", criadaEm: INICIO_CONEXAO }];
const CONTAS = [
  { id: "acc-chk", conexao: "cx1", tipo: "corrente", moeda: "USD", vinculo: { tipo: "banco", id: "chase" } },
  { id: "acc-amex", conexao: "cx1", tipo: "cartao", moeda: "USD", vinculo: { tipo: "cartao", id: "amex" } },
];
let seq = 0;
const linha = (conta, valor, data, extra = {}) => ({ id: `row-${++seq}`, conexao_id: "cx1", id_externo: extra.idExterno || `tx-${seq}`, conta_id: conta, valor, data, moeda: "USD",
  descricao: extra.descricao || "MOV", estabelecimento: extra.estabelecimento || null, categoria_provedor: extra.categoria || null, pendente: !!extra.pendente,
  motivo_remocao: extra.removida || null, id_pendente_origem: extra.origem || null });
const decidirTudo = (st, linhas, extra = {}) => {
  invalidate(st);
  const txs = linhas.map(CX.transacaoDaLinha);
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: CONTAS, transacoes: txs, conexoes: CONEXOES, ...extra }, AGORA);
  return { ctx, decs: txs.map((tx) => CX.decidirMovimento(st, tx, ctx)), txs };
};
const aplicar = (st, ctx, d, extra = {}) => { const r = CJ.aplicarDecisao(getSeed(st), st, { ...d, ...extra }, { ...CX.infoDoAlvo(ctx, d), ...(extra.info || {}) }, AGORA); invalidate(st); return r; };
const banco = (st) => saldoAtual(st, st.bancos[0], AGORA + 864e5);
const amex = (st) => saldoCartao(st, st.config.cartoes[0], AGORA);

// ======================================================================
console.log("\n== Primeira conexão de uma carteira usada há meses ==");
// 60 dias de histórico que a Plaid devolve na 1ª sincronização + o que veio depois da conexão
const historico = () => [
  linha("acc-chk", -800, "2026-11-21", { descricao: "RENT PAYMENT" }),             // aluguel (semana fechada)
  linha("acc-chk", -90, "2026-11-28", { descricao: "ELECTRIC CO" }),               // luz (semana fechada)
  linha("acc-chk", 1100, "2026-11-27", { descricao: "EMPRESA PAYROLL" }),          // salário já confirmado
  linha("acc-chk", 1100, "2026-12-04", { descricao: "EMPRESA PAYROLL" }),          // salário de antes da conexão
  linha("acc-amex", -15.49, "2026-11-10", { descricao: "NETFLIX.COM" }),          // assinatura antes da conexão
  linha("acc-amex", -230, "2026-11-15", { descricao: "OLD STORE" }),
];
const depois = () => [
  linha("acc-amex", -15.49, "2026-12-10", { descricao: "NETFLIX.COM", estabelecimento: "Netflix" }), // assinatura já cobrada no cartão
  linha("acc-chk", -55, "2026-12-12", { descricao: "ISP INTERNET" }),                                // internet que já marquei paga
  linha("acc-chk", -62.5, "2026-12-12", { descricao: "SUPERMARKET" }),                               // gasto que já registrei
  linha("acc-chk", -40, "2026-12-13", { descricao: "WATER UTIL", pendente: true }),                   // água processando
  linha("acc-chk", 1100, "2026-12-11", { descricao: "EMPRESA PAYROLL" }),                            // salário da semana
  linha("acc-amex", -28.9, "2026-12-14", { descricao: "INTEREST CHARGE", categoria: "BANK_FEES" }),  // juros do cartão
  linha("acc-amex", 300, "2026-12-14", { descricao: "PAYMENT THANK YOU" }),                          // pagamento da fatura (não é compra)
];

t("histórico anterior à conexão: só consulta (nada sugerido, nada aplicado, nada retroativo)", () => {
  const st = carteiraAntiga();
  const { decs } = decidirTudo(st, historico());
  eq(decs.map((d) => d.nivel), Array(6).fill("historico"));
  eq(decs.every((d) => d.operacoes.length === 0), true);
  const g = CX.agrupar(decs);
  eq([g.sugeridas.length, g.perguntas.length, g.automaticas.length, g.historico.length], [0, 0, 0, 6]);
});

t("semanas fechadas não recebem entradas nem pagamentos pela conciliação", () => {
  const st = carteiraAntiga();
  const { ctx } = decidirTudo(st, []);
  sim(!ctx.entradas.some((e) => ["2026-11-20", "2026-11-27"].includes(e.periodo)), "entradas de semana fechada");
  sim(!ctx.planejadas.some((k) => ["2026-11-20", "2026-11-27"].includes(k.periodo)), "contas de semana fechada");
  // mesmo uma decisão montada à mão é recusada
  const tx = CX.transacaoDaLinha(linha("acc-chk", -90, "2026-12-14", { descricao: "ELECTRIC" }));
  const r = CJ.aplicarDecisao(getSeed(st), st, { tx, tipo: "pagamento_conta", alvo: { tipo: "conta", id: "luz", periodo: "2026-11-27" },
    operacoes: [{ tipo: "marcar_paga", alvo: { tipo: "conta", id: "luz", periodo: "2026-11-27" }, valor: 90, data: "2026-12-14", idempotencia: "x" }] }, {}, AGORA);
  eq(r.erro, "SEMANA_FECHADA");
});

t("depois da conexão: tudo liga ao que já existe; nada duplica; histórico intacto", () => {
  const st = carteiraAntiga();
  const antesFechadas = JSON.stringify({ a: st.pagos["2026-11-20"], b: st.pagos["2026-11-27"], r: st.renda["2026-11-27"] });
  const banco0 = banco(st), amex0 = amex(st), gastos0 = st.gastos.length, contas0 = st.bancos.length + st.config.cartoes.length;
  const linhas = [...historico(), ...depois()];
  const { ctx, decs } = decidirTudo(st, linhas);
  const por = (desc) => decs.find((d) => (d.tx.descricao || "").includes(desc) && d.tx.data >= "2026-12-08");
  eq(por("NETFLIX").tipo, "assinatura_no_cartao", "Netflix");
  eq(por("ISP").tipo, "ja_registrado", "internet");
  eq(por("SUPERMARKET").tipo, "ja_registrado", "mercado");
  eq(por("WATER").tipo, "pagamento_processando", "água");
  eq([por("PAYROLL").tipo, por("PAYROLL").alvo.id], ["entrada", "sal"], "salário");
  eq(por("INTEREST").tipo, "juros_taxas", "juros");
  sim(!["compra_cartao", "assinatura_no_cartao", "juros_taxas"].includes(por("PAYMENT THANK").tipo), `pagamento da fatura virou ${por("PAYMENT THANK").tipo}`);
  // aplico as sugestões (o que eu confirmaria)
  for (const d of [por("NETFLIX"), por("ISP"), por("SUPERMARKET"), por("WATER"), por("PAYROLL"), por("INTEREST")]) sim(aplicar(st, ctx, d).ok, d.tipo);
  eq(st.gastos.filter((g) => g.id.startsWith("bk:")).map((g) => g.cat), ["juros"], "só os juros viram gasto novo (mercado já estava; Netflix já era contada)");
  eq(st.gastos.length, gastos0 + 1);
  eq(st.bancos.length + st.config.cartoes.length, contas0, "nenhuma conta nova");
  eq(Math.round((amex(st) - amex0) * 100) / 100, 28.9, "o cartão só sobe pelos juros (Netflix já era contada)");
  eq(banco(st), banco0, "saldo calculado igual: internet, mercado e salário já estavam; água só fica processando");
  eq(JSON.stringify({ a: st.pagos["2026-11-20"], b: st.pagos["2026-11-27"], r: st.renda["2026-11-27"] }), antesFechadas, "semanas fechadas intactas");
  eq(estadoPagamento(st, DEZ11, "net").estado, "pago");
  eq((st.pagos[DEZ11].net.transacoes || []).length, 1, "internet só ganhou a ligação com o banco");
  // nada sobrou para duplicar: reconciliar tudo de novo não muda nada
  const retrato = JSON.stringify({ g: st.gastos, m: st.movs, p: st.pagos, r: st.renda });
  const again = decidirTudo(st, linhas); // a mesma sincronização chegando de novo
  again.decs.filter((d) => d.nivel === "sugerida").forEach((d) => aplicar(st, again.ctx, d));
  eq(JSON.stringify({ g: st.gastos, m: st.movs, p: st.pagos, r: st.renda }), retrato, "segunda passada não duplica");
});

t("Netflix no Amex é reconhecida sem segunda despesa e não confundida com o pagamento da fatura", () => {
  const st = carteiraAntiga();
  const amex0 = amex(st);
  const { ctx, decs } = decidirTudo(st, [linha("acc-amex", -15.49, "2026-12-10", { descricao: "NETFLIX.COM" })]);
  eq([decs[0].tipo, decs[0].operacoes.map((o) => o.tipo)], ["assinatura_no_cartao", ["reconhecer_assinatura"]]);
  aplicar(st, ctx, decs[0]);
  eq([amex(st), (st.movs || []).length, (st.gastos || []).length], [amex0, 0, 1]);
  sim(CJ.desfazerConciliacao(st, st.conciliacoes[0].id).ok, "desfaz");
});

// ======================================================================
console.log("\n== Entradas ==");
t("salário fixo que 'entrou sozinho' no dia continua esperando o depósito do banco", () => {
  const st = carteiraAntiga();
  const { decs } = decidirTudo(st, [linha("acc-chk", 1100, "2026-12-11", { descricao: "EMPRESA PAYROLL" })]);
  eq([decs[0].nivel, decs[0].tipo, decs[0].alvo.id], ["sugerida", "entrada", "sal"]);
});
t("entrada em duas partes: 1ª confirma com o valor real, 2ª soma; previsão original fica", () => {
  const st = carteiraAntiga();
  const { ctx, txs } = decidirTudo(st, [linha("acc-chk", 600, "2026-12-11", { descricao: "EMPRESA PAYROLL P1" }), linha("acc-chk", 500, "2026-12-14", { descricao: "EMPRESA PAYROLL P2" })]);
  const alvo = { tipo: "entrada", id: "sal", periodo: DEZ11 };
  const op = (tipo, tx) => ({ tipo, alvo, valor: tx.valor, data: tx.data, idempotencia: `${tx.chave}>${tipo}` });
  sim(aplicar(st, ctx, { tx: txs[0], tipo: "entrada", alvo, operacoes: [op("confirmar_entrada", txs[0])] }).ok);
  const ctx2 = decidirTudo(st, []).ctx;
  sim(ctx2.recebidas.some((e) => e.id === "sal" && e.valor === 600), "1ª parte recebida");
  sim(aplicar(st, ctx2, { tx: txs[1], tipo: "entrada", alvo, operacoes: [op("somar_entrada", txs[1])] }).ok, "2ª parte (o alvo já conferido é permitido por somar)");
  const e = entradasDaSemana(getSeed(st), st, DEZ11, AGORA).find((x) => x.id === "sal");
  eq([e.valor, e.previsto, e.confirmado], [1100, 1100, true]);
  sim(CJ.desfazerConciliacao(st, st.conciliacoes[1].id).ok);
  eq(entradasDaSemana(getSeed(st), st, DEZ11, AGORA).find((x) => x.id === "sal").valor, 600, "desfazer a 2ª volta para 600");
});
t("entrada com valor diferente e atrasada: escolha manual registra o real", () => {
  const st = carteiraAntiga();
  const { ctx, txs } = decidirTudo(st, [linha("acc-chk", 260, "2026-12-15", { descricao: "DELIVERY CO" })]);
  const alvo = { tipo: "entrada", id: "extra", periodo: DEZ11 };
  sim(aplicar(st, ctx, { tx: txs[0], tipo: "entrada", alvo, operacoes: [{ tipo: "confirmar_entrada", alvo, valor: 260, data: "2026-12-15", idempotencia: "e1" }] }).ok);
  const e = entradasDaSemana(getSeed(st), st, DEZ11, AGORA).find((x) => x.id === "extra");
  eq([e.valor, e.previsto, e.confirmado], [260, 300, true]);
});

// ======================================================================
console.log("\n== Cartão, juros, devolução antiga ==");
t("juros do cartão: despesa separada que aumenta a dívida (não é compra comum)", () => {
  const st = carteiraAntiga();
  const { ctx, decs } = decidirTudo(st, [linha("acc-amex", -28.9, "2026-12-14", { descricao: "INTEREST CHARGE" })]);
  eq(decs[0].tipo, "juros_taxas");
  aplicar(st, ctx, decs[0]);
  eq([st.movs[0].tipo, st.movs[0].desc], ["compra", "INTEREST CHARGE"]);
  eq(st.gastos.find((g) => g.id.startsWith("bk:")).cat, "juros");
});
t("pagamento devolvido com mais de 15 dias: não sugere sozinho, mas deixo escolher qual foi", () => {
  const st = carteiraAntiga();
  st.pagos[DEZ11].seguro = { valor: 120, data: "2026-11-20", ts: Date.parse("2026-11-20T12:00:00Z"), banco: "chase" };
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", 120, "2026-12-14", { descricao: "RETURNED PAYMENT INSURANCE" })]);
  eq([decs[0].tipo, decs[0].operacoes.length], ["pagamento_cartao_devolvido", 0]);
  sim((decs[0].candidatosPagamento || []).some((p) => p.id === "seguro"), "seguro entre as opções");
  const alvo = { tipo: "conta", id: "seguro", periodo: DEZ11 };
  const r = aplicar(st, ctx, { ...decs[0], alvo, operacoes: [{ tipo: "registrar_devolucao", alvo, valor: 120, data: "2026-12-14", voltou: true, idempotencia: "dv1" }] },
    { confirmadoPelaPessoa: true, info: { destino: "proximo", motivo: "recusado" } });
  sim(r.ok, r.erro);
  eq((st.devolucoes || []).length, 1);
});

t("pagamento já ligado ao banco e depois devolvido: a devolução é aceita (Sandbox real mostrou o bloqueio)", () => {
  const st = carteiraAntiga();
  st.pagos[DEZ11].seguro = { valor: 120, data: "2026-12-12", ts: Date.parse("2026-12-12T12:00:00Z"), banco: "chase" };
  const l1 = linha("acc-chk", -120, "2026-12-12", { descricao: "INSURANCE CO" });
  let { ctx, decs } = decidirTudo(st, [l1]);
  eq(decs[0].tipo, "ja_registrado");
  sim(aplicar(st, ctx, decs[0]).ok);
  ({ ctx, decs } = decidirTudo(st, [l1, linha("acc-chk", 120, "2026-12-14", { descricao: "RETURNED PAYMENT INSURANCE" })]));
  const dv = decs[1];
  eq([dv.tipo, dv.alvo && dv.alvo.id], ["pagamento_cartao_devolvido", "seguro"]);
  const r = aplicar(st, ctx, dv, { confirmadoPelaPessoa: true, info: { destino: "proximo", motivo: "recusado" } });
  sim(r.ok, r.erro);
  eq(estadoPagamento(st, DEZ11, "seguro").estado, "devolvido");
});

// ======================================================================
console.log("\n== Segurança das decisões ==");
t("desfazer depois de uma mudança mais nova: recusa (não apaga a mudança)", () => {
  const st = carteiraAntiga();
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", -120, "2026-12-16", { descricao: "INSURANCE CO" })]);
  eq(decs[0].alvo.id, "seguro");
  aplicar(st, ctx, decs[0]);
  st.pagos[DEZ11].seguro = { ...st.pagos[DEZ11].seguro, valor: 125 }; // editei à mão depois
  eq(CJ.desfazerConciliacao(st, st.conciliacoes[0].id).erro, "MUDOU_DEPOIS");
  eq(st.pagos[DEZ11].seguro.valor, 125, "minha edição ficou");
});
t("tudo ou nada: falha no meio não deixa a carteira pela metade", () => {
  const st = carteiraAntiga();
  getSeed(st); invalidate(st);
  const antes = JSON.stringify(st);
  const tx = CX.transacaoDaLinha(linha("acc-chk", -10, "2026-12-14"));
  const r = CJ.aplicarDecisao(getSeed(st), st, { tx, tipo: "x", alvo: null, operacoes: [
    { tipo: "registrar_gasto", alvo: { tipo: "banco", id: "chase" }, valor: 10, data: "2026-12-14", idempotencia: "a" },
    { tipo: "ligar_gasto", alvo: { tipo: "gasto", id: "nao-existe" }, valor: 10, data: "2026-12-14", idempotencia: "b" }] }, {}, AGORA);
  eq(r.ok, false);
  eq(JSON.stringify(st), antes);
});
t("dois aparelhos conferem o mesmo movimento: ao juntar, um só gasto e um só movimento no cartão", () => {
  const base = carteiraAntiga();
  const a = clone(base), b = clone(base);
  const l = linha("acc-amex", -33, "2026-12-14", { descricao: "BOOKSTORE" });
  for (const st of [a, b]) {
    const { ctx, decs } = decidirTudo(st, [l]);
    const d = decs[0];
    const alvo = { tipo: "cartao", id: "amex" };
    sim(aplicar(st, ctx, { ...d, tipo: "compra_cartao", alvo, operacoes: [{ tipo: "registrar_compra_cartao", alvo, valor: 33, data: d.tx.data, descricao: "Bookstore", idempotencia: `${d.tx.chave}>compra` }] }).ok);
  }
  const { dados } = mesclar(base, a, b);
  eq([dados.gastos.filter((g) => g.id.startsWith("bk:")).length, dados.movs.length], [1, 1]);
});
t("repetir a mesma decisão (duplo toque / nova tentativa) não aplica duas vezes", () => {
  const st = carteiraAntiga();
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", -120, "2026-12-16", { descricao: "INSURANCE CO" })]);
  aplicar(st, ctx, decs[0]);
  const r = aplicar(st, ctx, decs[0]);
  sim(r.repetida, "repetida");
  eq(st.conciliacoes.length, 1);
});
t("lote: um item ruim não impede os outros, e cada um é tudo ou nada", () => {
  const st = carteiraAntiga();
  const { ctx, decs } = decidirTudo(st, [linha("acc-chk", -120, "2026-12-16", { descricao: "INSURANCE CO" }), linha("acc-amex", -15.49, "2026-12-10", { descricao: "NETFLIX" })]);
  const ruim = { ...decs[0], alvo: { tipo: "conta", id: "luz", periodo: "2026-11-27" }, operacoes: [{ ...decs[0].operacoes[0], alvo: { tipo: "conta", id: "luz", periodo: "2026-11-27" } }] };
  eq([aplicar(st, ctx, ruim).erro, aplicar(st, ctx, decs[1]).ok], ["SEMANA_FECHADA", true]);
  eq(st.conciliacoes.length, 1);
});

// ======================================================================
console.log("\n== Regras ==");
t("regra só é proposta depois de 2 confirmações iguais (conta, moeda, descrição); nunca só pelo valor", () => {
  const tx = (id, d, v = 1100) => CX.transacaoDaLinha(linha("acc-chk", v, d, { descricao: "EMPRESA PAYROLL", idExterno: id }));
  const alvo = { tipo: "entrada", id: "sal", periodo: DEZ11 };
  eq(R.propostaDeRegra(tx("a", DEZ11), { alvo }, [{ tx: tx("h1", "2026-12-04"), alvo }]), null);
  const p = R.propostaDeRegra(tx("a", DEZ11), { alvo }, [{ tx: tx("h1", "2026-12-04"), alvo }, { tx: tx("h2", "2026-11-27", 1095), alvo }]);
  eq([p.descricaoContem, p.vezes, p.autorizadaPelaPessoa], ["empresa payroll", 2, false]);
  const outraConta = [{ tx: { ...tx("h1", "2026-12-04"), conta: "outra" }, alvo }, { tx: { ...tx("h2", "2026-11-27"), conta: "outra" }, alvo }];
  eq(R.propostaDeRegra(tx("a", DEZ11), { alvo }, outraConta), null, "outra conta");
});
t("regra autorizada (linha do servidor) automatiza; desligada volta a perguntar", () => {
  const st = carteiraAntiga();
  const l = { id: "rg1", conta_id: "acc-chk", tipo: "entrada", alvo_id: "sal", valor: 1100, tolerancia: 11, moeda: "USD", janela_antes: 3, janela_depois: 3, descricao_contem: "empresa payroll", ativa: true, versao: 1 };
  const mov = [linha("acc-chk", 1100, "2026-12-11", { descricao: "EMPRESA PAYROLL" })];
  eq(decidirTudo(st, mov, { regras: [CX.regraDaLinha(l)] }).decs[0].nivel, "automatica");
  eq(decidirTudo(st, mov, { regras: [CX.regraDaLinha({ ...l, ativa: false, versao: 2 })] }).decs[0].nivel, "sugerida");
});

// ======================================================================
console.log("\n== Saldos e classificação ==");
t("HSA vira recurso restrito (fora da soma); empréstimo é dívida; crédito disponível não é dinheiro", () => {
  const hsa = P.conta("cx", { account_id: "h", type: "depository", subtype: "hsa", balances: { current: 500, iso_currency_code: "USD" } });
  const chk = P.conta("cx", { account_id: "c", type: "depository", subtype: "checking", balances: { current: 1000, iso_currency_code: "USD" } });
  const cc = P.conta("cx", { account_id: "k", type: "credit", subtype: "credit card", balances: { current: 400, available: 1600, limit: 2000, iso_currency_code: "USD" } });
  const loan = P.conta("cx", { account_id: "l", type: "loan", subtype: "student", balances: { current: 9000, iso_currency_code: "USD" } });
  eq([hsa.tipo, hsa.subtipo, loan.tipo, loan.divida, cc.saldoAtual], ["outro", "hsa", "emprestimo", 9000, null]);
  eq(totalNosBancos([hsa, chk, cc, loan]).total, 1000);
  eq(ehRestrito(contaDoBanco({ id: "x", tipo: "outro", subtipo: "hsa" })), true);
});
t("empréstimo: juros, parcela e vencimento só quando o banco informa (o resto fica null)", () => {
  const ps = P.passivos("cx", { liabilities: { credit: [], student: [{ account_id: "s", interest_rate_percentage: 5.25, next_payment_due_date: "2027-01-05" }], mortgage: [{ account_id: "m" }] } });
  eq(ps.map((p) => [p.conta, p.minimo, p.vencimento, p.aprs.length]), [["s", null, "2027-01-05", 1], ["m", null, null, 0]]);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
