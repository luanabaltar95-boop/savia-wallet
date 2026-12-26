// =========================================================
// BANCOS CONECTADOS (B4) — dentro de Minhas contas › Bancos.
//  · Só em PREVIEW (Plaid Sandbox) e DEMONSTRAÇÃO (dados fictícios). Em gosavia.com não aparece.
//  · Abrir a página só LÊ o que já está no Supabase; a Plaid só é chamada quando a pessoa toca
//    em "Conectar", "Atualizar", "Saldo agora", "Reconectar" ou "Desconectar".
//  · Conta do banco pode ser LIGADA a um banco/cartão já cadastrado (sugestão, a pessoa confirma).
//    Ligar não cria nada, não muda saldo e não duplica: cada item da carteira liga a uma conta só.
//  · Bancos e cartões não ligados continuam 100% manuais, como hoje.
//  · Saldo do banco aparece ao lado do calculado; diferença nunca vira despesa
//    ("Usar o saldo do banco" é o mesmo "Atualizar saldo" de sempre).
//  · Crédito disponível do cartão é mostrado como limite, nunca como dinheiro.
// =========================================================
import { esc, toast, menuLinha } from "../components/ui.js";
import { money } from "../core/format.js";
import { parte, saldoAtual as saldoDoCartao } from "../core/config.js";
import { saldoCalculado, salvarSaldo } from "../core/bancos.js";
import { pendentesParaConferir } from "../components/conferirSaldo.js";
import { extDe } from "../financeiro/fonteBanco.js";
import { hojeNoFuso } from "../core/fuso.js";
import { ICO } from "../components/icones.js";
import { disponivel, demonstracao, servico, podeTerBancos, verificarLiberacao } from "../integracao/servico.js";
import { AMBIENTE } from "../config/ambiente.js";
const ehProducao = () => AMBIENTE.nome === "production";
const ehTeste = () => AMBIENTE.nome === "preview";
import { montar, haQuanto, sugestoes, contaLigada, saldoComBanco, ehDinheiro, ehCartao, ehRestrito, resumo } from "../integracao/painel.js";
import { situacaoDoSaldo, horaSaldo } from "../integracao/saldos.js";
import { abrirLink, linkPendente } from "../integracao/plaidLink.js";
import { aplicarAutomaticas } from "./conferirMovimentos.js";

const TIPO_TXT = { corrente: "Conta corrente", poupanca: "Poupança", cartao: "Cartão de crédito", emprestimo: "Empréstimo", investimento: "Investimento", outro: "Conta" };
const valor = (v, moeda) => (v == null ? "—" : `${v < 0 ? "− " : ""}${moeda && moeda !== "USD" ? `${moeda} ` : ""}${money(Math.abs(v), true)}`);
const nomeConta = (c) => `${esc(c.nome || TIPO_TXT[c.tipo] || "Conta")}${c.final ? ` •••• ${esc(c.final)}` : ""}`;

const est = (ctx) => (ctx.bank ??= { dados: null, carregando: false, erro: false, ocupado: null, folha: null, oauthVisto: false });

