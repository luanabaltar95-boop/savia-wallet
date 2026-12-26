// =========================================================
// ORÇAMENTO × GASTOS (FC-001, F5) — dinheiro que ainda existe × dinheiro que já tem destino.
// Um custo da semana (config.semanais, grupo "vida", ex.: Alimentação) pode ter a categoria dos gastos
// que ele cobre (categoriaGasto, escolhida em Ajustes). Então, no ciclo:
//   planejado       o valor do orçamento no ciclo (o plano já reservou)
//   gasto           gastos do ciclo nessa categoria (débito + cartão); reembolso (valor negativo) desconta
//   consumido       débito: o maior entre o que marquei como usado (pago) e os gastos — nunca a soma
//   restante        max(0, planejado − consumido)
//   excedente       max(0, consumido − planejado)
//      · no débito (excedenteCaixa): dinheiro além do plano → reduz o LIVRE
//      · no cartão (excedenteCartao): vira dívida do cartão, paga pela fatura no plano → não reduz o livre
//        de novo (compra no cartão + pagamento da fatura nunca são duas despesas)
//   fora do plano   gasto sem orçamento ligado: no débito reduz o livre e o restante do recebimento;
//                   no cartão fica no cartão (a fatura entra no plano)
//   dividido        gasto.minhaParte: no orçamento conta só a minha parte; o resto sai do caixa e fica
//                   "a receber" (aReceberDeOutros) até voltar
// Saídas para o ciclo:
//   saidaCaixa   o que os gastos tiraram do dinheiro do ciclo além do que já está em "Já pago"
//                → reduz o RESTANTE DO RECEBIMENTO (caixa.dinheiroDaSemana.gastos)
//   reduzLivre   excedentes no débito + fora do plano no débito (+ parte dos outros)
//                → reduz o LIVRE APÓS PLANEJAMENTO
// Puro: lê gastos, orçamentos e pagamentos; não grava nada. Alterar ou apagar um gasto muda tudo na hora.
// =========================================================
import { ehCartao } from "../core/gastos.js";
import { fator, fromISO, toISO, addDays, pagamentoSeguinte } from "../core/calendar.js";

// Gastos do ciclo que começa no pagamento `iso`: do dia do pagamento até a véspera do próximo
// (o dinheiro que recebi neste pagamento paga os gastos destes dias)
export function gastosDoCiclo(state, iso) {
  const fim = toISO(addDays(pagamentoSeguinte(fromISO(iso)), -1));
  return (state.gastos || []).filter((g) => g && typeof g.data === "string" && g.data >= iso && g.data <= fim);
}

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
const pos = (v) => r2(Math.max(0, v));

// Orçamentos do ciclo: custos da semana com categoria de gasto (valor já no tamanho do ciclo)
export function orcamentosDoCiclo(seed, state, iso) {
  const f = fator(fromISO(iso));
  return (seed.semanais || []).filter((s) => s && s.categoriaGasto && (!s.desde || iso >= s.desde) && (!s.ate || iso <= s.ate))
    .map((s) => ({ id: s.id, nome: s.nome, categoria: s.categoriaGasto, planejado: r2(n(s.valor) * f), compartilhado: !!s.compartilhado }));
}

export function orcamentoDoCiclo(seed, state, iso, { planejadoDe = null } = {}) {
  const orcs = orcamentosDoCiclo(seed, state, iso);
  const porCat = new Map(orcs.map((o) => [o.categoria, o]));
  const pagos = (state.pagos || {})[iso] || {};
  const gastos = gastosDoCiclo(state, iso);
  const acc = new Map(orcs.map((o) => [o.id, { debito: 0, cartao: 0 }]));
  const fora = { caixa: 0, cartao: 0, lista: [] };
  let aReceberDeOutros = 0, caixaOutros = 0;
  gastos.forEach((g) => {
    const valor = n(g.valor);
    const minha = g.minhaParte != null && g.minhaParte !== "" ? n(g.minhaParte) : valor;
    const outros = r2(valor - minha);
    const noCartao = ehCartao(seed, g.conta);
    const o = porCat.get(g.cat);
    if (outros > 0.004 && !noCartao) { aReceberDeOutros += outros; caixaOutros += outros; }
    else if (outros > 0.004) aReceberDeOutros += outros;
    if (o) { const a = acc.get(o.id); if (noCartao) a.cartao += minha; else a.debito += minha; }
    else { if (noCartao) fora.cartao += minha; else fora.caixa += minha; fora.lista.push({ id: g.id, desc: g.desc, valor: minha, cat: g.cat, cartao: noCartao }); }
  });
  const categorias = orcs.map((o) => {
    const a = acc.get(o.id);
    const planejado = planejadoDe ? n(planejadoDe(o)) || o.planejado : o.planejado;
    const p = pagos[o.id];
    const pago = p && typeof p === "object" && !p.anterior ? n(p.valor) : 0;
    const gastoDebito = pos(a.debito), gastoCartao = pos(a.cartao);
    const consumidoDebito = r2(Math.max(pago, gastoDebito));
    const consumido = r2(consumidoDebito + gastoCartao);
    const excedente = pos(consumido - planejado);
    const excedenteCaixa = pos(consumidoDebito - planejado);
    return {
      ...o, planejado: r2(planejado), pago: r2(pago), gastoDebito, gastoCartao, gasto: r2(gastoDebito + gastoCartao),
      consumido, restante: pos(planejado - consumido), excedente, excedenteCaixa, excedenteCartao: r2(excedente - excedenteCaixa),
      // quanto do débito saiu além do que já marquei como usado (o "usado" já está em Já pago)
      saidaCaixa: pos(gastoDebito - pago),
    };
  });
  const foraCaixa = pos(fora.caixa), foraCartao = pos(fora.cartao);
  const saidaCaixa = r2(categorias.reduce((s, c) => s + c.saidaCaixa, 0) + foraCaixa + caixaOutros);
  const reduzLivre = r2(categorias.reduce((s, c) => s + c.excedenteCaixa, 0) + foraCaixa + caixaOutros);
  return {
    categorias,
    foraDoPlano: { caixa: foraCaixa, cartao: foraCartao, lista: fora.lista },
    aReceberDeOutros: r2(aReceberDeOutros),
    saidaCaixa, reduzLivre,
    excedenteCartao: r2(categorias.reduce((s, c) => s + c.excedenteCartao, 0)),
  };
}

// Livre após planejamento: o livre do plano (ciclo.distribuicao) menos o que os gastos tiraram dele
export function livreAposPlanejamento(dist, orc) {
  const livre = r2(dist.livre - orc.reduzLivre);
  return { livre: pos(livre), passa: r2(dist.passa + pos(-livre)) };
}
