// =========================================================
// PÁGINA DIVIDIR
//   Ações da página: Nova conta dividida e Novo contato (agenda: nome ou @,
//   e-mail opcional, vínculo opcional com uma conta conectada)
//   1. Contas divididas: todas, com Dividido / Paguei sozinha na semana
//   2. Saldo em aberto: quanto cada pessoa me deve (ou eu devo),
//      pagamentos (as duas pessoas registram), histórico e dívidas
// =========================================================
import { syncNote } from "../core/sync.js";
import { backend } from "../core/backend.js";
import { receberHtml, bindReceber } from "./receber.js";
import { parte, salvarParte } from "../core/config.js";
import { rede, carregarRede, aceitas, arroba } from "../core/rede.js";
import { criarContato, editarContato } from "../core/contatos.js";
import { dividaDeUmaVez, partesMeioAMeio, chaveDe, pessoas, cartoes, extrato, contasDivididas, ocorrencias, publicarLivros, registrarPagamento, apagarPagamento } from "../core/divisao.js";
import { toISO, fromISO, nextPayday, pagamentoAnterior } from "../core/calendar.js";
import { money, shortDate, simbolo } from "../core/format.js";
import { field, select, segmented, escolhas, esc, toast } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { MOEDAS, moedaBase, emOutraMoeda, converter, converterItens, fmtMoeda } from "../core/cambio.js";
import { periodoNav, bindWeekNav } from "../components/weekNav.js";

const FREQ = [{ id: "semanal", label: "Semanal" }, { id: "mensal", label: "Mensal" }, { id: "trimestral", label: "A cada 3 meses" }];
const QUANDO = [{ id: "unica", label: "Só uma vez" }, { id: "repete", label: "Repete" }];
const PAGOU = [{ id: "eu", label: "Eu paguei" }, { id: "outra", label: "A outra pessoa pagou" }];
const FREQ_TXT = { semanal: "por semana", mensal: "por mês", trimestral: "a cada 3 meses" };
// Hora + sorteio: dois registros no mesmo milissegundo não ganham o mesmo id
const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const ui = (ctx) => (ctx.dv ||= {});
const btnRemover = (attr, val, txt = "remover") => `<button class="link danger" ${attr}="${esc(val)}">${txt}</button>`;

const ABAS = [{ id: "acertos", label: "Acertos" }, { id: "contas", label: "Contas" }, { id: "receber", label: "A receber" }];
const inicial = (nome) => esc(String(nome || "?").replace(/^@/, "").trim().charAt(0).toUpperCase() || "?");
const casca = (id, titulo, corpo, extra = "") => `<div class="sheet-backdrop"><div class="sheet" id="${id}" role="dialog" aria-modal="true" aria-labelledby="${id}-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="dv-sheet-topo"><h2 id="${id}-tit">${titulo}</h2><button type="button" class="btn icon" data-dv-fechar aria-label="Fechar">✕</button></div>
    ${extra}${corpo}</div></div>`;

