// FC-001 — testes de regressão do Financial Core (docs/FINANCIAL_CORE_001.md). Dados fictícios.
// Cada caso descreve o comportamento CORRETO (o contrato da FC-001). Os que o motor atual ainda
// não cumpre estão marcados `conhecido: "FC-001.2"`: eles falham agora sem quebrar a suíte e
// passam a valer quando a correção chegar. Se um caso marcado passar, o teste avisa e FALHA,
// para a marca ser retirada (nada passa a valer sem ser visto).
// Relógio controlado: Date.now() é fixado em cada passo (comRelogio); nenhum caso depende do dia.
// Uso: node tests/fc001_regressao.test.mjs       (FC001_ESTRITO=1 faz os conhecidos falharem também)
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO } = await import("../js/core/calendar.js");
const { buildWeek, invalidate } = await import("../js/core/plan.js");
const S = await import("../js/core/saldo.js");
const B = await import("../js/core/bancos.js");
const EP = await import("../js/core/estadoPagamento.js");
const DV = await import("../js/core/devolucoes.js");
const P = await import("../js/core/protecao.js");
const EN = await import("../js/core/entradas.js");
const { mesclar } = await import("../js/core/mesclar.js");

setCiclo({ tipo: "semanal", diaSemana: 5 });
const ESTRITO = process.env.FC001_ESTRITO === "1";
let ok = 0, falhou = 0, conhecidos = 0, destravados = 0;
const t = (nome, fn, { conhecido = null } = {}) => {
  let erro = null;
  try { fn(); } catch (e) { erro = e; }
  if (!erro && !conhecido) { ok++; console.log("OK        ", nome); return; }
  if (!erro && conhecido) { destravados++; console.log("DESTRAVADO", nome, `— passou: retire a marca ${conhecido}`); return; }
  if (conhecido && !ESTRITO) { conhecidos++; console.log("CONHECIDO ", nome, `[${conhecido}] —`, erro.message); return; }
  falhou++; console.log("FALHA     ", nome, "—", erro.message);
};
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const perto = (a, b, m = "") => { if (!(a != null && Math.abs(a - b) < 0.005)) throw new Error(`${m} esperado ${b}, veio ${a}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const comRelogio = (ts, fn) => { const real = Date.now; Date.now = () => ts; try { return fn(); } finally { Date.now = real; } };

// ---------- Cenário fictício ----------
const DEZ11 = "2026-12-11", DEZ18 = "2026-12-18";
const H = (dia, h, m = 0) => Date.parse(`${dia}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
const carteira = (saldo = 1500) => ({
  renda: { "2026-12-04": { salario: "0" }, [DEZ11]: {}, [DEZ18]: {} },
  pagos: {}, gastos: [], transferencias: [], devolucoes: [], conciliacoes: [], conferencias: [],
  bancos: [
    { id: "bc", banco: "Banco C", tipo: "checking", saldo, saldoEm: H("2026-12-12", 12) },
    { id: "wr", banco: "Wise R", tipo: "checking", saldo: 0, saldoEm: H("2026-12-12", 12) },
    { id: "wj", banco: "Wise J", tipo: "checking", saldo: 0, saldoEm: H("2026-12-12", 12) },
  ],
  config: { inicio: "2026-12-04", moeda: "USD", pedidos: [], mensais: [{ id: "cartao", nome: "Cartão X", valor: 600, dia: 14, grupo: "contas" }] },
});
const bc = (st) => st.bancos.find((b) => b.id === "bc");
const T_REG = H("2026-12-12", 14);
const processando = (st, id = "cartao", valor = 600, ts = T_REG) => {
  st.pagos[DEZ11] = { ...(st.pagos[DEZ11] || {}), [id]: EP.registroDePagamento({ modo: "processando", valor, banco: "bc", nome: id }, ts) };
  invalidate(st);
};
// Linha do banco conectado (formato normalizado da B1)
const tx = (id, valor, data, extra = {}) => Object.freeze({ chave: `plaid:cx1:${id}`, conexao: "cx1", conta: "acc-bc", valor, data, moeda: "USD", pendente: false, removidaEm: null, ...extra });
const ext = (valor, em, extra = {}) => ({ disponivel: valor, atual: valor, em, dataDoBanco: false, ...extra });
const prot = (st, opts) => P.protecaoDaConta(st, bc(st), opts);

// =====================================================================
// F1 — processando já refletido no saldo de referência não sai de novo
// =====================================================================
t("F1 · banco ainda 1.500 (não debitou): banco 1.500 · comprometido 600 · disponível 900", () => {
  const st = carteira(); processando(st);
  const p = prot(st, { ext: ext(1500, T_REG + 3600e3), agora: T_REG + 3700e3 });
  perto(p.base.valor, 1500, "saldo de referência"); perto(p.vaiSair, 600, "comprometido"); perto(p.livre, 900, "disponível");
});
t("F1 · pendente vinda da Plaid (origem integração) já no disponível: não desconta de novo", () => {
  const st = carteira(); processando(st);
  st.pagos[DEZ11].cartao = { ...st.pagos[DEZ11].cartao, origem: { fonte: "integracao", chave: "plaid:cx1:p1" }, transacoes: ["plaid:cx1:p1"] };
  perto(prot(st, { ext: ext(900, T_REG + 3600e3), agora: T_REG + 3700e3 }).livre, 900);
});
t("F1 · pagamento MANUAL processando e o disponível da Plaid já mostra a pendente de 600 → 900", () => {
  const st = carteira(); processando(st);
  const p = prot(st, { ext: ext(900, T_REG + 3600e3), agora: T_REG + 3700e3, transacoes: [tx("p1", -600, "2026-12-12", { pendente: true })] });
  perto(p.livre, 900, "disponível");
});
t("F1 · banco DEBITOU (transação confirmada no banco, ainda não conciliada) → banco 900 · comprometido 0 · disponível 900", () => {
  const st = carteira(); processando(st);
  const p = prot(st, { ext: ext(900, T_REG + 86400e3), agora: T_REG + 86500e3, transacoes: [tx("c1", -600, "2026-12-13")] });
  perto(p.base.valor, 900); perto(p.vaiSair, 0, "comprometido"); perto(p.livre, 900, "disponível");
});
t("F1 · saldo mudou SEM transação que prove o débito: não presume, marca para conferir", () => {
  const st = carteira(); processando(st);
  const p = prot(st, { ext: ext(900, T_REG + 86400e3), agora: T_REG + 86500e3, transacoes: [] });
  sim(Array.isArray(p.incertos) && p.incertos.some((x) => x.item === "cartao"), "o pagamento aparece em incertos");
  sim(p.base.estado !== "ok" || p.qualidade === "estimado", "o disponível é estimado, não certo");
});
t("F1 · 'Atualizar saldo' 900 respondendo 'Sim, já aparece' → disponível 900 e o pagamento confirmado", () => {
  const st = carteira(); processando(st);
  comRelogio(T_REG + 86400e3, () => S.conferir(st, bc(st), 900, { refletidos: [{ iso: DEZ11, id: "cartao" }] }));
  invalidate(st);
  perto(prot(st, { agora: T_REG + 86500e3 }).livre, 900);
  eq(EP.estadoPagamento(st, DEZ11, "cartao", "2026-12-13").estado, "pago");
});
t("F1 · 'Atualizar saldo' 1.500 durante o processando (ainda não saiu) → continua protegido: 900", () => {
  const st = carteira(); processando(st);
  comRelogio(T_REG + 7200e3, () => S.conferir(st, bc(st), 1500));
  perto(prot(st, { agora: T_REG + 7300e3 }).livre, 900);
});
t("F1 · dois processando (600 + 250), o banco debitou só os 600 → disponível 650", () => {
  const st = carteira(); processando(st); processando(st, "outra", 250, T_REG + 60e3);
  const p = prot(st, { ext: ext(900, T_REG + 86400e3), agora: T_REG + 86500e3, transacoes: [tx("c1", -600, "2026-12-13")] });
  perto(p.livre, 650);
});
t("F1 · pagamento parcial (300 de 600) processando → comprometido 300, disponível 1.200", () => {
  const st = carteira(); processando(st, "cartao", 300);
  st.pagos[DEZ11].cartao.quitado = false;
  const p = prot(st, { agora: T_REG + 60e3 });
  perto(p.vaiSair, 300); perto(p.livre, 1200);
});
t("F1 · devolvido enquanto processava → o dinheiro nunca saiu: 1.500", () => {
  const st = carteira(); processando(st);
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "cartao", valor: 600, motivo: "recusado", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11 }, T_REG + 7200e3);
  sim(r.ok, r.erro); invalidate(st);
  perto(prot(st, { agora: T_REG + 7300e3 }).livre, 1500);
});
t("F1 · fora de ordem: conciliação confirma antes do toque 'Saiu da conta' → o toque não muda nada", () => {
  const st = carteira(); processando(st);
  EP.aplicarTransacao(st, { iso: DEZ11, id: "cartao", banco: "bc" }, { chave: "plaid:cx1:c1", valor: -600, data: "2026-12-13", pendente: false });
  const antes = JSON.stringify(st.pagos);
  eq(comRelogio(T_REG + 90000e3, () => EP.confirmarSaida(st, DEZ11, "cartao")), false);
  eq(JSON.stringify(st.pagos), antes);
});
t("F1 · conciliação repetida (mesma transação duas vezes) não desconta de novo", () => {
  const st = carteira(); processando(st);
  const t1 = tx("c1", -600, "2026-12-13");
  EP.aplicarTransacao(st, { iso: DEZ11, id: "cartao", banco: "bc" }, t1);
  const r = EP.aplicarTransacao(st, { iso: DEZ11, id: "cartao", banco: "bc" }, t1);
  sim(r.repetida, "segunda vez é repetida"); invalidate(st);
  perto(S.saldoAtual(st, bc(st), H("2026-12-14", 0)), 900);
});

