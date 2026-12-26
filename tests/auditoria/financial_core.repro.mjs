// AUDITORIA DO FINANCIAL CORE — reproduções com DADOS FICTÍCIOS (docs/FINANCIAL_CORE_AUDIT.md).
// Não é um teste da suíte: imprime o que o motor ATUAL faz em cada cenário, para servir de evidência.
// Não grava nada fora da memória. Uso: node tests/auditoria/financial_core.repro.mjs
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../../js/core/config.js");
const { setCiclo, fromISO } = await import("../../js/core/calendar.js");
const { buildWeek, rendaEfetiva, invalidate } = await import("../../js/core/plan.js");
const S = await import("../../js/core/saldo.js");
const { dinheiroDaSemana, caixaDaSemana } = await import("../../js/core/caixa.js");
const EP = await import("../../js/core/estadoPagamento.js");
const DV = await import("../../js/core/devolucoes.js");
const P = await import("../../js/core/protecao.js");
const EN = await import("../../js/core/entradas.js");
const CJ = await import("../../js/core/conciliar.js");
const CX = await import("../../js/integracao/contexto.js");

setCiclo({ tipo: "semanal", diaSemana: 5 });
const out = [];
const log = (cen, passo, obs, esperado, ok) => { out.push({ cen, passo, obs, esperado, ok }); console.log(`${ok === false ? "PROBLEMA" : ok === true ? "ok      " : "info    "} [${cen}] ${passo}: ${obs}${esperado ? `  (esperado: ${esperado})` : ""}`); };
const near = (a, b) => a != null && Math.abs(a - b) < 0.005;

const DEZ11 = "2026-12-11", DEZ18 = "2026-12-18";
const H = (iso, h) => Date.parse(`${iso}T${String(h).padStart(2, "0")}:00:00Z`);
const base = (extra = {}) => ({
  renda: { "2026-12-04": { salario: "0" }, [DEZ11]: {}, [DEZ18]: {} },
  pagos: {}, gastos: [], transferencias: [], devolucoes: [], conciliacoes: [],
  bancos: [
    { id: "citi", banco: "Banco C (corrente)", tipo: "checking", saldo: 1500, saldoEm: H("2026-12-12", 12) },
    { id: "wr", banco: "Wise R", tipo: "checking", saldo: 0, saldoEm: H("2026-12-12", 12) },
    { id: "wj", banco: "Wise J", tipo: "checking", saldo: 0, saldoEm: H("2026-12-12", 12) },
  ],
  config: { inicio: "2026-12-04", moeda: "USD", pedidos: [],
    mensais: [{ id: "cartao-x", nome: "Cartão X (pagamento)", valor: 600, dia: 14, grupo: "contas" }] },
  ...extra,
});
const citi = (st) => st.bancos.find((b) => b.id === "citi");
const livre = (st, ext, agora) => P.protecaoDaConta(st, citi(st), { ext, agora }).livre;
const sem = (st, iso = DEZ11) => { invalidate(st); return buildWeek(getSeed(st), st, fromISO(iso)); };

