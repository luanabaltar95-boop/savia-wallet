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
import { aplicarDecisao, desfazerConciliacao } from "../core/conciliar.js";
import { confirmarSaida } from "../core/estadoPagamento.js";
import { registrarDevolucao } from "../core/devolucoes.js";
import { operacao } from "../integracao/operacoes.js";
import { propostaDeRegra } from "../integracao/regras.js";
import { transacaoDaLinha, regraDaLinha, contextoCarteira, decidirMovimento, infoDoAlvo, agrupar } from "../integracao/contexto.js";
import { demonstracao, servico } from "../integracao/servico.js";
import { registrar, desfazerNoServidor, reconciliarHistorico, autorizarPorRegra, estadoHistorico, pendencias } from "../integracao/historico.js";

const ROTULO = {
  entrada: "Entrada", pagamento_conta: "Pagamento", pagamento_fatura: "Pagamento da fatura", transferencia_interna: "Transferência", compra_cartao: "Compra no cartão",
  gasto: "Gasto", pagamento_processando: "Processando", pagamento_confirmado: "Pagamento confirmado", pagamento_cartao_devolvido: "Pagamento devolvido",
  reembolso_compra: "Reembolso", estorno_comercial: "Estorno", transferencia_revertida: "Transferência revertida", pendente_removida: "Pendente sumiu",
  transacao_cancelada: "Cancelada", ignorada: "Ignorado", entrada_nao_prevista: "Entrada", credito_cartao: "Crédito no cartão",
  assinatura_no_cartao: "Assinatura no cartão", juros_taxas: "Juros/tarifa", ja_registrado: "Já registrado",
  salario: "Salário", salario_diferente: "Salário", salario_variavel: "Salário", renda_extra: "Renda extra", reembolso: "Reembolso",
  juros_recebidos: "Rendimento", transferencia_propria: "Entre minhas contas", pagamento_cartao: "Pagamento de cartão", remessa_internacional: "Remessa internacional",
};
const CREDITO_SEM_PREVISAO = ["entrada_nao_prevista", "credito_cartao", "salario", "renda_extra", "reembolso", "juros_recebidos", "transferencia_propria"];
const nomeTx = (tx) => esc(tx.estabelecimento || tx.descricao || "Movimento");
const valorTx = (v) => `${v < 0 ? "− " : "+ "}${money(Math.abs(v), true)}`;

const est = (ctx) => (ctx.conferir ??= { aberto: null, mais: false, auto: new Set() });

// Decisões do momento (recalculadas a cada desenho; só leitura)
export function decisoes(ctx) {
  const d = ctx.bank && ctx.bank.dados;
  if (!d || !d.linhasTx) return null;
  invalidate(ctx.state);
  const txs = d.linhasTx.map(transacaoDaLinha);
  const c = contextoCarteira(ctx.seed, ctx.state, { contas: d.contas, transacoes: txs, regras: (d.regrasLinhas || []).map(regraDaLinha), conexoes: d.conexoes || [] });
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
  const real = dec.tx && dec.tx.linha && !demonstracao();
  // Regra automática: o SERVIDOR confere a regra e a transação ANTES. Sem o aval dele, nada acontece sozinho.
  let aval = null;
  if (dec.nivel === "automatica" && dec.regra && real) {
    aval = await autorizarPorRegra(dec, servico());
    if (!aval.ok) return null; // continua como sugestão; a pessoa decide
  }
  const r = aplicarDecisao(ctx.seed, ctx.state, { ...dec, ...extra }, info);
  if (!r.ok) {
    // O servidor aceitou a regra mas a carteira recusou: desfaz lá (ou guarda para desfazer depois)
    if (aval) await desfazerOrfa(ctx, aval.id);
    if (!silencioso) toast(ERRO[r.erro] || "Não consegui aplicar. Nada mudou.");
    return null;
  }
  if (r.repetida) return r.conciliacao;
  const c = r.conciliacao;
  if (aval) ctx.state.conciliacoes = ctx.state.conciliacoes.map((x) => (x.id === c.id ? { ...x, servidor: aval.id, origem: "regra" } : x));
  // 1º a carteira (fonte única): grava neste aparelho e agenda o envio. Só depois o histórico.
  ctx.persist();
  let h = { ok: true };
  if (real && dec.por !== "heranca" && !aval) { h = await registrar(ctx.state, c.id, servico()); ctx.persist(); }
  if (!silencioso) {
    // Só "concluído" quando o histórico confere; senão diz o que falta (e tenta de novo depois)
    const txt = h.ok ? MSG[c.tipo] || "Conferido" : h.estado === "divergente" ? "Salvo aqui, mas outro aparelho conferiu diferente: revise em Já conferidos" : `${MSG[c.tipo] || "Conferido"} neste aparelho · histórico do banco pendente`;
    toast(txt, { acao: "Desfazer", aoTocar: () => desfazer(ctx, c.id) });
  }
  return c;
}