// =====================================================================
// F2 — "Saiu da conta" depois de uma conferência: nunca a hora do toque, sem perguntar
// =====================================================================
const conferido900 = () => { const st = carteira(); processando(st); comRelogio(T_REG + 86400e3, () => S.conferir(st, bc(st), 900)); invalidate(st); return st; };
t("F2 · confirmar a saída depois de conferir, sem resposta → não grava; pede 'Esse pagamento já aparece no saldo que você informou?'", () => {
  const st = conferido900(); const antes = JSON.stringify(st.pagos);
  const r = comRelogio(T_REG + 90000e3, () => EP.confirmarSaida(st, DEZ11, "cartao"));
  sim(r && r.perguntar === true, "pede a resposta");
  eq(JSON.stringify(st.pagos), antes, "nada mudou");
});
t("F2 · resposta 'Sim, já aparece' → saiu antes da conferência; saldo 900 (nunca 300)", () => {
  const st = conferido900();
  comRelogio(T_REG + 90000e3, () => EP.confirmarSaida(st, DEZ11, "cartao", { refletido: "sim" }));
  invalidate(st);
  const p = st.pagos[DEZ11].cartao;
  sim(typeof p.saiuEm === "number" && p.saiuEm <= T_REG + 86400e3, "saiuEm é número e não passa da conferência");
  perto(S.saldoAtual(st, bc(st), T_REG + 90100e3), 900);
});
t("F2 · resposta 'Não, ainda vai sair' → continua processando e protegido", () => {
  const st = conferido900();
  comRelogio(T_REG + 90000e3, () => EP.confirmarSaida(st, DEZ11, "cartao", { refletido: "nao" }));
  eq(EP.estadoPagamento(st, DEZ11, "cartao", "2026-12-13").estado, "processando");
});
t("F2 · resposta 'Não tenho certeza' → não muda o registro e fica marcado para conferir", () => {
  const st = conferido900(); const antes = JSON.stringify(st.pagos[DEZ11].cartao);
  const r = comRelogio(T_REG + 90000e3, () => EP.confirmarSaida(st, DEZ11, "cartao", { refletido: "incerto" }));
  sim(r && r.aplicado === false, "não aplicado");
  eq(JSON.stringify({ ...st.pagos[DEZ11].cartao, conferir: undefined }), antes, "só a marca de conferir pode mudar");
  sim(st.pagos[DEZ11].cartao.conferir === true, "marcado para conferir");
});
t("F2 · sem nenhuma conferência entre o registro e a confirmação → confirma sem perguntar (como hoje)", () => {
  const st = carteira(); processando(st);
  const r = comRelogio(T_REG + 3600e3, () => EP.confirmarSaida(st, DEZ11, "cartao"));
  sim(r === true || (r && r.aplicado === true), "confirmou"); invalidate(st);
  perto(S.saldoAtual(st, bc(st), T_REG + 3700e3), 900);
});

