// =========================================================
// CONFERIR MOVIMENTOS (B5) — dentro de Minhas contas › Bancos, abaixo dos bancos conectados.
// O banco informa, eu decido. Cada movimento do banco vira:
//   · feito sozinho  — confirmação do banco de algo que eu já liguei (pendente → confirmada)
//                      ou regra que eu autorizei. Sempre com Desfazer.
//   · sugestão       — 1 toque ("Confirmar"), ou "Outra coisa".
//   · pergunta       — quando é ambíguo ou pode mudar uma dívida (pagamento devolvido,
//                      pendente que sumiu, cancelada, estorno). Nada muda sem eu responder.
//   · esperando      — pendente que não é de nenhum compromisso: só aguarda o banco.
// Aplicar = core/conciliar.js (os mesmos registros do app). Servidor = só histórico (bank_conciliar).
// =========================================================
import { esc, toast } from "../components/ui.js";
import { money, diaMes } from "../core/format.js";
import { fromISO, toISO, semanaAberta, pagamentoSeguinte } from "../core/calendar.js";
import { invalidate } from "../core/plan.js";
import { aplicarDecisao, ignorar, desfazerConciliacao } from "../core/conciliar.js";
import { confirmarSaida } from "../core/estadoPagamento.js";
import { registrarDevolucao } from "../core/devolucoes.js";
import { operacao } from "../integracao/operacoes.js";
import { transacaoDaLinha, contextoCarteira, decidirMovimento, infoDoAlvo, agrupar } from "../integracao/contexto.js";
import { demonstracao, servico } from "../integracao/servico.js";

// Tipos que o servidor (0015) aceita no histórico
const TIPOS_SERVIDOR = new Set(["entrada", "pagamento_conta", "pagamento_fatura", "transferencia_interna", "compra_cartao", "gasto", "ignorada",
  "pagamento_processando", "pagamento_confirmado", "pagamento_cartao_devolvido", "reembolso_compra", "estorno_comercial", "transferencia_revertida", "pendente_removida", "transacao_cancelada"]);
const ROTULO = {
  entrada: "Entrada", pagamento_conta: "Pagamento", pagamento_fatura: "Pagamento da fatura", transferencia_interna: "Transferência", compra_cartao: "Compra no cartão",
  gasto: "Gasto", pagamento_processando: "Processando", pagamento_confirmado: "Pagamento confirmado", pagamento_cartao_devolvido: "Pagamento devolvido",
  reembolso_compra: "Reembolso", estorno_comercial: "Estorno", transferencia_revertida: "Transferência revertida", pendente_removida: "Pendente sumiu",
  transacao_cancelada: "Cancelada", ignorada: "Ignorado", entrada_nao_prevista: "Entrada", credito_cartao: "Crédito no cartão",
};
const nomeTx = (tx) => esc(tx.estabelecimento || tx.descricao || "Movimento");
const valorTx = (v) => `${v < 0 ? "− " : "+ "}${money(Math.abs(v), true)}`;

const est = (ctx) => (ctx.conferir ??= { aberto: null, mais: false, auto: new Set() });

// Decisões do momento (recalculadas a cada desenho; só leitura)
export function decisoes(ctx) {
  const d = ctx.bank && ctx.bank.dados;
  if (!d || !d.linhasTx) return null;
  invalidate(ctx.state);
  const txs = d.linhasTx.map(transacaoDaLinha);
  const c = contextoCarteira(ctx.seed, ctx.state, { contas: d.contas, transacoes: txs });
  const revisadas = ctx.state.revisoesBanco || {};
  const lista = txs.map((t) => decidirMovimento(ctx.state, t, c)).filter((x) => !revisadas[x.chave]);
  return { contexto: c, lista, grupos: agrupar(lista) };
}

// Quantos precisam de mim (para a Hoje e o título)
export function pendentesDeConferir(ctx) {
  const r = decisoes(ctx);
  return r ? r.grupos.sugeridas.length + r.grupos.perguntas.length : 0;
}