// Conciliação aceita no servidor que não ficou na carteira: desfaz lá; se falhar, fica anotada (persistente)
async function desfazerOrfa(ctx, id) {
  const s = await servico().desfazerConciliacaoServidor(id).catch(() => ({ ok: false }));
  if (s && (s.ok || s.codigo === "P0002")) return;
  ctx.state.historicoOrfas = [...new Set([...(ctx.state.historicoOrfas || []), id])];
  ctx.persist();
}

// Recuperação (ao abrir Bancos, depois de entrar de novo, com a rede de volta): persistente e idempotente
export async function reenviarHistorico(ctx) {
  if (demonstracao()) return 0;
  const orfas = ctx.state.historicoOrfas || [];
  for (const id of orfas) {
    const s = await servico().desfazerConciliacaoServidor(id).catch(() => ({ ok: false }));
    if (s && (s.ok || s.codigo === "P0002")) ctx.state.historicoOrfas = (ctx.state.historicoOrfas || []).filter((x) => x !== id);
  }
  const r = await reconciliarHistorico(ctx.state, servico());
  if (r.feitos || orfas.length) ctx.persist();
  return r.feitos;
}

const ESTADO_HIST = { pendente: " · histórico do banco pendente", desfazer_pendente: " · desfazer pendente no banco", divergente: " · outro aparelho conferiu diferente: revisar" };
const MSG = { entrada: "Entrada confirmada", pagamento_conta: "Conta marcada como paga", pagamento_confirmado: "Saiu da conta ✓", pagamento_processando: "Processando: dinheiro reservado",
  compra_cartao: "Compra registrada no cartão", gasto: "Gasto registrado", pagamento_fatura: "Pagamento da fatura registrado", transferencia_interna: "Transferência registrada",
  reembolso_compra: "Reembolso registrado", estorno_comercial: "Estorno registrado", transferencia_revertida: "Transferência desfeita", pagamento_cartao_devolvido: "Devolução registrada", ignorada: "Ignorado: não muda a carteira",
  assinatura_no_cartao: "Ligado à assinatura (sem outra despesa)", juros_taxas: "Juros/tarifa registrados", ja_registrado: "Ligado ao que já registrei" };
const ERRO = { ALVO_JA_CONCILIADO: "Esse compromisso já foi conferido com outro movimento.", SEMANA_FECHADA: "Essa semana já foi fechada: não mudo valores dela por aqui.",
  MUDOU_DEPOIS: "Isso mudou depois da conferência (ex.: registrei outra coisa no pagamento). Desfaça a mudança mais nova antes.", JA_REPAGA: "Já paguei de novo: desfaça esse pagamento antes." };

async function desfazer(ctx, id) {
  const r = desfazerConciliacao(ctx.state, id);
  if (!r.ok) { toast(ERRO[r.erro] || "Não consegui desfazer. Nada mudou."); return; }
  ctx.persist();
  const h = demonstracao() ? { ok: true } : await desfazerNoServidor(ctx.state, id, servico());
  ctx.persist(); ctx.rerender();
  toast(h.ok ? "Desfeito" : "Desfeito neste aparelho · histórico do banco pendente");
}