export function renderDividir(root, ctx) {
  const { state } = ctx;
  if (!ctx.payday) ctx.payday = nextPayday();
  carregarRede(ctx);
  const r = rede(ctx);
  const v = ui(ctx);
  const aba = ABAS.some((x) => x.id === ctx.sub) ? ctx.sub : "acertos";
  const fim = toISO(ctx.payday), ini = toISO(pagamentoAnterior(ctx.payday));
  const naSemana = (data) => data > ini && data <= fim;
  const hoje = toISO(new Date());
  const lista = cartoes(ctx);
  const nomeDe = (pessoaId) => (pessoas(state).find((p) => p.id === pessoaId) || {}).nome;

  // Quem pode entrar numa conta: minhas pessoas, conexões ainda não usadas, ou um nome novo
  const livres = aceitas(ctx).filter((c) => !pessoas(state).some((p) => p.userId === c.outro));
  const opcoesQuem = [
    ...pessoas(state).map((p) => ({ id: `p:${p.id}`, label: p.nome })),
    ...livres.map((c) => ({ id: `u:${c.outro}`, label: `@${c.usuario}` })),
    { id: "novo", label: "Outra pessoa" },
  ];

  // ---- Resumo: só acertos entre pessoas (A receber fica separado) ----
  const comSaldo = lista.map((card) => ({ card, saldo: extrato(ctx, card).saldo }));
  const devo = comSaldo.filter((x) => x.saldo < -0.004), meDevem = comSaldo.filter((x) => x.saldo > 0.004), quites = comSaldo.filter((x) => Math.abs(x.saldo) <= 0.004);
  const soma = (l) => l.reduce((a, x) => a + Math.abs(x.saldo), 0);
  const resumo = `<section class="card dv-topo2" aria-label="Resumo dos acertos">
      <div class="dv-t"><small>Você deve</small><b class="num ${devo.length ? "deve" : ""}">${money(soma(devo), true)}</b></div>
      <div class="dv-t"><small>Te devem</small><b class="num ${meDevem.length ? "recebe" : ""}">${money(soma(meDevem), true)}</b></div>
    </section>`;
  const abas = `<nav class="segmentado" aria-label="Partes de Dividir">${ABAS.map((x) => `<a href="/dividir/${x.id === "acertos" ? "" : x.id}" class="${x.id === aba ? "on" : ""}" ${x.id === aba ? 'aria-current="page"' : ""}>${x.label}</a>`).join("")}</nav>`;

  // ---- Ações da página (iguais em Acertos e Contas) ----
  const acoesPg = `<div class="dv-acoes-pg">
      <button class="btn primary" type="button" id="dvn-abrir">${ICO.mais} Nova conta dividida</button>
      <button class="btn" type="button" id="dvc-abrir">${ICO.mais} Novo contato</button>
    </div>`;

  // ---- Acertos: uma linha por pessoa, ação certa para a direção ----
  const pessoaLinha = ({ card, saldo }) => {
    const k = card.chave;
    const txt = saldo > 0.004 ? `Te deve ${money(saldo, true)}` : saldo < -0.004 ? `Você deve ${money(-saldo, true)}` : "Tudo certo";
    return `<li class="dv-p">
      <button type="button" class="dv-p-info" data-dv-abrir="pessoa|${esc(k)}" aria-haspopup="dialog">
        <span class="bk-ava" style="--c:${saldo < -0.004 ? "var(--amber)" : "var(--green)"}" aria-hidden="true">${inicial(card.nome)}</span>
        <span class="bk-txt"><b>${esc(card.nome)}</b><small class="${saldo < -0.004 ? "deve" : saldo > 0.004 ? "recebe" : ""}">${txt}</small></span>
      </button>
      <div class="dv-p-acoes">
        ${saldo > 0.004 ? `<button type="button" class="btn mini primary" data-dv-abrir="pagar|${esc(k)}|recebi">Recebi</button>` : saldo < -0.004 ? `<button type="button" class="btn mini primary" data-dv-abrir="pagar|${esc(k)}|paguei">Paguei</button>` : ""}
        <button type="button" class="btn mini" data-dv-abrir="divida|${esc(k)}">Nova dívida</button>
      </div>
    </li>`;
  };
  const acertos = (!lista.length ? `<section class="card vazio"><p>Quando eu dividir contas ou anotar uma dívida com alguém, aparece aqui quem deve para quem.</p></section>`
    : `<section class="card dv-lista" aria-label="Pessoas"><ul class="dv-ps">${[...devo, ...meDevem].map(pessoaLinha).join("") || `<li class="hint dv-vazio">Ninguém deve nada agora ✓</li>`}</ul>
      ${quites.length ? `<details class="dv-quites2"><summary>Em dia · ${quites.length}</summary><ul class="dv-ps">${quites.map(pessoaLinha).join("")}</ul></details>` : ""}</section>`) + acoesPg;

  // ---- Contas: semana, agrupadas por pessoa ----
  const minhas = contasDivididas(ctx);
  const semPessoa = !pessoas(state).length;
  const linhaConta = (c) => {
    const occ = ocorrencias(state, c).filter((o) => naSemana(o.data))[0];
    return `<li class="dv-c">
      <button type="button" class="dv-c-info" data-dv-abrir="conta|${esc(c.id)}" aria-haspopup="dialog">
        <span class="fin-ico" aria-hidden="true">${ICO.pagar}</span>
        <span class="bk-txt"><b>${esc(c.nome)}</b><small>${occ ? `minha parte ${money(occ.sozinha ? occ.total : occ.parte, true)}` : "não acontece nesta semana"}</small></span>
      </button>
      ${occ ? `<button type="button" class="dv-estado ${occ.sozinha ? "sozinha" : ""}" data-dv-toggle="${esc(occ.key)}|${esc(c.id)}" aria-pressed="${occ.sozinha}" aria-label="${esc(c.nome)}: ${occ.sozinha ? "paguei sozinha (toque para dividir)" : "dividido (toque para pagar sozinha)"}">${occ.sozinha ? "Paguei sozinha" : "Dividido"}</button>` : ""}
    </li>`;
  };
  const grupos = {};
  minhas.forEach((c) => (grupos[c.pessoa || ""] = grupos[c.pessoa || ""] || []).push(c));
  const delasGrupos = r.itens.filter((it) => it.tipo === "divisao" && it.com === ctx.userId).map((it) => {
    const nome = `@${arroba(ctx, it.dono)}`;
    const linhas = (it.dados && it.dados.linhas) || [];
    const cs = (it.dados && it.dados.contas) || [];
    return { nome, html: cs.map((c) => {
      const l = linhas.filter((x) => x.id === c.id && naSemana(x.data))[0];
      return `<li class="dv-c"><div class="dv-c-info"><span class="fin-ico" aria-hidden="true">${ICO.pagar}</span>
        <span class="bk-txt"><b>${esc(c.nome)}</b><small>${l ? (l.sozinha ? `${esc(nome)} pagou sozinha` : `minha parte ${money(l.parte, true)}`) : "não acontece nesta semana"}</small></span></div>
        ${l ? `<span class="dv-estado so-ler ${l.sozinha ? "sozinha" : ""}">${l.sozinha ? "Pagou sozinha" : "Dividido"}</span>` : ""}</li>`;
    }).join(""), n: cs.length };
  });
  const contas = `
    ${periodoNav(ctx.payday)}
    ${semPessoa && minhas.length ? `<section class="card"><form class="dv-link" id="dv-primeira">
        ${select({ id: "dvq-quem", label: "Com quem eu divido estas contas", options: opcoesQuem, value: opcoesQuem[0].id })}
        ${field({ id: "dvq-nome", name: "pessoa", label: "Nome (se for outra)", type: "text" })}
        <button class="btn primary" type="submit">Salvar</button></form></section>` : ""}
    ${Object.entries(grupos).map(([pid, cs]) => `<section class="card dv-grupo2" aria-label="Com ${esc(nomeDe(pid) || "alguém")}">
        <h2 class="dv-g-tit">Com ${esc(nomeDe(pid) || "alguém")} <span>· ${cs.length} ${cs.length === 1 ? "conta" : "contas"}</span></h2>
        <ul class="dv-cs">${cs.map(linhaConta).join("")}</ul></section>`).join("")}
    ${delasGrupos.map((g) => `<section class="card dv-grupo2" aria-label="De ${esc(g.nome)}"><h2 class="dv-g-tit">De ${esc(g.nome)} <span>· ${g.n} ${g.n === 1 ? "conta" : "contas"}</span></h2><ul class="dv-cs">${g.html}</ul></section>`).join("")}
    ${!minhas.length && !delasGrupos.length ? `<section class="card vazio"><p>Nenhuma conta dividida ainda.</p></section>` : ""}
    ${acoesPg}`;

  // ---- Folhas ----
  const cardDe = (k) => lista.find((c) => c.chave === k);
  let folha = "";
  if (v.pagar && cardDe(v.pagar)) {
    const card = cardDe(v.pagar), k = card.chave, saldo = extrato(ctx, card).saldo;
    const dir = v.dir || (saldo < 0 ? "paguei" : "recebi");
    folha = casca("dv-sh-pagar", `Pagamento · ${esc(card.nome)}`, `<form class="dv-form" data-dv-pagar="${esc(k)}" novalidate>
        ${segmented({ name: "dir", label: "O que aconteceu", options: [{ id: "recebi", label: "Recebi" }, { id: "paguei", label: "Paguei" }], value: dir })}
        <div class="fields">
          ${field({ id: `dvv-${k}`, name: "valor", label: "Valor", value: Math.abs(saldo) || "", prefix: simbolo() })}
          ${field({ id: `dvd-${k}`, name: "data", label: "Quando", type: "date", value: hoje })}
        </div>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
      </form>`);
  } else if (v.divida && cardDe(v.divida)) {
    const card = cardDe(v.divida), k = card.chave;
    folha = casca("dv-sh-divida", `Nova dívida com ${esc(card.nome)}`, `<form class="dv-form" data-dv-divida="${esc(k)}" novalidate>
        ${segmented({ name: "tipo", label: "Quem deve", options: [{ id: "me_deve", label: `${card.nome} me deve` }, { id: "eu_devo", label: "Eu devo" }], value: "me_deve" })}
        <div class="fields stack">
          ${field({ id: `ddn-${k}`, name: "nome", label: "O que é", type: "text" })}
          ${field({ id: `ddv-${k}`, name: "valor", label: "Valor", prefix: simbolo(), placeholder: "0,00" })}
        </div>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
      </form>`);
  } else if (v.pessoa && cardDe(v.pessoa)) {
    const card = cardDe(v.pessoa), k = card.chave;
    const { mov, saldo } = extrato(ctx, card);
    const hist = mov.filter((m) => m.valor !== 0).slice(0, 40).map((m) => `<li class="reg">
        <span class="reg-dia">${m.data ? shortDate(fromISO(m.data)) : ""}</span>
        <span class="reg-info">${esc(m.desc)}</span>
        <span class="reg-val ${m.tipo === "pagamento" ? "ok" : ""}">${m.valor > 0 ? "+" : "−"}${money(Math.abs(m.valor), true)}</span>
        <span>${m.tipo === "pagamento" && m.meu ? `<button class="link danger" data-dv-rmpg='${esc(JSON.stringify(m.ref))}'>apagar</button>` : ""}</span></li>`).join("");
    const dividas = mov.filter((m) => m.tipo === "divida").map((m) => `<li class="share">
        <div><div class="name">${esc(m.desc)}</div><div class="hint">${m.valor > 0 ? "me deve" : "eu devo"} ${money(Math.abs(m.valor), true)}</div></div>
        ${m.ref.local || m.meu ? `<button class="link danger" data-dv-rmdiv='${esc(JSON.stringify(m.ref))}'>remover</button>` : ""}</li>`).join("");
    const vincular = card.pessoa && !card.userId && livres.length ? `<form class="dv-link" data-dv-vincular="${esc(card.pessoa.id)}">
        ${select({ id: `dvl-${k}`, label: "Vincular a um @", options: livres.map((c) => ({ id: c.outro, label: `@${c.usuario}` })), value: livres[0].outro })}
        <button class="btn" type="submit">Vincular</button></form>` : "";
    folha = casca("dv-sh-pessoa", esc(card.nome), `
      <p class="bk-sheet-saldo"><span>${saldo > 0.004 ? "Te deve" : saldo < -0.004 ? "Você deve" : "Saldo"}</span><b class="num">${Math.abs(saldo) > 0.004 ? money(Math.abs(saldo), true) : "tudo certo"}</b></p>
      <div class="dv-p-acoes largo">
        ${saldo > 0.004 ? `<button type="button" class="btn primary" data-dv-abrir="pagar|${esc(k)}|recebi">Recebi</button>` : saldo < -0.004 ? `<button type="button" class="btn primary" data-dv-abrir="pagar|${esc(k)}|paguei">Paguei</button>` : ""}
        <button type="button" class="btn" data-dv-abrir="divida|${esc(k)}">Nova dívida</button>
      </div>
      ${dividas ? `<h3 class="dv-h3">Dívidas anotadas</h3><ul class="shares">${dividas}</ul>` : ""}
      <details class="mais-det" ${v.hist === k ? "open" : ""} data-dv-det="hist|${esc(k)}"><summary>Histórico</summary>
        ${hist ? `<ul class="regs">${hist}</ul>` : `<p class="hint">Nada ainda.</p>`}</details>
      ${card.pessoa ? contatoHtml(card, v.editarContato === card.pessoa.id) : ""}
      ${vincular}
      ${card.pessoa ? `<p class="dv-perigo">${btnRemover("data-dv-rmpessoa", card.pessoa.id, `Remover ${esc(card.nome)}`)}</p>` : ""}`);
  } else if (v.conta) {
    const c = minhas.find((x) => x.id === v.conta);
    if (c) {
      const occ = ocorrencias(state, c).filter((o) => naSemana(o.data))[0];
      const linha = (rot, val) => `<div><dt>${rot}</dt><dd>${val}</dd></div>`;
      folha = casca("dv-sh-conta", esc(c.nome), `
        <dl class="calc ct-det">
          ${linha("Valor total", money(Number(c.valor), true))}
          ${emOutraMoeda(state, c) ? linha("Valor original", esc(fmtMoeda(c.valorMoeda, c.moeda))) + linha("Conversão", `${esc(fmtMoeda(c.valorMoeda, c.moeda))} ≈ ${money(Number(c.valor), true)}`) : ""}
          ${linha("Frequência", esc(FREQ_TXT[c.freq] || ""))}
          ${linha("Divisão", `50% / 50% · minha parte ${money(Number(c.valor) / 2, true)}`)}
          ${linha("Com", esc(nomeDe(c.pessoa) || "sem pessoa"))}
          ${linha("Quem paga a conta", "eu (a outra parte me deve)")}
          ${occ ? linha("Nesta semana", occ.sozinha ? "paguei sozinha" : `dividido · ${esc(nomeDe(c.pessoa) || "a pessoa")} me deve ${money(occ.parte, true)}`) : ""}
        </dl>
        ${v.editar === c.id ? `<form class="dv-form" data-dv-editar="${esc(c.origem)}|${esc(c.id)}" novalidate>
            <div class="fields">
              ${select({ id: `dve-m-${c.id}`, label: "Moeda", options: MOEDAS, value: c.moeda || moedaBase(state) })}
              ${field({ id: `dve-v-${c.id}`, name: "valor", label: "Valor total", value: emOutraMoeda(state, c) ? c.valorMoeda : c.valor })}
            </div>
            <div class="folha-acoes"><button class="btn" type="button" data-dv-edit-cancel>Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
          </form>`
          : `<div class="folha-acoes"><button class="btn" type="button" data-dv-edit="${esc(c.id)}">Editar valor</button></div>
             <p class="dv-perigo">${btnRemover("data-dv-rmconta", `${c.origem}|${c.id}`, "Remover esta conta dividida")}</p>`}`);
    }
  } else if (v.contato) {
    folha = casca("dv-sh-contato", "Novo contato", `<form id="dv-contato" class="dv-form" novalidate autocomplete="off">
        <div class="fields stack">
          ${field({ id: "dvc-nome", name: "nome", label: "Nome ou @", type: "text", placeholder: "Ex.: Ana ou @ana", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false"' })}
          ${field({ id: "dvc-email", name: "email", label: "E-mail (opcional)", type: "email", placeholder: "nome@email.com", attrs: 'autocapitalize="none" spellcheck="false"' })}
          ${livres.length ? select({ id: "dvc-conta", label: "Já usa o Savia? (opcional)", options: [{ id: "", label: "Não vincular agora" }, ...livres.map((c) => ({ id: c.outro, label: `@${c.usuario}` }))], value: "" }) : ""}
        </div>
        <p class="hint">Sem vínculo, o contato fica só na minha agenda e eu anoto as divisões e dívidas por aqui. O e-mail fica guardado só na minha carteira.</p>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
      </form>`);
  } else if (v.nova) {
    const val = Number(v.novaValor) || 0;
    folha = casca("dv-sh-nova", "Nova conta dividida", `<form id="dv-nova" novalidate>
        <div class="fields stack">
          ${field({ id: "dvn-nome", name: "nome", label: "Conta", type: "text", placeholder: "Ex.: aluguel, internet" })}
          ${select({ id: "dvn-quem", label: "Com quem", options: opcoesQuem, value: opcoesQuem[0].id })}
          ${field({ id: "dvn-pessoa", name: "pessoa", label: "Nome da pessoa", type: "text" })}
          <div class="dv-valor-moeda">
            ${field({ id: "dvn-valor", name: "valor", label: "Valor total", placeholder: "0,00", attrs: 'inputmode="decimal"' })}
            ${select({ id: "dvn-moeda", label: "Moeda", options: MOEDAS, value: moedaBase(state) })}
          </div>
          ${escolhas({ name: "quando", label: "Quando", value: "unica", cls: "seg2", options: QUANDO })}
          <div id="dvn-unica">${escolhas({ name: "pagou", label: "Quem pagou", value: "eu", cls: "seg2", options: PAGOU })}</div>
          <div id="dvn-repete" hidden>${escolhas({ name: "freq", label: "Repete", value: "semanal", cls: "seg3", options: FREQ })}</div>
        </div>
        <div class="dv-divisao" aria-live="polite">
          <p class="dv-div-tit">Divisão 50/50</p>
          <div class="dv-div-barra" aria-hidden="true"><span></span><span></span></div>
          <p class="dv-div-partes"><span>Minha parte <b class="num" id="dvn-minha">${money(partesMeioAMeio(val).minha, true)}</b></span><span>Outra pessoa <b class="num" id="dvn-outra">${money(partesMeioAMeio(val).outra, true)}</b></span></p>
          <p class="dv-div-saldo" id="dvn-saldo"></p>
        </div>
        <details class="mais-det"><summary>Mais opções</summary>
          <div class="fields stack">${field({ id: "dvn-desde", name: "desde", label: "Data", type: "date", value: hoje })}</div>
        </details>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
      </form>`);
  }

  const corpo = aba === "contas" ? contas : aba === "receber" ? receberHtml(ctx) : acertos;
  root.innerHTML = `
    <header class="page-head"><h1>Dividir</h1></header>
    ${!r.carregado ? `<p class="hint">Carregando…</p>` : ""}
    ${resumo}
    ${abas}
    ${corpo}
    ${folha}
    ${syncNote(ctx)}
  `;

  bindReceber(root, ctx);
  bindWeekNav(root, ctx);
  bindDividir(root, ctx, lista);
  publicarLivros(ctx);
}