// =====================================================================
// F3 — entrada confirmada depois de conferir não soma de novo
// =====================================================================
const comEntradas = () => {
  const st = carteira(0);
  st.config.entradas = [
    { id: "ops", nome: "Salário (fictício)", tipo: "fixo", valor: 1100, conta: "bc" },
    { id: "er", nome: "Extra R", tipo: "variavel", valor: 300, conta: "wr" },
    { id: "ej", nome: "Extra J", tipo: "variavel", valor: 200, conta: "wj" },
    { id: "div", nome: "Repasse dividido", tipo: "fixo", valor: 400, conta: "bc", divisao: [{ conta: "wj", valor: 100 }] },
  ];
  st.bancos.forEach((b) => { b.saldo = 0; b.saldoEm = H("2026-12-10", 12); });
  return st;
};
const wj = (st) => st.bancos.find((b) => b.id === "wj");
t("F3 · saldo 0 → recebo 200 → atualizo para 200 → confirmo a entrada sem resposta: pede, não soma", () => {
  const st = comEntradas();
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 200));
  const r = comRelogio(H(DEZ11, 18), () => EN.confirmar(st, DEZ11, "ej", 200));
  sim(r && r.perguntar === true, "pergunta 'Essa entrada já aparece no saldo que você informou?'");
  invalidate(st); perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 200);
});
t("F3 · mesma coisa respondendo 'Sim, já aparece' → 200 (nunca 400) e o vínculo previsto↔recebido fica", () => {
  const st = comEntradas();
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 200));
  comRelogio(H(DEZ11, 18), () => EN.confirmar(st, DEZ11, "ej", 200, { refletido: "sim" }));
  invalidate(st);
  const r = st.renda[DEZ11].entradas.ej;
  sim(typeof r.ts === "number" && r.ts <= H(DEZ11, 16), "hora da entrada é número e não passa da conferência");
  perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 200);
});
// Mudança de regra (FC-001.2, documentada em docs/FINANCIAL_CORE_001.md §"Mudanças de regra"):
// na FC-001.1 este caso esperava "aguardando" para a resposta "Não". Mas a pergunta só aparece
// quando EU confirmo que recebi; "Não" ali quer dizer "entrou DEPOIS do saldo que informei" — a
// entrada é recebida e soma uma vez. Quem ainda não recebeu não confirma (a entrada continua
// aguardando, caso F6). Para a dúvida existe "Não tenho certeza" (não soma até eu responder).
t("F3 · 'Não, entrou depois do saldo informado' → recebida e soma uma vez: 200 + 200 = 400", () => {
  const st = comEntradas();
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 200));
  comRelogio(H(DEZ11, 18), () => EN.confirmar(st, DEZ11, "ej", 200, { refletido: "nao" }));
  invalidate(st);
  const e = EN.entradasDaSemana({ fontes: [] }, st, DEZ11, H(DEZ11, 19)).find((x) => x.id === "ej");
  eq(e.situacao, "recebido");
  perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 400);
});
t("F3 · 'Não tenho certeza' → recebida, mas não soma no saldo até eu responder (fica para conferir)", () => {
  const st = comEntradas();
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 200));
  comRelogio(H(DEZ11, 18), () => EN.confirmar(st, DEZ11, "ej", 200, { refletido: "incerto" }));
  invalidate(st);
  const e = EN.entradasDaSemana({ fontes: [] }, st, DEZ11, H(DEZ11, 19)).find((x) => x.id === "ej");
  eq([e.situacao, e.conferir], ["recebido", true]);
  perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 200);
});
t("F3 · confirmação pela conciliação usa a data do depósito: depósito antes da conferência não soma de novo", () => {
  const st = comEntradas();
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 200));
  EN.confirmar(st, DEZ11, "ej", 200, Date.parse(`${DEZ11}T12:00:00Z`)); // ts do banco (como em core/conciliar.js)
  invalidate(st);
  perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 200);
});
t("F3 · entrada dividida entre bancos confirmada depois de conferir um deles: só a parte já refletida não soma", () => {
  const st = comEntradas(); setCiclo({ tipo: "semanal", diaSemana: 5 });
  // Correção do cenário (FC-001.2): antes a entrada virava "variável" para ser confirmada à mão, mas
  // variável não tem divisão entre contas, e o salário fixo do cenário caía sozinho no Banco C.
  // Com a regra nova (fc001), o fixo também é confirmado à mão e a divisão vale. Expectativa igual.
  st.fc001 = { desde: "2026-12-01" };
  comRelogio(H(DEZ11, 16), () => S.conferir(st, wj(st), 100));
  comRelogio(H(DEZ11, 18), () => EN.confirmar(st, DEZ11, "div", 400, { refletido: { wj: "sim", bc: "nao" } }));
  invalidate(st);
  perto(S.saldoAtual(st, wj(st), H(DEZ11, 19)), 100, "Wise J (já refletida)");
  perto(S.saldoAtual(st, bc(st), H(DEZ11, 19)), 300, "Banco C (300 ainda não estavam na conferência)");
});

