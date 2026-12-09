// =========================================================
// CONCILIAÇÃO — para cada transação do banco, o que ela provavelmente é na
// carteira. Só propõe; não muda nada.
//
// Três níveis de automação (o 1º é a própria sincronização):
//   1. sincronizado  — o dado do banco chega sozinho (sincronizacao.js).
//   2. automatica    — regra autorizada pela pessoa reconhece um movimento
//                      recorrente (regras.js). Opcional, reversível, auditada.
//   3. sugerida / confirmar — sem regra: uma sugestão boa vira "1 toque";
//                      ambígua ou desconhecida pede confirmação.
//   (+ aguardar: pendente não muda a carteira até ser confirmada pelo banco)
//
// Nunca: marcar conta como paga só por valor parecido sem regra; contar compra
// no cartão e pagamento da fatura como duas despesas; usar crédito como renda;
// tratar moeda desconhecida ou diferente como igual.
// =========================================================
import { r2, dias } from "./modelo.js";
import { operacao } from "./operacoes.js";
import { avaliarRegras } from "./regras.js";

export const NIVEIS = Object.freeze(["aguardar", "automatica", "sugerida", "confirmar"]);

const tolerancia = (v) => Math.max(1, r2(Math.abs(v) * 0.01)); // US$ 1 ou 1%
const chaveAlvo = (a) => `${a.tipo}:${a.id}${a.periodo ? `@${a.periodo}` : ""}`;

// contexto:
//   vinculos:  { [idExterno da conta]: { tipo: "banco"|"cartao", id, moeda } }
//   entradas:  [{ id, nome, valor, data, banco, periodo, moeda }]  — previstas e ainda não recebidas
//   contas:    [{ id, nome, valor, vence, banco, periodo, moeda }] — do plano, em aberto
//   recentes:  [transações normalizadas] — para achar o outro lado de transferências
//   conciliados: Set de chaves de alvo já conciliados (não conciliar de novo)
//   regras:    [regras autorizadas] (opcional)
export function decidir(tx, ctx) {
  const base = { chave: tx.chave, valor: tx.valor, data: tx.data };
  if (tx.pendente) return Object.freeze({ ...base, nivel: "aguardar", tipo: "pendente", motivo: "pendente no banco", operacoes: [] });
  const vinc = (ctx.vinculos || {})[tx.conta];
  if (!vinc) return Object.freeze({ ...base, nivel: "confirmar", tipo: "conta_nao_vinculada", motivo: "conta do banco ainda não ligada a uma conta da Savia", operacoes: [] });
  if (!tx.moeda || (vinc.moeda && vinc.moeda !== tx.moeda)) {
    return Object.freeze({ ...base, nivel: "confirmar", tipo: "moeda", motivo: "moeda desconhecida ou diferente da conta", operacoes: [] });
  }
  // Nível 2: regra autorizada
  const r = avaliarRegras(tx, ctx.regras || [], ctx);
  if (r.decisao) return Object.freeze({ ...base, ...r.decisao });
  // Nível 3: sugestão ou confirmação
  const s = sugerir(tx, vinc, ctx);
  if (r.aviso) return Object.freeze({ ...base, ...s, nivel: "confirmar", motivo: r.aviso });
  return Object.freeze({ ...base, ...s });
}