// Feitos sozinhos: confirmação do banco de uma ligação minha ou regra autorizada (sempre com Desfazer)
export async function aplicarAutomaticas(ctx) {
  const r = decisoes(ctx);
  if (!r) return 0;
  await reenviarHistorico(ctx).catch(() => 0);
  let n = 0;
  for (const d of r.grupos.automaticas) if (await aplicar(ctx, d, {}, { silencioso: true })) n++;
  if (n) { ctx.rerender(); toast(n === 1 ? "1 movimento conferido pelo banco" : `${n} movimentos conferidos pelo banco`); }
  return n;
}

// ---------- Regras automáticas (nível 2): só com a minha autorização ----------
// Proposta: depois de eu confirmar o mesmo compromisso, pela mesma conta, 2+ vezes (recorrência)
export function propostaAtual(ctx) {
  const r = decisoes(ctx);
  if (!r) return null;
  const d = ctx.bank.dados;
  const porChave = new Map(d.linhasTx.map((l) => { const t = transacaoDaLinha(l); return [t.chave, t]; }));
  const minhas = (ctx.state.conciliacoes || []).filter((c) => !c.desfeitaEm && c.por === "pessoa" && c.alvo && ["entrada", "conta"].includes(c.alvo.tipo) && porChave.has(c.transacao));
  const hist = minhas.map((c) => ({ tx: porChave.get(c.transacao), alvo: c.alvo }));
  const recusadas = ctx.state.regrasRecusadas || {};
  const ativas = r.contexto.regras;
  for (const c of [...minhas].reverse()) {
    const tx = porChave.get(c.transacao);
    const p = propostaDeRegra(tx, { alvo: c.alvo }, hist);
    if (!p) continue;
    const chave = `${p.conta}|${p.tipo}|${p.alvo.id}`;
    if (recusadas[chave] || ativas.some((x) => x.conta === p.conta && x.tipo === p.tipo && x.alvo.id === p.alvo.id)) continue;
    const lista = p.tipo === "entrada" ? [...r.contexto.entradas, ...r.contexto.recebidas] : [...r.contexto.planejadas, ...r.contexto.pagamentos];
    const nome = (lista.find((x) => x.id === p.alvo.id) || {}).nome || p.alvo.id;
    const conta = (d.contas || []).find((x) => x.id === p.conta);
    return { ...p, chave, nome, contaNome: conta ? `${conta.nome || "Conta"}${conta.final ? ` ••${conta.final}` : ""}` : "conta do banco" };
  }
  return null;
}