// =====================================================================
// F6 — previsão não é dinheiro recebido
// =====================================================================
const dia = (st, agora) => EN.entradasDaSemana({ fontes: [] }, st, DEZ11, agora).find((x) => x.id === "ops");
t("F6 · salário fixo no dia, sem confirmação nem depósito → aguardando (não recebido) e fora do saldo", () => {
  const st = comEntradas(); st.fc001 = { desde: "2026-12-01" };
  const e = dia(st, H(DEZ11, 15));
  eq([e.confirmado, e.situacao], [false, "aguardando"]);
  invalidate(st); perto(S.saldoAtual(st, bc(st), H(DEZ11, 15)), 0);
});
t("F6 · recebido antes do dia (antecipado) e confirmado → recebido, entra no saldo", () => {
  const st = comEntradas(); st.fc001 = { desde: "2026-12-01" };
  EN.confirmar(st, DEZ11, "ops", 1100, H("2026-12-09", 15));
  const e = dia(st, H("2026-12-09", 16));
  eq([e.confirmado, e.situacao], [true, "recebido"]);
});
t("F6 · atrasado (dia passou, nada caiu) → continua aguardando", () => {
  const st = comEntradas(); st.fc001 = { desde: "2026-12-01" };
  eq(dia(st, H("2026-12-16", 15)).situacao, "aguardando");
});
t("F6 · parte recebida (700 de 1.100) → parcialmente recebido", () => {
  const st = comEntradas(); st.fc001 = { desde: "2026-12-01" };
  EN.confirmar(st, DEZ11, "ops", 700, H(DEZ11, 15));
  eq(dia(st, H(DEZ11, 16)).situacao, "parcial");
});
t("F6 · compatibilidade: ciclo ANTES da virada (fc001Desde) continua com a regra antiga (fixo cai às 6h)", () => {
  const st = comEntradas(); st.fc001 = { desde: "2027-01-01" };
  eq(dia(st, H(DEZ11, 15)).confirmado, true);
});

