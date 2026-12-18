// =========================================================
// AUDITORIA — registro só de acréscimo de cada conciliação (pela pessoa ou
// por regra) e de cada desfazer. Sem valores sensíveis além do necessário
// para conferir; nenhum token, nenhuma credencial.
// Na etapa B2 este registro vira tabela no servidor (bank_eventos) e um
// espelho na carteira para o desfazer funcionar offline.
// =========================================================
import { inversa } from "./operacoes.js";

export function criarRegistro() { return []; }

export function registrarConciliacao(log, decisao, { por, em, id }) {
  if (!["pessoa", "regra"].includes(por)) throw new Error("autor inválido");
  if (por === "regra" && !decisao.regra) throw new Error("conciliação automática sem regra");
  if (log.some((e) => e.acao === "conciliar" && e.transacao === decisao.chave && !e.desfeitaEm)) {
    throw Object.assign(new Error("transação já conciliada"), { codigo: "JA_CONCILIADA" });
  }
  const entrada = Object.freeze({
    id, em, acao: "conciliar", por, regra: decisao.regra || null, transacao: decisao.chave,
    tipo: decisao.tipo, alvo: decisao.alvo || null, operacoes: decisao.operacoes.map((o) => o.idempotencia), desfeitaEm: null,
  });
  log.push(entrada);
  return entrada;
}

// Desfazer: devolve as operações inversas; não desfaz duas vezes
export function desfazer(log, idConciliacao, operacoesOriginais, { em, id }) {
  const i = log.findIndex((e) => e.id === idConciliacao && e.acao === "conciliar");
  if (i < 0) throw new Error("conciliação não encontrada");
  if (log[i].desfeitaEm) throw Object.assign(new Error("já desfeita"), { codigo: "JA_DESFEITA" });
  log[i] = Object.freeze({ ...log[i], desfeitaEm: em });
  log.push(Object.freeze({ id, em, acao: "desfazer", desfaz: idConciliacao, transacao: log[i].transacao }));
  return operacoesOriginais.filter((o) => log[i].operacoes.includes(o.idempotencia)).map(inversa);
}

export const conciliacoesPorRegra = (log, regraId) => log.filter((e) => e.acao === "conciliar" && e.regra && e.regra.id === regraId);