// ---------- Carregar (só Supabase; nunca Plaid) ----------
export async function carregarBancos(ctx, forcar = false) {
  const b = est(ctx);
  // B6.4: só para quem o servidor liberou (a resposta fica guardada; a primeira libera a seção)
  if (!demonstracao() && !b.perguntou) {
    // Pergunta de novo a cada sessão nova (ctx.bank é zerado ao sair): nunca herda a liberação de outra conta
    if (!podeTerBancos()) return;
    b.perguntou = true;
    const antes = disponivel();
    const lib = await verificarLiberacao(true);
    if (!lib) { if (antes) ctx.rerender(); return; }
  }
  if (!disponivel()) return;
  if (b.carregando || (b.dados && !forcar)) return;
  b.carregando = true; b.erro = false;
  try { b.dados = montar(await servico().carregar()); } catch { b.erro = true; }
  b.carregando = false;
  ctx.rerender();
  // B5: o que o banco confirmou de uma ligação minha (ou regra autorizada) é conferido sozinho, com Desfazer
  if (b.dados) { try { await aplicarAutomaticas(ctx); } catch { /* nunca quebra a página */ } }
  // Volta do OAuth do banco: reabre o Link pendente desta aba
  if (!b.oauthVisto) {
    b.oauthVisto = true;
    const p = linkPendente();
    if (p) await concluirLink(ctx, p, await abrirLink(p));
    else if (!demonstracao()) {
      // 0017: reservas sem resposta (aba fechada, internet caiu, OAuth interrompido) — o SERVIDOR confere com a Plaid.
      // Se a Plaid mostrar a conexão, ela é concluída agora; sem confirmação, a vaga continua reservada.
      // 002: sincronizações pedidas que não terminaram (aviso durante outra, queda) — retoma sem eu pedir
      try {
        const r = await servico().acao("retomar");
        if ((r?.retomadas || []).some((x) => x.ok)) { b.dados = null; await carregarBancos(ctx, true); }
      } catch { /* nunca quebra a página */ }
      try {
        const r = await servico().acao("conferir_vagas");
        if ((r?.vagas || []).some((v) => v.situacao === "concluida_pelo_servidor" && v.status < 400)) {
          toast("Conexão concluída."); b.dados = null; await carregarBancos(ctx, true);
        }
      } catch { /* nunca quebra a página */ }
    }
  }
}

// ---------- Marcas na lista manual ----------
export function marcaConectado(ctx, bancoId) {
  const d = est(ctx).dados;
  const ext = d && contaLigada(d.contas, "banco", bancoId);
  if (!ext) return "";
  const cx = d.conexoes.find((c) => c.id === ext.conexao);
  return ` · <span class="bc-marca ${cx?.estado.tom || ""}">${cx && cx.status !== "ativa" ? esc(cx.estado.rotulo) : `conectado, ${haQuanto(cx?.ultimaSync)}`}</span>`;
}

// Diferença que vale mostrar: US$ 1 ou 1% (centavos de arredondamento não)
const relevante = (dif, base) => dif != null && Math.abs(dif) >= Math.max(1, Math.abs(base || 0) * 0.01);
// Linhas gravadas antes da 0018 não têm a hora em que o saldo chegou: o saldo vem junto com cada
// sincronização, então a última sincronização é o melhor dado que existe (nunca inventa data)
const comHora = (c, cx) => (c.saldoObtidoEm || !cx?.ultimaSync ? c : { ...c, saldoObtidoEm: cx.ultimaSync });
// "atualizado há …" do saldo: data do próprio banco ou, sem ela, quando a Savia recebeu
const quandoSaldo = (sit, cx) => (sit && sit.quando ? haQuanto(sit.quando) : haQuanto(cx?.ultimaSync));

// Bloco dentro da folha do banco: o que o banco diz × o que a Savia calcula
export function blocoSaldoBanco(ctx, banco) {
  const d = est(ctx).dados;
  if (!d) return "";
  const s = saldoComBanco(d.contas, banco.id, saldoCalculado(ctx.state, banco));
  if (!s.ext) return "";
  const cx = d.conexoes.find((c) => c.id === s.ext.conexao);
  const sit = situacaoDoSaldo(comHora(s.ext, cx));
  if (!s.banco) return `<div class="bc-bloco"><p class="hint">${esc(cx?.nome || "O banco")} ainda não informou o saldo. Sigo com o calculado.</p></div>`;
  const dif = s.diferenca;
  const mostrarDif = relevante(dif, s.banco.valor);
  const disp = sit && sit.disponivel != null && Math.abs(sit.disponivel - s.banco.valor) >= 0.005 ? sit.disponivel : null;
  return `<div class="bc-bloco" aria-label="Saldo segundo o banco">
    <p class="bc-linha"><span>No banco</span><b class="num">${valor(s.banco.valor, s.banco.moeda)}</b></p>
    ${disp != null ? `<p class="bc-sub">Disponível <span class="num">${valor(disp, s.banco.moeda)}</span></p>` : ""}
    <p class="bc-sub">${esc(horaSaldo(sit) || quandoSaldo(sit, cx))}${sit && sit.desatualizado ? ` · <span class="bc-velho">pode estar desatualizado</span>` : ""}</p>
    ${s.calculado ? `<p class="bc-linha"><span>Calculado pela Savia</span><b class="num">${valor(s.calculado.valor)}</b></p>` : ""}
    ${mostrarDif ? `<p class="bc-sub">Diferença de ${valor(Math.abs(dif))}. Não vira gasto.</p>
      ${sit && sit.desatualizado ? `<p class="bc-sub">Atualizo o banco antes de usar esse saldo.</p>` : `<button type="button" class="btn block" data-bc-usar="${esc(banco.id)}" data-valor="${s.banco.valor}">Usar o saldo do banco</button>`}` : ""}
  </div>`;
}

