// =========================================================
// INTEGRAÇÃO BANCÁRIA — modelo normalizado (Bank Connect 001, etapa B1)
// Formato único que o resto da Savia enxerga, venha o dado da Plaid ou de
// qualquer outro provedor no futuro. Sem rede, sem DOM: roda no navegador,
// no Node (testes) e no Deno (Edge Functions, etapa B3).
//
// Regras:
//  - Desconhecido é null, nunca 0. Um campo que o banco não informou continua
//    desconhecido até alguém informar.
//  - Valor de transação do ponto de vista da pessoa: positivo = entrou,
//    negativo = saiu. A conversão do sinal de cada provedor fica no provedor.
//  - Toda entidade tem identificador externo e chave estável
//    (provedor + conexão + id externo) para nunca importar duas vezes.
//  - Moeda é dado (ISO 4217), nunca presumida.
// =========================================================

export const TIPOS_CONTA = ["corrente", "poupanca", "cartao", "emprestimo", "investimento", "outro"];
// Contas cujo saldo é dinheiro da pessoa (entram em "Nos bancos"). Cartão e empréstimo são dívida.
export const TIPOS_DINHEIRO = ["corrente", "poupanca"];

export const r2 = (v) => Math.round(v * 100) / 100;

// Número conhecido ou null (nunca transforma ausência em zero)
export function numeroOuNulo(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? r2(n) : null;
}

// Moeda ISO 4217 em maiúsculas ou null
export function moedaOuNula(m) {
  const s = String(m || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : null;
}

// Data ISO (AAAA-MM-DD) ou null
export function dataOuNula(d) {
  const s = String(d || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

export const texto = (t, max = 140) => {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};

// Chave estável de qualquer registro externo
export function chave(provedor, conexao, idExterno) {
  if (!provedor || !conexao || !idExterno) throw new Error("chave externa incompleta");
  return `${provedor}:${conexao}:${idExterno}`;
}

function exigir(cond, msg) { if (!cond) throw new Error(msg); }

// ---------- Conta externa ----------
// saldo: corrente/poupança → dinheiro; cartão/empréstimo → dívida (quanto devo).
// creditoDisponivel nunca é dinheiro disponível.
export function contaExterna(c) {
  exigir(c && c.provedor && c.conexao && c.idExterno, "conta externa sem identificação");
  const tipo = TIPOS_CONTA.includes(c.tipo) ? c.tipo : "outro";
  const divida = tipo === "cartao" || tipo === "emprestimo";
  return Object.freeze({
    provedor: c.provedor,
    conexao: c.conexao,
    idExterno: String(c.idExterno),
    chave: chave(c.provedor, c.conexao, c.idExterno),
    tipo,
    subtipo: texto(c.subtipo, 40),
    nome: texto(c.nome, 80),
    final: c.final ? String(c.final).replace(/\D/g, "").slice(-4) || null : null,
    moeda: moedaOuNula(c.moeda),
    // dinheiro (só corrente/poupança/outro)
    saldoAtual: divida ? null : numeroOuNulo(c.saldoAtual),
    saldoDisponivel: divida ? null : numeroOuNulo(c.saldoDisponivel),
    // dívida (cartão/empréstimo): valor devido, positivo
    divida: divida ? numeroOuNulo(c.divida) : null,
    limite: numeroOuNulo(c.limite),
    creditoDisponivel: tipo === "cartao" ? numeroOuNulo(c.creditoDisponivel) : null,
    saldoEm: c.saldoEm || null,
  });
}

// ---------- Transação ----------
export function transacao(t) {
  exigir(t && t.provedor && t.conexao && t.idExterno && t.conta, "transação sem identificação");
  const valor = numeroOuNulo(t.valor);
  exigir(valor !== null, "transação sem valor");
  return Object.freeze({
    provedor: t.provedor,
    conexao: t.conexao,
    idExterno: String(t.idExterno),
    chave: chave(t.provedor, t.conexao, t.idExterno),
    conta: String(t.conta), // id externo da conta
    data: dataOuNula(t.data),
    dataAutorizada: dataOuNula(t.dataAutorizada),
    valor, // + entrou · − saiu
    moeda: moedaOuNula(t.moeda),
    descricao: texto(t.descricao),
    estabelecimento: texto(t.estabelecimento, 80),
    categoriaProvedor: texto(t.categoriaProvedor, 60),
    pendente: !!t.pendente,
    // id externo da pendente que esta transação confirmou (pendente → confirmada)
    idPendenteOrigem: t.idPendenteOrigem ? String(t.idPendenteOrigem) : null,
  });
}

// ---------- Passivo de cartão (fatura, mínimo, vencimento…) ----------
// Cada campo pode ser null: a instituição nem sempre informa.
export function passivoCartao(p) {
  exigir(p && p.provedor && p.conexao && p.conta, "passivo sem identificação");
  return Object.freeze({
    provedor: p.provedor,
    conexao: p.conexao,
    conta: String(p.conta),
    saldoUltimaFatura: numeroOuNulo(p.saldoUltimaFatura),
    dataUltimaFatura: dataOuNula(p.dataUltimaFatura),
    minimo: numeroOuNulo(p.minimo),
    vencimento: dataOuNula(p.vencimento),
    aprs: Array.isArray(p.aprs) ? p.aprs.map((a) => Object.freeze({ tipo: texto(a.tipo, 40), percentual: numeroOuNulo(a.percentual) })) : [],
    ultimoPagamento: p.ultimoPagamento && (p.ultimoPagamento.valor != null || p.ultimoPagamento.data)
      ? Object.freeze({ valor: numeroOuNulo(p.ultimoPagamento.valor), data: dataOuNula(p.ultimoPagamento.data) }) : null,
    emAtraso: p.emAtraso === true ? true : p.emAtraso === false ? false : null,
    atualizadoEm: p.atualizadoEm || null,
  });
}

// Lote de sincronização incremental (independe do provedor)
export function loteSync(l) {
  return Object.freeze({
    conexao: l.conexao,
    cursorAnterior: l.cursorAnterior ?? null,
    proximoCursor: l.proximoCursor ?? null,
    adicionadas: Object.freeze([...(l.adicionadas || [])]),
    modificadas: Object.freeze([...(l.modificadas || [])]),
    removidas: Object.freeze([...(l.removidas || [])].map(String)), // ids externos
  });
}

// Diferença entre datas ISO, em dias (b − a)
export function dias(a, b) {
  const da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const db = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((db - da) / 86400000);
}