function bindDividir(root, ctx, lista) {
  const { state } = ctx;
  const v = ui(ctx);
  const cardDe = (k) => lista.find((c) => c.chave === k);
  const salvar = () => { ctx.persist(); ctx.rerender(); };
  const fechar = () => { v.pagar = v.divida = v.editar = v.pessoa = v.conta = v.dir = v.editarContato = null; v.nova = v.contato = false; };
  // Folhas: fechar com ✕, Cancelar, fundo ou Esc; o foco volta para quem abriu
  const sh = root.querySelector(".sheet-backdrop .sheet");
  if (sh) {
    const volta = v.volta;
    const fecharFolha = () => { fechar(); ctx.rerender(); if (volta) document.querySelector(volta)?.focus(); };
    sh.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fecharFolha(); });
    sh.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharFolha(); });
    sh.querySelectorAll("[data-dv-fechar]").forEach((b) => (b.onclick = fecharFolha));
    setTimeout(() => (sh.querySelector("input:not([type=radio]):not([type=hidden])") || sh.querySelector("[data-dv-fechar]"))?.focus(), 0);
  }
  // Valor digitado na moeda escolhida → { valor, moeda?, valorMoeda? }
  const comMoeda = (moeda, digitado, antes = {}) => (moeda === moedaBase(state)
    ? { valor: digitado, moeda: undefined, valorMoeda: undefined }
    : { moeda, valorMoeda: digitado, valor: converter(state, digitado, moeda) ?? antes.valor ?? 0 });
  const confirma = (b) => { if (b.dataset.confirma) return true; b.dataset.confirma = "1"; b.textContent = "Toque de novo para confirmar"; return false; };

  // Acha ou cria a pessoa a partir do "Com quem" (p:id · u:userId · novo + nome)
  const pessoaDe = (quem, nomeNovo) => {
    if (quem.startsWith("p:")) return pessoas(state).find((p) => p.id === quem.slice(2));
    const con = quem.startsWith("u:") ? aceitas(ctx).find((c) => c.outro === quem.slice(2)) : null;
    const nome = con ? `@${con.usuario}` : (nomeNovo || "").trim();
    if (!nome) return null;
    const chave = (n) => String(n || "").trim().replace(/^@+/, "").toLowerCase();
    const ja = pessoas(state).find((p) => (con ? p.userId === con.outro : !p.userId && chave(p.nome) === chave(nome)));
    if (ja) return ja;
    const p = { id: novoId("pe-"), nome, inicio: toISO(new Date()), ...(con ? { userId: con.outro } : {}) };
    state.pessoas = [...pessoas(state), p];
    return p;
  };

  // Dívida com uma pessoa: vinculada vai para o Supabase; só na agenda fica na carteira
  async function anotarDivida(card, { tipo, nome, valor, data }) {
    if (card.userId) {
      await backend.compartilhar({ com: card.userId, tipo, nome, valor, freq: "unica", pagamentos: [], dados: {} });
      fechar(); await carregarRede(ctx, true);
    } else {
      state.dividasP = [...(state.dividasP || []), { id: novoId("dv-"), pessoa: card.pessoa.id, tipo, nome, valor, data }];
      fechar(); salvar();
    }
  }

  const abrir = root.querySelector("#dvn-abrir");
  if (abrir) abrir.onclick = () => { fechar(); v.nova = true; v.volta = "#dvn-abrir"; ctx.rerender(); };
  const abrirC = root.querySelector("#dvc-abrir");
  if (abrirC) abrirC.onclick = () => { fechar(); v.contato = true; v.volta = "#dvc-abrir"; ctx.rerender(); };
  const fc = root.querySelector("#dv-contato");
  if (fc) fc.addEventListener("submit", (e) => {
    e.preventDefault();
    const userId = fc.querySelector("#dvc-conta")?.value || null;
    const con = userId ? aceitas(ctx).find((c) => c.outro === userId) : null;
    const nome = fc.nome.value.trim() || (con ? `@${con.usuario}` : "");
    const r = criarContato(state, { nome, email: fc.email.value, userId }, { id: novoId("pe-"), hoje: toISO(new Date()) });
    if (r.erro) return toast(r.erro);
    fechar(); v.pessoa = chaveDe(r.pessoa); v.volta = "#dvc-abrir";
    salvar(); toast("Contato adicionado ✓");
  });
  root.querySelectorAll("[data-dv-ct-edit]").forEach((b) => (b.onclick = () => { v.editarContato = b.dataset.dvCtEdit; ctx.rerender(); }));
  root.querySelectorAll("[data-dv-ct-cancel]").forEach((b) => (b.onclick = () => { v.editarContato = null; ctx.rerender(); }));
  root.querySelectorAll("[data-dv-ct-form]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const r = editarContato(state, f.dataset.dvCtForm, { nome: f.nome ? f.nome.value : undefined, email: f.email.value });
    if (r.erro) return toast(r.erro);
    v.editarContato = null; salvar(); toast("Salvo ✓");
  }));
  const fn = root.querySelector("#dv-nova");
  if (fn) {
    const quem = fn.querySelector("#dvn-quem"), campoNome = fn.querySelector("#dvn-pessoa").closest(".field");
    const mostrarNome = () => { campoNome.hidden = quem.value !== "novo"; };
    quem.addEventListener("change", mostrarNome); mostrarNome();
    const atualizar = () => {
      const val = Number(fn.valor.value.replace(",", ".")) || 0, pt = partesMeioAMeio(val);
      const unica = fn.querySelector('input[name="quando"]:checked')?.value !== "repete";
      fn.querySelector("#dvn-minha").textContent = money(pt.minha, true); fn.querySelector("#dvn-outra").textContent = money(pt.outra, true);
      fn.querySelector("#dvn-unica").hidden = !unica; fn.querySelector("#dvn-repete").hidden = unica;
      fn.querySelector("#dvn-desde").closest(".field").querySelector(".lbl").textContent = unica ? "Data" : "A partir de";
      const d = dividaDeUmaVez(val, fn.querySelector('input[name="pagou"]:checked')?.value);
      fn.querySelector("#dvn-saldo").textContent = !unica || !val ? "" : d.tipo === "me_deve" ? `A outra pessoa me deve ${money(d.valor, true)}` : `Eu devo ${money(d.valor, true)}`;
    };
    fn.addEventListener("input", atualizar); fn.addEventListener("change", atualizar); atualizar();
  }
  if (fn) fn.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = fn.nome.value.trim(), valor = Number(fn.valor.value.replace(",", ".")), desde = fn.desde.value || toISO(new Date());
    const freq = (fn.querySelector('input[name="freq"]:checked') || {}).value || "semanal";
    if (!nome || !(valor > 0)) return toast("Preencha a conta e o valor");
    const p = pessoaDe(fn.querySelector("#dvn-quem").value, fn.pessoa.value);
    if (!p) return toast("Escreva o nome da pessoa");
    const m = comMoeda(fn.querySelector("#dvn-moeda").value, valor);
    if (fn.querySelector('input[name="quando"]:checked')?.value !== "repete") {
      // Só uma vez: vira uma dívida com a parte de quem não pagou (na moeda da carteira)
      const [base] = converterItens(state, [{ valor, ...m }]);
      if (base.semCotacao) return toast("Sem cotação dessa moeda agora — tente em dólar ou mais tarde");
      const d = dividaDeUmaVez(base.valor, fn.querySelector('input[name="pagou"]:checked')?.value);
      const card = p.userId ? { userId: p.userId, pessoa: p } : { pessoa: p };
      try { await anotarDivida(card, { ...d, nome, data: desde }); toast("Salvo ✓"); }
      catch (err) { toast(err.message || "Não consegui salvar"); }
      return;
    }
    if (freq === "semanal") salvarParte(state, "semanais", [...parte(state, "semanais"), { id: novoId("u-"), nome, ...m, grupo: "vida", compartilhado: true, pessoa: p.id, desde }]);
    else salvarParte(state, "compartilhadas", [...parte(state, "compartilhadas"), { id: novoId("c-"), nome, ...m, freq, pessoa: p.id, desde }]);
    v.nova = false;
    salvar();
  });

  // Contas antigas ainda sem pessoa: escolho com quem divido, a partir de hoje
  const fq = root.querySelector("#dv-primeira");
  if (fq) fq.addEventListener("submit", (e) => {
    e.preventDefault();
    const p = pessoaDe(fq.querySelector("#dvq-quem").value, fq.pessoa.value);
    if (!p) return toast("Escreva o nome da pessoa");
    salvarParte(state, "semanais", parte(state, "semanais").map((s) => (s.compartilhado && !s.pessoa ? { ...s, pessoa: p.id, desde: s.desde || p.inicio } : s)));
    salvarParte(state, "compartilhadas", parte(state, "compartilhadas").map((c) => (!c.pessoa ? { ...c, pessoa: p.id, desde: c.desde || p.inicio } : c)));
    salvar();
  });

  root.querySelectorAll("[data-dv-toggle]").forEach((b) => (b.onclick = () => {
    const [key, id] = b.dataset.dvToggle.split("|");
    const sem = { ...((state.compart || {})[key] || {}) };
    if (sem[id] === "sozinha") delete sem[id]; else sem[id] = "sozinha";
    state.compart = { ...(state.compart || {}), [key]: sem };
    salvar();
  }));
  root.querySelectorAll("[data-dv-edit]").forEach((b) => (b.onclick = () => { v.editar = b.dataset.dvEdit; ctx.rerender(); document.querySelector("[data-dv-editar] input")?.focus(); }));
  root.querySelectorAll("[data-dv-edit-cancel]").forEach((b) => (b.onclick = () => { v.editar = null; ctx.rerender(); }));
  root.querySelectorAll("[data-dv-editar]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const [origem, id] = f.dataset.dvEditar.split("|");
    const digitado = Number(f.valor.value);
    if (!(digitado > 0)) return;
    const moeda = f.querySelector("select").value;
    salvarParte(state, origem, parte(state, origem).map((x) => {
      if (x.id !== id) return x;
      const novo = { ...x, ...comMoeda(moeda, digitado, x) };
      if (novo.moeda === undefined) { delete novo.moeda; delete novo.valorMoeda; }
      return novo;
    }));
    v.editar = null;
    salvar(); toast("Salvo ✓");
  }));
  root.querySelectorAll("[data-dv-rmconta]").forEach((b) => (b.onclick = () => {
    if (!confirma(b)) return;
    const [origem, id] = b.dataset.dvRmconta.split("|");
    if (origem === "semanais") salvarParte(state, "semanais", parte(state, "semanais").filter((s) => s.id !== id || !s.id.startsWith("u-")).map((s) => (s.id === id ? { ...s, compartilhado: false } : s)));
    else salvarParte(state, "compartilhadas", parte(state, "compartilhadas").filter((c) => c.id !== id));
    fechar(); salvar();
  }));

  root.querySelectorAll("[data-dv-abrir]").forEach((b) => (b.onclick = () => {
    const [o, k, dir] = b.dataset.dvAbrir.split("|");
    const volta = b.closest(".sheet") ? v.volta : `[data-dv-abrir="${CSS.escape(b.dataset.dvAbrir)}"]`;
    fechar(); v[o] = k; v.dir = dir || null; v.volta = volta; ctx.rerender();
  }));
  root.querySelectorAll("[data-dv-det]").forEach((d) => d.addEventListener("toggle", () => {
    if (!d.isConnected) return; // evento atrasado de um desenho anterior
    const [o, k] = d.dataset.dvDet.split("|");
    if (d.open) v[o] = k; else if (v[o] === k) v[o] = null;
  }));

  root.querySelectorAll("[data-dv-pagar]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const valor = Number(f.valor.value), data = f.data.value;
    const dir = f.querySelector('input[name="dir"]:checked').value;
    if (!(valor > 0) || !data) return;
    try { await registrarPagamento(ctx, cardDe(f.dataset.dvPagar), dir, valor, data); fechar(); ctx.rerender(); toast("Salvo ✓"); }
    catch (err) { console.error(err); toast("Não consegui salvar"); }
  }));
  root.querySelectorAll("[data-dv-rmpg]").forEach((b) => (b.onclick = async () => {
    if (!confirma(b)) return;
    try { await apagarPagamento(ctx, JSON.parse(b.dataset.dvRmpg)); ctx.rerender(); } catch { toast("Não consegui apagar"); }
  }));

  root.querySelectorAll("[data-dv-divida]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const card = cardDe(f.dataset.dvDivida);
    const nome = f.nome.value.trim(), valor = Number(f.valor.value);
    const tipo = f.querySelector('input[name="tipo"]:checked').value;
    if (!nome || !(valor > 0)) return;
    try { await anotarDivida(card, { tipo, nome, valor, data: toISO(new Date()) }); }
    catch (err) { toast(err.message || "Não consegui salvar"); }
  }));
  root.querySelectorAll("[data-dv-rmdiv]").forEach((b) => (b.onclick = async () => {
    if (!confirma(b)) return;
    const ref = JSON.parse(b.dataset.dvRmdiv);
    if (ref.local) { state.dividasP = (state.dividasP || []).filter((d) => d.id !== ref.local); salvar(); return; }
    try { await backend.apagarCompartilhado(ref.row); await carregarRede(ctx, true); } catch { toast("Não consegui remover"); }
  }));

  // Pessoa só com nome → vinculo a um @ (o que estava só comigo vai para o Supabase)
  root.querySelectorAll("[data-dv-vincular]").forEach((f) => f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = f.dataset.dvVincular, userId = f.querySelector("select").value;
    const p = pessoas(state).find((x) => x.id === id);
    const card = { chave: `u:${userId}`, pessoa: { ...p, userId }, userId };
    try {
      for (const d of (state.dividasP || []).filter((x) => x.pessoa === id))
        await backend.compartilhar({ com: userId, tipo: d.tipo, nome: d.nome, valor: d.valor, freq: "unica", pagamentos: [], dados: {} });
      state.pessoas = pessoas(state).map((x) => (x.id === id ? { ...x, userId, nome: `@${arroba(ctx, userId)}` } : x));
      await carregarRede(ctx, true);
      await publicarLivros(ctx);
      for (const pg of (state.pagDivisao || []).filter((x) => x.pessoa === id)) await registrarPagamento(ctx, card, pg.dir, pg.valor, pg.data);
      state.dividasP = (state.dividasP || []).filter((x) => x.pessoa !== id);
      state.pagDivisao = (state.pagDivisao || []).filter((x) => x.pessoa !== id);
      salvar(); toast("Vinculado ✓");
    } catch (err) { console.error(err); toast("Não consegui vincular"); }
  }));
  root.querySelectorAll("[data-dv-rmpessoa]").forEach((b) => (b.onclick = () => {
    if (!confirma(b)) return;
    state.pessoas = pessoas(state).filter((p) => p.id !== b.dataset.dvRmpessoa);
    fechar(); salvar();
  }));
}

// Bloco do contato dentro da folha da pessoa: e-mail e editar
function contatoHtml(card, editando) {
  const p = card.pessoa;
  if (editando) return `<form class="dv-form dv-ct-form" data-dv-ct-form="${esc(p.id)}" novalidate autocomplete="off">
      <div class="fields stack">
        ${p.userId ? "" : field({ id: `dvce-n-${p.id}`, name: "nome", label: "Nome ou @", type: "text", value: p.nome, attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false"' })}
        ${field({ id: `dvce-e-${p.id}`, name: "email", label: "E-mail (opcional)", type: "email", value: p.email || "", placeholder: "nome@email.com", attrs: 'autocapitalize="none" spellcheck="false"' })}
      </div>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-ct-cancel>Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
    </form>`;
  return `<div class="dv-ct">
      <p class="dv-ct-info"><span>${p.userId ? "Vinculado a uma conta do Savia" : "Só na minha agenda"}</span>${p.email ? `<small>${esc(p.email)}</small>` : ""}</p>
      <button type="button" class="link" data-dv-ct-edit="${esc(p.id)}">Editar contato</button>
    </div>`;
}