// ---------- Aplicar (carteira) + histórico (servidor) ----------
async function aplicar(ctx, dec, extra = {}, { silencioso = false } = {}) {
  const r0 = decisoes(ctx);
  const info = { ...infoDoAlvo(r0.contexto, dec), isoRegistro: toISO(semanaAberta(ctx.state)), ...(extra.info || {}) };
  const r = aplicarDecisao(ctx.seed, ctx.state, { ...dec, ...extra }, info);
  if (!r.ok) { if (!silencioso) toast(r.erro === "ALVO_JA_CONCILIADO" ? "Esse compromisso já foi conferido com outro movimento." : "Não consegui aplicar. Nada mudou."); return null; }
  if (r.repetida) return r.conciliacao;
  const c = r.conciliacao;
  // Histórico no servidor: a confirmada que herdou a pendente já foi movida pela sincronização
  if (dec.tx.linha && dec.por !== "heranca" && !demonstracao()) {
    const tipo = TIPOS_SERVIDOR.has(c.tipo) ? c.tipo : "ignorada";
    const s = await servico().registrarConciliacao(dec.tx.linha, tipo, c.alvo && c.alvo.id != null ? c.alvo : null, c.ops.map((o) => o.idempotencia)).catch(() => ({ ok: false }));
    if (s && s.ok) ctx.state.conciliacoes = ctx.state.conciliacoes.map((x) => (x.id === c.id ? { ...x, servidor: s.id } : x));
  }
  ctx.persist();
  if (!silencioso) toast(MSG[c.tipo] || "Conferido", { acao: "Desfazer", aoTocar: () => desfazer(ctx, c.id) });
  return c;
}
const MSG = { entrada: "Entrada confirmada", pagamento_conta: "Conta marcada como paga", pagamento_confirmado: "Saiu da conta ✓", pagamento_processando: "Processando: dinheiro reservado",
  compra_cartao: "Compra registrada no cartão", gasto: "Gasto registrado", pagamento_fatura: "Pagamento da fatura registrado", transferencia_interna: "Transferência registrada",
  reembolso_compra: "Reembolso registrado", estorno_comercial: "Estorno registrado", transferencia_revertida: "Transferência desfeita", pagamento_cartao_devolvido: "Devolução registrada", ignorada: "Ignorado" };

async function desfazer(ctx, id) {
  const c = (ctx.state.conciliacoes || []).find((x) => x.id === id);
  const r = desfazerConciliacao(ctx.state, id);
  if (!r.ok) { toast(r.erro === "JA_REPAGA" ? "Já paguei de novo: desfaça esse pagamento antes." : "Não consegui desfazer."); return; }
  if (c && c.servidor && !demonstracao()) await servico().desfazerConciliacaoServidor(c.servidor).catch(() => null);
  ctx.persist(); ctx.rerender(); toast("Desfeito");
}

// Feitos sozinhos: confirmação do banco de uma ligação minha ou regra autorizada (sempre com Desfazer)
export async function aplicarAutomaticas(ctx) {
  const r = decisoes(ctx);
  if (!r) return 0;
  let n = 0;
  for (const d of r.grupos.automaticas) if (await aplicar(ctx, d, {}, { silencioso: true })) n++;
  if (n) { ctx.rerender(); toast(n === 1 ? "1 movimento conferido pelo banco" : `${n} movimentos conferidos pelo banco`); }
  return n;
}

// ---------- HTML ----------
function linha(ctx, d) {
  const tx = d.tx, s = est(ctx);
  const aberto = s.aberto === d.chave;
  const sub = `${tx.data ? diaMes(fromISO(tx.data)) : ""}${tx.pendente ? " · pendente" : ""}${d.motivo ? ` · ${esc(d.motivo)}` : ""}`;
  return `<li class="cm-linha ${d.nivel}">
    <div class="cm-txt"><b>${nomeTx(tx)}</b><small>${sub}</small></div>
    <b class="num cm-val ${tx.valor > 0 ? "entra" : ""}">${valorTx(tx.valor)}</b>
    <div class="cm-acoes">${acoes(ctx, d, aberto)}</div>
  </li>`;
}

