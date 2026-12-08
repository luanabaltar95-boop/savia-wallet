// =========================================================
// OPERAÇÕES — o único jeito de um dado do banco mudar a carteira.
// A conciliação e as regras só PROPÕEM operações; quem aplica é a etapa B5,
// com a carteira aberta no aparelho (e a 0012 protegendo contra sobrescrita).
// Cada operação tem chave idempotente e inversa (para desfazer).
// Não existe operação "despesa por diferença de saldo".
// =========================================================

export const TIPOS_OPERACAO = Object.freeze([
  "confirmar_entrada",       // entrada prevista passa a recebida (não cria outra)
  "marcar_paga",             // conta do plano marcada como paga
  "registrar_gasto",         // gasto novo (movimento sem previsão)
  "registrar_compra_cartao", // compra que aumenta a dívida do cartão
  "registrar_transferencia", // entre minhas contas (inclui pagamento de fatura)
  "atualizar_saldo",         // saldo informado pelo banco + data (nunca despesa)
]);

const INVERSA = {
  confirmar_entrada: "desfazer_entrada",
  marcar_paga: "desmarcar_paga",
  registrar_gasto: "remover_gasto",
  registrar_compra_cartao: "remover_compra_cartao",
  registrar_transferencia: "remover_transferencia",
  atualizar_saldo: "voltar_saldo",
};

export function operacao(tipo, dados, transacao) {
  if (!TIPOS_OPERACAO.includes(tipo)) throw new Error(`operação não permitida: ${tipo}`);
  if (!transacao || !transacao.chave) throw new Error("operação sem transação de origem");
  const alvo = dados.alvo ? `${dados.alvo.tipo}:${dados.alvo.id}${dados.alvo.periodo ? `@${dados.alvo.periodo}` : ""}` : "-";
  return Object.freeze({
    tipo, ...dados,
    // mesma transação + mesmo alvo = mesma operação (aplicar duas vezes não duplica)
    idempotencia: `${transacao.chave}>${tipo}>${alvo}`,
    origem: Object.freeze({ fonte: "integracao", provedor: transacao.provedor, conexao: transacao.conexao, idExterno: transacao.idExterno }),
  });
}

export function inversa(op) {
  if (!INVERSA[op.tipo]) throw new Error(`sem inversa: ${op.tipo}`);
  return Object.freeze({ ...op, tipo: INVERSA[op.tipo], desfaz: op.idempotencia, idempotencia: `desfaz>${op.idempotencia}` });
}

// Aplicador de teste (em memória): prova a idempotência sem tocar a carteira real
export function aplicarEmMemoria(registro, ops) {
  const aplicadas = [];
  for (const op of ops) {
    if (registro.has(op.idempotencia)) continue;
    if (op.desfaz && !registro.has(op.desfaz)) continue; // não desfaz o que não existe
    if (op.desfaz) registro.delete(op.desfaz);
    else registro.set(op.idempotencia, op);
    aplicadas.push(op);
  }
  return aplicadas;
}