// ---------- Seção principal ----------
export function secaoConexoesHtml(ctx) {
  if (!disponivel()) return "";
  const b = est(ctx);
  // Selo e ferramentas de teste só fora da produção (em produção: nenhuma simulação)
  const selo = demonstracao() ? "Demonstração · dados fictícios" : ehTeste() ? "Teste · Plaid Sandbox" : "";
  let corpo;
  if (!b.dados && b.erro) corpo = `<p class="hint">Não consegui ler as conexões agora. <button type="button" class="link" data-bc-recarregar>Tentar de novo</button></p>`;
  else if (!b.dados) corpo = `<p class="hint" aria-live="polite">Carregando…</p>`;
  else {
    const { conexoes, contas } = b.dados;
    const tot = resumo(contas);
    const semLigar = conexoes.some((c) => c.contas.some((x) => !x.vinculo && (ehDinheiro(x) || ehCartao(x))));
    corpo = `${semLigar ? `<p class="bc-dica">Ligo cada conta ao banco ou cartão que já cadastrei. Nada duplica.</p>` : ""}
      ${conexoes.length ? `<ul class="bc-lista">${conexoes.map((cx) => conexaoHtml(ctx, cx)).join("")}</ul>` : `<p class="hint">Conecto um banco e o saldo e os movimentos chegam sozinhos.</p>`}
      ${tot.conhecidas && contas.filter((x) => ehDinheiro(x) && !x.encerrada).length > 1 ? `<p class="bc-sub">Nos bancos conectados: <b class="num">${valor(tot.total)}</b>${tot.completo ? "" : " · falta algum saldo"}${tot.multiplasMoedas ? " · moedas diferentes" : ""}</p>` : ""}`;
  }
  return `<section class="card bc-card" aria-labelledby="bc-tit">
    <div class="bc-topo"><h2 id="bc-tit">${ICO.banco}<span>Bancos conectados</span></h2>${selo ? `<span class="chip plan">${selo}</span>` : ""}</div>
    ${corpo}
    <button class="btn primary add-btn" type="button" data-bc-conectar ${b.ocupado ? "disabled" : ""}>${b.ocupado === "conectar" ? "Conectando…" : "+ Conectar banco"}</button>
    ${ehTeste() ? `<button type="button" class="link bc-teste" data-bc-teste ${b.ocupado ? "disabled" : ""}>Usar o banco de teste da Plaid sem abrir o Link</button>` : ""}
    <p class="bc-nota">Só leitura. A senha fica no banco, nunca aqui.</p>
  </section>
  ${folhaHtml(ctx)}`;
}

