// FC-001 — comparativo ANTES × DEPOIS (dados fictícios). Cada cenário roda duas vezes:
//   antes   o caminho que o app usava (hora do toque como data, sem evidência do banco, sem fc001)
//   depois  o caminho que as telas usam agora (pergunta/resposta, evidência do banco, fc001)
// Não é suíte de teste: imprime a tabela usada em docs/FINANCIAL_CORE_001.md. Uso: node tests/auditoria/fc001_antes_depois.mjs
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../../js/core/config.js");
const { setCiclo } = await import("../../js/core/calendar.js");
const { invalidate, rendaEfetiva } = await import("../../js/core/plan.js");
const S = await import("../../js/core/saldo.js");
const EP = await import("../../js/core/estadoPagamento.js");
const EN = await import("../../js/core/entradas.js");
const P = await import("../../js/core/protecao.js");
const { dinheiroDaSemana } = await import("../../js/core/caixa.js");
const { numerosDoCiclo } = await import("../../js/pages/hojeResumo.js");
setCiclo({ tipo: "semanal", diaSemana: 5 });
const H = (d, h) => Date.parse(`${d}T${String(h).padStart(2, "0")}:00:00Z`);
const comRelogio = (ts, fn) => { const r = Date.now; Date.now = () => ts; try { return fn(); } finally { Date.now = r; } };
const ISO = "2026-12-11", T = H("2026-12-12", 14);
const linhas = [];
const linha = (id, cenario, antes, depois, certo) => linhas.push({ id, cenario, antes, depois, certo });
const carteira = (saldo = 1500) => ({ renda: { [ISO]: {} }, pagos: {}, gastos: [], conferencias: [], conciliacoes: [], bancos: [{ id: "bc", banco: "Banco C", tipo: "checking", saldo, saldoEm: H("2026-12-12", 12) }], config: { inicio: "2026-12-04", moeda: "USD", pedidos: [] } });
const proc = (st) => { st.pagos[ISO] = { c: EP.registroDePagamento({ modo: "processando", valor: 600, banco: "bc", nome: "Cartão" }, T) }; invalidate(st); };
const livre = (st, opts) => P.protecaoDaConta(st, st.bancos[0], opts).livre;
const tx = { chave: "plaid:cx:1", conta: "acc", valor: -600, data: "2026-12-13", pendente: false, removidaEm: null };

// F1 — banco debitou, Savia ainda processando
{ const st = carteira(); proc(st);
  const extSem = { disponivel: 900, atual: 900, em: T + 86400e3, dataDoBanco: false };
  const antes = livre(st, { ext: extSem, agora: T + 86500e3, transacoes: [] });
  const depois = livre(st, { ext: { ...extSem, transacoes: [tx] }, agora: T + 86500e3 });
  // "antes" vem da auditoria (R5-4a): o motor antigo descontava de novo com ou sem transação
  linha("F1", "1.500 − 600 processando; o banco já debitou e a transação chegou (Plaid 900)", "300 (auditoria R5-4a)", depois, 900);
  const inc = P.protecaoDaConta(st, st.bancos[0], { ext: extSem, agora: T + 86500e3, transacoes: [] });
  linha("F1", "Mesmo saldo 900, mas SEM transação que prove o débito", "300, sem aviso", `${antes} protegido · incerto: "${inc.incertos[0] && inc.incertos[0].pergunta}"`, "proteger e perguntar"); }
// F1 — "Atualizar saldo" 900 com processando
{ const a = carteira(); proc(a); comRelogio(T + 86400e3, () => S.conferir(a, a.bancos[0], 900)); invalidate(a);
  const d = carteira(); proc(d); comRelogio(T + 86400e3, () => S.conferir(d, d.bancos[0], 900, { refletidos: [{ iso: ISO, id: "c" }] })); invalidate(d);
  linha("F1", "'Atualizar saldo' = 900 com o pagamento processando", livre(a, { agora: T + 86500e3 }), `${livre(d, { agora: T + 86500e3 })} ("Já aparece")`, 900); }
// F2 — "Saiu da conta" depois de conferir
{ const a = carteira(); proc(a); comRelogio(T + 86400e3, () => S.conferir(a, a.bancos[0], 900)); EP.confirmarSaida(a, ISO, "c", T + 90000e3); invalidate(a);
  const d = carteira(); proc(d); comRelogio(T + 86400e3, () => S.conferir(d, d.bancos[0], 900));
  const r = comRelogio(T + 90000e3, () => EP.confirmarSaida(d, ISO, "c")); comRelogio(T + 90000e3, () => EP.confirmarSaida(d, ISO, "c", { refletido: "sim" })); invalidate(d);
  linha("F2", "Conferi 900 e depois toquei 'Saiu da conta'", S.saldoAtual(a, a.bancos[0], T + 90100e3), `${S.saldoAtual(d, d.bancos[0], T + 90100e3)} (perguntou: ${!!(r && r.perguntar)}; "Sim")`, 900); }
