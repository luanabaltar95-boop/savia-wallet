// =========================================================
// SINCRONIZAÇÃO IDEMPOTENTE — aplica lotes incrementais (cursor) num armazém
// de transações externas. O armazém é o espelho do que o banco informou
// (na etapa B2 vira a tabela bank_transacoes); a carteira NÃO é tocada aqui.
//
// Garantias:
//  - Mesma transação nunca entra duas vezes (chave provedor:conexão:id).
//  - Reaplicar o mesmo lote não muda nada (idempotente).
//  - Lote fora de ordem (cursor diferente do guardado) é recusado inteiro.
//  - Tudo ou nada: o lote é calculado numa cópia e só então gravado.
//  - Pendente → confirmada: a confirmada herda a conciliação da pendente.
//  - Modificada/removida depois de conciliada: não desfaz sozinha; marca para
//    revisão ("o banco mudou este movimento").
// =========================================================
import { chave } from "./modelo.js";

export function criarArmazem() {
  return { transacoes: new Map(), cursores: new Map() };
}

const mesmoConteudo = (a, b) =>
  a.valor === b.valor && a.data === b.data && a.pendente === b.pendente && a.descricao === b.descricao &&
  a.conta === b.conta && a.moeda === b.moeda && a.estabelecimento === b.estabelecimento && a.dataAutorizada === b.dataAutorizada;

export function aplicarLote(armazem, lote) {
  const resumo = { novas: 0, alteradas: 0, removidas: 0, ignoradas: 0, revisar: [], cursor: null, aplicado: false };
  const atual = armazem.cursores.get(lote.conexao) ?? null;

  // Reenvio do último lote já aplicado (ex.: webhook repetido): nada a fazer
  if (lote.proximoCursor !== null && atual === lote.proximoCursor && atual !== lote.cursorAnterior) {
    resumo.ignoradas = lote.adicionadas.length + lote.modificadas.length + lote.removidas.length;
    resumo.cursor = atual;
    return resumo;
  }
  if (atual !== lote.cursorAnterior) {
    throw Object.assign(new Error("lote fora de ordem: recomeçar do cursor guardado"), { codigo: "CURSOR_DIVERGENTE", esperado: atual });
  }

  const novo = new Map(armazem.transacoes); // tudo ou nada
  const grava = (t, extra) => novo.set(t.chave, { ...t, ...extra });

  const adicionar = (t) => {
    const antes = novo.get(t.chave);
    if (antes && !antes.removidaEm) {
      if (mesmoConteudo(antes, t)) { resumo.ignoradas++; return; }
      return modificar(t);
    }
    // Pendente confirmada: a nova herda a conciliação; a pendente sai (sem virar despesa nem sumir sem rastro)
    let conciliacao = null;
    if (t.idPendenteOrigem) {
      const kp = chave(t.provedor, t.conexao, t.idPendenteOrigem);
      const p = novo.get(kp);
      if (p) {
        conciliacao = p.conciliacao || null;
        novo.set(kp, { ...p, removidaEm: "confirmada", substituidaPor: t.chave, conciliacao: null });
      }
    }
    grava(t, { conciliacao, removidaEm: null, revisar: false });
    resumo.novas++;
  };

  const modificar = (t) => {
    const antes = novo.get(t.chave);
    if (!antes) return adicionar({ ...t }); // modificada sem ter chegado antes: entra como nova
    if (mesmoConteudo(antes, t)) { resumo.ignoradas++; return; }
    const conciliada = !!antes.conciliacao;
    grava(t, { conciliacao: antes.conciliacao || null, removidaEm: null, revisar: conciliada || antes.revisar || false });
    if (conciliada) resumo.revisar.push({ chave: t.chave, motivo: "alterada" });
    resumo.alteradas++;
  };

  const remover = (conexao, provedor, id) => {
    const k = chave(provedor, conexao, id);
    const antes = novo.get(k);
    if (!antes || antes.removidaEm) { resumo.ignoradas++; return; }
    const conciliada = !!antes.conciliacao;
    novo.set(k, { ...antes, removidaEm: "banco", revisar: conciliada });
    if (conciliada) resumo.revisar.push({ chave: k, motivo: "removida" });
    resumo.removidas++;
  };

  lote.adicionadas.forEach(adicionar);
  lote.modificadas.forEach(modificar);
  // O provedor vem das transações do lote ou das já guardadas da conexão
  const prov = (lote.adicionadas[0] || lote.modificadas[0] || [...novo.values()].find((x) => x.conexao === lote.conexao) || {}).provedor;
  lote.removidas.forEach((id) => (prov ? remover(lote.conexao, prov, id) : resumo.ignoradas++));

  armazem.transacoes = novo;
  armazem.cursores.set(lote.conexao, lote.proximoCursor);
  resumo.cursor = lote.proximoCursor;
  resumo.aplicado = true;
  return resumo;
}

// Transações vivas (não removidas) de uma conexão, mais recentes primeiro
export function vivas(armazem, conexao = null) {
  return [...armazem.transacoes.values()]
    .filter((t) => !t.removidaEm && (!conexao || t.conexao === conexao))
    .sort((a, b) => (b.data || "").localeCompare(a.data || ""));
}

// Marca o resultado de uma conciliação (decisão da pessoa ou de regra autorizada)
export function marcarConciliada(armazem, chaveTx, conciliacao) {
  const t = armazem.transacoes.get(chaveTx);
  if (!t) throw new Error("transação não encontrada");
  if (t.removidaEm) throw new Error("transação removida pelo banco");
  armazem.transacoes.set(chaveTx, { ...t, conciliacao, revisar: false });
}
