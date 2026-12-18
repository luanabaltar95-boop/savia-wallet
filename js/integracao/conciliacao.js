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
import { reconhecer, nomeBate } from "./reconhecer.js";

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
  const nat = reconhecer(tx, { ...ctx, entradas: [...(ctx.entradas || []), ...(ctx.recebidas || [])] });
  if (nat.natureza === "remessa_internacional") return remessa(tx, vinc, nat);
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
    return creditoSemPrevisao(tx, vinc, ctx, nat, ja);
  }

  const c = candidatos(ctx.contas || [], (k) => k.vence, tx, tol, ja, vinc, "conta", -5, 3);
  if (c.length === 1 || (c.length > 1 && c[0].pontos - c[1].pontos >= 0.15)) {
    const k = c[0].item;
    const alvo = { tipo: "conta", id: k.id, periodo: k.periodo };
    return { nivel: "sugerida", tipo: "pagamento_conta", alvo, motivo: `parece ${k.nome}`, candidatos: c.map((x) => x.item.id),
      operacoes: [operacao("marcar_paga", { alvo, valor: abs, data: tx.data }, tx)] };
  }
  if (c.length > 1) return { nivel: "confirmar", tipo: "pagamento_conta", alvo: null, motivo: "mais de uma conta parecida", candidatos: c.map((x) => x.item.id), operacoes: [] };
  // Saída que não é compra: nunca vira despesa sozinha
  if (nat.natureza === "pagamento_cartao") return { nivel: "confirmar", tipo: "pagamento_cartao", alvo: null, natureza: nat, motivo: "parece pagamento de cartão ou empréstimo: não é despesa. Qual cartão?", acoes: ["ligar_cartao", "e_despesa"], operacoes: [] };
  if (nat.natureza === "transferencia_propria") return { nivel: "confirmar", tipo: "transferencia_propria", alvo: null, natureza: nat, motivo: "parece transferência para outra conta minha: não é despesa", acoes: ["ligar_conta", "e_despesa"], operacoes: [] };
  return { nivel: "confirmar", tipo: "gasto", natureza: nat, alvo: null, motivo: "gasto sem conta correspondente",
    operacoes: [operacao("registrar_gasto", { alvo: { tipo: "banco", id: vinc.id }, valor: abs, data: tx.data, descricao: tx.estabelecimento || tx.descricao, categoriaSugerida: tx.categoriaProvedor }, tx)] };
}

// Remessa internacional: o propósito decide (despesa, conta minha fora, dívida, família). Nada sozinho.
function remessa(tx, vinc, nat) {
  return { nivel: "confirmar", tipo: "remessa_internacional", alvo: null, natureza: nat,
    motivo: tx.valor < 0 ? "remessa internacional: para que foi?" : "dinheiro do exterior: de onde veio?",
    acoes: tx.valor < 0 ? ["despesa", "conta_minha_no_exterior", "pagamento_divida", "ajuda_familia"] : ["renda", "conta_minha_no_exterior", "reembolso"], operacoes: [] };
}

// Crédito que não bateu com nenhuma entrada prevista (valor fora da tolerância ou sem previsão)
//  · salário com valor diferente → sugere confirmar A MESMA entrada com o valor recebido
//    (a previsão original fica guardada; a semana recalcula; nunca cria outro salário)
//  · renda extra → mesma ideia com a entrada da plataforma; já confirmada na semana → somar (confirmar)
//  · reembolso, rendimento, transferência minha → nunca renda sozinha
function creditoSemPrevisao(tx, vinc, ctx, nat, ja) {
  const janela = (e) => e.data && tx.data && dias(e.data, tx.data) >= -4 && dias(e.data, tx.data) <= 4;
  const daConta = (e) => !e.banco || e.banco === vinc.id;
  const livre = (e) => !ja.has(chaveAlvo({ tipo: "entrada", id: e.id, periodo: e.periodo }));
  const base = { natureza: nat };
  if (nat.natureza === "salario" || nat.natureza === "renda_extra") {
    const extra = nat.natureza === "renda_extra";
    const abertas = (ctx.entradas || []).filter((e) => !!e.extra === extra && daConta(e) && janela(e) && livre(e) && (!e.moeda || e.moeda === tx.moeda));
    const porNome = abertas.filter((e) => nomeBate(e.nome, `${tx.descricao || ""} ${tx.estabelecimento || ""}`));
    const lista = porNome.length ? porNome : abertas;
    if (lista.length === 1) {
      const e = lista[0];
      const alvo = { tipo: "entrada", id: e.id, periodo: e.periodo };
      const previsto = r2(e.previsto ?? e.valor);
      // Sugestão de 1 toque só com reconhecimento forte; na dúvida, pergunta (a operação continua só com o meu sim)
      return { ...base, nivel: nat.confianca === "alta" ? "sugerida" : "confirmar", tipo: extra ? "renda_extra" : (e.tipo === "variavel" ? "salario_variavel" : "salario_diferente"), alvo, previsto, recebido: tx.valor,
        motivo: `${e.nome}: recebi ${tx.valor.toFixed(2)}, previsto ${previsto.toFixed(2)}. Confirmo o valor recebido?`,
        operacoes: [operacao("confirmar_entrada", { alvo, valor: tx.valor, data: tx.data }, tx)] };
    }
    if (lista.length > 1) return { ...base, nivel: "confirmar", tipo: extra ? "renda_extra" : "salario", alvo: null, candidatos: lista.map((e) => e.id), motivo: "mais de uma entrada possível: escolho qual", operacoes: [] };
    if (extra) {
      const ja2 = (ctx.recebidas || []).filter((e) => e.extra && daConta(e) && janela(e));
      if (ja2.length === 1) {
        const e = ja2[0], alvo = { tipo: "entrada", id: e.id, periodo: e.periodo };
        return { ...base, nivel: "confirmar", tipo: "renda_extra", alvo, motivo: `mais um repasse de ${e.nome} nesta semana: somo ao recebido?`,
          operacoes: [operacao("somar_entrada", { alvo, valor: tx.valor, data: tx.data }, tx)] };
      }
    }
    return { ...base, nivel: "confirmar", tipo: extra ? "renda_extra" : "salario", alvo: null, motivo: extra ? "renda extra sem entrada cadastrada" : "parece salário, mas não achei a previsão desta semana", operacoes: [] };
  }
  const motivos = {
    reembolso: "reembolso ou tarifa devolvida: não é renda",
    juros_recebidos: "rendimento pago pelo banco",
    transferencia_propria: "parece transferência de outra conta minha: não é renda",
    pagamento_devolvido: "parece pagamento devolvido: confiro qual",
  };
  if (motivos[nat.natureza]) return { ...base, nivel: "confirmar", tipo: nat.natureza, alvo: null, motivo: motivos[nat.natureza], operacoes: [] };
  return { ...base, nivel: "confirmar", tipo: "entrada_nao_prevista", alvo: null, motivo: "entrada sem previsão correspondente", operacoes: [] };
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