function sugerir(tx, vinc, ctx) {
  const ja = ctx.conciliados || new Set();
  const tol = tolerancia(tx.valor);
  const abs = Math.abs(tx.valor);

  // Outro lado de uma transferência entre minhas contas (mesmo valor oposto, ±4 dias)
  const par = (ctx.recentes || []).find((o) => o.chave !== tx.chave && !o.pendente && o.moeda === tx.moeda &&
    Math.abs(o.valor + tx.valor) < 0.005 && o.data && tx.data && Math.abs(dias(tx.data, o.data)) <= 4 && (ctx.vinculos || {})[o.conta]);

  if (vinc.tipo === "cartao") {
    if (tx.valor < 0) {
      return { nivel: "sugerida", tipo: "compra_cartao", alvo: { tipo: "cartao", id: vinc.id }, motivo: "compra no cartão (entra na dívida do cartão, uma vez só)",
        operacoes: [operacao("registrar_compra_cartao", { alvo: { tipo: "cartao", id: vinc.id }, valor: abs, data: tx.data, descricao: tx.estabelecimento || tx.descricao }, tx)] };
    }
    // crédito no cartão = pagamento recebido: é o outro lado de uma transferência, não renda
    if (par) return { nivel: "sugerida", tipo: "pagamento_fatura", alvo: { tipo: "cartao", id: vinc.id }, motivo: "pagamento da fatura (já contado na conta de origem)", operacoes: [] };
    return { nivel: "confirmar", tipo: "credito_cartao", alvo: null, motivo: "crédito no cartão sem a saída correspondente (estorno ou pagamento de outra conta?)", operacoes: [] };
  }

  // Conta de dinheiro
  if (par) {
    const outro = ctx.vinculos[par.conta];
    const tipo = outro.tipo === "cartao" ? "pagamento_fatura" : "transferencia_interna";
    const de = tx.valor < 0 ? vinc : outro, para = tx.valor < 0 ? outro : vinc;
    return { nivel: "sugerida", tipo, alvo: { tipo: para.tipo, id: para.id },
      motivo: tipo === "pagamento_fatura" ? "pagamento da fatura do cartão: transferência, não despesa" : "transferência entre minhas contas",
      // a operação nasce só do lado que sai, para não registrar duas vezes
      operacoes: tx.valor < 0 ? [operacao("registrar_transferencia", { alvo: { tipo: para.tipo, id: para.id }, de: { tipo: de.tipo, id: de.id }, valor: abs, data: tx.data }, tx)] : [] };
  }

  if (tx.valor > 0) {
    const c = candidatos(ctx.entradas || [], (e) => e.data, tx, tol, ja, vinc, "entrada", -4, 4);
    if (c.length === 1 || (c.length > 1 && c[0].pontos - c[1].pontos >= 0.15)) {
      const e = c[0].item;
      const alvo = { tipo: "entrada", id: e.id, periodo: e.periodo };
      return { nivel: "sugerida", tipo: "entrada", alvo, motivo: `parece ${e.nome}`, candidatos: c.map((x) => x.item.id),
        operacoes: [operacao("confirmar_entrada", { alvo, valor: tx.valor, data: tx.data }, tx)] };
    }
    if (c.length > 1) return { nivel: "confirmar", tipo: "entrada", alvo: null, motivo: "mais de uma entrada parecida", candidatos: c.map((x) => x.item.id), operacoes: [] };
    return { nivel: "confirmar", tipo: "entrada_nao_prevista", alvo: null, motivo: "entrada sem previsão correspondente", operacoes: [] };
  }

  const c = candidatos(ctx.contas || [], (k) => k.vence, tx, tol, ja, vinc, "conta", -5, 3);
  if (c.length === 1 || (c.length > 1 && c[0].pontos - c[1].pontos >= 0.15)) {
    const k = c[0].item;
    const alvo = { tipo: "conta", id: k.id, periodo: k.periodo };
    return { nivel: "sugerida", tipo: "pagamento_conta", alvo, motivo: `parece ${k.nome}`, candidatos: c.map((x) => x.item.id),
      operacoes: [operacao("marcar_paga", { alvo, valor: abs, data: tx.data }, tx)] };
  }
  if (c.length > 1) return { nivel: "confirmar", tipo: "pagamento_conta", alvo: null, motivo: "mais de uma conta parecida", candidatos: c.map((x) => x.item.id), operacoes: [] };
  return { nivel: "confirmar", tipo: "gasto", alvo: null, motivo: "gasto sem conta correspondente",
    operacoes: [operacao("registrar_gasto", { alvo: { tipo: "banco", id: vinc.id }, valor: abs, data: tx.data, descricao: tx.estabelecimento || tx.descricao, categoriaSugerida: tx.categoriaProvedor }, tx)] };
}

// Candidatos por valor (dentro da tolerância), data (janela) e banco; pontuação 0–1
function candidatos(lista, dataDe, tx, tol, ja, vinc, tipo, antes, depois) {
  const out = [];
  for (const item of lista) {
    if (ja.has(chaveAlvo({ tipo, id: item.id, periodo: item.periodo }))) continue;
    if (item.banco && item.banco !== vinc.id) continue;
    if (item.moeda && item.moeda !== tx.moeda) continue;
    const dif = Math.abs(Math.abs(tx.valor) - Math.abs(item.valor));
    if (dif > tol) continue;
    const d = dataDe(item) && tx.data ? dias(dataDe(item), tx.data) : null;
    if (d === null || d < antes || d > depois) continue;
    out.push({ item, pontos: r2(1 - (dif / tol) * 0.5 - Math.abs(d) / 20) });
  }
  return out.sort((a, b) => b.pontos - a.pontos);
}

export { chaveAlvo };