function regrasHtml(ctx) {
  const d = ctx.bank && ctx.bank.dados;
  const linhas = (d && d.regrasLinhas) || [];
  const p = propostaAtual(ctx);
  const nomeAlvo = (l) => {
    const c = decisoes(ctx).contexto;
    const x = [...c.entradas, ...c.recebidas, ...c.planejadas, ...c.pagamentos].find((y) => y.id === l.alvo_id);
    return x ? x.nome : l.alvo_id;
  };
  return `${p ? `<div class="cm-proposta" role="group" aria-label="Regra automática">
      <p><b>Fazer isso sozinho daqui pra frente?</b></p>
      <p class="hint">Já confirmei ${p.vezes} vezes: <b>${esc(p.nome)}</b> em ${esc(p.contaNome)}, descrição com “${esc(p.descricaoContem)}”, ${money(p.valor, true)} (± ${money(p.tolerancia, true)}), ${p.moeda}, até 3 dias da data prevista.
      Se algo não bater (valor, descrição, data, já conferido), volta a me perguntar. Posso desligar quando quiser.</p>
      <div class="cm-acoes"><button type="button" class="btn mini primary" data-cm-regra-sim>Autorizo esta regra</button><button type="button" class="link" data-cm-regra-nao>agora não</button></div>
    </div>` : ""}
    ${linhas.length ? `<details class="cm-dobra"><summary>Regras automáticas <span class="cont">${linhas.filter((l) => l.ativa).length}</span></summary>
      <ul class="cm-lista">${linhas.map((l) => `<li class="cm-linha"><div class="cm-txt"><b>${esc(nomeAlvo(l))}</b><small>${l.tipo === "entrada" ? "entrada" : "conta"} · “${esc(l.descricao_contem || "—")}” · ${money(Number(l.valor), true)} ± ${money(Number(l.tolerancia), true)} · ${l.ativa ? "ligada" : "desligada"} · v${l.versao}</small></div>
        <div class="cm-acoes"><button type="button" class="link" data-cm-regra-ativa="${esc(l.id)}" data-ativa="${l.ativa ? "0" : "1"}">${l.ativa ? "desligar" : "religar"}</button></div></li>`).join("")}</ul></details>` : ""}`;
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
    <button type="button" class="link" data-cm-outra="${k}" aria-expanded="${aberto}">outra coisa</button>${aberto ? outras(d, ctx) : ""}`;
  if (d.tipo === "pagamento_cartao_devolvido") return d.operacoes.length
    ? `<button type="button" class="btn mini" data-cm-devolvido="${k}">Sim, foi devolvido</button><button type="button" class="link" data-cm-ignorar="${k}">não</button>`
    : (d.candidatosPagamento || []).length
      ? `<label class="cm-escolha"><span>Qual pagamento?</span><select data-cm-pg="${k}">${d.candidatosPagamento.map((p) => `<option value="${esc(p.iso)}|${esc(p.id)}">${esc(p.nome)} · ${money(p.valor, true)}${p.data ? ` · ${diaMes(fromISO(p.data))}` : ""}</option>`).join("")}</select></label>
        <button type="button" class="btn mini" data-cm-devolvido-esc="${k}">Foi devolvido</button><button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`
      : `<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.tipo === "pendente_removida" && d.alvo) return `<button type="button" class="btn mini" data-cm-manter="${k}">Continua processando</button>
    <button type="button" class="link" data-cm-cancelado="${k}">foi cancelado</button><button type="button" class="link" data-cm-saiu="${k}">já saiu</button>`;
  if (d.tipo === "transacao_cancelada" && d.conciliacao) return `<button type="button" class="btn mini" data-cm-manter="${k}">Manter</button><button type="button" class="link" data-cm-desfazer-c="${esc(d.conciliacao.id)}">desfazer a conferência</button>`;
  if (d.candidatos && d.candidatos.length > 1) return `${d.candidatos.slice(0, 3).map((id) => `<button type="button" class="link" data-cm-escolher="${k}" data-id="${esc(id)}">é ${esc(nomeCandidato(ctx, d, id))}</button>`).join("")}<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  // Crédito sem previsão: pode ser reembolso (nunca renda sem eu dizer)
  // Remessa internacional: eu digo para que foi (nada é decidido sozinho)
  if (d.tipo === "remessa_internacional" && !d.operacoes.length) return d.tx.valor < 0
    ? `<button type="button" class="btn mini" data-cm-gasto="${k}">É despesa</button>${escolhaHtml(ctx, d)}<button type="button" class="link" data-cm-ignorar="${k}">para mim · não é gasto</button>`
    : `${escolhaHtml(ctx, d)}<button type="button" class="btn mini" data-cm-reembolso="${k}">É reembolso</button><button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  // Pagamento de cartão ou transferência minha sem o outro lado: nunca gasto sem eu dizer
  if ((d.tipo === "pagamento_cartao" || d.tipo === "transferencia_propria") && d.tx.valor < 0 && !d.operacoes.length)
    return `${escolhaHtml(ctx, d)}<button type="button" class="link" data-cm-gasto="${k}">é um gasto</button><button type="button" class="link" data-cm-ignorar="${k}">não é gasto</button>`;
  if (CREDITO_SEM_PREVISAO.includes(d.tipo) && d.tx.valor > 0 && !d.operacoes.length) return `<button type="button" class="btn mini" data-cm-reembolso="${k}">É reembolso</button>${escolhaHtml(ctx, d)}<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.operacoes.length) return `<button type="button" class="btn mini" data-cm-ok="${k}">${d.tipo === "gasto" ? "Registrar gasto" : "Sim"}</button>${escolhaHtml(ctx, d)}<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
  if (d.tipo === "conta_nao_vinculada") return `<span class="hint">Ligue a conta acima</span>`;
  return `<button type="button" class="link" data-cm-ignorar="${k}">ignorar</button>`;
}
const outras = (d, ctx) => `<span class="cm-outras">${escolhaHtml(ctx, d)}${d.tx.valor < 0 ? `<button type="button" class="link" data-cm-gasto="${esc(d.chave)}">é um gasto</button>` : ""}<button type="button" class="link" data-cm-ignorar="${esc(d.chave)}">ignorar</button></span>`;