// =====================================================================================
// CENÁRIO 5 — pagamento processando ($1.500 no banco, $600 para o cartão)
// =====================================================================================
{
  const C = "5-processando";
  const st = base();
  const t1 = H("2026-12-12", 14);
  st.pagos[DEZ11] = { "cartao-x": EP.registroDePagamento({ modo: "processando", valor: 600, banco: "citi", nome: "Cartão X" }, t1) };
  invalidate(st);
  // 1–2. registrei o pagamento; banco ainda 1.500
  log(C, "2. Contas (saldo calculado, saldoAtual)", S.saldoAtual(st, citi(st), t1 + 1), "1500 (não saiu)", near(S.saldoAtual(st, citi(st), t1 + 1), 1500));
  log(C, "2. Hoje (Disponível, protecaoDaConta.livre)", livre(st, null, t1 + 1), "900", near(livre(st, null, t1 + 1), 900));
  const din = dinheiroDaSemana(getSeed(st), st, DEZ11, 0, 0, t1 + 1);
  log(C, "2. Hoje (ciclo, dinheiroDaSemana.agendado)", din.agendado, "600 comprometido", near(din.agendado, 600));
  // 3. Plaid sincroniza e ainda mostra 1.500 (mais novo que a conferência)
  const extAntes = { disponivel: 1500, atual: 1500, em: t1 + 3600e3, dataDoBanco: false };
  log(C, "3. Plaid ainda 1.500 → Disponível", livre(st, extAntes, t1 + 3700e3), "900", near(livre(st, extAntes, t1 + 3700e3), 900));
  // 4a. o banco DEBITA e a Plaid manda 900, mas o pagamento ainda está 'processando' na Savia
  const extDepois = { disponivel: 900, atual: 900, em: t1 + 86400e3, dataDoBanco: false };
  const l4a = livre(st, extDepois, t1 + 86500e3);
  log(C, "4a. Banco já debitou (Plaid 900), Savia ainda processando → Disponível", l4a, "900", near(l4a, 900));
  // 4b. a pessoa digita o saldo do banco (900) em "Atualizar saldo" antes de confirmar a saída
  const st2 = structuredClone(st);
  const t4 = t1 + 86400e3;
  const realNow = Date.now; Date.now = () => t4; S.conferir(st2, citi(st2), 900); Date.now = realNow;
  const l4b = livre(st2, null, t4 + 1);
  log(C, "4b. 'Atualizar saldo' manual = 900 com o pagamento ainda processando → Disponível", l4b, "900", near(l4b, 900));
  // 5. depois a pessoa toca "Saiu da conta" (confirmarSaida com a hora de agora, como na Hoje)
  EP.confirmarSaida(st2, DEZ11, "cartao-x", t4 + 3600e3); invalidate(st2);
  const s5 = S.saldoAtual(st2, citi(st2), t4 + 3700e3);
  log(C, "5. Confirmo a saída na Hoje depois da conferência → saldo calculado (Contas)", s5, "900", near(s5, 900));
  // 5'. mesma confirmação vinda do banco (data da transação = antes da conferência)
  const st3 = structuredClone(st); Date.now = () => t4; S.conferir(st3, citi(st3), 900); Date.now = realNow;
  EP.aplicarTransacao(st3, { iso: DEZ11, id: "cartao-x", banco: "citi" }, { chave: "plaid:cx:1", valor: -600, data: "2026-12-13", pendente: false }); invalidate(st3);
  const s5b = S.saldoAtual(st3, citi(st3), t4 + 3700e3);
  log(C, "5'. Confirmação pela conciliação (data do banco 13/12, antes da conferência)", s5b, "900", near(s5b, 900));
  // 5''. Conciliação com a data do banco DEPOIS da conferência manual (débito no dia seguinte à digitação)
  const st4 = structuredClone(st); Date.now = () => H("2026-12-13", 9); S.conferir(st4, citi(st4), 1500); Date.now = realNow;
  EP.aplicarTransacao(st4, { iso: DEZ11, id: "cartao-x", banco: "citi" }, { chave: "plaid:cx:2", valor: -600, data: "2026-12-14", pendente: false }); invalidate(st4);
  log(C, "5''. Conferi 1.500 em 13/12 e o banco debitou em 14/12 → saldo calculado", S.saldoAtual(st4, citi(st4), H("2026-12-15", 0)), "900", near(S.saldoAtual(st4, citi(st4), H("2026-12-15", 0)), 900));
  // Atualização manual pode devolver ao disponível? (digitar 1.500 de novo com processando)
  const st5 = structuredClone(st); Date.now = () => t1 + 7200e3; S.conferir(st5, citi(st5), 1500); Date.now = realNow;
  log(C, "Atualizar saldo manual 1.500 com processando → Disponível", livre(st5, null, t1 + 7300e3), "900 (continua protegido)", near(livre(st5, null, t1 + 7300e3), 900));
  // Devolução de um pagamento que ainda processava: o dinheiro nunca saiu
  const st6 = structuredClone(st);
  const r = DV.registrarDevolucao(st6, { iso: DEZ11, item: "cartao-x", valor: 600, motivo: "recusado", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11 }, t1 + 7200e3); invalidate(st6);
  log(C, "Devolvido enquanto processava → Disponível", r.ok ? livre(st6, null, t1 + 7300e3) : r.erro, "1500", r.ok && near(livre(st6, null, t1 + 7300e3), 1500));
  // Vários processando ao mesmo tempo
  const st7 = structuredClone(st);
  st7.pagos[DEZ11]["outra"] = EP.registroDePagamento({ modo: "processando", valor: 250, banco: "citi", nome: "Outra" }, t1 + 10);
  log(C, "Dois processando (600 + 250) → Disponível", livre(st7, null, t1 + 100), "650", near(livre(st7, null, t1 + 100), 650));
  log(C, "Contas × Hoje no passo 4a (Plaid 900 mais novo, sem confirmar)", `Contas ${S.saldoAtual(st, citi(st), t1 + 86500e3)} · Hoje ${l4a}`, "mesmo número", false);
}

