// FC-001 — camada financeira central: vários bancos, saldo desatualizado, entradas divididas,
// consistência entre páginas e uma carteira fictícia de 6 meses. Relógio controlado em cada passo.
// Uso: node tests/financeiro.test.mjs
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO, toISO, addDays } = await import("../js/core/calendar.js");
const { buildWeek, invalidate, rendaEfetiva } = await import("../js/core/plan.js");
const S = await import("../js/core/saldo.js");
const B = await import("../js/core/bancos.js");
const EP = await import("../js/core/estadoPagamento.js");
const EN = await import("../js/core/entradas.js");
const F = await import("../js/financeiro/index.js");
const { dinheiroDaSemana } = await import("../js/core/caixa.js");
const { recursos } = await import("../js/goals/recursos.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const perto = (a, b, m = "") => { if (!(a != null && Math.abs(a - b) < 0.005)) throw new Error(`${m} esperado ${b}, veio ${a}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
const comRelogio = (ts, fn) => { const real = Date.now; Date.now = () => ts; try { return fn(); } finally { Date.now = real; } };
setCiclo({ tipo: "semanal", diaSemana: 5 });
const H = (dia, h, m = 0) => Date.parse(`${dia}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
const DEZ11 = "2026-12-11";
const banco = (id, saldo, em) => ({ id, banco: id.toUpperCase(), tipo: "checking", saldo, saldoEm: em });
const base = (bancos) => ({ renda: { [DEZ11]: {} }, pagos: {}, gastos: [], transferencias: [], conferencias: [], conciliacoes: [], bancos, config: { inicio: "2026-12-04", moeda: "USD", pedidos: [] } });
const tx = (id, conta, valor, data, extra = {}) => Object.freeze({ chave: `plaid:cx:${id}`, conexao: "cx", conta, valor, data, moeda: "USD", pendente: false, removidaEm: null, ...extra });

// ---------------------------------------------------------------- vários bancos ao mesmo tempo
t("pagamentos processando em bancos diferentes: cada banco protege o seu, a evidência de um não serve para o outro", () => {
  const st = base([banco("a", 1000, H("2026-12-12", 12)), banco("b", 800, H("2026-12-12", 12))]);
  st.pagos[DEZ11] = {
    pa: EP.registroDePagamento({ modo: "processando", valor: 300, banco: "a", nome: "Conta A" }, H("2026-12-12", 14)),
    pb: EP.registroDePagamento({ modo: "processando", valor: 300, banco: "b", nome: "Conta B" }, H("2026-12-12", 14)),
  };
  // Só o banco A está conectado e já mostra o débito de 300
  const extA = { disponivel: 700, atual: 700, em: H("2026-12-13", 16), dataDoBanco: true, transacoes: [tx("d1", "acc-a", -300, "2026-12-13")] };
  const d = F.disponivelParaUsar(st, { extDe: (id) => (id === "a" ? extA : null), agora: H("2026-12-13", 17) });
  const c = (id) => d.contas.find((x) => x.id === id);
  eq([c("a").base.valor, c("a").vaiSair, c("a").livre], [700, 0, 700], "banco A");
  eq([c("b").base.valor, c("b").vaiSair, c("b").livre], [800, 300, 500], "banco B");
  perto(d.disponivel, 1200);
});
t("falta em dois bancos ao mesmo tempo: as duas aparecem, nenhuma compensada", () => {
  const st = base([banco("a", 100, H("2026-12-12", 12)), banco("b", 50, H("2026-12-12", 12)), banco("c", 900, H("2026-12-12", 12))]);
  st.pagos[DEZ11] = {
    x: EP.registroDePagamento({ modo: "processando", valor: 400, banco: "a", nome: "X" }, H("2026-12-12", 14)),
    y: EP.registroDePagamento({ modo: "processando", valor: 80, banco: "b", nome: "Y" }, H("2026-12-12", 14)),
  };
  const d = F.disponivelParaUsar(st, { agora: H("2026-12-12", 15) });
  eq(d.faltas.map((f) => [f.id, f.falta]), [["a", 300], ["b", 30]]);
  perto(d.disponivel, 900); perto(d.totalFaltas, 330);
});

// ---------------------------------------------------------------- saldo desatualizado
t("saldo do banco que chega DEPOIS, mas com hora do banco ANTERIOR à conferência: vale a conferência", () => {
  const st = base([banco("a", 1000, H("2026-12-12", 15))]);
  const ext = { disponivel: 1300, atual: 1300, em: H("2026-12-12", 9), recebidoEm: H("2026-12-12", 16), dataDoBanco: true };
  const r = F.referenciaDaConta(st, st.bancos[0], ext, H("2026-12-12", 17));
  eq([r.fonte, r.valor], ["savia", 1000]);
});
t("saldo do banco sem hora, recebido 30 h depois da conferência: vale o banco, com confiança média", () => {
  const st = base([banco("a", 1000, H("2026-12-11", 10))]);
  const r = F.referenciaDaConta(st, st.bancos[0], { disponivel: 950, em: H("2026-12-12", 16), dataDoBanco: false }, H("2026-12-12", 17));
  eq([r.fonte, r.valor, r.confianca], ["banco", 950, "media"]);
});
t("saldo do banco velho (mais de 24 h) não entra no disponível e aparece em 'fora'", () => {
  const st = base([banco("a", null, null)]); delete st.bancos[0].saldo;
  const d = F.disponivelParaUsar(st, { extDe: () => ({ disponivel: 500, em: H("2026-12-09", 12), dataDoBanco: true }), agora: H("2026-12-12", 17) });
  eq([d.disponivel, d.fora.map((c) => c.id)], [null, ["a"]]);
});

// ---------------------------------------------------------------- entradas divididas e fora de hora
const comEntrada = () => {
  const st = base([banco("a", 0, H("2026-12-10", 12)), banco("b", 0, H("2026-12-10", 12))]);
  st.fc001 = { desde: "2026-12-04" };
  st.config.entradas = [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 1000, conta: "a", divisao: [{ conta: "b", valor: 300 }] }];
  return st;
};
t("entrada dividida entre bancos confirmada pela conciliação: cada parte cai no seu banco, uma vez", () => {
  const st = comEntrada();
  EN.confirmar(st, DEZ11, "sal", 1000, H(DEZ11, 13));
  EN.confirmar(st, DEZ11, "sal", 1000, H(DEZ11, 13)); // repetida: mesma confirmação
  invalidate(st);
  eq([S.saldoAtual(st, st.bancos[0], H(DEZ11, 20)), S.saldoAtual(st, st.bancos[1], H(DEZ11, 20))], [700, 300]);
});
t("recebimento ATRASADO (dia passou sem cair) não vira saldo; quando confirmo, cai com a data do depósito", () => {
  const st = comEntrada();
  perto(S.saldoAtual(st, st.bancos[0], H("2026-12-14", 12)), 0, "antes de confirmar");
  EN.confirmar(st, DEZ11, "sal", 1000, H("2026-12-14", 10)); invalidate(st);
  perto(S.saldoAtual(st, st.bancos[0], H("2026-12-14", 12)), 700);
  eq(EN.entradasDaSemana({ fontes: [] }, st, DEZ11, H("2026-12-14", 12))[0].situacao, "recebido");
});
t("aguardando entra em 'a receber' do ciclo (previsto não é recebido)", () => {
  const st = comEntrada(); invalidate(st);
  const seed = getSeed(st);
  const din = dinheiroDaSemana(seed, st, DEZ11, rendaEfetiva(seed, st, DEZ11).valor, 0, H(DEZ11, 15));
  eq([din.previsto, din.aReceber, din.recebido], [1000, 1000, 0]);
});

// ---------------------------------------------------------------- consistência entre páginas
t("Hoje, Contas, Planejar e Evoluir leem o mesmo saldo de referência (banco conectado vinculado ao estado)", () => {
  const st = base([banco("a", 1000, H("2026-12-11", 10)), banco("b", 200, H("2026-12-11", 10))]);
  const dados = { contas: [{ id: "acc-a", conexao: "cx", tipo: "corrente", vinculo: { tipo: "banco", id: "a" }, saldoDisponivel: 1234, saldoAtual: 1250, saldoEm: "2026-12-12T15:00:00Z", encerrada: false }],
    conexoes: [{ id: "cx", status: "ativa", ultimaSync: "2026-12-12T15:05:00Z" }], linhasTx: [] };
  F.vincularBanco(st, dados);
  const ag = H("2026-12-12", 16);
  const real = Date.now; Date.now = () => ag;
  try {
    const hoje = F.disponivelParaUsar(st, { agora: ag }).contas.map((c) => c.base.valor);
    const contas = st.bancos.map((b) => B.saldoBanco(st, b));
    const evoluir = recursos(getSeed(st), st, fromISO(DEZ11)).saldo;
    const planejar = F.disponivelParaUsar(st, { week: buildWeek(getSeed(st), st, fromISO(DEZ11)), agora: ag }).contas.map((c) => c.base.valor);
    eq(hoje, [1234, 200], "Hoje"); eq(contas, hoje, "Contas"); eq(planejar, hoje, "Planejar"); perto(evoluir, 1434, "Evoluir");
    eq(B.saldoCalculado(st, st.bancos[0]), 1000, "o calculado pela Savia continua separado (comparação em Bancos)");
  } finally { Date.now = real; F.vincularBanco(st, null); }
});
t("sem banco vinculado, todas as páginas usam o calculado (nada inventado)", () => {
  const st = base([banco("a", 640, H("2026-12-11", 10))]);
  eq([B.saldoBanco(st, st.bancos[0]), F.disponivelParaUsar(st, { agora: H("2026-12-12", 10) }).contas[0].base.valor], [640, 640]);
});

// ---------------------------------------------------------------- carteira de 6 meses
t("carteira fictícia de 6 meses: o saldo calculado bate com um livro-caixa independente, sem duplicar nada", () => {
  const st = base([banco("bc", 0, H("2026-06-25", 12)), banco("wr", 0, H("2026-06-25", 12))]);
  st.config.inicio = "2026-06-26";
  st.config.entradas = [
    { id: "sal", nome: "Salário", tipo: "fixo", valor: 1100, conta: "bc" },
    { id: "ext", nome: "Extra R", tipo: "variavel", valor: 300, conta: "wr" },
  ];
  st.fc001 = { desde: "2026-12-04" }; // os ciclos antes disso seguem a regra antiga
  const livro = { bc: 0, wr: 0 };
  const fechadas = {};
  let semana = fromISO("2026-06-26"), k = 0;
  const ultima = fromISO("2026-12-18");
  while (semana <= ultima) {
    const iso = toISO(semana);
    st.renda[iso] = st.renda[iso] || {};
    const dia1 = toISO(addDays(semana, 1)), dia2 = toISO(addDays(semana, 2));
    // salário: regra antiga cai sozinho às 6h; regra nova precisa de confirmação (conciliação com a data do depósito)
    if (iso >= st.fc001.desde) EN.confirmar(st, iso, "sal", 1100, H(iso, 13));
    livro.bc += 1100;
    // extra variável confirmado com a data do depósito
    const extra = 250 + (k % 3) * 25; EN.confirmar(st, iso, "ext", extra, H(iso, 14)); livro.wr += extra;
    // pagamento de conta (agora) e um processando confirmado pelo banco no dia seguinte
    st.pagos[iso] = {
      aluguel: EP.registroDePagamento({ modo: "agora", valor: 400, banco: "bc", nome: "Aluguel", data: dia1 }, H(dia1, 12)),
      cartao: EP.registroDePagamento({ modo: "processando", valor: 150, banco: "bc", nome: "Cartão" }, H(dia1, 12, 30)),
    };
    livro.bc -= 400;
    EP.aplicarTransacao(st, { iso, id: "cartao", banco: "bc" }, { chave: `plaid:cx:c${k}`, valor: -150, data: dia2, pendente: false });
    EP.aplicarTransacao(st, { iso, id: "cartao", banco: "bc" }, { chave: `plaid:cx:c${k}`, valor: -150, data: dia2, pendente: false }); // repetida
    livro.bc -= 150;
    // gasto no débito
    st.gastos.push({ id: `g${k}`, data: dia1, valor: 60, desc: "Mercado", cat: "alimentacao", conta: "bc", ts: H(dia1, 18) }); livro.bc -= 60;
    // a cada 4 semanas: transferência Wise → banco, com taxa
    if (k % 4 === 3) { comRelogio(H(dia2, 9), () => S.transferir(st, { de: "wr", para: "bc", saiu: 500, chegou: 495, data: dia2 })); livro.wr -= 500; livro.bc += 495; }
    // a cada 2 semanas: "Atualizar saldo" do banco com o valor do livro (o que o banco mostraria)
    if (k % 2 === 1) comRelogio(H(dia2, 20), () => S.conferir(st, st.bancos[0], Math.round(livro.bc * 100) / 100));
    if (semana < fromISO("2026-12-11")) fechadas[iso] = H(dia2, 22);
    semana = addDays(semana, 7); k++;
  }
  st.fechadas = fechadas;
  invalidate(st);
  const fim = H("2026-12-24", 12);
  perto(S.saldoAtual(st, st.bancos[0], fim), Math.round(livro.bc * 100) / 100, "banco");
  perto(S.saldoAtual(st, st.bancos[1], fim), Math.round(livro.wr * 100) / 100, "wise");
  sim(k === 26, `26 ciclos (veio ${k})`);
  // nenhum pagamento ficou processando e nada é descontado como 'vai sair'
  const d = F.disponivelParaUsar(st, { agora: fim });
  eq(d.contas.map((c) => c.vaiSair), [0, 0]);
  // Ciclo antigo (antes de fc001.desde) é o mesmo com ou sem a regra nova
  const seed = getSeed(st);
  const velho = "2026-09-04";
  const comRegra = dinheiroDaSemana(seed, st, velho, rendaEfetiva(seed, st, velho).valor, 0, fim);
  const semRegra = (() => { const s2 = { ...st, fc001: undefined }; invalidate(s2); const sd = getSeed(s2); return dinheiroDaSemana(sd, s2, velho, rendaEfetiva(sd, s2, velho).valor, 0, fim); })();
  eq(comRegra, semRegra, "ciclo antigo intacto");
  // Tempo: a foto da carteira inteira é rápida
  const t0 = performance.now(); for (let i = 0; i < 20; i++) F.disponivelParaUsar(st, { agora: fim }); const ms = (performance.now() - t0) / 20;
  sim(ms < 50, `foto em ${ms.toFixed(1)} ms`);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
if (falhou) process.exit(1);