// =====================================================================
// F7 — Hoje, Contas, Planejar e Evoluir leem a mesma referência
// =====================================================================
t("F7 · com o banco conectado mais confiável, Contas mostra o mesmo saldo de referência que a Hoje", () => {
  const st = carteira(); processando(st);
  const e = ext(1200, T_REG + 86400e3, { dataDoBanco: true });
  const hoje = P.baseDaConta(st, bc(st), e, T_REG + 86500e3).valor;
  const contas = B.saldoBanco(st, bc(st), { ext: e, agora: T_REG + 86500e3 });
  eq(contas, hoje);
});

// =====================================================================
// F4 — falta num banco não é coberta pela sobra de outro
// =====================================================================
const tresBancos = () => {
  const st = carteira();
  st.bancos = [
    { id: "bc", banco: "Banco C", tipo: "checking", saldo: 100, saldoEm: H("2026-12-12", 12) },
    { id: "wr", banco: "Wise R", tipo: "checking", saldo: 500, saldoEm: H("2026-12-12", 12) },
    { id: "wj", banco: "Wise J", tipo: "checking", saldo: 300, saldoEm: H("2026-12-12", 12) },
  ];
  return st;
};
t("F4 · antes de registrar: a folha avisa que faltam 300 no Banco C", () => {
  const i = P.impactoDoPagamento(tresBancos(), "bc", 400, { agora: H("2026-12-12", 15) });
  eq([i.semSaldo, i.depois], [true, -300]);
});
t("F4 · depois de registrar: falta de 300 no Banco C aparece e o total não compensa com as Wise", () => {
  const st = tresBancos();
  st.pagos[DEZ11] = { cartao: EP.registroDePagamento({ modo: "agora", valor: 400, banco: "bc", data: "2026-12-14", nome: "Cartão X" }, H("2026-12-12", 15)) };
  invalidate(st);
  const d = P.disponivelParaUsar(st, { week: buildWeek(getSeed(st), st, fromISO(DEZ11)), agora: H("2026-12-12", 15) });
  eq((d.faltas || []).map((f) => [f.id, f.falta]), [["bc", 300]], "faltas por banco");
  perto(d.disponivel, 800, "disponível = só o que sobra onde sobra (500 + 300)");
});