// =====================================================================================
// CENÁRIO 6 — liquidez por banco (100 + 500 + 300; 400 vai sair do banco C)
// =====================================================================================
{
  const C = "6-liquidez";
  const st = base();
  st.bancos = [
    { id: "citi", banco: "Banco C", tipo: "checking", saldo: 100, saldoEm: H("2026-12-12", 12) },
    { id: "wr", banco: "Wise R", tipo: "checking", saldo: 500, saldoEm: H("2026-12-12", 12) },
    { id: "wj", banco: "Wise J", tipo: "checking", saldo: 300, saldoEm: H("2026-12-12", 12) },
  ];
  const ag = H("2026-12-12", 15);
  const imp = P.impactoDoPagamento(st, "citi", 400, { agora: ag });
  log(C, "Antes de registrar: aviso na folha (impactoDoPagamento)", JSON.stringify({ semSaldo: imp.semSaldo, depois: imp.depois }), "semSaldo true", imp.semSaldo === true);
  st.pagos[DEZ11] = { "cartao-x": { ...EP.registroDePagamento({ modo: "agora", valor: 400, banco: "citi", data: "2026-12-14", nome: "Cartão X" }, ag) } };
  invalidate(st);
  const d = P.disponivelParaUsar(st, { week: sem(st), agora: ag });
  const c = d.contas.find((x) => x.id === "citi");
  log(C, "Depois de agendar: Disponível total (Hoje)", d.disponivel, "mostrar falta no Banco C", null);
  log(C, "Depois de agendar: livre no Banco C", c.livre, "−300 (falta)", near(c.livre, -300));
  log(C, "O total soma a falta de um banco com a sobra de outro", `${d.disponivel} = 500 + 300 + (−300)`, "não compensar entre bancos", false);
  const din = dinheiroDaSemana(getSeed(st), st, DEZ11, rendaEfetiva(getSeed(st), st, DEZ11).valor, 0, ag);
  log(C, "Plano do ciclo (Resta) não olha banco nenhum", JSON.stringify({ previsto: din.previsto, agendado: din.agendado, disponivel: din.disponivel }), "por banco", null);
}

// =====================================================================================
// CENÁRIO 2/3 — entradas por banco (Operations no Banco C, Extras nas Wise)
// =====================================================================================
{
  const C = "3-entradas";
  const st = base();
  st.config.entradas = [
    { id: "ops", nome: "Operations (fictício)", tipo: "fixo", valor: 1100, conta: "citi" },
    { id: "er", nome: "Extra R", tipo: "variavel", valor: 300, conta: "wr" },
    { id: "ej", nome: "Extra J", tipo: "variavel", valor: 200, conta: "wj" },
  ];
  st.bancos.forEach((b) => { b.saldo = 0; b.saldoEm = H("2026-12-10", 12); });
  const ag = H("2026-12-11", 15);
  const l = EN.entradasDaSemana({ fontes: [] }, st, DEZ11, ag);
  log(C, "Cada entrada tem conta de destino", l.map((e) => `${e.id}→${e.partes[0].conta}`).join(", "), "ops→citi, er→wr, ej→wj", l.every((e) => e.partes[0].conta === { ops: "citi", er: "wr", ej: "wj" }[e.id]));
  log(C, "Fixo confirmado sozinho às 6h do dia, sem o banco", l.find((e) => e.id === "ops").confirmado, "true (mesmo sem depósito)", null);
  EN.confirmar(st, DEZ11, "er", 280, ag);
  invalidate(st);
  log(C, "Extra R confirmado com 280 (previsto 300) → saldo da Wise R", S.saldoAtual(st, st.bancos[1], ag + 1), "280", near(S.saldoAtual(st, st.bancos[1], ag + 1), 280));
  const caixa = caixaDaSemana(st, DEZ11, rendaEfetiva(getSeed(st), st, DEZ11).valor);
  log(C, "caixaDaSemana por conta", caixa.contas.map((x) => `${x.id}:${x.entra}`).join(" "), "por banco", null);
  // Conferi o saldo DEPOIS de o dinheiro cair e confirmei a entrada DEPOIS da conferência
  const st2 = base(); st2.config.entradas = st.config.entradas; st2.bancos.forEach((b) => { b.saldo = 0; b.saldoEm = H("2026-12-10", 12); });
  const rn = Date.now; Date.now = () => H("2026-12-11", 16); S.conferir(st2, st2.bancos[2], 200); Date.now = rn;
  EN.confirmar(st2, DEZ11, "ej", 200, H("2026-12-11", 18)); invalidate(st2);
  const sj = S.saldoAtual(st2, st2.bancos[2], H("2026-12-11", 19));
  log(C, "Conferi 200 na Wise J e só depois confirmei o Extra J (manual, hora de agora)", sj, "200", near(sj, 200));
  log(C, "Moeda por conta bancária", JSON.stringify(Object.keys(st.bancos[1])), "campo moeda", false);
}