function conexaoHtml(ctx, cx) {
  const b = est(ctx);
  const ocup = b.ocupado === cx.id;
  return `<li class="bc-cx">
    <div class="bc-cx-topo">
      <span class="bk-ava" style="--c:var(--green)" aria-hidden="true">${esc((cx.nome || "?").charAt(0).toUpperCase())}</span>
      <span class="bk-txt"><b>${esc(cx.nome)}</b><small><span class="chip ${cx.estado.tom === "ok" ? "ok" : cx.estado.tom === "atencao" ? "part" : ""}">${esc(cx.estado.rotulo)}</span> ${haQuanto(cx.ultimaSync)}</small></span>
      <button type="button" class="btn icon" data-bc-gerir="${esc(cx.id)}" aria-label="Gerenciar ${esc(cx.nome)}">⋯</button>
    </div>
    ${cx.estado.acao === "reconectar" ? `<p class="bc-aviso">O login expirou. Reconecto e nada se perde.</p>
      <button type="button" class="btn block" data-bc-reconectar="${esc(cx.id)}" ${ocup ? "disabled" : ""}>${ocup ? "Abrindo…" : "Reconectar"}</button>` : ""}
    ${cx.contas.length ? `<ul class="bc-contas">${cx.contas.map((c) => contaHtml(ctx, cx, c)).join("")}</ul>` : ""}
    ${cx.estado.acao === "atualizar" ? `<button type="button" class="btn block" data-bc-atualizar="${esc(cx.id)}" ${ocup ? "disabled" : ""}>${ocup ? "Atualizando…" : "Atualizar agora"}</button>
      <p class="hint bc-limite">Busco o que a Plaid já recebeu do banco. O banco atualiza de 1 a 4 vezes por dia: compras de hoje podem ainda não aparecer.</p>` : ""}
  </li>`;
}

function alvoNome(ctx, v) {
  if (!v) return null;
  if (v.tipo === "banco") return (ctx.state.bancos || []).find((x) => x.id === v.id)?.banco || "banco removido";
  return parte(ctx.state, "cartoes").find((x) => x.id === v.id)?.nome || "cartão removido";
}

// Dívida do cartão segundo o banco × calculada pela Savia: nunca troco sozinha, só mostro para revisar
function difCartao(ctx, c) {
  if (!ehCartao(c) || !c.vinculo || c.vinculo.tipo !== "cartao" || c.divida == null) return "";
  const k = parte(ctx.state, "cartoes").find((x) => x.id === c.vinculo.id);
  if (!k) return "";
  const savia = saldoDoCartao(ctx.state, k);
  const dif = Math.round((Number(c.divida) - savia) * 100) / 100;
  return Math.abs(dif) >= 1 ? `<p class="bc-aviso">Dívida: banco ${valor(c.divida, c.moeda)}, Savia ${valor(savia)}. Nada muda sozinho.</p>` : "";
}

// Empréstimo: só o que a instituição informou; o que faltar, completo à mão
function detalheEmprestimo(ctx, c) {
  if (c.tipo !== "emprestimo") return "";
  const p = est(ctx).dados.passivo(c.id);
  const juros = p && Array.isArray(p.aprs) && p.aprs[0] && p.aprs[0].percentual != null ? `${p.aprs[0].percentual}% a.a.` : null;
  const partes = [p && p.minimo != null ? `parcela ${valor(p.minimo, c.moeda)}` : null, p && p.vencimento ? `vence ${p.vencimento.split("-").reverse().slice(0, 2).join("/")}` : null, juros ? `juros ${juros}` : null].filter(Boolean);
  return `<small class="bc-sub">${partes.length ? esc(partes.join(" · ")) : "O banco não informou parcela, vencimento nem juros"}${partes.length < 3 ? " · o que faltar, completo à mão em Dívidas" : ""}</small>`;
}

