// =========================================================
// SALDO DAS CONTAS — calculado sozinho a partir do último saldo conferido.
//   saldo = conferido + entradas que caíram − pagamentos − gastos no débito
//           − pagamento a mais na dívida ± transferências + recebimentos
// Tudo conta só o que aconteceu DEPOIS da última conferência.
//   state.transferencias: [{ id, de, para, saiu, chegou, data, ts }]
//   state.conferencias:   [{ id, banco, calculado, real, diferenca, ts, data }]  histórico das
//                         atualizações de saldo (só registro: não é despesa nem entra no orçamento)
//   state.ajustesSaldo:   registros antigos (até dez/2026), guardados e ignorados no orçamento
// =========================================================
import { CONTA } from "./gastos.js";
import { parte } from "./config.js";
import { contaPrincipal } from "./contasCorrentes.js";
import { usaEntradas, entradasDaSemana } from "./entradas.js";
import { toISO, fromISO, proximoPagamento, pagamentoSeguinte, pagamentoAte, semanaAberta } from "./calendar.js";
import { movimentosDevolucao, devolvidoDe } from "./devolucoes.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
const tsData = (iso) => (iso ? fromISO(iso).getTime() + 12 * 3600 * 1000 : 0);

// Último saldo conferido de uma conta
export function base(state, b) {
  if (b.id === CONTA && state.saldoConta) return { valor: state.saldoConta.valor, em: state.saldoConta.em || 0 };
  if (b.saldo == null || b.saldo === "") return null;
  return { valor: n(b.saldo), em: b.saldoEm || 0 };
}

// Tudo que mexeu na conta depois da conferência (mais recente primeiro)
export function movimentos(state, contaId, desde = 0, agora = Date.now()) {
  const pri = contaPrincipal(state);
  const daConta = (id) => (id || pri) === contaId;
  const out = [];
  const add = (ts, valor, desc, tipo, extra = {}) => { if (ts > desde && ts <= agora && Math.abs(valor) > 0.004) out.push({ ts, valor: r2(valor), desc, tipo, ...extra }); };

  // Entradas cadastradas que já caíram
  const seed = { fontes: parte(state, "fontes") };
  let p = pagamentoAte(new Date(Math.max(desde, 1)));
  const fim = proximoPagamento(new Date(agora));
  for (let k = 0; p <= fim && k < 120; k++, p = pagamentoSeguinte(p)) {
    const iso = toISO(p);
    if (!usaEntradas(state, iso)) continue;
    // Cada parte conta na hora em que caiu naquela conta (FC-001, F3); parte incerta não soma até eu responder
    entradasDaSemana(seed, state, iso, agora).filter((e) => e.confirmado).forEach((e) =>
      e.partes.filter((x) => daConta(x.conta) && !x.incerto).forEach((x) => add(x.ts ?? e.ts, x.valor, e.nome, "entrada", { iso, entrada: e.id })));
  }
  // Entradas avulsas lançadas na Hoje
  Object.entries(state.renda || {}).forEach(([iso, r]) => ((r && r.avulsas) || []).forEach((a) => {
    if (daConta(a.conta)) add(a.ts || tsData(a.data), n(a.valor), a.nome || "Outra entrada", "entrada", { iso, avulsa: a.id });
  }));
  // Pagamentos marcados na Hoje
  Object.entries(state.pagos || {}).forEach(([iso, semana]) => Object.entries(semana || {}).forEach(([id, pg]) => {
    if (!pg || typeof pg !== "object") return;
    if (pg.para && pg.para === contaId && pg.para !== (pg.banco || pri)) add((pg.ts || tsData(pg.data)) + 1, n(pg.valor), pg.nome || "Guardei", "guardar", { iso, item: id });
    if (!daConta(pg.banco)) return;
    // Processando (ou agendado): ainda não saiu do banco. Entra no saldo quando confirmo que saiu (saiuEm);
    // até lá fica em "saindo" (saindoDaConta), fora do dinheiro livre, sem descontar duas vezes.
    if (pg.agendado === true || pg.reserva) return;
    // "Já tinha pago": saiu na data do pagamento (não na do registro). Se o saldo foi conferido
    // depois disso, o banco já mostrava a saída e ela não é descontada de novo.
    const quando = pg.anterior ? Math.min(tsData(pg.data), pg.registradoEm || pg.ts || Infinity) : pg.saiuEm || pg.ts || tsData(pg.data);
    add(quando, -(n(pg.valor) + n(pg.juros)), pg.nome || id, "pagamento", { iso, item: id });
  }));
  // Pagamento devolvido: só o que tem evidência (dinheiro que voltou, taxa informada)
  movimentosDevolucao(state).forEach((m) => { if (daConta(m.banco)) add(m.ts, m.valor, m.desc, m.tipo, { devolucao: m.devolucao }); });
  // Gastos no débito
  (state.gastos || []).filter((g) => (g.conta || CONTA) === contaId).forEach((g) => add(g.ts || tsData(g.data), -n(g.valor), g.desc || "Gasto", "gasto"));
  // Pagamento a mais na dívida sai da conta principal
  if (contaId === pri) (state.movs || []).filter((m) => m.extra).forEach((m) => add(m.ts || tsData(m.data), -n(m.valor), "A mais na dívida", "divida"));
  // Recebimentos (A receber / Dividir) caem na principal
  if (contaId === pri) (state.recebimentos || []).forEach((r) => add(r.ts || tsData(r.data), n(r.valor), "Recebi", "recebi"));
  // Transferências
  (state.transferencias || []).forEach((t) => {
    if (t.de === contaId) add(t.ts || tsData(t.data), -n(t.saiu), `Transferi para ${t.paraNome || "outra conta"}`, "transf", { transf: t.id });
    if (t.para === contaId) add((t.ts || tsData(t.data)) + 1, n(t.chegou), `Veio de ${t.deNome || "outra conta"}`, "transf", { transf: t.id });
  });
  return out.sort((a, b) => b.ts - a.ts);
}

