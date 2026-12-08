// =========================================================
// REGRAS DE AUTOMAÇÃO (nível 2) — movimentos recorrentes reconhecidos sem
// pedir confirmação toda vez, SÓ com regra criada/autorizada pela pessoa.
// Ex.: "depósito de ~US$ 1.100 no Citibank, perto de sexta = meu salário".
//
// Garantias:
//  - Opcional: sem regra ativa, nada é automático.
//  - Reversível: desativar a regra para; cada conciliação automática tem desfazer.
//  - Auditável: toda decisão automática leva o id e a versão da regra.
//  - Sem duplicar: se o alvo do período já foi conciliado (ex.: segundo depósito
//    igual na mesma semana), a regra NÃO concilia de novo — vira confirmação.
//  - Conservadora: pendente, moeda diferente, valor fora da tolerância ou mais
//    de uma regra/alvo possível → não automatiza.
// Sem aprendizado: regra é um critério explícito, não um modelo.
// =========================================================
import { r2, dias } from "./modelo.js";
import { operacao } from "./operacoes.js";

export const TIPOS_REGRA = Object.freeze(["entrada", "conta"]);

export function criarRegra(r) {
  if (r.autorizadaPelaPessoa !== true) throw new Error("regra precisa de autorização explícita da pessoa");
  if (!TIPOS_REGRA.includes(r.tipo)) throw new Error("tipo de regra inválido");
  if (!r.conta || !r.alvo || !r.alvo.id) throw new Error("regra sem conta ou alvo");
  if (!Number.isFinite(r.valor) || r.valor <= 0) throw new Error("regra sem valor");
  if (!/^[A-Z]{3}$/.test(r.moeda || "")) throw new Error("regra sem moeda");
  return Object.freeze({
    id: r.id, versao: r.versao || 1, ativa: true, tipo: r.tipo,
    conta: String(r.conta), alvo: Object.freeze({ tipo: r.tipo, id: r.alvo.id }),
    valor: r2(r.valor), tolerancia: r2(r.tolerancia ?? Math.max(1, r.valor * 0.01)), moeda: r.moeda,
    janela: Object.freeze({ antes: r.janela?.antes ?? 3, depois: r.janela?.depois ?? 3 }),
    descricaoContem: r.descricaoContem ? String(r.descricaoContem).toLowerCase() : null,
    criadaEm: r.criadaEm || null, criadaPor: "pessoa",
  });
}

export const desativarRegra = (regra, em = null) => Object.freeze({ ...regra, ativa: false, desativadaEm: em, versao: regra.versao + 1 });
export const reativarRegra = (regra) => Object.freeze({ ...regra, ativa: true, desativadaEm: null, versao: regra.versao + 1 });

// Sugere uma regra a partir de uma conciliação confirmada (a pessoa ainda precisa autorizar)
export function propostaDeRegra(tx, decisao) {
  if (!decisao.alvo || !["entrada", "conta"].includes(decisao.alvo.tipo)) return null;
  return { tipo: decisao.alvo.tipo, conta: tx.conta, alvo: { id: decisao.alvo.id }, valor: Math.abs(tx.valor), moeda: tx.moeda, autorizadaPelaPessoa: false };
}

// → { decisao } quando automatiza; { aviso } quando uma regra casaria mas não é seguro; {} caso contrário
export function avaliarRegras(tx, regras, ctx) {
  if (tx.pendente || !tx.data || !tx.moeda) return {};
  const ja = ctx.conciliados || new Set();
  const casam = regras.filter((r) => r.ativa && r.conta === tx.conta && r.moeda === tx.moeda &&
    Math.abs(Math.abs(tx.valor) - r.valor) <= r.tolerancia &&
    (r.tipo === "entrada" ? tx.valor > 0 : tx.valor < 0) &&
    (!r.descricaoContem || String(tx.descricao || "").toLowerCase().includes(r.descricaoContem) || String(tx.estabelecimento || "").toLowerCase().includes(r.descricaoContem)));
  if (!casam.length) return {};
  if (casam.length > 1) return { aviso: "mais de uma regra serve para este movimento" };
  const r = casam[0];
  const lista = r.tipo === "entrada" ? ctx.entradas || [] : ctx.contas || [];
  const ocorrencias = lista.filter((x) => x.id === r.alvo.id && (x.data || x.vence) &&
    (() => { const d = dias(x.data || x.vence, tx.data); return d >= -r.janela.antes && d <= r.janela.depois; })());
  if (!ocorrencias.length) {
    // alvo do período já conciliado (estaria em ctx.conciliados) → não concilia duas vezes
    const conciliado = [...ja].some((k) => k.startsWith(`${r.tipo}:${r.alvo.id}@`) || k === `${r.tipo}:${r.alvo.id}`);
    return conciliado ? { aviso: "este alvo já foi conciliado neste período (possível duplicidade)" } : {};
  }
  if (ocorrencias.length > 1) return { aviso: "mais de uma ocorrência do alvo na janela" };
  const o = ocorrencias[0];
  const alvo = { tipo: r.tipo, id: o.id, periodo: o.periodo };
  if (ja.has(`${alvo.tipo}:${alvo.id}${alvo.periodo ? `@${alvo.periodo}` : ""}`)) return { aviso: "este alvo já foi conciliado neste período (possível duplicidade)" };
  const op = r.tipo === "entrada"
    ? operacao("confirmar_entrada", { alvo, valor: tx.valor, data: tx.data }, tx)
    : operacao("marcar_paga", { alvo, valor: Math.abs(tx.valor), data: tx.data }, tx);
  return { decisao: { nivel: "automatica", tipo: r.tipo === "entrada" ? "entrada" : "pagamento_conta", alvo, motivo: `regra ${r.id}`, regra: { id: r.id, versao: r.versao }, operacoes: [op] } };
}