function contaHtml(ctx, cx, c) {
  const ligado = alvoNome(ctx, c.vinculo);
  const sit = ehDinheiro(c) ? situacaoDoSaldo(comHora(c, cx)) : null;
  const dinheiro = () => {
    if (!sit || !sit.conhecido) return `<b class="num">—</b><small>o banco não informou</small>`;
    const principal = sit.disponivel ?? sit.atual;
    const outro = sit.disponivel != null && sit.atual != null && Math.abs(sit.atual - sit.disponivel) >= 0.005 ? `atual ${valor(sit.atual, c.moeda)} · ` : "";
    return `<b class="num">${valor(principal, c.moeda)}</b><small>${sit.disponivel != null ? "disponível · " : ""}${esc(horaSaldo(sit))}</small>${outro ? `<small>${outro.replace(/ · $/, "")}</small>` : ""}${sit.desatualizado ? `<small class="bc-velho">pode estar desatualizado</small>` : ""}`;
  };
  const val = ehDinheiro(c) ? dinheiro()
    : ehCartao(c) ? `<b class="num">${valor(c.divida, c.moeda)}</b><small>dívida${c.creditoDisponivel != null ? ` · limite livre ${valor(c.creditoDisponivel, c.moeda)} (não é dinheiro)` : ""}</small>`
    : c.tipo === "emprestimo" ? `<b class="num">${valor(c.divida ?? c.saldoAtual, c.moeda)}</b><small>dívida</small>`
    : ehRestrito(c) ? `<b class="num">${valor(c.saldoAtual, c.moeda)}</b><small>restrito · fora da soma</small>`
    : `<b class="num">${valor(c.saldoAtual ?? c.divida, c.moeda)}</b><small>fora da soma</small>`;
  const podeLigar = (ehDinheiro(c) || ehCartao(c)) && cx.status !== "desconectada";
  return `<li class="bc-conta">
    <span class="bk-txt"><b>${nomeConta(c)}</b><small>${ligado ? `ligada a <b>${esc(ligado)}</b>` : esc(ehRestrito(c) ? "Conta de saúde (HSA/FSA)" : TIPO_TXT[c.tipo] || "Conta")}</small></span>
    <span class="bc-val">${val}</span>
    ${difCartao(ctx, c) ? `<div class="bc-detalhe">${difCartao(ctx, c)}</div>` : ""}
    ${detalheEmprestimo(ctx, c) ? `<details class="cm-dobra bc-detalhe"><summary>Detalhes</summary>${detalheEmprestimo(ctx, c)}</details>` : ""}
    ${podeLigar ? `<button type="button" class="link" data-bc-ligar="${esc(c.id)}">${ligado ? "trocar" : "ligar"}</button>` : ""}
  </li>`;
}