// =====================================================================
// H1 — saldo da Plaid sem hora do banco não passa por cima de um manual mais confiável
// =====================================================================
t("H1 · conferido à mão às 15h; Plaid entrega às 16h um saldo SEM hora do banco e sem movimento novo → manual vale (ou pede conferir)", () => {
  const st = carteira();
  comRelogio(H("2026-12-12", 15), () => S.conferir(st, bc(st), 1500));
  const b = P.baseDaConta(st, bc(st), ext(1350, H("2026-12-12", 16)), H("2026-12-12", 16, 30));
  sim(b.fonte === "savia" || b.confirmar === true, `fonte ${b.fonte}, confirmar ${b.confirmar}`);
});
t("H1 · Plaid com a hora do próprio banco, mais nova que a conferência → banco vale", () => {
  const st = carteira();
  comRelogio(H("2026-12-12", 15), () => S.conferir(st, bc(st), 1500));
  const b = P.baseDaConta(st, bc(st), ext(1350, H("2026-12-12", 18), { dataDoBanco: true }), H("2026-12-12", 18, 30));
  eq([b.fonte, b.valor], ["banco", 1350]);
});
t("H1 · saldo do banco velho (mais de 24 h) não entra no disponível", () => {
  const st = carteira(); st.bancos[0].saldoEm = H("2026-12-01", 12);
  const b = P.baseDaConta(st, bc(st), ext(1350, H("2026-12-10", 12), { dataDoBanco: true }), H("2026-12-12", 18));
  eq(b.estado, "desatualizado");
});

