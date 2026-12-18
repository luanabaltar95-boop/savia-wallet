// Bank Connect 001 — etapa B1: núcleo de integração sem rede.
// Dados 100% fictícios no formato das respostas da Plaid (nenhum dado bancário real).
const M = await import("../js/integracao/modelo.js");
const plaid = await import("../js/integracao/provedores/plaid.js");
const { provedor, cumpreContrato, CATALOGO } = await import("../js/integracao/provedores/index.js");
const S = await import("../js/integracao/sincronizacao.js");
const B = await import("../js/integracao/saldos.js");
const C = await import("../js/integracao/conciliacao.js");
const R = await import("../js/integracao/regras.js");
const A = await import("../js/integracao/auditoria.js");
const O = await import("../js/integracao/operacoes.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const lanca = (fn, m) => { try { fn(); } catch { return; } throw new Error(m || "devia recusar"); };
const congela = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(congela); } return o; };

// ---------- Fixtures (formato Plaid, valores inventados) ----------
const CX = "item-teste-1";
const acc = {
  corrente: { account_id: "acc-chk", name: "Checking", official_name: "Banco Teste Checking", mask: "0001", type: "depository", subtype: "checking",
    balances: { current: 1250.4, available: 1200.4, limit: null, iso_currency_code: "USD", last_updated_datetime: "2026-12-07T15:00:00Z" } },
  poupanca: { account_id: "acc-sav", name: "Savings", mask: "0002", type: "depository", subtype: "savings", balances: { current: null, available: null, iso_currency_code: "USD" } },
  cartao: { account_id: "acc-cc", name: "Card", mask: "9999", type: "credit", subtype: "credit card", balances: { current: 810.55, available: 1189.45, limit: 2000, iso_currency_code: "USD" } },
};
const tx = (id, conta, amount, date, extra = {}) => ({ transaction_id: id, account_id: conta, amount, date, iso_currency_code: "USD", name: extra.name || "MOV", pending: false, pending_transaction_id: null, ...extra });
const salario = tx("t-sal", "acc-chk", -1100, "2026-12-11", { name: "EMPRESA TESTE PAYROLL" });
const internet = tx("t-net", "acc-chk", 55, "2026-12-14", { name: "PROVEDOR INTERNET", personal_finance_category: { primary: "RENT_AND_UTILITIES" } });
const pagFatura = tx("t-pf", "acc-chk", 300, "2026-12-12", { name: "PAYMENT TO CARD" });
const pagFaturaCc = tx("t-pfc", "acc-cc", -300, "2026-12-13", { name: "PAYMENT THANK YOU" });
const compra = tx("t-cp", "acc-cc", 42.1, "2026-12-09", { name: "MERCADO TESTE", merchant_name: "Mercado Teste" });

const conta = (a) => plaid.conta(CX, a);
const T = (x) => plaid.transacaoPlaid(CX, x);
const vinculos = { "acc-chk": { tipo: "banco", id: "citi", moeda: "USD" }, "acc-cc": { tipo: "cartao", id: "cartao-azul", moeda: "USD" }, "acc-sav": { tipo: "banco", id: "poup", moeda: "USD" } };
const entradas = [{ id: "sal", nome: "Salário", valor: 1100, data: "2026-12-11", banco: "citi", periodo: "2026-12-11", moeda: "USD" }];
const contas = [{ id: "net", nome: "Internet", valor: 55, vence: "2026-12-15", banco: null, periodo: "2026-12-11", moeda: "USD" }];
const ctx = (extra = {}) => ({ vinculos, entradas, contas, recentes: [], conciliados: new Set(), regras: [], ...extra });

