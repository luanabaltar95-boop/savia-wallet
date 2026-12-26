// =========================================================
// SALDO DE REFERÊNCIA (FC-001, H1) — qual saldo vale para uma conta e quanto dá para confiar nele.
//   savia   último "Atualizar saldo" (conferido) + movimentos registrados depois (core/saldo)
//   banco   o que a Plaid entregou: disponível ou atual, com a hora do BANCO quando informada
// Critérios (docs/FINANCIAL_CORE_001.md):
//   · banco com a hora dele: vale o mais novo entre essa hora e a conferência        (confiança alta)
//   · banco SEM a hora dele: a hora em que a Savia recebeu NÃO prova que é mais novo.
//       vence a conferência, a não ser que haja evidência de dado mais novo:
//       recebido mais de 24 h depois da conferência (a Plaid atualiza pelo menos 1x/dia) ou
//       transação do banco de um dia depois do dia da conferência                      (média)
//     sem evidência: vale a conferência e, se os dois diferem, "confira" com os dois  (baixa)
//   · só um dos dois: vale esse. Nenhum: desconhecido (nunca zero).
//   · velho: banco recebido há mais de 24 h, conferência há mais de 7 dias → desatualizado.
// Nunca substitui em silêncio um saldo conferido confiável; nunca restaura sozinho um antigo.
// =========================================================
import { base as baseConferida, saldoAtual } from "../core/saldo.js";
import { hojeNoFuso } from "../core/fuso.js";

const n = (v) => Number(v) || 0;
export const HORAS_BANCO = 24;
export const DIAS_CONFERIDO = 7;
const H24 = 24 * 36e5;
const tsDe = (v) => (v == null ? null : typeof v === "number" ? v : Date.parse(v) || null);
export const diferencaRelevante = (a, b) => a != null && b != null && Math.abs(a - b) >= Math.max(1, Math.abs(b) * 0.01);

// Registro criado pela integração para esta conta depois de uma hora: o banco mandou dado mais novo
function veioDoBancoDepois(state, bancoId, desde) {
  return Object.values(state.pagos || {}).some((sem) => Object.values(sem || {}).some((p) =>
    p && typeof p === "object" && p.origem && p.origem.fonte === "integracao" && p.banco === bancoId && n(p.registradoEm || p.ts) > desde));
}

export function referenciaDaConta(state, b, ext, agora = Date.now()) {
  const conf = baseConferida(state, b);
  const savia = conf ? { valor: saldoAtual(state, b, agora), em: tsDe(conf.em), fonte: "savia", conferido: n(conf.valor) } : null;
  const temBanco = ext && (ext.disponivel != null || ext.atual != null);
  const banco = temBanco ? {
    valor: ext.disponivel != null ? n(ext.disponivel) : n(ext.atual),
    qual: ext.disponivel != null ? "disponivel" : "atual",
    em: tsDe(ext.em), dataDoBanco: !!ext.dataDoBanco, recebidoEm: tsDe(ext.recebidoEm) || tsDe(ext.em), fonte: "banco",
  } : null;
  let escolhido = null, confirmar = false, confianca = "alta";
  const motivos = [];
  if (banco && savia) {
    if (banco.dataDoBanco) {
      escolhido = (savia.em || 0) > (banco.em || 0) ? savia : banco;
      motivos.push(escolhido === banco ? "o banco informou a hora do saldo, mais nova que a conferência" : "conferido depois da hora informada pelo banco");
    } else if ((savia.em || 0) >= (banco.em || 0)) {
      // Conferi DEPOIS de a Savia receber o saldo do banco: vale o que eu informei
      escolhido = savia; motivos.push("conferido depois do último saldo recebido do banco");
    } else {
      const diaConf = savia.em ? hojeNoFuso(savia.em) : null;
      const muitoDepois = (banco.em || 0) - (savia.em || 0) > H24;
      const movimentoDepois = (!!diaConf && (ext.transacoes || []).some((t) => t && t.data && t.data > diaConf))
        // ou o banco já entregou, depois da conferência, um movimento que virou registro (pendente/confirmada da integração)
        || veioDoBancoDepois(state, b.id, savia.em || 0);
      if (!savia.em || muitoDepois || movimentoDepois) {
        escolhido = banco; confianca = "media";
        motivos.push(movimentoDepois ? "o banco já mostra movimentos de depois da conferência" : "saldo recebido mais de um dia depois da conferência");
      } else {
        // Sem hora do banco e sem evidência de dado mais novo: a hora de recebimento não basta
        escolhido = savia; confianca = "baixa";
        motivos.push("o banco não informa a hora do saldo; sem sinal de que é mais novo que a conferência");
      }
    }
    if (!banco.dataDoBanco && diferencaRelevante(banco.valor, savia.valor)) confirmar = true;
    // Banco sem hora e conferência quase ao mesmo tempo: a ordem é incerta (regra da PE-004.2)
    if (!banco.dataDoBanco && Math.abs((savia.em || 0) - (banco.em || 0)) < 36e5) confirmar = true;
  } else escolhido = banco || savia;
  if (!escolhido || escolhido.valor == null) return { valor: null, estado: "desconhecido", fonte: null, confianca: null, motivos, alternativa: null };
  const limite = escolhido.fonte === "banco" ? HORAS_BANCO * 36e5 : DIAS_CONFERIDO * 864e5;
  const idade = escolhido.em ? agora - escolhido.em : Infinity;
  const alternativa = escolhido === banco ? savia : banco;
  return { ...escolhido, idade, estado: idade > limite ? "desatualizado" : "ok", confirmar, confianca, motivos, alternativa: alternativa ? { fonte: alternativa.fonte, valor: alternativa.valor, em: alternativa.em } : null };
}
