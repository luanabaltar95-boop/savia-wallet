// B5 — tipos de movimento bancário: nem todo estorno é pagamento devolvido.
// Transações fictícias já normalizadas (formato B1: + entrou, − saiu).
const MV = await import("../js/integracao/movimentos.js");
const O = await import("../js/integracao/operacoes.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };

const tx = (id, conta, valor, data, extra = {}) => ({ chave: `plaid:cx1:${id}`, provedor: "plaid", conexao: "cx1", idExterno: id, conta, valor, data, moeda: "USD", pendente: false, descricao: extra.descricao || "MOV", ...extra });
const vinculos = { chk: { tipo: "banco", id: "chase", moeda: "USD", principal: true }, cc: { tipo: "cartao", id: "apple", moeda: "USD" } };
const pagApple = { iso: "2026-12-11", id: "min-apple", nome: "Apple Card", valor: 300, data: "2026-12-12", cartao: "apple", banco: "chase", estado: "pago", transacoes: [] };
const pagProc = { ...pagApple, estado: "processando" };
const ctx = (extra = {}) => ({ vinculos, pagamentos: [pagApple], planejadas: [], ligacoes: new Map(), compras: [], transferencias: [], recentes: [], ...extra });
const tipo = (d) => (d ? d.tipo : null);
const ops = (d) => (d ? d.operacoes.map((o) => o.tipo) : []);

t("pagamento confirmado: débito de um pagamento que estava processando → confirmar_saida (não cria outro)", () => {
  const d = MV.classificarMovimento(tx("p1", "chk", -300, "2026-12-14", { descricao: "APPLECARD GSBANK PAYMENT" }), ctx({ pagamentos: [pagProc] }));
  eq(tipo(d), "pagamento_confirmado"); eq(ops(d), ["confirmar_saida"]); sim(!d.restauraDivida);
});

t("pagamento confirmado herdado da pendente ligada: automático, com a mesma decisão", () => {
  const d = MV.classificarMovimento(tx("p2", "chk", -300, "2026-12-14", { pendenteLigada: { iso: "2026-12-11", id: "min-apple" } }), ctx({ pagamentos: [pagProc] }));
  eq([tipo(d), d.nivel, d.por], ["pagamento_confirmado", "automatica", "heranca"]);
});

t("pendente de uma conta do plano → processando (comprometido), sem marcar como pago", () => {
  const plan = [{ iso: "2026-12-11", id: "net", nome: "Internet", valor: 55, vence: "2026-12-15", banco: "chase" }];
  const d = MV.classificarMovimento(tx("q1", "chk", -55, "2026-12-14", { pendente: true }), ctx({ planejadas: plan }));
  eq(tipo(d), "pagamento_processando"); eq(ops(d), ["marcar_processando"]);
});

t("pagamento de cartão devolvido (crédito na conta + sinal + pagamento igual) → só com confirmação", () => {
  const d = MV.classificarMovimento(tx("r1", "chk", 300, "2026-12-18", { descricao: "RETURNED PAYMENT APPLECARD", categoriaProvedor: "TRANSFER_IN_ACCOUNT_TRANSFER" }), ctx());
  eq([tipo(d), d.nivel], ["pagamento_cartao_devolvido", "confirmar"]);
  sim(d.restauraDivida, "é o único tipo que pode restaurar a dívida"); eq(ops(d), ["registrar_devolucao"]);
});

t("pagamento devolvido visto no cartão (débito com sinal de devolução)", () => {
  const d = MV.classificarMovimento(tx("r2", "cc", -300, "2026-12-18", { descricao: "PAYMENT REVERSAL" }), ctx());
  eq([tipo(d), d.nivel], ["pagamento_cartao_devolvido", "confirmar"]);
});

t("sinal de devolução sem pagamento correspondente: pergunta, sem operação", () => {
  const d = MV.classificarMovimento(tx("r3", "chk", 999, "2026-12-18", { descricao: "RETURNED PAYMENT" }), ctx());
  eq([tipo(d), d.nivel, ops(d)], ["pagamento_cartao_devolvido", "confirmar", []]);
});

t("reembolso de compra no cartão: reduz a dívida do cartão, não é renda nem devolução de pagamento", () => {
  const compra = tx("c1", "cc", -80, "2026-12-01", { estabelecimento: "Loja Teste", descricao: "LOJA TESTE 123" });
  const d = MV.classificarMovimento(tx("c2", "cc", 80, "2026-12-10", { estabelecimento: "Loja Teste", descricao: "LOJA TESTE REFUND" }), ctx({ compras: [compra] }));
  eq([tipo(d), d.compra], ["reembolso_compra", compra.chave]); eq(ops(d), ["registrar_reembolso"]); sim(!d.restauraDivida);
});

t("estorno comercial sem compra correspondente: pergunta; não é renda", () => {
  const d = MV.classificarMovimento(tx("c3", "cc", 25, "2026-12-10", { descricao: "MERCHANT CREDIT ADJ" }), ctx());
  eq([tipo(d), d.nivel], ["estorno_comercial", "confirmar"]); sim(!d.restauraDivida);
});

t("crédito no cartão que é o outro lado do meu pagamento: fica com a conciliação comum (pagamento da fatura)", () => {
  const saida = tx("f1", "chk", -300, "2026-12-12");
  sim(MV.classificarMovimento(tx("f2", "cc", 300, "2026-12-13", { descricao: "PAYMENT THANK YOU" }), ctx({ recentes: [saida] })) === null);
});

t("transação cancelada (confirmada removida) já conciliada: pergunta; nada muda sozinho", () => {
  const d = MV.classificarMovimento(tx("x1", "chk", -55, "2026-12-12", { removidaEm: "banco" }), ctx({ ligacoes: new Map([["plaid:cx1:x1", { iso: "2026-12-11", id: "net" }]]) }));
  eq([tipo(d), d.nivel, ops(d), d.restauraDivida], ["transacao_cancelada", "confirmar", [], false]);
});

t("pendente removida ligada a um pagamento: continua processando até eu decidir; sem devolução automática", () => {
  const d = MV.classificarMovimento(tx("x2", "chk", -300, "2026-12-12", { pendente: true, removidaEm: "banco" }), ctx({ ligacoes: new Map([["plaid:cx1:x2", { iso: "2026-12-11", id: "min-apple" }]]) }));
  eq([tipo(d), d.nivel, ops(d), d.restauraDivida], ["pendente_removida", "confirmar", [], false]);
  eq(d.acoes, ["manter_processando", "foi_cancelado", "ja_saiu"]);
});

t("pendente que virou confirmada: só informativo (a confirmada cuida)", () => {
  eq(MV.classificarMovimento(tx("x3", "chk", -300, "2026-12-12", { pendente: true, removidaEm: "confirmada" }), ctx()).nivel, "informativo");
});

t("transferência entre minhas contas que voltou: não é renda", () => {
  const d = MV.classificarMovimento(tx("v1", "chk", 200, "2026-12-15", { descricao: "TRANSFER REVERSAL" }), ctx({ transferencias: [{ id: "tr-1", de: "chase", para: "ally", valor: 200, data: "2026-12-12" }] }));
  eq([tipo(d), d.nivel], ["transferencia_revertida", "confirmar"]); eq(ops(d), ["reverter_transferencia"]);
});

t("nenhum crédito ou remoção gera registrar_devolucao sem o sinal de pagamento devolvido", () => {
  const casos = [
    tx("n1", "chk", 300, "2026-12-18", { descricao: "ZELLE FROM FRIEND" }),
    tx("n2", "cc", 300, "2026-12-18", { descricao: "REFUND" }),
    tx("n3", "chk", -300, "2026-12-18", { removidaEm: "banco" }),
    tx("n4", "chk", -300, "2026-12-18", { pendente: true, removidaEm: "banco" }),
  ];
  casos.forEach((c) => sim(!ops(MV.classificarMovimento(c, ctx())).includes("registrar_devolucao"), c.idExterno));
});

t("operações novas têm chave idempotente e inversa", () => {
  const x = tx("o1", "chk", -55, "2026-12-14");
  for (const tp of ["marcar_processando", "ligar_pendente", "confirmar_saida", "registrar_devolucao", "registrar_reembolso", "reverter_transferencia"]) {
    const op = O.operacao(tp, { alvo: { tipo: "conta", id: "net", periodo: "2026-12-11" } }, x);
    eq(op.idempotencia, `${x.chave}>${tp}>conta:net@2026-12-11`);
    sim(O.inversa(op).desfaz === op.idempotencia);
  }
});

t("categoria TRANSFER_IN não é devolução (TRANSFER contém 'NSF'): achado no Sandbox real", () => {
  const ctxT = { vinculos: { "acc-chk": { tipo: "banco", id: "chase", principal: true } }, pagamentos: [], planejadas: [], entradas: [], transferencias: [], compras: [], recentes: [], ligacoes: new Map(), conciliados: new Set() };
  const d = MV.classificarMovimento({ chave: "k", conta: "acc-chk", valor: 45, data: "2026-12-09", moeda: "USD", descricao: "SAVIA TESTE LOJA REFUND", categoriaProvedor: "TRANSFER_IN" }, ctxT);
  if (d && d.tipo === "pagamento_cartao_devolvido") throw new Error("virou devolução");
});
t("cartão: crédito 'REFUND' com categoria TRANSFER_IN é reembolso; 'PAYMENT THANK YOU' continua pagamento (Sandbox real)", () => {
  const ctxC = { vinculos: { "acc-cc": { tipo: "cartao", id: "amex" } }, pagamentos: [], planejadas: [], entradas: [], transferencias: [], compras: [], recentes: [], ligacoes: new Map(), conciliados: new Set() };
  const r = MV.classificarMovimento({ chave: "r", conta: "acc-cc", valor: 45, data: "2026-12-09", moeda: "USD", descricao: "SAVIA TESTE LOJA REFUND", categoriaProvedor: "TRANSFER_IN" }, ctxC);
  if (!r || !["reembolso_compra", "estorno_comercial"].includes(r.tipo)) throw new Error("refund virou " + (r && r.tipo));
  const p = MV.classificarMovimento({ chave: "p", conta: "acc-cc", valor: 300, data: "2026-12-09", moeda: "USD", descricao: "PAYMENT THANK YOU", categoriaProvedor: "LOAN_PAYMENTS" }, ctxC);
  if (p && ["reembolso_compra", "estorno_comercial"].includes(p.tipo)) throw new Error("pagamento virou reembolso");
});
t("reembolso no mesmo cartão da compra não é 'outro lado de um pagamento' (Sandbox real)", () => {
  const compra = { chave: "c", conta: "acc-cc", valor: -45, data: "2026-12-05", moeda: "USD", descricao: "SAVIA TESTE LOJA" };
  const ctxC = { vinculos: { "acc-cc": { tipo: "cartao", id: "amex" } }, pagamentos: [], planejadas: [], entradas: [], transferencias: [], compras: [compra], recentes: [compra], ligacoes: new Map(), conciliados: new Set() };
  const r = MV.classificarMovimento({ chave: "r", conta: "acc-cc", valor: 45, data: "2026-12-07", moeda: "USD", descricao: "SAVIA TESTE LOJA REFUND", categoriaProvedor: "TRANSFER_IN" }, ctxC);
  if (!r || r.tipo !== "reembolso_compra") throw new Error("virou " + (r && r.tipo));
});
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