console.log("\n== Modelo e normalização ==");
t("conta corrente: saldo, disponível, moeda, final", () => {
  const c = conta(acc.corrente);
  eq([c.tipo, c.saldoAtual, c.saldoDisponivel, c.moeda, c.final, c.divida], ["corrente", 1250.4, 1200.4, "USD", "0001", null]);
  eq(c.chave, "plaid:item-teste-1:acc-chk");
});
t("cartão: saldo é dívida; crédito disponível nunca é dinheiro", () => {
  const c = conta(acc.cartao);
  eq([c.tipo, c.divida, c.limite, c.creditoDisponivel, c.saldoAtual, c.saldoDisponivel], ["cartao", 810.55, 2000, 1189.45, null, null]);
});
t("desconhecido continua null (nunca zero)", () => {
  const c = conta(acc.poupanca);
  eq([c.saldoAtual, c.saldoDisponivel, c.limite], [null, null, null]);
  eq(M.numeroOuNulo(""), null); eq(M.numeroOuNulo(undefined), null); eq(M.numeroOuNulo("abc"), null); eq(M.numeroOuNulo(0), 0);
});
t("sinal: Plaid +saiu → Savia −saiu; −entrou → +entrou", () => {
  eq(T(internet).valor, -55); eq(T(salario).valor, 1100);
});
t("moeda não-ISO vira desconhecida", () => {
  eq(T({ ...internet, iso_currency_code: null, unofficial_currency_code: "BTC" }).moeda, null);
  eq(M.moedaOuNula("usd"), "USD"); eq(M.moedaOuNula("US"), null);
});
t("transação sem id ou sem valor é recusada", () => {
  lanca(() => T({ ...internet, transaction_id: null }));
  lanca(() => T({ ...internet, amount: null }));
});
t("passivo de cartão: campos ausentes ficam null; APR opcional", () => {
  const [p] = plaid.passivos(CX, { liabilities: { credit: [{ account_id: "acc-cc", aprs: [], last_statement_balance: 640.2, minimum_payment_amount: null, next_payment_due_date: "2026-12-20", is_overdue: false }] } });
  eq([p.saldoUltimaFatura, p.minimo, p.vencimento, p.aprs.length, p.ultimoPagamento, p.emAtraso], [640.2, null, "2026-12-20", 0, null, false]);
});
t("provedores: catálogo independente; Plaid cumpre o contrato; só EUA nesta etapa", () => {
  sim(cumpreContrato(provedor("plaid")));
  lanca(() => provedor("inexistente"));
  eq(CATALOGO.map((p) => [p.id, p.paises, p.acesso]), [["plaid", ["US"], "somente_leitura"]]);
});
t("multimoeda: cada conta guarda a sua moeda; soma avisa quando mistura", () => {
  const eur = M.contaExterna({ provedor: "outro", conexao: "x", idExterno: "e1", tipo: "corrente", moeda: "EUR", saldoAtual: 10 });
  const r = B.totalNosBancos([conta(acc.corrente), eur]);
  eq([r.multiplasMoedas, r.moedas.sort()], [true, ["EUR", "USD"]]);
});

console.log("\n== Sincronização idempotente ==");
const loteA = () => plaid.lote(CX, null, { added: [salario, internet, compra], modified: [], removed: [], next_cursor: "c1" });
t("primeiro lote entra; mesmo lote de novo não duplica", () => {
  const a = S.criarArmazem();
  eq(S.aplicarLote(a, loteA()).novas, 3);
  const r = S.aplicarLote(a, loteA()); // reenvio (cursor já avançou)
  eq([r.aplicado, r.novas, a.transacoes.size], [false, 0, 3]);
});
t("lote fora de ordem é recusado inteiro (nada muda)", () => {
  const a = S.criarArmazem(); S.aplicarLote(a, loteA());
  const fora = plaid.lote(CX, "c9", { added: [tx("t-x", "acc-chk", 1, "2026-12-15")], next_cursor: "c10" });
  lanca(() => S.aplicarLote(a, fora));
  eq([a.transacoes.size, a.cursores.get(CX)], [3, "c1"]);
});
t("mesma transação em added duas vezes no mesmo lote: uma só", () => {
  const a = S.criarArmazem();
  const r = S.aplicarLote(a, plaid.lote(CX, null, { added: [internet, internet], next_cursor: "c1" }));
  eq([r.novas, r.ignoradas, a.transacoes.size], [1, 1, 1]);
});
t("pendente → confirmada: a pendente sai, a confirmada herda a conciliação", () => {
  const a = S.criarArmazem();
  const pend = tx("t-p", "acc-chk", 55, "2026-12-13", { pending: true });
  S.aplicarLote(a, plaid.lote(CX, null, { added: [pend], next_cursor: "c1" }));
  S.marcarConciliada(a, "plaid:item-teste-1:t-p", { alvo: "conta:net@2026-12-11" });
  S.aplicarLote(a, plaid.lote(CX, "c1", { added: [{ ...internet, transaction_id: "t-final", pending_transaction_id: "t-p" }], removed: [{ transaction_id: "t-p" }], next_cursor: "c2" }));
  const viv = S.vivas(a);
  eq(viv.map((x) => x.idExterno), ["t-final"]);
  eq(viv[0].conciliacao, { alvo: "conta:net@2026-12-11" });
  eq(a.transacoes.get("plaid:item-teste-1:t-p").removidaEm, "confirmada");
});
t("modificada depois de conciliada: não desfaz sozinha, pede revisão", () => {
  const a = S.criarArmazem(); S.aplicarLote(a, loteA());
  S.marcarConciliada(a, "plaid:item-teste-1:t-net", { alvo: "conta:net@2026-12-11" });
  const r = S.aplicarLote(a, plaid.lote(CX, "c1", { modified: [{ ...internet, amount: 60 }], next_cursor: "c2" }));
  eq(r.revisar, [{ chave: "plaid:item-teste-1:t-net", motivo: "alterada" }]);
  const x = a.transacoes.get("plaid:item-teste-1:t-net");
  eq([x.valor, x.revisar, !!x.conciliacao], [-60, true, true]);
});
t("removida pelo banco: some das vivas; se conciliada, pede revisão", () => {
  const a = S.criarArmazem(); S.aplicarLote(a, loteA());
  S.marcarConciliada(a, "plaid:item-teste-1:t-sal", { alvo: "entrada:sal@2026-12-11" });
  const r = S.aplicarLote(a, plaid.lote(CX, "c1", { removed: [{ transaction_id: "t-sal" }, { transaction_id: "t-cp" }], next_cursor: "c2" }));
  eq([r.removidas, r.revisar.length, S.vivas(a).length], [2, 1, 1]);
});