function acoes(ctx, d, aberto) {
  const k = esc(d.chave);
  if (d.nivel === "sugerida") return `<button type="button" class="btn mini primary" data-cm-ok="${k}">${d.tipo === "pagamento_processando" ? "Processando" : "Confirmar"}</button>
    <button type="button" class="link" data-cm-outra="${k}" aria-expanded="${aberto}">outra coisa</button>${aberto ? outras(d) : ""}`;
  if (d.tipo === "pagamento_cartao_devolvido") return d.operacoes.length
    ? `<button type="button" class="btn mini" data-cm-devolvido="${k}">Sim, foi devolvido</button><button type="button" class="link" data-cm-ignorar="${k}">não</button>`
    : `<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.tipo === "pendente_removida" && d.alvo) return `<button type="button" class="btn mini" data-cm-manter="${k}">Continua processando</button>
    <button type="button" class="link" data-cm-cancelado="${k}">foi cancelado</button><button type="button" class="link" data-cm-saiu="${k}">já saiu</button>`;
  if (d.tipo === "transacao_cancelada" && d.conciliacao) return `<button type="button" class="btn mini" data-cm-manter="${k}">Manter</button><button type="button" class="link" data-cm-desfazer-c="${esc(d.conciliacao.id)}">desfazer a conferência</button>`;
  if (d.candidatos && d.candidatos.length > 1) return `${d.candidatos.slice(0, 3).map((id) => `<button type="button" class="link" data-cm-escolher="${k}" data-id="${esc(id)}">é ${esc(nomeCandidato(ctx, d, id))}</button>`).join("")}<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  // Crédito sem previsão: pode ser reembolso (nunca renda sem eu dizer)
  if ((d.tipo === "entrada_nao_prevista" || d.tipo === "credito_cartao") && d.tx.valor > 0) return `<button type="button" class="btn mini" data-cm-reembolso="${k}">É reembolso</button><button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.operacoes.length) return `<button type="button" class="btn mini" data-cm-ok="${k}">${d.tipo === "gasto" ? "Registrar gasto" : "Sim"}</button><button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.tipo === "conta_nao_vinculada") return `<span class="hint">Ligue a conta acima</span>`;
  return `<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
}
const outras = (d) => `<span class="cm-outras">${d.tx.valor < 0 ? `<button type="button" class="link" data-cm-gasto="${esc(d.chave)}">é um gasto</button>` : ""}<button type="button" class="link" data-cm-ignorar="${esc(d.chave)}">ignorar</button></span>`;

function nomeCandidato(ctx, d, id) {
  const c = decisoes(ctx).contexto;
  const x = (d.tx.valor > 0 ? c.entradas : c.planejadas).find((y) => y.id === id);
  return x ? x.nome : id;
}

export function secaoConferirHtml(ctx) {
  const r = decisoes(ctx);
  if (!r || !r.lista.length) return "";
  if (!r.grupos.sugeridas.length && !r.grupos.perguntas.length && !r.grupos.pendentes.length && !r.grupos.feitas.length && !r.grupos.semLigacao.length) return "";
  const g = r.grupos, s = est(ctx);
  const precisam = [...g.perguntas, ...g.sugeridas];
  const visiveis = s.mais ? precisam : precisam.slice(0, 6);
  const feitas = g.feitas.filter((d) => d.conciliacao).slice(0, 12);
  return `<section class="card cm-card" id="conferir" aria-labelledby="cm-tit">
    <div class="bc-topo"><h2 id="cm-tit">Conferir movimentos</h2><span class="chip ${precisam.length ? "part" : "ok"}">${precisam.length ? `${precisam.length} para conferir` : "em dia ✓"}</span></div>
    ${precisam.length ? `<p class="hint">O banco informa; eu decido. Nada muda na minha carteira sem confirmar.</p>
      ${g.sugeridas.length > 1 ? `<button type="button" class="btn block" data-cm-todas>Confirmar as ${g.sugeridas.length} sugestões</button>` : ""}
      <ul class="cm-lista">${visiveis.map((d) => linha(ctx, d)).join("")}</ul>
      ${precisam.length > visiveis.length ? `<button type="button" class="link" data-cm-mais>Ver mais ${precisam.length - visiveis.length}</button>` : ""}` : `<p class="hint">Todos os movimentos do banco estão conferidos.</p>`}
    ${g.semLigacao.length ? `<p class="hint cm-fora">${g.semLigacao.length} ${g.semLigacao.length === 1 ? "movimento de conta" : "movimentos de contas"} que não liguei ${g.semLigacao.length === 1 ? "fica" : "ficam"} de fora. Para conferir, ligo a conta acima.</p>` : ""}
    ${g.pendentes.length ? `<details class="cm-dobra"><summary>Esperando o banco <span class="cont">${g.pendentes.length}</span></summary>
      <ul class="cm-lista">${g.pendentes.map((d) => `<li class="cm-linha"><div class="cm-txt"><b>${nomeTx(d.tx)}</b><small>pendente · entra quando o banco confirmar</small></div><b class="num cm-val">${valorTx(d.tx.valor)}</b></li>`).join("")}</ul></details>` : ""}
    ${feitas.length ? `<details class="cm-dobra"><summary>Já conferidos <span class="cont">${g.feitas.length}</span></summary>
      <ul class="cm-lista">${feitas.map((d) => `<li class="cm-linha"><div class="cm-txt"><b>${nomeTx(d.tx)}</b><small>${esc(ROTULO[d.conciliacao.tipo] || "Conferido")}${d.conciliacao.por === "heranca" ? " · confirmado pelo banco" : d.conciliacao.por === "regra" ? " · regra" : ""}</small></div>
        <b class="num cm-val">${valorTx(d.tx.valor)}</b><div class="cm-acoes"><button type="button" class="link" data-cm-desfazer-c="${esc(d.conciliacao.id)}">desfazer</button></div></li>`).join("")}</ul></details>` : ""}
  </section>`;
}

// ---------- Comportamento ----------
export function bindConferir(root, ctx) {
  const s = est(ctx);
  const acha = (k) => (decisoes(ctx)?.lista || []).find((d) => d.chave === k);
  const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el)));
  const depois = () => { s.aberto = null; ctx.rerender(); };
  on("[data-cm-ok]", async (el) => { const d = acha(el.dataset.cmOk); if (d) { await aplicar(ctx, d); depois(); } });
  on("[data-cm-todas]", async () => {
    const lista = decisoes(ctx).grupos.sugeridas;
    let n = 0;
    for (const d of lista) if (await aplicar(ctx, d, {}, { silencioso: true })) n++;
    depois(); toast(`${n} movimentos conferidos`);
  });
  on("[data-cm-outra]", (el) => { s.aberto = s.aberto === el.dataset.cmOutra ? null : el.dataset.cmOutra; ctx.rerender(); });
  on("[data-cm-mais]", () => { s.mais = true; ctx.rerender(); });
  on("[data-cm-ignorar]", async (el) => {
    const d = acha(el.dataset.cmIgnorar); if (!d) return;
    if (d.conciliacao) { revisar(ctx, d.chave); return depois(); }
    const r = ignorar(ctx.seed, ctx.state, d.tx);
    if (r.ok) { ctx.persist(); toast("Ignorado: não muda a carteira", { acao: "Desfazer", aoTocar: () => desfazer(ctx, r.conciliacao.id) }); }
    depois();
  });
  on("[data-cm-gasto]", async (el) => {
    const d = acha(el.dataset.cmGasto); if (!d) return;
    const vinc = decisoes(ctx).contexto.vinculos[d.tx.conta] || {};
    const alvo = { tipo: vinc.tipo === "cartao" ? "cartao" : "banco", id: vinc.id };
    const op = operacao(vinc.tipo === "cartao" ? "registrar_compra_cartao" : "registrar_gasto", { alvo, valor: Math.abs(d.tx.valor), data: d.tx.data, descricao: d.tx.estabelecimento || d.tx.descricao }, d.tx);
    await aplicar(ctx, { ...d, tipo: vinc.tipo === "cartao" ? "compra_cartao" : "gasto", alvo, operacoes: [op] });
    depois();
  });
  on("[data-cm-reembolso]", async (el) => {
    const d = acha(el.dataset.cmReembolso); if (!d) return;
    const vinc = decisoes(ctx).contexto.vinculos[d.tx.conta] || {};
    const alvo = { tipo: vinc.tipo === "cartao" ? "cartao" : "banco", id: vinc.id };
    await aplicar(ctx, { ...d, tipo: "reembolso_compra", alvo, operacoes: [operacao("registrar_reembolso", { alvo, valor: d.tx.valor, data: d.tx.data }, d.tx)] });
    depois();
  });
  on("[data-cm-escolher]", async (el) => {
    const d = acha(el.dataset.cmEscolher); if (!d) return;
    const c = decisoes(ctx).contexto;
    const entrada = d.tx.valor > 0;
    const x = (entrada ? c.entradas : c.planejadas).find((y) => y.id === el.dataset.id);
    if (!x) return;
    const alvo = { tipo: entrada ? "entrada" : "conta", id: x.id, periodo: x.periodo };
    await aplicar(ctx, { ...d, tipo: entrada ? "entrada" : "pagamento_conta", alvo, operacoes: [operacao(entrada ? "confirmar_entrada" : "marcar_paga", { alvo, valor: Math.abs(d.tx.valor), data: d.tx.data }, d.tx)] });
    depois();
  });
  // Pagamento devolvido: SÓ com a minha confirmação; a obrigação volta no próximo ciclo (PE-003)
  on("[data-cm-devolvido]", async (el) => { const d = acha(el.dataset.cmDevolvido); if (d) { await aplicar(ctx, d, { confirmadoPelaPessoa: true, info: { destino: "proximo", motivo: "recusado" } }); depois(); } });
  // Pendente que sumiu: continua processando / foi cancelado / já saiu
  on("[data-cm-manter]", (el) => { revisar(ctx, el.dataset.cmManter); toast("Mantido como está"); depois(); });
  on("[data-cm-saiu]", (el) => {
    const d = acha(el.dataset.cmSaiu); if (!d || !d.alvo) return;
    if (confirmarSaida(ctx.state, d.alvo.periodo, d.alvo.id)) { revisar(ctx, d.chave); ctx.persist(); toast("Saiu da conta ✓"); }
    depois();
  });
  on("[data-cm-cancelado]", (el) => {
    const d = acha(el.dataset.cmCancelado); if (!d || !d.alvo) return;
    const info = infoDoAlvo(decisoes(ctx).contexto, d);
    const reg = toISO(semanaAberta(ctx.state));
    const p = ((ctx.state.pagos || {})[d.alvo.periodo] || {})[d.alvo.id];
    const r = registrarDevolucao(ctx.state, { iso: d.alvo.periodo, item: d.alvo.id, valor: Number((p || {}).valor) || 0, motivo: "cancelado", destino: "proximo",
      isoDestino: toISO(pagamentoSeguinte(fromISO(reg))), isoRegistro: reg, conta: info.conta, nome: info.nome });
    if (!r.ok) { toast("Não consegui registrar. Nada mudou."); return depois(); }
    revisar(ctx, d.chave); ctx.persist(); toast("Pagamento cancelado: a conta volta no próximo ciclo"); depois();
  });
  on("[data-cm-desfazer-c]", (el) => desfazer(ctx, el.dataset.cmDesfazerC));
}

// Marca um movimento como revisado (ex.: pendente que sumiu e eu mantive): não pergunta de novo
function revisar(ctx, chave) {
  ctx.state.revisoesBanco = { ...(ctx.state.revisoesBanco || {}), [chave]: Date.now() };
  ctx.persist();
}