// Escolha manual: qualquer entrada prevista (valor diferente, parcial, atrasada) ou já recebida
// (2ª parte), ou qualquer conta do plano. O valor real é o do banco; a previsão original fica.
function opcoesManuais(ctx, d) {
  const c = decisoes(ctx).contexto;
  if (d.tx.valor > 0) return [
    ...c.entradas.map((e) => ({ v: `e|${e.periodo}|${e.id}`, t: `${e.nome} · previsto ${money(e.previsto ?? e.valor, true)}${e.data ? ` · ${diaMes(fromISO(e.data))}` : ""}` })),
    ...c.recebidas.map((e) => ({ v: `r|${e.periodo}|${e.id}`, t: `${e.nome} · mais uma parte (já recebi ${money(e.valor, true)})` })),
  ];
  return c.planejadas.map((k) => ({ v: `c|${k.periodo}|${k.id}`, t: `${k.nome} · ${money(k.valor, true)}${k.vence ? ` · vence ${diaMes(fromISO(k.vence))}` : ""}` }));
}
function escolhaHtml(ctx, d) {
  if (!["sugerida", "confirmar"].includes(d.nivel) || d.tx.pendente) return "";
  const op = opcoesManuais(ctx, d);
  if (!op.length) return "";
  return `<label class="cm-escolha"><span>${d.tx.valor > 0 ? "É outra entrada:" : "É outra conta:"}</span><select data-cm-sel="${esc(d.chave)}"><option value="">escolher…</option>${op.map((o) => `<option value="${esc(o.v)}">${esc(o.t)}</option>`).join("")}</select></label>`;
}

function nomeCandidato(ctx, d, id) {
  const c = decisoes(ctx).contexto;
  const x = (d.tx.valor > 0 ? c.entradas : c.planejadas).find((y) => y.id === id);
  return x ? x.nome : id;
}