console.log("\n== Saldos ==");
t("saldo do banco aparece sozinho, separado do calculado", () => {
  const s = B.saldoDaConta(conta(acc.corrente), 1100);
  eq([s.exibido.fonte, s.exibido.valor, s.calculado.valor, s.diferenca, s.estado], ["banco", 1250.4, 1100, 150.4, "diferente"]);
});
t("diferença de saldo não gera despesa: só 'atualizar_saldo'", () => {
  const op = B.operacaoAtualizarSaldo(conta(acc.corrente), "citi");
  eq([op.tipo, op.valor, op.origem.fonte], ["atualizar_saldo", 1250.4, "integracao"]);
  sim(!O.TIPOS_OPERACAO.some((x) => /despesa|diferen/.test(x)), "não existe operação de despesa por diferença");
});
t("saldo desconhecido: não vira zero; soma diz que está incompleta", () => {
  const r = B.totalNosBancos([conta(acc.corrente), conta(acc.poupanca), conta(acc.cartao)]);
  eq([r.total, r.conhecidas, r.completo, r.faltando], [1250.4, 1, false, ["plaid:item-teste-1:acc-sav"]]);
  eq(B.saldoDaConta(conta(acc.poupanca), null).estado, "desconhecido");
});
t("cartão fica fora de 'Nos bancos'; crédito disponível não é dinheiro", () => {
  const r = B.totalNosBancos([conta(acc.cartao)]);
  eq([r.total, r.conhecidas], [0, 0]);
  eq(B.operacaoAtualizarSaldo(conta(acc.cartao), "x"), null);
  const d = B.dividaDoCartao(conta(acc.cartao));
  eq([d.divida, d.creditoDisponivel, d.utilizacao, d.minimo], [810.55, 1189.45, 0.41, null]);
});
t("saldo informado à mão mais recente que o do banco continua valendo", () => {
  const s = B.saldoDaConta(conta(acc.corrente), null, { valor: 999, em: "2026-12-08T00:00:00Z" });
  eq([s.exibido.fonte, s.exibido.valor], ["manual", 999]);
});

