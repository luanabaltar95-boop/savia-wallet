// =========================================================
// Histórico das decisões bancárias no servidor × carteira (B6.2).
// Sem DOM e sem rede: recebe o "serviço" (o de verdade ou um falso nos testes).
//
// Regras:
// · A carteira é a fonte única e é gravada primeiro (neste aparelho, e enviada pelo sync).
// · O histórico do servidor é o rastro auditável. Tudo que falta mandar fica MARCADO na própria
//   carteira (persistente: sobrevive a fechar o app, perder a rede, sessão expirada, trocar de aparelho).
// · Reenviar é idempotente: o servidor tem uma conciliação válida por transação; "já existe" (23505)
//   adota o registro. Mesma decisão = um registro só; decisão diferente = DIVERGENTE (para revisar).
// · Decisão automática por regra: o SERVIDOR confere a regra antes; sem o aval dele, nada é automático.
// · Uma conferência só aparece como concluída quando o histórico confere ("ok").
// =========================================================

const lista = (state) => (Array.isArray(state.conciliacoes) ? state.conciliacoes : []);
const atualizar = (state, id, campos) => { state.conciliacoes = lista(state).map((c) => (c.id === id ? { ...c, ...campos } : c)); };

// Tipos da carteira que o histórico do servidor não tem com o mesmo nome (sem migração extra)
const TIPOS_SERVIDOR = new Set(["entrada", "pagamento_conta", "pagamento_fatura", "transferencia_interna", "compra_cartao", "gasto", "ignorada",
  "pagamento_processando", "pagamento_confirmado", "pagamento_cartao_devolvido", "reembolso_compra", "estorno_comercial", "transferencia_revertida",
  "pendente_removida", "transacao_cancelada"]);
export function tipoServidor(c) {
  if (TIPOS_SERVIDOR.has(c.tipo)) return c.tipo;
  if (c.tipo === "juros_taxas") return c.alvo && c.alvo.tipo === "cartao" ? "compra_cartao" : "gasto";
  if (c.tipo === "ja_registrado") return c.alvo && c.alvo.tipo === "gasto" ? "gasto" : "pagamento_conta";
  if (c.tipo === "assinatura_no_cartao") return "compra_cartao";
  return "ignorada";
}
function alvoServidor(c) {
  let alvo = c.alvo && c.alvo.id != null && ["entrada", "conta", "cartao", "banco", "transferencia"].includes(c.alvo.tipo) ? c.alvo : null;
  // 2ª parte de uma entrada e devolução: sem período (o "um por período" é da decisão original)
  if (alvo && (c.ops || []).some((o) => o.tipo === "somar_entrada" || o.tipo === "registrar_devolucao")) alvo = { tipo: alvo.tipo, id: alvo.id };
  return alvo;
}

// Conferências que não vão ao servidor: demonstração, herança (o servidor move sozinho), sem transação real
const soLocal = (c) => !c.linha || c.por === "heranca";

// "ok" · "pendente" (falta gravar) · "desfazer_pendente" (desfeita aqui, ativa lá) · "divergente" (outro aparelho decidiu diferente) · "local"
export function estadoHistorico(c) {
  if (soLocal(c)) return "local";
  if (c.desfeitaEm) return c.servidor && !c.desfeitaNoServidor ? "desfazer_pendente" : "ok";
  if (c.divergente) return "divergente";
  return c.servidor ? "ok" : "pendente";
}
export function pendencias(state) {
  const p = { pendente: 0, desfazer_pendente: 0, divergente: 0 };
  lista(state).forEach((c) => { const e = estadoHistorico(c); if (e in p) p[e]++; });
  return { ...p, total: p.pendente + p.desfazer_pendente + p.divergente };
}

// Grava uma conferência no histórico. Nunca lança; devolve { ok, estado }.
export async function registrar(state, id, svc) {
  const c = lista(state).find((x) => x.id === id);
  if (!c) return { ok: false, estado: "nao_encontrada" };
  const e = estadoHistorico(c);
  if (e === "desfazer_pendente") return desfazerNoServidor(state, id, svc);
  if (e !== "pendente") return { ok: e !== "divergente", estado: e };
  const s = await svc.registrarConciliacao(c.linha, tipoServidor(c), alvoServidor(c), (c.ops || []).map((o) => o.idempotencia)).catch(() => ({ ok: false }));
  if (!s || !s.ok || !s.id) { atualizar(state, id, { tentativas: (c.tentativas || 0) + 1, ultimaTentativa: Date.now() }); return { ok: false, estado: "pendente" }; }
  const divergente = !!(s.jaExistia && s.tipoExistente && s.tipoExistente !== tipoServidor(c));
  atualizar(state, id, { servidor: s.id, divergente, ...(s.jaExistia ? { adotado: true } : {}) });
  return { ok: !divergente, estado: divergente ? "divergente" : "ok" };
}

// Desfeita na carteira: marca no servidor. Persistente até conseguir. "Já desfeita" (P0002) conta como feito.
export async function desfazerNoServidor(state, id, svc) {
  const c = lista(state).find((x) => x.id === id);
  if (!c || !c.desfeitaEm) return { ok: false, estado: "nao_encontrada" };
  if (!c.servidor || c.desfeitaNoServidor) return { ok: true, estado: "ok" };
  const s = await svc.desfazerConciliacaoServidor(c.servidor).catch(() => ({ ok: false }));
  if (!s || (!s.ok && s.codigo !== "P0002")) { atualizar(state, id, { tentativas: (c.tentativas || 0) + 1, ultimaTentativa: Date.now() }); return { ok: false, estado: "desfazer_pendente" }; }
  atualizar(state, id, { desfeitaNoServidor: true });
  return { ok: true, estado: "ok" };
}

// Reenvia tudo que está pendente (ao abrir Bancos, ao voltar a rede, depois de entrar de novo)
export async function reconciliarHistorico(state, svc) {
  let feitos = 0, falhas = 0;
  for (const c of [...lista(state)]) {
    const e = estadoHistorico(c);
    if (e !== "pendente" && e !== "desfazer_pendente") continue;
    const r = e === "pendente" ? await registrar(state, c.id, svc) : await desfazerNoServidor(state, c.id, svc);
    if (r.ok) feitos++; else if (r.estado !== "divergente") falhas++;
  }
  return { feitos, falhas, ...pendencias(state) };
}

// Regra: o servidor confere ANTES. Devolve { ok, id } ou { ok:false, motivo } — sem o aval, não é automático.
export async function autorizarPorRegra(dec, svc) {
  if (!dec.tx || !dec.tx.linha || !dec.regra || !dec.regra.id || !dec.alvo || !dec.alvo.periodo) return { ok: false, motivo: "sem_dados" };
  const s = await svc.conciliarPorRegra(dec.tx.linha, dec.regra.id, dec.alvo.periodo, (dec.operacoes || []).map((o) => o.idempotencia)).catch(() => ({ ok: false, codigo: "REDE" }));
  if (s && s.ok && s.id) return { ok: true, id: s.id };
  return { ok: false, motivo: (s && s.codigo) || "RECUSADA" };
}