// ---------- Folhas (bottom sheets) ----------
function folhaHtml(ctx) {
  const b = est(ctx), f = b.folha;
  if (!f || !b.dados) return "";
  if (f.tipo === "ligar") {
    const c = b.dados.contas.find((x) => x.id === f.conta);
    if (!c) return "";
    const cx = b.dados.conexoes.find((x) => x.id === c.conexao);
    const opcoes = sugestoes(c, { bancos: ctx.state.bancos || [], cartoes: parte(ctx.state, "cartoes") }, cx?.nome || "", b.dados.contas);
    const atual = c.vinculo ? `${c.vinculo.tipo}:${c.vinculo.id}` : "";
    const marcado = (v) => (f.escolha ?? (atual || (opcoes.find((o) => o.recomendado) ? `${opcoes.find((o) => o.recomendado).tipo}:${opcoes.find((o) => o.recomendado).id}` : ""))) === v;
    const oq = ehCartao(c) ? "cartão" : "banco";
    return `<div class="sheet-backdrop"><div class="sheet" id="bc-sheet" role="dialog" aria-modal="true" aria-labelledby="bc-sheet-tit">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="bc-sheet-topo"><div><h2 id="bc-sheet-tit">Ligar ${nomeConta(c)}</h2><small>${esc(cx?.nome || "")}</small></div>
        <button type="button" class="btn icon" data-bc-fechar aria-label="Fechar">✕</button></div>
      <p class="hint">Escolho o ${oq} que já cadastrei. Ligar não cria nada novo, não muda o saldo e não apaga nada.</p>
      <fieldset class="bc-opcoes"><legend class="sr-only">${oq === "cartão" ? "Cartões" : "Bancos"} cadastrados</legend>
        ${opcoes.length ? opcoes.map((o) => `<label class="bc-opcao"><input type="radio" name="bc-alvo" value="${esc(`${o.tipo}:${o.id}`)}" ${marcado(`${o.tipo}:${o.id}`) ? "checked" : ""}>
          <span><b>${esc(o.nome)}</b>${o.recomendado ? ' <span class="chip ok">sugerido</span>' : ""}${o.motivo ? `<small>${esc(o.motivo)}</small>` : ""}</span></label>`).join("")
          : `<p class="hint">Nenhum ${oq} livre para ligar. Posso cadastrar um em "+ ${oq === "cartão" ? "Cartão" : "Banco"}" e voltar aqui.</p>`}
        <label class="bc-opcao"><input type="radio" name="bc-alvo" value="" ${marcado("") ? "checked" : ""}><span><b>Não ligar</b><small>Fica só como informação do banco</small></span></label>
      </fieldset>
      <p class="erro-campo" id="bc-erro" role="alert"></p>
      <button class="btn primary block" type="button" data-bc-salvar-ligacao="${esc(c.id)}">Salvar</button>
    </div></div>`;
  }
  if (f.tipo === "conexao" || f.tipo === "desconectar") {
    const cx = b.dados.conexoes.find((x) => x.id === f.conexao);
    if (!cx) return "";
    const ativo = !["desconectada"].includes(cx.status);
    const topo = `<div class="sheet-grip" aria-hidden="true"></div>
      <div class="bc-sheet-topo"><div><h2 id="bc-sheet-tit">${esc(cx.nome)}</h2><small>${esc(cx.estado.rotulo)} · ${haQuanto(cx.ultimaSync)}</small></div>
        <button type="button" class="btn icon" data-bc-fechar aria-label="Fechar">✕</button></div>`;
    if (f.tipo === "desconectar") return `<div class="sheet-backdrop"><div class="sheet" id="bc-sheet" role="dialog" aria-modal="true" aria-labelledby="bc-sheet-tit">${topo}
      <p>Desconectar encerra o acesso da Savia a este banco (na Plaid também) e apaga a chave de acesso. Minha carteira não muda.</p>
      <fieldset class="bc-opcoes"><legend>O que faço com o que já veio deste banco?</legend>
        <label class="bc-opcao"><input type="radio" name="bc-apagar" value="nao" checked><span><b>Manter o histórico</b><small>Saldos e movimentos já trazidos ficam para consulta</small></span></label>
        <label class="bc-opcao"><input type="radio" name="bc-apagar" value="sim"><span><b>Apagar os dados deste banco</b><small>Contas, movimentos e cartões trazidos. Não dá para desfazer.</small></span></label>
      </fieldset>
      <button class="btn primary block perigo" type="button" data-bc-confirmar-desc="${esc(cx.id)}" ${b.ocupado ? "disabled" : ""}>${b.ocupado === cx.id ? "Desconectando…" : "Desconectar"}</button>
      <button class="btn block" type="button" data-bc-fechar>Cancelar</button>
    </div></div>`;
    return `<div class="sheet-backdrop"><div class="sheet" id="bc-sheet" role="dialog" aria-modal="true" aria-labelledby="bc-sheet-tit">${topo}
      <ul class="menu-lista">
        ${ativo && cx.estado.acao === "atualizar" ? menuLinha({ attrs: `data-bc-atualizar="${esc(cx.id)}"`, icon: ICO.transferir, nome: "Atualizar agora", info: "o que a Plaid já recebeu" })
          + menuLinha({ attrs: `data-bc-saldo="${esc(cx.id)}"`, icon: ICO.banco, nome: "Saldo agora", info: "consulta na hora" }) : ""}
        ${ativo && cx.status !== "desconectando" ? menuLinha({ attrs: `data-bc-reconectar="${esc(cx.id)}"`, icon: ICO.banco, nome: "Reconectar" }) : ""}
        ${ativo && cx.status === "ativa" && !ehProducao() ? menuLinha({ attrs: `data-bc-simular="${esc(cx.id)}"`, icon: ICO.gasto, nome: "Simular login expirado", info: "só no teste" }) : ""}
        ${ativo ? menuLinha({ attrs: `data-bc-desconectar="${esc(cx.id)}"`, icon: ICO.banco, nome: "Desconectar" }) : ""}
      </ul>
    </div></div>`;
  }
  return "";
}