console.log("\n== Conciliação (nível 3: sugestão/confirmação) ==");
t("depósito ≈ entrada prevista → sugere confirmar a entrada existente (não cria outra)", () => {
  const d = C.decidir(T(salario), ctx());
  eq([d.nivel, d.tipo, d.alvo, d.operacoes.map((o) => o.tipo)], ["sugerida", "entrada", { tipo: "entrada", id: "sal", periodo: "2026-12-11" }, ["confirmar_entrada"]]);
});
t("débito ≈ conta do plano → sugere (nunca marca sozinho sem regra)", () => {
  const d = C.decidir(T(internet), ctx());
  eq([d.nivel, d.tipo, d.alvo.id], ["sugerida", "pagamento_conta", "net"]);
  sim(d.nivel !== "automatica");
});
t("valor parecido mas fora da tolerância/janela → não associa", () => {
  eq(C.decidir(T({ ...internet, amount: 70 }), ctx()).tipo, "gasto");
  eq(C.decidir(T({ ...internet, date: "2026-12-30" }), ctx()).tipo, "gasto");
});
t("duas contas iguais → pede confirmação com as opções", () => {
  const d = C.decidir(T(internet), ctx({ contas: [...contas, { id: "net2", nome: "Celular", valor: 55, vence: "2026-12-15", periodo: "2026-12-11", moeda: "USD" }] }));
  eq([d.nivel, d.candidatos.sort()], ["confirmar", ["net", "net2"]]);
});
t("alvo já conciliado no período não é sugerido de novo", () => {
  const d = C.decidir(T(salario), ctx({ conciliados: new Set(["entrada:sal@2026-12-11"]) }));
  // 002: reconhecido como salário, mas a previsão já foi usada → pergunta, sem operação (nunca outro salário)
  eq([d.tipo, d.nivel, d.alvo, d.operacoes.length], ["salario", "confirmar", null, 0]);
});
t("pagamento de fatura = transferência, uma operação só; compra no cartão conta uma vez", () => {
  const rec = [T(pagFatura), T(pagFaturaCc)];
  const sai = C.decidir(T(pagFatura), ctx({ recentes: rec }));
  const entra = C.decidir(T(pagFaturaCc), ctx({ recentes: rec }));
  eq([sai.tipo, sai.operacoes.map((o) => o.tipo)], ["pagamento_fatura", ["registrar_transferencia"]]);
  eq([entra.tipo, entra.operacoes.length], ["pagamento_fatura", 0]);
  const c = C.decidir(T(compra), ctx());
  eq([c.tipo, c.operacoes.map((o) => o.tipo)], ["compra_cartao", ["registrar_compra_cartao"]]);
  const despesas = [sai, entra, c].flatMap((d) => d.operacoes).filter((o) => o.tipo === "registrar_gasto");
  eq(despesas.length, 0, "nenhuma despesa duplicada");
});
t("crédito no cartão sem saída correspondente não vira renda", () => {
  const d = C.decidir(T(pagFaturaCc), ctx());
  eq([d.nivel, d.tipo, d.operacoes.length], ["confirmar", "credito_cartao", 0]);
});
t("transferência entre minhas contas (corrente → poupança)", () => {
  const ida = T(tx("t-tr1", "acc-chk", 200, "2026-12-10")), volta = T(tx("t-tr2", "acc-sav", -200, "2026-12-10"));
  const d = C.decidir(ida, ctx({ recentes: [ida, volta] }));
  eq([d.tipo, d.operacoes.map((o) => [o.tipo, o.de.id, o.alvo.id])], ["transferencia_interna", [["registrar_transferencia", "citi", "poup"]]]);
});
t("pendente: aguarda; conta não vinculada e moeda diferente: confirmar", () => {
  eq(C.decidir(T({ ...internet, pending: true }), ctx()).nivel, "aguardar");
  eq(C.decidir(T({ ...internet, account_id: "acc-outra" }), ctx()).tipo, "conta_nao_vinculada");
  eq(C.decidir(T({ ...internet, iso_currency_code: "EUR" }), ctx()).tipo, "moeda");
});
t("a conciliação não altera nada do que recebe (previsões, plano, armazém)", () => {
  const c = congela(ctx({ conciliados: new Set() }));
  C.decidir(T(salario), c); C.decidir(T(internet), c);
  eq(entradas[0].valor, 1100); eq(contas[0].valor, 55);
});