export function secaoConferirHtml(ctx) {
  const r = decisoes(ctx);
  if (!r || !r.lista.length) return "";
  if (!r.grupos.sugeridas.length && !r.grupos.perguntas.length && !r.grupos.pendentes.length && !r.grupos.feitas.length && !r.grupos.semLigacao.length && !r.grupos.historico.length) return "";
  const g = r.grupos, s = est(ctx);
  const precisam = [...g.perguntas, ...g.sugeridas];
  const visiveis = s.mais ? precisam : precisam.slice(0, 6);
  const feitas = g.feitas.filter((d) => d.conciliacao).slice(0, 12);
  const pend = demonstracao() ? { total: 0 } : pendencias(ctx.state);
  const emDia = !precisam.length && !pend.total;
  return `<section class="card cm-card" id="conferir" aria-labelledby="cm-tit">
    <div class="bc-topo"><h2 id="cm-tit">Conferir movimentos</h2><span class="chip ${emDia ? "ok" : "part"}">${precisam.length ? `${precisam.length} para conferir` : pend.total ? "histórico pendente" : "em dia ✓"}</span></div>
    ${pend.total ? `<p class="hint cm-pend" role="status">${pend.divergente ? `${pend.divergente} conferido${pend.divergente > 1 ? "s" : ""} de outro jeito em outro aparelho (revise em Já conferidos). ` : ""}${pend.pendente + pend.desfazer_pendente ? `${pend.pendente + pend.desfazer_pendente} decis${pend.pendente + pend.desfazer_pendente > 1 ? "ões" : "ão"} salva${pend.pendente + pend.desfazer_pendente > 1 ? "s" : ""} aqui, aguardando o histórico do banco. ` : ""}<button type="button" class="link" data-cm-reenviar>Tentar agora</button></p>` : ""}
    ${precisam.length ? `<p class="hint">O banco informa; eu decido. Nada muda na minha carteira sem confirmar.</p>
      ${g.sugeridas.length > 1 ? `<button type="button" class="btn block" data-cm-todas>Confirmar as ${g.sugeridas.length} sugestões</button>` : ""}
      <ul class="cm-lista">${visiveis.map((d) => linha(ctx, d)).join("")}</ul>
      ${precisam.length > visiveis.length ? `<button type="button" class="link" data-cm-mais>Ver mais ${precisam.length - visiveis.length}</button>` : ""}` : `<p class="hint">Todos os movimentos do banco estão conferidos.</p>`}
    ${g.semLigacao.length ? `<p class="hint cm-fora">${g.semLigacao.length} ${g.semLigacao.length === 1 ? "movimento de conta" : "movimentos de contas"} que não liguei ${g.semLigacao.length === 1 ? "fica" : "ficam"} de fora. Para conferir, ligo a conta acima.</p>` : ""}
    ${g.pendentes.length ? `<details class="cm-dobra"><summary>Esperando o banco <span class="cont">${g.pendentes.length}</span></summary>
      <ul class="cm-lista">${g.pendentes.map((d) => `<li class="cm-linha"><div class="cm-txt"><b>${nomeTx(d.tx)}</b><small>pendente · entra quando o banco confirmar</small></div><b class="num cm-val">${valorTx(d.tx.valor)}</b></li>`).join("")}</ul></details>` : ""}
    ${regrasHtml(ctx)}
    ${g.historico.length ? `<details class="cm-dobra"><summary>Antes da conexão · só consulta <span class="cont">${g.historico.length}</span></summary>
      <p class="hint">Movimentos de antes de conectar o banco. Minha carteira já tem esse histórico: nada daqui é aplicado.</p>
      <ul class="cm-lista">${g.historico.slice(0, 30).map((d) => `<li class="cm-linha"><div class="cm-txt"><b>${nomeTx(d.tx)}</b><small>${d.tx.data ? diaMes(fromISO(d.tx.data)) : ""}</small></div><b class="num cm-val">${valorTx(d.tx.valor)}</b></li>`).join("")}</ul></details>` : ""}
    ${feitas.length ? `<details class="cm-dobra"><summary>Já conferidos <span class="cont">${g.feitas.length}</span></summary>
      <ul class="cm-lista">${feitas.map((d) => `<li class="cm-linha"><div class="cm-txt"><b>${nomeTx(d.tx)}</b><small>${esc(ROTULO[d.conciliacao.tipo] || "Conferido")}${d.conciliacao.por === "heranca" ? " · confirmado pelo banco" : d.conciliacao.por === "regra" ? " · regra" : ""}${demonstracao() ? "" : ESTADO_HIST[estadoHistorico(d.conciliacao)] || ""}</small></div>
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
    // Ignorar também fica no histórico do servidor (tipo "ignorada"), sem mudar a carteira
    await aplicar(ctx, { ...d, tipo: "ignorada", alvo: null, operacoes: [] });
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
  // Escolha manual de entrada/conta
  root.querySelectorAll("[data-cm-sel]").forEach((el) => (el.onchange = async () => {
    const d = acha(el.dataset.cmSel); if (!d || !el.value) return;
    const [k, periodo, id] = el.value.split("|");
    const valor = Math.abs(d.tx.valor);
    const alvo = { tipo: k === "c" ? "conta" : "entrada", id, periodo };
    const tipoOp = k === "c" ? "marcar_paga" : k === "r" ? "somar_entrada" : "confirmar_entrada";
    await aplicar(ctx, { ...d, nivel: "pessoa", tipo: k === "c" ? "pagamento_conta" : "entrada", alvo, operacoes: [operacao(tipoOp, { alvo, valor, data: d.tx.data }, d.tx)] });
    depois();
  }));
  // Pagamento devolvido antigo (fora da janela de sugestão): eu escolho qual foi
  on("[data-cm-devolvido-esc]", async (el) => {
    const d = acha(el.dataset.cmDevolvidoEsc); if (!d) return;
    const sel = root.querySelector(`[data-cm-pg="${CSS.escape(d.chave)}"]`);
    const [periodo, id] = String(sel && sel.value || "").split("|");
    if (!id) return;
    const vinc = decisoes(ctx).contexto.vinculos[d.tx.conta] || {};
    const alvo = { tipo: "conta", id, periodo };
    await aplicar(ctx, { ...d, alvo, operacoes: [operacao("registrar_devolucao", { alvo, valor: Math.abs(d.tx.valor), data: d.tx.data, voltou: vinc.tipo !== "cartao" && d.tx.valor > 0 }, d.tx)] },
      { confirmadoPelaPessoa: true, info: { destino: "proximo", motivo: "recusado" } });
    depois();
  });
  // Pagamento devolvido: SÓ com a minha confirmação; a obrigação volta no próximo ciclo (PE-003)
  on("[data-cm-devolvido]", async (el) => { const d = acha(el.dataset.cmDevolvido); if (d) { await aplicar(ctx, d, { confirmadoPelaPessoa: true, info: { destino: "proximo", motivo: "recusado" } }); depois(); } });
  // Pendente que sumiu: continua processando / foi cancelado / já saiu
  on("[data-cm-manter]", (el) => { revisar(ctx, el.dataset.cmManter); toast("Mantido como está"); depois(); });
  on("[data-cm-saiu]", (el) => {
    const d = acha(el.dataset.cmSaiu); if (!d || !d.alvo) return;
    const r = confirmarSaida(ctx.state, d.alvo.periodo, d.alvo.id);
    // FC-001 (F2): com "Atualizar saldo" no meio, pergunta se já aparece naquele saldo (folha em Contas)
    if (r && r.perguntar) {
      const p = ((ctx.state.pagos || {})[d.alvo.periodo] || {})[d.alvo.id] || {};
      revisar(ctx, d.chave);
      ctx.perguntaSaldo = { tipo: "pagamento", iso: d.alvo.periodo, id: d.alvo.id, nome: p.nome || d.alvo.id, valor: Number(p.valor) || 0, banco: r.conferencia.banco, conferencia: r.conferencia };
      ctx.persist(); return ctx.rerender();
    }
    if (r) { revisar(ctx, d.chave); ctx.persist(); toast("Saiu da conta ✓"); }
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
  on("[data-cm-reenviar]", async (el) => {
    el.disabled = true;
    await reenviarHistorico(ctx);
    const p = pendencias(ctx.state);
    ctx.rerender();
    toast(p.pendente + p.desfazer_pendente ? "Ainda não consegui falar com o banco. Tento de novo depois." : "Histórico em dia");
  });
  // Regras: autorização explícita; desligar/religar a qualquer momento
  on("[data-cm-regra-sim]", async (el) => {
    const p = propostaAtual(ctx); if (!p) return;
    el.disabled = true;
    const r = await servico().criarRegra({ conta: p.conta, tipo: p.tipo, alvo: p.alvo.id, valor: p.valor, tolerancia: p.tolerancia, moeda: p.moeda, descricao: p.descricaoContem, autorizo: true });
    if (!r.ok) { el.disabled = false; toast("Não consegui criar a regra. Nada mudou."); return; }
    toast("Regra ligada. Desligo em Regras automáticas quando quiser.");
    const { carregarBancos } = await import("./bancosConectados.js");
    await carregarBancos(ctx, true); ctx.rerender();
  });
  on("[data-cm-regra-nao]", () => {
    const p = propostaAtual(ctx); if (!p) return;
    ctx.state.regrasRecusadas = { ...(ctx.state.regrasRecusadas || {}), [p.chave]: Date.now() };
    ctx.persist(); ctx.rerender();
  });
  on("[data-cm-regra-ativa]", async (el) => {
    const ativa = el.dataset.ativa === "1";
    const r = await servico().ativarRegra(el.dataset.cmRegraAtiva, ativa);
    if (!r.ok) { toast("Não consegui mudar a regra."); return; }
    toast(ativa ? "Regra religada" : "Regra desligada: volto a perguntar");
    const { carregarBancos } = await import("./bancosConectados.js");
    await carregarBancos(ctx, true); ctx.rerender();
  });
}

// Marca um movimento como revisado (ex.: pendente que sumiu e eu mantive): não pergunta de novo
function revisar(ctx, chave) {
  ctx.state.revisoesBanco = { ...(ctx.state.revisoesBanco || {}), [chave]: Date.now() };
  ctx.persist();
}