// F3 — entrada confirmada depois de conferir
{ const mk = () => { const st = carteira(0); st.config.entradas = [{ id: "ej", nome: "Extra J", tipo: "variavel", valor: 200, conta: "bc" }]; st.bancos[0].saldoEm = H("2026-12-10", 12); return st; };
  const a = mk(); comRelogio(H(ISO, 16), () => S.conferir(a, a.bancos[0], 200)); EN.confirmar(a, ISO, "ej", 200, H(ISO, 18)); invalidate(a);
  const d = mk(); comRelogio(H(ISO, 16), () => S.conferir(d, d.bancos[0], 200)); comRelogio(H(ISO, 18), () => EN.confirmar(d, ISO, "ej", 200, { refletido: "sim" })); invalidate(d);
  linha("F3", "Saldo 0 → caiu 200 → atualizei 200 → confirmei a entrada", S.saldoAtual(a, a.bancos[0], H(ISO, 19)), `${S.saldoAtual(d, d.bancos[0], H(ISO, 19))} ("Sim, já aparece")`, 200); }
// F6 — fixo no dia sem depósito
{ const mk = (nova) => { const st = carteira(0); st.config.entradas = [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "bc" }]; st.bancos[0].saldoEm = H("2026-12-10", 12); if (nova) st.fc001 = { desde: "2026-12-04" }; return st; };
  const a = mk(false), d = mk(true);
  linha("F6", "Salário fixo no dia, sem confirmação nem depósito (saldo)", S.saldoAtual(a, a.bancos[0], H(ISO, 15)), `${S.saldoAtual(d, d.bancos[0], H(ISO, 15))} (aguardando)`, 0); }
// F7 — Contas × Hoje com banco conectado confiável
{ const st = carteira(); const e = { disponivel: 1200, atual: 1200, em: T + 86400e3, dataDoBanco: true };
  linha("F7", "Banco conectado (1.200, com hora do banco): Contas × Hoje", `Contas ${S.saldoAtual(st, st.bancos[0])} · Hoje ${P.baseDaConta(st, st.bancos[0], e, T + 86500e3).valor}`, `Contas ${(await import("../../js/core/bancos.js")).saldoBanco(st, st.bancos[0], { ext: e, agora: T + 86500e3 })} · Hoje ${P.baseDaConta(st, st.bancos[0], e, T + 86500e3).valor}`, "iguais"); }
// F4 — falta num banco
{ const st = carteira(100); st.bancos.push({ id: "wr", banco: "Wise R", tipo: "checking", saldo: 500, saldoEm: H("2026-12-12", 12) }, { id: "wj", banco: "Wise J", tipo: "checking", saldo: 300, saldoEm: H("2026-12-12", 12) });
  st.pagos[ISO] = { c: EP.registroDePagamento({ modo: "agora", valor: 400, banco: "bc", data: "2026-12-14", nome: "Cartão" }, H("2026-12-12", 15)) }; invalidate(st);
  const d = P.disponivelParaUsar(st, { agora: H("2026-12-12", 15) });
  linha("F4", "100 + 500 + 300, pagamento de 400 pelo Banco C", "500 (falta escondida)", `${d.disponivel} · ${d.faltas.map((f) => `falta ${f.falta} no ${f.nome}`).join(", ")}`, "falta 300 visível"); }
// H1 — saldo sem hora do banco 1 h depois da conferência
{ const st = carteira(); comRelogio(H("2026-12-12", 15), () => S.conferir(st, st.bancos[0], 1500));
  const b = P.baseDaConta(st, st.bancos[0], { disponivel: 1350, em: H("2026-12-12", 16), dataDoBanco: false }, H("2026-12-12", 16));
  linha("H1", "Conferi 1.500 às 15h; Plaid sem hora às 16h mostra 1.350", "1350 (banco vencia)", `${b.valor} (${b.fonte}, confira: ${b.confirmar})`, "conferência"); }
// F5 — gasto no débito
{ const mk = (nova) => { const st = carteira(0); st.config.entradas = [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "bc" }]; if (nova) { st.fc001 = { desde: "2026-12-04" }; EN.confirmar(st, ISO, "sal", 1100, H(ISO, 13)); } st.gastos.push({ id: "z", data: "2026-12-12", valor: 45, desc: "Zelle", cat: "pessoas", conta: "bc", ts: H("2026-12-12", 14) }); invalidate(st); const sd = getSeed(st); return numerosDoCiclo(dinheiroDaSemana(sd, st, ISO, rendaEfetiva(sd, st, ISO).valor, 0, H("2026-12-12", 15))).resta; };
  linha("F5", "Recebi 1.100 e gastei 45 no débito (fora do plano): restante do recebimento", mk(false), mk(true), 1055); }

console.log("| # | Cenário | Antes | Depois | Esperado |\n|---|---|---|---|---|");
linhas.forEach((l) => console.log(`| ${l.id} | ${l.cenario} | ${l.antes} | ${l.depois} | ${l.certo} |`));