// ---------- Ações ----------
async function rodar(ctx, chave, fn) {
  const b = est(ctx);
  if (b.ocupado) return;
  b.ocupado = chave; ctx.rerender();
  try { await fn(); } catch { toast("Não consegui concluir agora. Tente de novo."); }
  b.ocupado = null;
  await carregarBancos(ctx, true);
}

const aviso = (r) => toast(r.erro || "Não consegui concluir agora. Tente de novo.");

async function concluirLink(ctx, pedido, l) {
  const b = est(ctx);
  const s = servico();
  if (!l.ok) {
    // 0017: Link fechado sem conexão → a vaga reservada volta (o servidor só devolve se ainda estiver reservada)
    // O servidor confere com a Plaid antes de devolver a vaga (o aviso do navegador sozinho não basta)
    const c = pedido.vaga ? await s.acao("link_saiu", { vaga: pedido.vaga }).catch(() => null) : null;
    if (c?.situacao === "concluida_pelo_servidor" && c.status < 400) { toast("Conexão concluída."); est(ctx).dados = null; await carregarBancos(ctx, true); return; }
    toast(l.codigo ? "O banco não concluiu a conexão. Tente de novo." : "Conexão cancelada.");
    return;
  }
  const r = pedido.modo === "reconectar"
    ? await s.acao("reconectado", { conexao: pedido.conexao })
    : await s.acao("trocar", { public_token: l.publicToken, instituicao_id: l.instituicao?.id, instituicao_nome: l.instituicao?.nome, ...(pedido.vaga ? { vaga: pedido.vaga } : {}) });
  if (r.ok === false) aviso(r);
  else toast(pedido.modo === "reconectar" ? "Banco reconectado" : "Banco conectado");
  b.ocupado = null;
  await carregarBancos(ctx, true);
}

async function conectar(ctx, automatico = false) {
  const s = servico();
  if (demonstracao() || automatico) {
    const r = await s.acao("sandbox_simular");
    if (r.ok === false) aviso(r); else toast("Banco de teste conectado");
    return;
  }
  const r = await s.acao("criar_link");
  if (r.ok === false || !r.link_token) return aviso(r);
  const pedido = { token: r.link_token, modo: "novo", vaga: r.vaga || null };
  await concluirLink(ctx, pedido, await abrirLink(pedido));
}

async function reconectar(ctx, conexao) {
  const s = servico();
  if (demonstracao()) { const r = await s.acao("reconectado", { conexao }); if (r.ok === false) aviso(r); else toast("Banco reconectado"); return; }
  const r = await s.acao("reconectar", { conexao });
  if (r.ok === false || !r.link_token) return aviso(r);
  const pedido = { token: r.link_token, modo: "reconectar", conexao };
  await concluirLink(ctx, pedido, await abrirLink(pedido));
}

