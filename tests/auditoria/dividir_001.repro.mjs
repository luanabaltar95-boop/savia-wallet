// DIVIDIR AUDIT 001 — reprodução dos cenários com dados fictícios (só leitura, nada é gravado).
// Uso: node tests/auditoria/dividir_001.repro.mjs [--fc <worktree do PR #34>]
// Imprime JSON com o resultado de cada cenário. Referência: docs/DIVIDIR_AUDIT_001.md.
globalThis.location = { hostname: "localhost", hash: "", search: "", pathname: "/" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const G = await import("../../js/core/grupos.js");
const D = await import("../../js/core/despesas.js");
const V = await import("../../js/core/divisao.js");
const S = await import("../../js/core/saldo.js");
const out = {};
const ctxDe = (state) => ({ state, userId: "u-eu", usuario: "eu", rede: { carregado: true, conexoes: [], itens: [] }, rerender() {}, persist() {} });
let n = 0; const id = () => `x${++n}`;
const H = (d) => Date.parse(`${d}T12:00:00Z`);

// ---- 6. Cenário obrigatório: A/B/C (A = eu, porque o grupo sempre me inclui) ----
{
  const st = { pessoas: [{ id: "b", nome: "B" }, { id: "c", nome: "C" }] };
  G.criarGrupo(st, { nome: "Teste", participantes: ["b", "c"] }, { id: "g", hoje: "2026-12-26" });
  const d = (o) => G.novaDespesaGrupo(st, { grupo: "g", data: "2026-12-26", entre: ["eu", "b", "c"], ...o }, { id: id() });
  d({ nome: "Hospedagem", total: 300, pagou: "eu" }); d({ nome: "Alimentação", total: 90, pagou: "b" }); d({ nome: "Transporte", total: 60, pagou: "c" });
  const r = G.resumoDoGrupo(st, "g");
  out.abc = { saldos: r.saldos, transferencias: r.transferencias, total: r.total, minhaParte: r.minha };
  // acerto parcial: B paga 30 para A
  st.acertosGrupo = [{ id: "ac1", grupo: "g", de: "b", para: "eu", valor: 30, data: "2026-12-27" }];
  out.abcParcial = G.resumoDoGrupo(st, "g").transferencias;
  // cancelamento: apaga a alimentação depois do acerto parcial
  const sem = { ...st, despesasGrupo: st.despesasGrupo.filter((x) => x.nome !== "Alimentação") };
  out.abcCancelada = { saldos: G.saldosDoGrupo(sem, "g"), transferencias: G.quemPagaQuem(G.saldosDoGrupo(sem, "g")) };
  // edição: não existe função; o único caminho é apagar e lançar de novo (id e data de criação mudam)
  out.edicao = { funcoesDeEdicao: Object.keys(G).filter((k) => /editar|atualizar|alterar/i.test(k)), despesas: Object.keys(D).filter((k) => /editar|atualizar/i.test(k)) };
  // quem pagou não participa (C paga 60 só para B)
  const st2 = JSON.parse(JSON.stringify(st)); st2.acertosGrupo = [];
  G.novaDespesaGrupo(st2, { grupo: "g", data: "2026-12-26", nome: "Só B", total: 60, pagou: "c", entre: ["b"] }, { id: id() });
  out.naoParticipa = G.saldosDoGrupo(st2, "g");
  // centavos: 100 entre 3
  out.centavos = { grupo100por3: G.partesDa({ total: 100, entre: ["eu", "b", "c"] }).partes, contato40_21: D.calcularDespesa({ total: 40.21 }) };
  // percentual, cotas e vários pagadores: não existem
  out.metodos = { grupo: ["igual", "valores", "não dividir (só quem pagou)"], contato: D.DIVISOES, variosPagadores: "pagou é um único id" };
}

// ---- 7. Grupo × acertos individuais ----
{
  const st = { pessoas: [{ id: "b", nome: "B" }], dividasP: [{ id: "d1", pessoa: "b", tipo: "me_deve", nome: "Direta", valor: 50, data: "2026-12-20" }] };
  G.criarGrupo(st, { nome: "Viagem", participantes: ["b"] }, { id: "g", hoje: "2026-12-26" });
  G.novaDespesaGrupo(st, { grupo: "g", data: "2026-12-26", nome: "Hotel", total: 200, pagou: "b", entre: ["eu", "b"] }, { id: id() });
  const ctx = ctxDe(st);
  const card = V.cartoes(ctx)[0];
  const individual = V.extrato(ctx, card).saldo; // só a dívida direta
  const grupo = G.saldosDoGrupo(st, "g").eu / 100;
  // um "Recebi" individual de 50 não mexe no grupo
  st.pagDivisao = [{ id: "p1", pessoa: "b", dir: "recebi", valor: 50, data: "2026-12-27" }];
  out.grupoVsIndividual = { saldoIndividual: individual, saldoNoGrupo: grupo, consolidadoReal: individual + grupo,
    resumoAcertos: individual, depoisDeRecebi50: { individual: V.extrato(ctx, card).saldo, grupo: G.saldosDoGrupo(st, "g").eu / 100 } };
}

// ---- 8. Financial Core (versão publicada): eu pago $200 dividido meio a meio ----
{
  const banco = { id: "bc", banco: "Banco Teste", tipo: "checking", saldo: 1000, saldoEm: H("2026-12-20") };
  const base = () => ({ bancos: [banco], config: { contaPrincipal: "bc" }, pessoas: [{ id: "b", nome: "B" }] });
  const agora = H("2026-12-27");
  // (a) só a dívida no Dividir
  const a = base(); const dv = D.calcularDespesa({ total: 200, pagou: "eu", divisao: "meio" });
  a.dividasP = [{ id: "d", pessoa: "b", tipo: dv.tipo, nome: "Jantar", valor: dv.valor, data: "2026-12-21", total: 200, pagou: "eu", divisao: "meio", minha: dv.minha }];
  // (b) dívida + gasto de 200 no débito (o que o usuário teria de lançar à mão)
  const b = { ...base(), dividasP: a.dividasP, gastos: [{ id: "g1", data: "2026-12-21", valor: 200, desc: "Jantar", conta: "bc", ts: H("2026-12-21") }] };
  // (c) + reembolso pelo Dividir ("Recebi" 100)
  const c = { ...b, pagDivisao: [{ id: "p", pessoa: "b", dir: "recebi", valor: 100, data: "2026-12-23" }] };
  // (d) + reembolso por A receber (recebimentos)
  const d = { ...b, recebimentos: [{ id: "r", receberId: "x", valor: 100, data: "2026-12-23", ts: H("2026-12-23") }] };
  const sb = (st) => S.saldoAtual(st, banco, agora);
  out.fcPublicado = { saldoBanco: { soDivida: sb(a), comGasto: sb(b), comRecebiDividir: sb(c), comRecebimentoAReceber: sb(d) },
    saldoComB: { soDivida: V.extrato(ctxDe(a), V.cartoes(ctxDe(a))[0]).saldo, depoisRecebi: V.extrato(ctxDe(c), V.cartoes(ctxDe(c))[0]).saldo } };
  // inverso: B paga 100 só meu
  const inv = base(); const di = D.calcularDespesa({ total: 100, pagou: "outra", divisao: "tudo" });
  inv.dividasP = [{ id: "d", pessoa: "b", tipo: di.tipo, nome: "Ingresso", valor: di.valor, data: "2026-12-21" }];
  out.fcInverso = { saldoBanco: sb(inv), saldoComB: V.extrato(ctxDe(inv), V.cartoes(ctxDe(inv))[0]).saldo, gastoRegistrado: (inv.gastos || []).length };
}

// ---- Conta dividida recorrente: acumula sozinha até hoje ----
{
  const hoje = new Date(); const ini = new Date(hoje); ini.setDate(ini.getDate() - 56);
  const iso = ini.toISOString().slice(0, 10);
  const st = { pessoas: [{ id: "b", nome: "B", inicio: iso }], config: { semanais: [], compartilhadas: [{ id: "cd", nome: "Streaming", valor: 20, freq: "semanal", pessoa: "b", desde: iso }] } };
  const ctx = ctxDe(st);
  const oc = V.ocorrencias(st, V.contasDivididas(ctx)[0]);
  out.recorrente = { semanas: oc.length, saldoComB: V.extrato(ctx, V.cartoes(ctx)[0]).saldo, observacao: "cada semana desde 'desde' vira meia conta a receber, paga ou não" };
}

// ---- Remover contato: o que fica para trás ----
{
  const st = { pessoas: [{ id: "b", nome: "B" }], dividasP: [{ id: "d", pessoa: "b", tipo: "me_deve", nome: "X", valor: 10, data: "2026-12-20" }], pagDivisao: [{ id: "p", pessoa: "b", dir: "recebi", valor: 5, data: "2026-12-21" }] };
  G.criarGrupo(st, { nome: "Casa", participantes: ["b"] }, { id: "g", hoje: "2026-12-26" });
  G.novaDespesaGrupo(st, { grupo: "g", data: "2026-12-26", nome: "Luz", total: 100, pagou: "eu", entre: ["eu", "b"] }, { id: id() });
  st.pessoas = []; // o que o botão "Remover" faz hoje
  out.removerContato = { dividasOrfas: st.dividasP.length, pagamentosOrfaos: st.pagDivisao.length, cartoesVisiveis: V.cartoes(ctxDe(st)).length,
    grupoAindaConta: G.saldosDoGrupo(st, "g"), participanteNoGrupo: G.grupoPorId(st, "g").participantes };
}

// ---- PR #34 (opcional): gasto com minhaParte ----
const i = process.argv.indexOf("--fc");
if (i > 0) {
  const raiz = process.argv[i + 1];
  try {
    const O = await import(`${raiz}/js/financeiro/orcamento.js`);
    out.pr34 = { exports: Object.keys(O) };
  } catch (e) { out.pr34 = { erro: String(e.message).slice(0, 160) }; }
}

console.log(JSON.stringify(out, null, 1));