// =====================================================================
// H2 — mesclagem entre aparelhos deixa estados válidos
// =====================================================================
const base2 = () => ({ updatedAt: 1, pagos: { [DEZ11]: {} }, bancos: [{ id: "bc", banco: "Banco C", tipo: "checking", saldo: 1000, saldoEm: 1 }] });
t("H2 · 'Já tinha pago' num aparelho × 'processando' no outro → um estado válido (nunca anterior + processando)", () => {
  const base = base2();
  const A = structuredClone(base); A.updatedAt = 2; A.pagos[DEZ11].x = EP.registroDePagamento({ modo: "anterior", valor: 100, banco: "bc", data: "2026-12-10", nome: "X" }, H("2026-12-12", 15));
  const Bx = structuredClone(base); Bx.updatedAt = 3; Bx.pagos[DEZ11].x = EP.registroDePagamento({ modo: "processando", valor: 100, banco: "bc", nome: "X" }, H("2026-12-12", 15, 5));
  const p = mesclar(base, A, Bx).dados.pagos[DEZ11].x;
  sim(!(p.anterior && p.agendado), `registro misturado: ${JSON.stringify(p)}`);
});
t("H2 · confirmação pela conciliação (data do banco) × toque 'Saiu da conta' no outro aparelho → vale a evidência do banco", () => {
  const base = base2(); base.pagos[DEZ11].x = EP.registroDePagamento({ modo: "processando", valor: 100, banco: "bc", nome: "X" }, H("2026-12-12", 15));
  const A = structuredClone(base); EP.confirmarSaida(A, DEZ11, "x", H("2026-12-13", 10));
  const Bx = structuredClone(base); EP.aplicarTransacao(Bx, { iso: DEZ11, id: "x", banco: "bc" }, { chave: "plaid:cx1:1", valor: -100, data: "2026-12-12", pendente: false });
  const p = mesclar(base, A, Bx).dados.pagos[DEZ11].x;
  eq(p.saiuEm, Date.parse("2026-12-12T12:00:00Z"), "saiuEm do banco");
});
t("H2 · um aparelho confirma a saída, o outro corrige o valor → estado do que confirmou + valor corrigido", () => {
  const base = base2(); base.pagos[DEZ11].x = EP.registroDePagamento({ modo: "processando", valor: 100, banco: "bc", nome: "X" }, H("2026-12-12", 15));
  const A = structuredClone(base); EP.confirmarSaida(A, DEZ11, "x", H("2026-12-13", 10));
  const Bx = structuredClone(base); Bx.pagos[DEZ11].x = { ...Bx.pagos[DEZ11].x, valor: 120 };
  const r = mesclar(base, A, Bx); const p = r.dados.pagos[DEZ11].x;
  eq([p.valor, p.agendado, p.saiuEm], [120, false, H("2026-12-13", 10)]); eq(r.conflitos, []);
});
t("H2 · os dois confirmam sem banco: vale o registro mais novo, inteiro (data e estado do mesmo lado)", () => {
  const base = base2();
  const A = structuredClone(base); A.pagos[DEZ11].x = EP.registroDePagamento({ modo: "agora", valor: 50, banco: "bc", nome: "X", data: "2026-12-12" }, H("2026-12-12", 15));
  const Bx = structuredClone(base); Bx.pagos[DEZ11].x = EP.registroDePagamento({ modo: "anterior", valor: 50, banco: "bc", nome: "X", data: "2026-12-08" }, H("2026-12-12", 16));
  const p = mesclar(base, A, Bx).dados.pagos[DEZ11].x;
  eq([p.anterior, p.data], [true, "2026-12-08"]);
});
t("H2 · dois aparelhos com pagamentos diferentes no mesmo ciclo: os dois ficam (mesclagem por id)", () => {
  const base = base2();
  const A = structuredClone(base); A.pagos[DEZ11].a = EP.registroDePagamento({ valor: 10, banco: "bc", nome: "A" }, H("2026-12-12", 15));
  const Bx = structuredClone(base); Bx.pagos[DEZ11].b = EP.registroDePagamento({ valor: 20, banco: "bc", nome: "B" }, H("2026-12-12", 15));
  eq(Object.keys(mesclar(base, A, Bx).dados.pagos[DEZ11]).sort(), ["a", "b"]);
});

// =====================================================================
// Semanas fechadas — os registros não mudam com conferências e confirmações
// =====================================================================
t("Fechadas · conferir o saldo e confirmar pagamentos do ciclo aberto não mexe nos registros de um ciclo fechado", () => {
  const st = carteira(); st.fechadas = { "2026-12-04": H("2026-12-10", 12) };
  st.pagos["2026-12-04"] = { velho: { valor: 50, juros: 0, data: "2026-12-05", quitado: true, banco: "bc", ts: H("2026-12-05", 12), nome: "Velho" } };
  const antes = JSON.stringify(st.pagos["2026-12-04"]);
  processando(st); comRelogio(T_REG + 86400e3, () => S.conferir(st, bc(st), 900));
  EP.aplicarTransacao(st, { iso: DEZ11, id: "cartao", banco: "bc" }, tx("c1", -600, "2026-12-13"));
  eq(JSON.stringify(st.pagos["2026-12-04"]), antes);
});

console.log(`\n${ok} ok, ${falhou} falharam, ${conhecidos} conhecidos (FC-001.2), ${destravados} destravados`);
if (falhou || destravados) process.exit(1);