// Saldo agora (null se a conta nunca foi conferida)
export function saldoAtual(state, b, agora = Date.now()) {
  const bs = base(state, b);
  if (!bs) return null;
  return r2(bs.valor + movimentos(state, b.id, bs.em, agora).reduce((a, m) => a + m.valor, 0));
}

// Pagamentos informados que ainda não saíram da conta (processando ou agendados):
// o banco ainda mostra esse dinheiro, mas ele não está livre.
export function saindoDaConta(state, contaId) {
  const pri = contaPrincipal(state);
  const out = [];
  Object.entries(state.pagos || {}).forEach(([iso, semana]) => Object.entries(semana || {}).forEach(([id, pg]) => {
    if (!pg || typeof pg !== "object" || pg.agendado !== true || pg.reserva) return;
    if ((pg.banco || pri) !== contaId) return;
    const v = r2(n(pg.valor) + n(pg.juros) - devolvidoDe(state, iso, id));
    if (v > 0.004) out.push({ iso, item: id, nome: pg.nome || id, valor: v, data: pg.data || null, processando: !pg.data || pg.data <= toISO(new Date()) });
  }));
  return out;
}
export const totalSaindo = (state, contaId) => r2(saindoDaConta(state, contaId).reduce((a, x) => a + x.valor, 0));

// O que ainda vai cair nesta semana (entradas previstas)
export function previstoNaConta(state, contaId, agora = Date.now()) {
  const iso = toISO(semanaAberta(state, new Date(agora)));
  if (!usaEntradas(state, iso)) return [];
  const pri = contaPrincipal(state);
  return entradasDaSemana({ fontes: parte(state, "fontes") }, state, iso, agora)
    .filter((e) => !e.confirmado)
    .flatMap((e) => e.partes.filter((x) => (x.conta || pri) === contaId && x.valor > 0.004).map((x) => ({ nome: e.nome, valor: x.valor, data: e.data, variavel: e.tipo === "variavel" })));
}

// Atualizar saldo: o saldo real vira a nova base e a data fica registrada.
// A diferença para o que a Savia calculava vai só para o histórico (state.conferencias):
// não cria gasto, taxa nem ajuste no orçamento da semana. Taxa de verdade = gasto registrado.
// FC-001 (F1): opcoes.refletidos = pagamentos processando desta conta que JÁ aparecem nesse saldo
// ([{ iso, id }]) → confirmados como saídos antes da conferência (não descontam de novo);
// opcoes.naoRefletidos → continuam processando (a resposta fica guardada para essa conferência);
// opcoes.incertos → marcados para conferir. Sem opções: igual a antes.
export function conferir(state, b, real, opcoes = {}) {
  const calc = saldoAtual(state, b);
  const agora = Date.now();
  const cf = { id: "cf-" + agora.toString(36), banco: b.id, calculado: calc, real: r2(real), diferenca: calc == null ? null : r2(calc - real), ts: agora, data: toISO(new Date()) };
  state.conferencias = [...(state.conferencias || []), cf].slice(-200);
  const marcar = (lista, f) => (lista || []).forEach(({ iso, id }) => {
    const p = ((state.pagos || {})[iso] || {})[id];
    if (p && typeof p === "object" && p.agendado === true) state.pagos[iso] = { ...state.pagos[iso], [id]: f(p) };
  });
  marcar(opcoes.refletidos, (p) => { const { conferir: _c, ...x } = p; return { ...x, agendado: false, saiuEm: agora - 1, refletido: { ...(p.refletido || {}), [cf.id]: "sim" } }; });
  marcar(opcoes.naoRefletidos, (p) => ({ ...p, refletido: { ...(p.refletido || {}), [cf.id]: "nao" } }));
  marcar(opcoes.incertos, (p) => ({ ...p, conferir: true }));
  if (b.id === CONTA && (state.saldoConta || !(state.bancos || []).some((x) => x.id === CONTA))) state.saldoConta = { banco: b.banco, valor: real, em: agora };
  if ((state.bancos || []).some((x) => x.id === b.id)) state.bancos = state.bancos.map((x) => (x.id === b.id ? { ...x, saldo: real, saldoEm: agora } : x));
  return calc == null ? 0 : r2(calc - real);
}

// Transferência entre contas: a diferença (saiu − chegou) é taxa
export function transferir(state, { de, para, saiu, chegou, data }, nomes = {}) {
  const t = { id: "tr-" + Date.now().toString(36), de, para, saiu: n(saiu), chegou: n(chegou || saiu), data, ts: Date.now(), deNome: nomes[de], paraNome: nomes[para] };
  state.transferencias = [...(state.transferencias || []), t];
  return t;
}
export const apagarTransferencia = (state, id) => { state.transferencias = (state.transferencias || []).filter((t) => t.id !== id); };