// =====================================================================================
// CENÁRIO 7 — transferência Wise → Banco C com taxa, e o depósito visto pelo banco conectado
// =====================================================================================
{
  const C = "7-transferencias";
  const st = base();
  st.bancos.forEach((b) => { b.saldo = b.id === "wr" ? 500 : 0; b.saldoEm = H("2026-12-10", 12); });
  const rn = Date.now; Date.now = () => H("2026-12-11", 15);
  S.transferir(st, { de: "wr", para: "citi", saiu: 500, chegou: 495, data: "2026-12-11" }, { wr: "Wise R", citi: "Banco C" });
  Date.now = rn; invalidate(st);
  const ag = H("2026-12-11", 20);
  log(C, "Transferência manual 500 → 495: Wise R / Banco C", `${S.saldoAtual(st, st.bancos[1], ag)} / ${S.saldoAtual(st, st.bancos[0], ag)}`, "0 / 495", near(S.saldoAtual(st, st.bancos[1], ag), 0) && near(S.saldoAtual(st, st.bancos[0], ag), 495));
  // O banco conectado (Banco C) manda o crédito de 495 — a Wise não está conectada
  const tx = Object.freeze({ chave: "plaid:cx1:dep1", linha: 1, provedor: "plaid", conexao: "cx1", conta: "acc-c", valor: 495, data: "2026-12-11", moeda: "USD", descricao: "WISE INC TRANSFER", estabelecimento: null, categoriaProvedor: "TRANSFER_IN_ACCOUNT_TRANSFER", pendente: false, removidaEm: null, idPendenteOrigem: null, revisar: false });
  const ctx = CX.contextoCarteira(getSeed(st), st, { contas: [{ id: "acc-c", conexao: "cx1", tipo: "depository", vinculo: { tipo: "banco", id: "citi" }, moeda: "USD" }], transacoes: [tx], regras: [], conexoes: [{ id: "cx1", criadaEm: "2026-12-01T00:00:00Z" }] }, H("2026-12-11", 20));
  const dec = CX.decidirMovimento(st, tx, ctx);
  log(C, "Crédito de 495 no Banco C (a transferência já registrada à mão)", `${dec.tipo} · ${dec.nivel} · ops=${(dec.operacoes || []).map((o) => o.tipo).join(",") || "nenhuma"}`, "reconhecer a transferência já registrada (ja_registrado)", dec.tipo === "ja_registrado");
  log(C, "Moeda: a transferência só tem um número por lado (saiu/chegou), sem moeda", JSON.stringify(Object.keys(st.transferencias[0])), "moeda de cada lado", null);
}

// =====================================================================================
// CENÁRIO 8 — gasto fora do plano não muda o "Resta" do ciclo
// =====================================================================================
{
  const C = "8-gastos";
  const st = base();
  st.config.entradas = [{ id: "ops", nome: "Operations (fictício)", tipo: "fixo", valor: 1100, conta: "citi" }];
  const ag = H("2026-12-12", 15);
  const antes = dinheiroDaSemana(getSeed(st), st, DEZ11, rendaEfetiva(getSeed(st), st, DEZ11).valor, 0, ag).disponivel;
  st.gastos.push({ id: "g1", data: "2026-12-12", valor: 45, desc: "Zelle (fictício)", cat: "pessoas", conta: "citi", ts: ag - 10 });
  invalidate(st);
  const depois = dinheiroDaSemana(getSeed(st), st, DEZ11, rendaEfetiva(getSeed(st), st, DEZ11).valor, 0, ag).disponivel;
  log(C, "Resta do ciclo antes/depois de um gasto de 45 no débito", `${antes} → ${depois}`, "−45", near(depois, antes - 45));
  log(C, "Saldo calculado do banco depois do gasto", S.saldoAtual(st, citi(st), ag), "1455", near(S.saldoAtual(st, citi(st), ag), 1455));
}

const problemas = out.filter((x) => x.ok === false);
console.log(`\n${out.length} passos · ${problemas.length} problemas reproduzidos`);