export function bindBancosConectados(root, ctx) {
  if (!disponivel()) { carregarBancos(ctx); return; } // pergunta a liberação ao servidor; sem ela, nada aparece
  const b = est(ctx);
  if (!b.dados && !b.carregando && !b.erro) carregarBancos(ctx);
  const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = () => fn(el)));
  const fechar = () => { b.folha = null; ctx.rerender(); };
  on("[data-bc-recarregar]", () => { b.erro = false; carregarBancos(ctx, true); });
  on("[data-bc-conectar]", () => rodar(ctx, "conectar", () => conectar(ctx)));
  on("[data-bc-teste]", () => rodar(ctx, "conectar", () => conectar(ctx, true)));
  on("[data-bc-gerir]", (el) => { b.folha = { tipo: "conexao", conexao: el.dataset.bcGerir }; ctx.rerender(); root.ownerDocument.querySelector("#bc-sheet [data-bc-fechar]")?.focus(); });
  on("[data-bc-fechar]", fechar);
  on("[data-bc-atualizar]", (el) => { b.folha = null; rodar(ctx, el.dataset.bcAtualizar, async () => {
    const r = await servico().acao("sincronizar", { conexao: el.dataset.bcAtualizar });
    if (r.ok === false) aviso(r); else toast(r.emAndamento ? "Já estava atualizando; termina em instantes." : r.novas ? `${r.novas} movimento${r.novas > 1 ? "s" : ""} novo${r.novas > 1 ? "s" : ""}` : "Nada novo na Plaid · o banco pode ainda não ter enviado");
  }); });
  on("[data-bc-saldo]", (el) => { b.folha = null; rodar(ctx, el.dataset.bcSaldo, async () => {
    const r = await servico().acao("saldos", { conexao: el.dataset.bcSaldo });
    if (r.ok === false) aviso(r); else toast("Saldo atualizado com o banco");
  }); });
  on("[data-bc-reconectar]", (el) => { b.folha = null; rodar(ctx, el.dataset.bcReconectar, () => reconectar(ctx, el.dataset.bcReconectar)); });
  on("[data-bc-simular]", (el) => { b.folha = null; rodar(ctx, el.dataset.bcSimular, async () => {
    const r = await servico().acao("sandbox_testar", { conexao: el.dataset.bcSimular, teste: "reset_login" });
    if (r.ok === false) return aviso(r);
    if (!demonstracao()) await servico().acao("sincronizar", { conexao: el.dataset.bcSimular }); // a Plaid só acusa o login expirado na próxima consulta
    toast("Login expirado (teste). Use “Reconectar”.");
  }); });
  on("[data-bc-desconectar]", (el) => { b.folha = { tipo: "desconectar", conexao: el.dataset.bcDesconectar }; ctx.rerender(); });
  on("[data-bc-confirmar-desc]", (el) => {
    const apagar = root.ownerDocument.querySelector('input[name="bc-apagar"]:checked')?.value === "sim";
    const conexao = el.dataset.bcConfirmarDesc;
    b.folha = null;
    rodar(ctx, conexao, async () => {
      const r = await servico().acao("desconectar", { conexao, apagar });
      if (r.ok === false) aviso(r); else toast(apagar ? "Banco desconectado e dados apagados" : "Banco desconectado. O histórico ficou.");
    });
  });
  on("[data-bc-ligar]", (el) => { b.folha = { tipo: "ligar", conta: el.dataset.bcLigar }; ctx.rerender(); root.ownerDocument.querySelector('#bc-sheet input[name="bc-alvo"]')?.focus(); });
  on("[data-bc-salvar-ligacao]", async (el) => {
    const v = root.ownerDocument.querySelector('input[name="bc-alvo"]:checked')?.value ?? "";
    const [tipo, ...resto] = v ? v.split(":") : [null];
    const r = await servico().vincular(el.dataset.bcSalvarLigacao, tipo || null, tipo ? resto.join(":") : null);
    if (!r.ok) { const e = root.ownerDocument.querySelector("#bc-erro"); if (e) e.textContent = r.erro; return; }
    b.folha = null; toast(tipo ? "Conta ligada" : "Conta sem ligação");
    await carregarBancos(ctx, true);
  });
  on("[data-bc-usar]", (el) => {
    const banco = (ctx.state.bancos || []).find((x) => x.id === el.dataset.bcUsar);
    const v = Number(el.dataset.valor);
    if (!banco || !Number.isFinite(v)) return;
    ctx.bancoMenu = null;
    // FC-001: pagamentos em curso nesta conta? Pergunta quais já aparecem (com o que o banco mostra marcado)
    const itens = pendentesParaConferir(ctx.state, banco.id, { ext: extDe(est(ctx).dados, banco.id), hoje: hojeNoFuso() });
    if (itens.length) { ctx.conferirSaldo = { banco: banco.id, nome: banco.banco, valor: v, origem: "banco", itens }; return ctx.rerender(); }
    salvarSaldo(ctx.state, banco, v); // o mesmo "Atualizar saldo": saldo + data + histórico, sem despesa
    ctx.persist(); ctx.rerender();
    toast("Saldo atualizado com o valor do banco");
  });
}