console.log("\n== Automação (nível 2: regras autorizadas) ==");
const regraSal = () => R.criarRegra({ id: "r1", tipo: "entrada", conta: "acc-chk", alvo: { id: "sal" }, valor: 1100, moeda: "USD", descricaoContem: "payroll", autorizadaPelaPessoa: true, criadaEm: "2026-12-07" });
t("regra exige autorização explícita", () => {
  lanca(() => R.criarRegra({ id: "r", tipo: "entrada", conta: "acc-chk", alvo: { id: "sal" }, valor: 1100, moeda: "USD" }));
  // B5.1: só propõe com histórico (2 confirmações do mesmo alvo pela mesma conta) e com descrição
  const dec = C.decidir(T(salario), ctx());
  eq(R.propostaDeRegra(T(salario), dec, []), null);
  const hist = [{ tx: T({ ...salario, transaction_id: "h1", date: "2026-11-27" }), alvo: dec.alvo }, { tx: T({ ...salario, transaction_id: "h2", date: "2026-12-04", amount: -1105 }), alvo: dec.alvo }];
  const p = R.propostaDeRegra(T(salario), dec, hist);
  eq([p.autorizadaPelaPessoa, p.descricaoContem, p.vezes], [false, "empresa teste", 2]);
  sim(p.tolerancia >= 5, `tolerância ${p.tolerancia}`);
});
t("regra sem descrição: nunca automatiza só pelo valor", () => {
  const soValor = R.criarRegra({ id: "r0", tipo: "entrada", conta: "acc-chk", alvo: { id: "sal" }, valor: 1100, moeda: "USD", autorizadaPelaPessoa: true });
  sim(C.decidir(T(salario), ctx({ regras: [soValor] })).nivel !== "automatica");
});
t("salário de US$ 1.100 no Citi: com regra, concilia sozinho (com a regra no registro)", () => {
  const d = C.decidir(T(salario), ctx({ regras: [regraSal()] }));
  eq([d.nivel, d.alvo.id, d.regra.id, d.operacoes.map((o) => o.tipo)], ["automatica", "sal", "r1", ["confirmar_entrada"]]);
});
t("toda sexta: cada semana casa com a sua ocorrência", () => {
  const ent = [{ ...entradas[0] }, { id: "sal", nome: "Salário", valor: 1100, data: "2026-12-18", banco: "citi", periodo: "2026-12-18", moeda: "USD" }];
  const d = C.decidir(T({ ...salario, transaction_id: "t-sal2", date: "2026-12-18" }), ctx({ regras: [regraSal()], entradas: ent }));
  eq([d.nivel, d.alvo.periodo], ["automatica", "2026-12-18"]);
});
t("segundo depósito igual no mesmo período: não concilia duas vezes", () => {
  const d = C.decidir(T({ ...salario, transaction_id: "t-sal-dup" }), ctx({ regras: [regraSal()], entradas: [], conciliados: new Set(["entrada:sal@2026-12-11"]) }));
  sim(d.nivel !== "automatica", `veio ${d.nivel}`);
  sim(/duplicidade/.test(d.motivo), d.motivo);
});
t("regra desativada para; reativada volta (reversível)", () => {
  const off = R.desativarRegra(regraSal(), "2026-12-08");
  eq(C.decidir(T(salario), ctx({ regras: [off] })).nivel, "sugerida");
  eq(C.decidir(T(salario), ctx({ regras: [R.reativarRegra(off)] })).nivel, "automatica");
  eq(off.versao, 2);
});
t("regra não automatiza: pendente, moeda diferente, valor fora, duas regras", () => {
  eq(C.decidir(T({ ...salario, pending: true }), ctx({ regras: [regraSal()] })).nivel, "aguardar");
  eq(C.decidir(T({ ...salario, amount: -1300 }), ctx({ regras: [regraSal()] })).nivel !== "automatica", true);
  const outra = R.criarRegra({ id: "r2", tipo: "entrada", conta: "acc-chk", alvo: { id: "sal" }, valor: 1100.5, moeda: "USD", descricaoContem: "empresa", autorizadaPelaPessoa: true });
  eq(C.decidir(T(salario), ctx({ regras: [regraSal(), outra] })).nivel, "confirmar");
});

console.log("\n== Auditoria, desfazer e idempotência das operações ==");
t("conciliação registrada com autor e regra; não concilia duas vezes", () => {
  const log = A.criarRegistro();
  const d = C.decidir(T(salario), ctx({ regras: [regraSal()] }));
  const e = A.registrarConciliacao(log, d, { por: "regra", em: "2026-12-11T12:00:00Z", id: "a1" });
  eq([e.por, e.regra.id, e.operacoes.length], ["regra", "r1", 1]);
  lanca(() => A.registrarConciliacao(log, d, { por: "regra", em: "x", id: "a2" }));
  eq(A.conciliacoesPorRegra(log, "r1").length, 1);
});
t("desfazer devolve a inversa; não desfaz duas vezes", () => {
  const log = A.criarRegistro();
  const d = C.decidir(T(salario), ctx({ regras: [regraSal()] }));
  A.registrarConciliacao(log, d, { por: "regra", em: "t1", id: "a1" });
  const inv = A.desfazer(log, "a1", d.operacoes, { em: "t2", id: "a2" });
  eq(inv.map((o) => o.tipo), ["desfazer_entrada"]);
  lanca(() => A.desfazer(log, "a1", d.operacoes, { em: "t3", id: "a3" }));
});
t("aplicar a mesma operação duas vezes não duplica; desfazer remove", () => {
  const reg = new Map();
  const d = C.decidir(T(salario), ctx());
  eq(O.aplicarEmMemoria(reg, [...d.operacoes, ...d.operacoes]).length, 1);
  eq(O.aplicarEmMemoria(reg, d.operacoes).length, 0);
  eq(O.aplicarEmMemoria(reg, d.operacoes.map(O.inversa)).length, 1);
  eq(reg.size, 0);
});
t("operação desconhecida (ex.: despesa por diferença) é recusada", () => {
  lanca(() => O.operacao("despesa_diferenca", {}, T(salario)));
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
