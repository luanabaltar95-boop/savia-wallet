// =========================================================
// SALDOS — o que o banco informou × o que a Savia calcula.
//  - O saldo informado pelo banco aparece sozinho na interface (sem redigitar).
//  - Os dois números ficam separados e identificados (fonte e data).
//  - Diferença NUNCA vira despesa: no máximo vira um "Atualizar saldo"
//    (saldo + data + histórico), exatamente como a atualização manual de hoje.
//  - Desconhecido não é zero: conta sem saldo informado fica fora da soma
//    e a soma diz que está incompleta.
//  - Cartão/empréstimo é dívida; crédito disponível nunca é dinheiro.
// =========================================================
import { r2, TIPOS_DINHEIRO } from "./modelo.js";
import { haQuanto } from "./painel.js";

// Saldo informado pelo banco fica "desatualizado" depois deste tempo (horas). Dado, não regra fixa:
// quem chama pode passar outro limite.
export const HORAS_DESATUALIZADO = 24;

// Quando o saldo do banco vale e de onde veio. Nunca inventa data.
//   em:     data do PRÓPRIO banco (last_updated_datetime) — muitas instituições não informam
//   obtido: quando a Savia recebeu (0018) · fonte: "sincronizacao" (saldo guardado pela Plaid) | "tempo_real"
export function situacaoDoSaldo(contaExt, agoraMs = Date.now(), horas = HORAS_DESATUALIZADO) {
  if (!contaExt || !TIPOS_DINHEIRO.includes(contaExt.tipo)) return null;
  const atual = contaExt.saldoAtual ?? null, disponivel = contaExt.saldoDisponivel ?? null;
  const quando = contaExt.saldoEm || contaExt.saldoObtidoEm || null;
  const t = quando ? new Date(quando).getTime() : NaN;
  const idadeH = Number.isFinite(t) ? (agoraMs - t) / 36e5 : null;
  return Object.freeze({
    atual, disponivel,
    conhecido: atual !== null || disponivel !== null,
    quando, dataDoBanco: !!contaExt.saldoEm, fonte: contaExt.saldoFonte || null,
    desatualizado: idadeH === null ? true : idadeH > horas, // sem data nenhuma: tratar como possivelmente velho
    idadeHoras: idadeH === null ? null : Math.round(idadeH * 10) / 10,
  });
}

// Saldo de uma conta da carteira, com as duas fontes lado a lado
//   contaExt: conta externa vinculada (ou null) · calculado: número ou null · manual: { valor, em } ou null
export function saldoDaConta(contaExt, calculado = null, manual = null) {
  const banco = contaExt && contaExt.saldoAtual !== null && TIPOS_DINHEIRO.includes(contaExt.tipo)
    ? { valor: contaExt.saldoAtual, disponivel: contaExt.saldoDisponivel, em: contaExt.saldoEm || contaExt.saldoObtidoEm || null,
        dataDoBanco: !!contaExt.saldoEm, fonte: "banco", moeda: contaExt.moeda }
    : null;
  const calc = calculado === null || calculado === undefined ? null : { valor: r2(calculado), fonte: "calculado" };
  // O que mostrar: o mais recente entre banco e o informado à mão; calculado só se não houver nenhum
  let exibido = null;
  if (banco && (!manual || !manual.em || !banco.em || banco.em >= manual.em)) exibido = banco;
  else if (manual && manual.valor !== null && manual.valor !== undefined) exibido = { valor: manual.valor, em: manual.em || null, fonte: "manual" };
  else if (calc) exibido = calc;
  const diferenca = banco && calc ? r2(banco.valor - calc.valor) : null;
  return {
    banco, calculado: calc, exibido, diferenca, situacao: situacaoDoSaldo(contaExt),
    estado: !banco ? (calc ? "so_calculado" : "desconhecido") : diferenca === null ? "so_banco" : Math.abs(diferenca) < 0.005 ? "igual" : "diferente",
  };
}

// "Nos bancos": soma só contas de dinheiro com saldo conhecido. Nunca cartão, nunca crédito disponível.
export function totalNosBancos(contas) {
  let total = 0, conhecidas = 0;
  const faltando = [], moedas = new Set();
  for (const c of contas) {
    if (!TIPOS_DINHEIRO.includes(c.tipo)) continue;
    if (c.saldoAtual === null) { faltando.push(c.chave); continue; }
    total += c.saldoAtual; conhecidas++; if (c.moeda) moedas.add(c.moeda);
  }
  return { total: r2(total), conhecidas, faltando, completo: faltando.length === 0, moedas: [...moedas], multiplasMoedas: moedas.size > 1 };
}

// Operação para a carteira quando o saldo do banco é aceito (aplicada na etapa B5,
// pelo mesmo caminho de "Atualizar saldo"). Nunca há operação de despesa aqui.
export function operacaoAtualizarSaldo(contaExt, bancoCarteiraId) {
  if (!contaExt || !TIPOS_DINHEIRO.includes(contaExt.tipo) || contaExt.saldoAtual === null) return null;
  return Object.freeze({
    tipo: "atualizar_saldo", banco: bancoCarteiraId, valor: contaExt.saldoAtual, em: contaExt.saldoEm || null,
    moeda: contaExt.moeda, origem: { fonte: "integracao", provedor: contaExt.provedor, conexao: contaExt.conexao, idExterno: contaExt.idExterno },
  });
}

// Dívida de cartão informada pelo banco (para Dívidas/Cartões), separada do plano de pagamento
export function dividaDoCartao(contaExt, passivo = null) {
  if (!contaExt || contaExt.tipo !== "cartao") return null;
  return {
    divida: contaExt.divida, limite: contaExt.limite, creditoDisponivel: contaExt.creditoDisponivel,
    faturaFechada: passivo ? passivo.saldoUltimaFatura : null, minimo: passivo ? passivo.minimo : null,
    vencimento: passivo ? passivo.vencimento : null, emAtraso: passivo ? passivo.emAtraso : null,
    // utilização só quando os dois números são conhecidos
    utilizacao: contaExt.divida !== null && contaExt.limite ? r2(contaExt.divida / contaExt.limite) : null,
  };
}

// Hora do saldo SEM confundir as duas: "banco: há 2 h" = quando o BANCO atualizou;
// "recebido há 2 h · sem hora do banco" = quando a Savia recebeu (o banco não informou a dele)
export function horaSaldo(sit, agoraMs = Date.now()) {
  if (!sit || !sit.quando) return "sem hora do banco";
  const h = haQuanto(sit.quando, agoraMs).replace("atualizado ", "");
  return sit.dataDoBanco ? `banco: ${h}` : `recebido ${h} · sem hora do banco`;
}
