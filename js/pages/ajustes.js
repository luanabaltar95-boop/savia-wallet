// =========================================================
// PÁGINA AJUSTES — onde a carteira é montada (grupos com ícone e rótulo):
// meu pagamento · objetivos · bancos · contas a pagar (fixas por categoria,
// da semana, em atraso) · cartões · dívidas · parcelamentos.
// O dia a dia (registrar gasto, pagar, conferir saldo) fica nas próprias telas;
// o topo de Ajustes tem atalhos para elas.
// Nada muda até tocar em Salvar; aí a carteira inteira se recalcula.
// =========================================================
import { ir, caminhoDe } from "../core/rotas.js";
import { syncNote, sairDaConta } from "../core/sync.js";
import { MOEDAS, moedaBase, emOutraMoeda, converter, fmtMoeda } from "../core/cambio.js";
import { cambioHtml, bindCambio } from "./cambio.js";
import { fusoHtml, bindFuso, fusoResumo } from "./fusoAjustes.js";
import { meuMenuHtml, bindMeuMenu } from "./meuMenu.js";
import { bancosAjustesHtml, bindBancosAjustes } from "./bancosAjustes.js";
import { listaCartoesHtml, bindCartoes } from "../components/cartoes.js";
import { gerenciadorContasHtml, bindGerenciadorContas } from "../components/gerenciadorContas.js";
import { pagamentoHtml, bindPagamento, resumoPagamento } from "./pagamentoAjustes.js";
import { objetivoHtml, bindObjetivo, objetivoResumo } from "./objetivoAjustes.js";
import { ativo, blocoLiberado } from "../core/modulos.js";
import { backend } from "../core/backend.js";
import { avisar } from "../components/acesso.js";
import { SENHA_MIN, conferirNovaSenha, mensagemSenha } from "../core/senha.js";
import { dadosHtml, bindDados } from "./dados.js";
import { conexoesHtml, bindConexoes } from "./conexoes.js";
import { parte, salvarParte } from "../core/config.js";
import { FREQS, pagoDe } from "../core/plan.js";
import { money, shortDate } from "../core/format.js";
import { fromISO, toISO, addDays, pagamentoAte, nextPayday } from "../core/calendar.js";
import { field, select, segmented, esc, toast, menuLinha } from "../components/ui.js";
import { ICONE, ICO } from "../components/icones.js";
import { contasCorrentes } from "../core/caixa.js";

// Linha resumida: nome e detalhe à esquerda, valor à direita
const resumoRow = (nome, [valor, detalhe], barra = null) => `<summary>
  <span class="name">${esc(nome || "Sem nome")}${detalhe ? `<small>${esc(detalhe)}</small>` : ""}${barra != null ? `<span class="ct-uso larga row-barra" role="img" aria-label="${Math.round(barra * 100)}% das parcelas pela data"><i style="width:${(barra * 100).toFixed(1)}%"></i></span>` : ""}</span>
  <span class="value">${valor}</span></summary>`;

const blocoDe = (chave) => (["mensais", "semanais"].includes(chave) ? "contas" : (SECOES.find((x) => x.chave === chave) || {}).bloco || null);

// Débito automático: o banco tira sozinho na data (o plano reserva o valor inteiro)
const opcoesDebito = (st) => [{ id: "", label: "Não, eu pago" }, ...contasCorrentes(st).map((b) => ({ id: b.id, label: `Sim, da ${b.banco}` }))];

// Blocos de Ajustes, na ordem em que a carteira é montada
const BLOCOS = [
  { id: "ciclo", titulo: "Meu pagamento", icone: ICO.moedas },
  { id: "contas", titulo: "Contas a pagar", icone: ICO.pagar },
  { id: "cartoes", titulo: "Cartões", icone: ICO.cartao },
  { id: "dividas", titulo: "Dívidas", icone: ICO.alerta },
  { id: "financiamentos", titulo: "Parcelamentos", icone: ICO.transferir },
];
const ico = (svg) => `<span class="sec-ico" aria-hidden="true">${svg}</span>`;

const novoId = () => "u-" + Date.now().toString(36);
const opcoesDivida = (state) => [{ id: "", label: "Nenhuma" }, ...parte(state, "outras").map((o) => ({ id: o.id, label: o.nome || "Sem nome" }))];
const opcoesCategoria = (state) => parte(state, "categorias");

// Listas editáveis: cada uma pertence a um bloco
const SECOES = [
  {
    chave: "mensais", bloco: null, titulo: "Contas fixas", agrupar: true,
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "valor", label: "Valor" },
      { f: "dia", label: "Dia do vencimento" },
      { f: "freq", label: "Frequência", type: "select", options: () => FREQS },
      { f: "categoria", label: "Categoria", type: "select", options: opcoesCategoria },
      { f: "desde", label: "A partir de", type: "date" },
      { f: "ate", label: "Até (opcional)", type: "date" },
      { f: "divida", label: "Abate a dívida", type: "select", options: opcoesDivida },
      { f: "investimento", label: "É investimento", type: "checkbox" },
    ],
    novo: (cat) => ({ id: novoId(), nome: "", valor: 0, dia: 1, freq: "mensal", categoria: cat || "outras", grupo: "contas", diaConfirmar: true }),
    resumo: (r) => [money(r.valor, true), r.diaConfirmar ? "dia a confirmar" : `dia ${r.dia}`],
  },
  {
    chave: "semanais", bloco: null, titulo: "Custos da semana",
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "valor", label: "Por semana" },
      { f: "compartilhado", label: "Dividido (aba Dividir)", type: "checkbox" },
    ],
    novo: () => ({ id: novoId(), nome: "", valor: 0, grupo: "vida" }),
    resumo: (r) => [money(r.valor, true), "por semana"],
  },
  // Lista única: semanais + mensais, organizada por frequência (renderContas)
  { chave: "contas", bloco: "contas", unificada: true, titulo: "Contas" },
  {
    chave: "pontuais", bloco: "contas", titulo: "Em atraso e contas únicas",
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "valor", label: "Valor" },
      { f: "semana", label: "Pagar no pagamento de", type: "date" },
      { f: "atrasado", label: "Está atrasada", type: "checkbox" },
      { f: "semParcial", label: "Só aceita o valor inteiro", type: "checkbox" },
      { f: "naoAtrasa", label: "Não pode atrasar", type: "checkbox" },
      { f: "divida", label: "Abate a dívida", type: "select", options: opcoesDivida },
    ],
    novo: () => ({ id: novoId(), nome: "", valor: 0, grupo: "contas", atrasado: true, acao: "pagar", semana: toISO(nextPayday()) }),
    resumo: (r) => [money(r.valor, true), r.atrasado ? "atrasada" : ""],
  },
  {
    chave: "cartoes", bloco: "cartoes", titulo: "Meus cartões",
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "saldo", label: "Saldo da fatura" },
      { f: "minimo", label: "Pagamento mínimo" },
      { f: "apr", label: "Juros ao ano (%)" },
      { f: "limite", label: "Limite" },
      { f: "dia", label: "Dia do vencimento" },
      { f: "debito", label: "Pagamento automático do mínimo", type: "select", options: opcoesDebito },
    ],
    novo: () => ({ id: novoId(), nome: "", saldo: 0, minimo: 0, apr: 0, limite: 0, dia: 1 }),
    resumo: (r) => [money(r.saldo), `vence dia ${r.dia} · mínimo ${money(r.minimo)}`],
  },
  {
    chave: "outras", bloco: "dividas", titulo: "Empréstimos e outras dívidas",
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "saldo", label: "Saldo" },
      { f: "parcela", label: "Parcela por mês" },
      { f: "ate", label: "Previsão de quitar (opcional)", type: "date" },
      { f: "nota", label: "Observação", type: "text" },
    ],
    novo: () => ({ id: novoId(), nome: "", saldo: 0, parcela: 0, nota: "" }),
    resumo: (r) => [money(r.saldo), r.parcela ? `${money(r.parcela)} por mês` : ""],
  },
  {
    chave: "parcelas", bloco: "financiamentos", titulo: "Financiamentos e parcelamentos",
    hint: "",
    cols: [
      { f: "nome", label: "Nome", type: "text" },
      { f: "valor", label: "Parcela" },
      { f: "dia", label: "Dia do vencimento" },
      { f: "desde", label: "Primeira parcela", type: "date" },
      { f: "ate", label: "Última parcela", type: "date" },
      { f: "total", label: "Total financiado (opcional)" },
      { f: "divida", label: "Abate a dívida", type: "select", options: opcoesDivida },
      { f: "debito", label: "Débito automático", type: "select", options: opcoesDebito },
      { f: "naoAtrasa", label: "Não pode atrasar", type: "checkbox" },
    ],
    novo: () => ({ id: novoId(), nome: "", valor: 0, dia: 1, grupo: "minimos", ate: "" }),
    resumo: (r) => { const c = contagemParcelas(r); return [`${money(r.valor, true)}<small>/mês</small>`, [`dia ${r.dia}`, c ? `parcela ${c.atual} de ${c.total} pela data` : "", r.ate ? `termina ${mesAno(r.ate)}` : "sem data de fim"].filter(Boolean).join(" · ")]; },
    barra: (r) => { const c = contagemParcelas(r); return c ? c.atual / c.total : null; },
  },
];

// Parcelas pela data (primeira e última): estimativa de calendário, não confirma pagamentos
const MESES_C = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesAno = (iso) => { const d = fromISO(iso); return `${MESES_C[d.getMonth()]}/${d.getFullYear()}`; };
export function contagemParcelas(r, hoje = new Date()) {
  if (!r.desde || !r.ate) return null;
  const a = fromISO(r.desde), b = fromISO(r.ate);
  const total = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
  if (!(total > 0)) return null;
  let atual = (hoje.getFullYear() - a.getFullYear()) * 12 + hoje.getMonth() - a.getMonth() + (hoje.getDate() >= a.getDate() ? 1 : 0);
  atual = Math.max(0, Math.min(total, atual));
  return { atual, total };
}

// Qualquer data escolhida vira o dia de pagamento cuja lista inclui a data
function sextaDe(iso) {
  if (!iso) return "";
  return toISO(pagamentoAte(fromISO(iso)));
}

function periodo(r) {
  if (r.desde) return `a partir de ${shortDate(fromISO(r.desde))}`;
  if (r.ate) return `até ${shortDate(fromISO(r.ate))}`;
  return "";
}

function linha(sec, r, i, state) {
  const campos = sec.cols.map((c) => {
    const id = `${sec.chave}-${i}-${c.f}`;
    const attrs = `data-k="${sec.chave}" data-i="${i}" data-f="${c.f}"`;
    if (c.type === "select") {
      const v = String(r[c.f] ?? (c.f === "freq" ? "mensal" : ""));
      return `<label class="field" for="${id}"><span class="lbl">${esc(c.label)}</span>
        <select id="${id}" ${attrs}>${c.options(state).map((o) => `<option value="${esc(o.id)}" ${String(o.id) === v ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`;
    }
    if (c.type === "checkbox") {
      return `<label class="check-field" for="${id}"><input class="check" id="${id}" type="checkbox" ${(c.f === "investimento" ? r.grupo === "investimento" : r[c.f]) ? "checked" : ""} ${attrs}><span>${esc(c.label)}</span></label>`;
    }
    return field({ id, label: c.label, type: c.type || "number", value: r[c.f], attrs, note: "" });
  }).join("");
  const p = periodo(r);
  return `<details class="row-edit">
    ${resumoRow(r.nome, sec.resumo(r), sec.barra ? sec.barra(r) : null)}
    ${p ? `<p class="hint">Vale ${p}.</p>` : ""}
    <form class="row-form" data-form="${sec.chave}" data-i="${i}" novalidate>
      <div class="fields stack">${campos}</div>
      <div class="save-bar">
        <button class="btn primary" type="submit">Salvar</button>
        <button class="btn" type="button" data-fechar-row>Cancelar</button>
        <span class="save-msg" aria-live="polite"></span>
        ${sec.fixo ? "" : `<button class="link danger-link" type="button" data-rm="${sec.chave}" data-i="${i}">remover</button>`}
      </div>
    </form>
  </details>`;
}

// Telas de Ajustes (#ajustes/<id>). O índice é um menu; nenhuma tela abre formulário sozinha.
const TELAS = {
  ciclo: "Meus ganhos", bancos: "Bancos", contas: "Contas a pagar", cartoes: "Cartões", dividas: "Dívidas", financiamentos: "Parcelamentos",
  objetivo: "Meus objetivos", conexoes: "Conexões", menu: "Personalizar menu", cambio: "Moedas e câmbio", fuso: "Fuso horário",
  perfil: "Meu perfil", seguranca: "Segurança", dados: "Meus dados", senha: "Trocar senha", email: "Trocar e-mail",
};
const SETA_V = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>`;

function menuAjustes(ctx) {
  const { state } = ctx;
  const ciclo = parte(state, "ciclo");
  const n = (k) => parte(state, k).length;
  const linha = (id, icon, nome, info) => menuLinha({ href: caminhoDe(`ajustes/${id}`), icon, nome, info });
  const grupo = (titulo, linhas) => (linhas.filter(Boolean).length ? `<section class="grupo-menu"><h2>${titulo}</h2><ul class="menu-lista">${linhas.filter(Boolean).join("")}</ul></section>` : "");
  const u = ctx.usuario || "";
  return `
    <header class="page-head"><h1>Ajustes</h1></header>
    <a class="perfil-linha" href="/perfil"><span class="avatar" aria-hidden="true">${esc((u[0] || "?").toUpperCase())}</span>
      <span><b>@${esc(u)}</b><small>Meu perfil</small></span><span class="ml-seta" aria-hidden="true">${ICO.seta}</span></a>
    ${grupo("Meu dinheiro", [
      linha("ciclo", ICO.moedas, "Meus ganhos", resumoPagamento(ciclo)),
      linha("bancos", ICO.banco, "Bancos", (state.bancos || []).length),
      linha("contas", ICO.pagar, "Contas a pagar", n("mensais") + n("semanais") + n("pontuais")),
      blocoLiberado(state, "cartoes") ? linha("cartoes", ICO.cartao, "Cartões", n("cartoes")) : "",
      blocoLiberado(state, "dividas") ? linha("dividas", ICO.alerta, "Dívidas", n("outras")) : "",
      blocoLiberado(state, "financiamentos") ? linha("financiamentos", ICO.transferir, "Parcelamentos", n("parcelas")) : "",
    ])}
    ${grupo("Minha jornada", [
      linha("objetivo", ICO.estrela, "Meus objetivos", objetivoResumo(ctx)),
      ativo(state, "dividir") ? linha("conexoes", ICO.pessoa, "Conexões", "") : "",
    ])}
    ${grupo("Meu aplicativo", [
      linha("menu", ICO.menu, "Personalizar menu", ""),
      ativo(state, "moedas") ? linha("cambio", ICO.moedas, "Moedas e câmbio", moedaBase(state)) : "",
      linha("fuso", ICO.pagar, "Fuso horário", fusoResumo(state)),
      linha("seguranca", ICO.cadeado, "Segurança", ""),
      linha("dados", ICO.dados, "Meus dados", ""),
    ])}
    <button class="sair-link" type="button" id="sair">Sair</button>
    ${syncNote(ctx)}`;
}

export function renderAjustes(root, ctx) {
  const { state, persist } = ctx;
  const ciclo = parte(state, "ciclo");
  // Link de outra página (data-abrir-sec) para uma seção: abre a tela dela.
  // Voltando de uma tela para o índice, o mesmo pedido não reabre a tela.
  const tela = ctx.sub && TELAS[ctx.sub] ? ctx.sub : null;
  const pedido = ctx.openSec === "perfil-seguranca" ? "seguranca" : ctx.openSec;
  if (!tela && pedido && TELAS[pedido] && pedido !== ctx.telaAj) { ir(`ajustes/${pedido}`, { substituir: true }); return; }
  if (!tela) {
    ctx.openSec = null; ctx.telaAj = null;
    root.innerHTML = menuAjustes(ctx);
    root.querySelector("#sair").onclick = async () => { await sairDaConta(ctx); ir("login"); };
    return;
  }
  ctx.telaAj = tela;
  // As seções antigas abrem pelo ctx.openSec: a tela é a seção aberta
  if (ctx.openSec !== tela) ctx.openSec = tela;
  // Uma lista (subseção) dentro de um bloco
  const lista = (sec, _, todas) => {
    const unica = todas.length === 1; // título do bloco já diz o que é
    const rows = parte(state, sec.chave);
    let corpo;
    if (sec.agrupar) {
      const cats = parte(state, "categorias");
      const ids = new Set(cats.map((c) => c.id));
      const grupos = [...cats, ...(rows.some((r) => !ids.has(r.categoria || "outras")) && !ids.has("outras") ? [{ id: "outras", label: "Outras" }] : [])];
      corpo = grupos.filter((g) => rows.some((r) => (ids.has(r.categoria || "outras") ? (r.categoria || "outras") : "outras") === g.id)).map((g) => {
        const its = rows.map((r, i) => [r, i]).filter(([r]) => (ids.has(r.categoria || "outras") ? (r.categoria || "outras") : "outras") === g.id);
        const total = its.reduce((t, [r]) => t + Number(r.valor || 0), 0);
        return `<div class="cat-grupo">
          <div class="cat-head"><h4>${esc(g.label)}</h4><span>${its.length ? money(total, true) : ""}</span></div>
          <div class="rows">${its.map(([r, i]) => linha(sec, r, i, state)).join("")}</div>
        </div>`;
      }).join("") + `<div class="inline-btns"><button class="btn primary add-btn" data-add="${sec.chave}">+ Adicionar</button>` + (ctx.novaCat
        ? `<form class="inline nova-cat" id="form-cat" novalidate>${field({ id: "cat-nome", label: "Nova categoria", type: "text", value: "" })}<button class="btn primary" type="submit">Criar</button></form>`
        : `<button class="btn primary add-btn" id="add-cat">+ Adicionar</button>`) + `</div>
        <p class="hint">Categorias: ${cats.map((c) => esc(c.label)).join(" · ")}</p>`;
    } else {
      corpo = `<div class="rows">${rows.map((r, i) => linha(sec, r, i, state)).join("")}</div>
        <button class="btn primary add-btn" data-add="${sec.chave}">+ Adicionar</button>`;
    }
    return `<section class="sub" data-sub="${sec.chave}">
      ${unica ? "" : `<div class="sub-head"><h3>${sec.titulo}</h3><span class="total">${rows.length}</span></div>`}
      ${sec.hint ? `<p class="hint">${sec.hint}</p>` : ""}
      ${corpo}
    </section>`;
  };


  const conteudo = {
    ciclo: () => pagamentoHtml(ctx),
    objetivo: () => objetivoHtml(ctx),
    contas: () => gerenciadorContasHtml(ctx),
    // Mesmo componente de Dívidas → Cartões (lista, folha, atualização rápida e o formulário "cartao")
    cartoes: () => `<section class="card bk-lista-card" aria-label="Meus cartões">${ctx.seed.cartoes.length ? listaCartoesHtml(ctx) : `<p class="hint">Nenhum cartão ainda.</p>`}</section>
      <button class="btn primary block" type="button" data-cadastro="cartao">${ICO.mais} Adicionar cartão</button>`,
    dividas: () => SECOES.filter((x) => x.bloco === "dividas").map(lista).join(""),
    financiamentos: () => {
      const ps = parte(state, "parcelas");
      const ativas = ps.filter((r) => { const c = contagemParcelas(r); return !c || c.atual < c.total; });
      return `${ps.length ? `<section class="card bk-resumo"><p class="bk-tot-lbl">Parcelas por mês</p><b class="bk-tot num">${money(ativas.reduce((a, r) => a + Number(r.valor || 0), 0), true)}</b>
        <p class="bk-sub">${ativas.length} ${ativas.length === 1 ? "parcelamento ativo" : "parcelamentos ativos"}${ps.length > ativas.length ? ` · ${ps.length - ativas.length} terminado${ps.length - ativas.length > 1 ? "s" : ""}` : ""}</p>
        <p class="bk-nota">A contagem de parcelas é pela data (primeira e última); os pagamentos confirmados ficam em Hoje.</p></section>` : ""}
        <div class="card parc-lista">${SECOES.filter((x) => x.bloco === "financiamentos").map(lista).join("")}</div>`;
    },
    bancos: () => bancosAjustesHtml(ctx),
    menu: () => meuMenuHtml(ctx),
    cambio: () => cambioHtml(ctx),
    fuso: () => fusoHtml(ctx),
    conexoes: () => conexoesHtml(ctx),
    dados: () => dadosHtml(ctx),
    perfil: () => `<div class="perfil-linha estatico"><span class="avatar" aria-hidden="true">${esc(((ctx.usuario || "?")[0]).toUpperCase())}</span><span><b>@${esc(ctx.usuario || "")}</b><small>Meu @ na Savia</small></span></div>
      <ul class="menu-lista">${menuLinha({ href: "/ajustes/seguranca", icon: ICO.cadeado, nome: "Segurança", info: "senha e e-mail" })}${menuLinha({ href: "/ajustes/dados", icon: ICO.dados, nome: "Meus dados", info: "" })}${ativo(state, "dividir") ? menuLinha({ href: "/ajustes/conexoes", icon: ICO.pessoa, nome: "Conexões", info: "" }) : ""}</ul>
      <button class="sair-link" type="button" id="sair">Sair</button>`,
    // Segurança: um menu; cada formulário sensível tem a sua tela (nunca dois abertos juntos)
    seguranca: () => `<ul class="menu-lista">
        ${menuLinha({ href: "/ajustes/senha", icon: ICO.cadeado, nome: "Trocar senha" })}
        ${menuLinha({ href: "/ajustes/email", icon: ICO.pessoa, nome: "Trocar e-mail" })}
        ${ativo(state, "dividir") ? menuLinha({ href: "/ajustes/conexoes", icon: ICO.pessoa, nome: "Privacidade e conexões", info: "quem me encontra pelo @" }) : ""}
        ${menuLinha({ href: "/ajustes/dados", icon: ICO.dados, nome: "Exportar ou importar meus dados" })}
      </ul>
      <button class="sair-link" type="button" id="sair">Encerrar sessão</button>`,
    senha: () => `<section class="card">
      <form id="form-perfil" novalidate autocomplete="on">
        <input type="text" name="conta" value="${esc(ctx.usuario || "")}" autocomplete="username" hidden>
        <div class="fields stack">
          ${field({ id: "pf-atual", name: "atual", label: "Senha atual", type: "password", attrs: 'autocomplete="current-password"' })}
          ${field({ id: "pf-nova", name: "nova", label: "Nova senha", type: "password", attrs: 'autocomplete="new-password"' })}
          ${field({ id: "pf-nova2", name: "nova2", label: "Repetir nova senha", type: "password", attrs: 'autocomplete="new-password"' })}
          ${ctx.pedirCodigo ? field({ id: "pf-codigo", name: "codigo", label: "Código que chegou no meu e-mail", type: "text", attrs: 'inputmode="numeric" autocomplete="one-time-code"' }) : ""}
        </div>
        <p class="hint">Pelo menos ${SENHA_MIN} caracteres. Esqueci a atual? Saio e uso "Esqueci minha senha".</p>
        <p class="preview" id="pf-msg" aria-live="polite"></p>
        <button class="btn primary block" type="submit">Salvar senha</button>
      </form></section>`,
    email: () => `<section class="card">
      <form id="form-email" novalidate autocomplete="off">
        <div class="fields stack">
          ${field({ id: "pf-email", name: "email", label: "Novo e-mail", type: "email", attrs: 'autocapitalize="none" inputmode="email" autocomplete="email"' })}
        </div>
        <p class="hint">Mando um link de confirmação para o novo e-mail. Só troca depois de confirmar.</p>
        <p class="preview" id="pe-msg" aria-live="polite"></p>
        <button class="btn primary block" type="submit">Mandar confirmação</button>
      </form></section>`,
  }[tela];
  const voltar = tela === "senha" || tela === "email" ? "seguranca" : tela === "seguranca" || tela === "dados" ? (ctx.vindoDoPerfil ? "perfil" : "") : "";
  root.innerHTML = `
    <div class="tela-aj">
      <header class="tela-topo">
        <a class="voltar-link" href="/ajustes${voltar ? `/${voltar}` : ""}" id="aj-voltar">${SETA_V}${voltar ? TELAS[voltar] : "Ajustes"}</a>
        <h1>${TELAS[tela]}</h1>
      </header>
      ${conteudo()}
      ${syncNote(ctx)}
    </div>`;
  root.querySelectorAll('a[href="/ajustes/seguranca"], a[href="/ajustes/dados"]').forEach((a) => a.addEventListener("click", () => { ctx.vindoDoPerfil = tela === "perfil"; }));

  const salvar = () => { persist(); ctx.rerender(); };

  // Lembra qual categoria está aberta (uma por vez)
  root.querySelectorAll("details.sec").forEach((d) => {
    d.addEventListener("toggle", () => {
      // Evento atrasado de um desenho anterior (o elemento já saiu da página): ignora,
      // senão ele fecharia a seção que acabou de abrir no desenho novo
      if (!d.isConnected) return;
      if (d.open) {
        ctx.openSec = d.dataset.sec;
        root.querySelectorAll("details.sec").forEach((o) => { if (o !== d) o.open = false; });
      } else if (ctx.openSec === d.dataset.sec) ctx.openSec = null;
    });
  });

  // Edição: nada muda até tocar em Salvar. Ao salvar, a carteira inteira recalcula.
  const marcarAlterado = (form) => {
    const msg = form.querySelector(".save-msg");
    msg.textContent = "alterações não salvas";
    msg.className = "save-msg warn";
  };

  root.querySelectorAll("form.row-form, form.conta-form").forEach((form) => {
    form.addEventListener("input", () => marcarAlterado(form));
    form.addEventListener("change", () => marcarAlterado(form));
  });

  root.querySelectorAll("form.row-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const k = form.dataset.form, i = Number(form.dataset.i);
      const rows = JSON.parse(JSON.stringify(parte(state, k)));
      const r = rows[i];
      form.querySelectorAll("[data-f]").forEach((el) => {
        const f = el.dataset.f;
        const antes = r[f];
        if (f === "investimento") { r.grupo = el.checked ? "investimento" : "contas"; return; }
        if (el.type === "checkbox") r[f] = el.checked;
        else if (f === "semana") r[f] = el.value ? sextaDe(el.value) : r[f];
        else if (el.type === "number") r[f] = el.value === "" ? 0 : Number(el.value);
        else if (el.tagName === "SELECT" && (f === "divida" || f === "debito")) { if (el.value) r[f] = el.value; else delete r[f]; }
        else if (el.type === "date" && !el.value && ["desde", "ate"].includes(f)) delete r[f];
        else r[f] = el.value;
        if (r[f] === antes) return;
        if ((k === "cartoes" || k === "outras") && f === "saldo") r.saldoEm = Date.now();
        if (k === "cartoes" && f === "minimo") r.confirmado = true;
        if (["valor", "minimo", "dia"].includes(f)) r.estimativa = false; // você confirmou o valor
        if (f === "dia") r.diaConfirmar = false;
      });
      salvarParte(state, k, rows);
      ctx.openRow = null; // fecha o item ao salvar
      ctx.openSec = blocoDe(k);
      ctx.salvoEm = `${k}|${i}`;
      salvar();
    });
  });


  root.querySelectorAll("[data-add]").forEach((b) => {
    b.onclick = () => {
      const sec = SECOES.find((s) => s.chave === b.dataset.add);
      const rows = [...parte(state, sec.chave), sec.novo(b.dataset.cat)];
      salvarParte(state, sec.chave, rows);
      ctx.openRow = `${sec.chave}|${rows.length - 1}`;
      ctx.openSec = sec.bloco;
      salvar();
    };
  });
  root.querySelectorAll("[data-rm]").forEach((b) => {
    b.onclick = () => {
      const rows = parte(state, b.dataset.rm).filter((_, i) => i !== Number(b.dataset.i));
      salvarParte(state, b.dataset.rm, rows);
      ctx.openSec = blocoDe(b.dataset.rm);
      salvar();
    };
  });

  // Meu perfil: trocar senha (o Supabase pede a senha atual e, se a sessão
  // for antiga, um código de reautenticação mandado para o meu e-mail)
  const fp = root.querySelector("#form-perfil");
  if (fp) fp.addEventListener("submit", async (e) => {
    e.preventDefault();
    const aviso = (t, ok) => avisar(fp, "pf-msg", t, ok);
    if (!fp.atual.value) return aviso("Digite a senha atual.");
    const m = conferirNovaSenha(fp.nova.value, fp.nova2.value);
    if (m) return aviso(m);
    const dados = { nova: fp.nova.value, atual: fp.atual.value, codigo: fp.codigo ? fp.codigo.value.trim() : "" };
    try { await backend.trocarSenha(dados); }
    catch (err) {
      if (err.code === "reauthentication_needed" && !ctx.pedirCodigo) {
        try { await backend.pedirCodigo(); } catch (e2) { return aviso(mensagemSenha(e2)); }
        ctx.pedirCodigo = true; ctx.openSec = "perfil"; ctx.rerender();
        const f2 = document.querySelector("#form-perfil");
        if (f2) { f2.atual.value = dados.atual; f2.nova.value = dados.nova; f2.nova2.value = dados.nova; avisar(f2, "pf-msg", mensagemSenha(err)); f2.codigo.focus(); }
        return;
      }
      return aviso(mensagemSenha(err));
    }
    ctx.pedirCodigo = false;
    ctx.openSec = null;
    ctx.rerender();
    toast("Senha trocada ✓");
  });
  const fe = root.querySelector("#form-email");
  if (fe) fe.addEventListener("submit", async (e) => {
    e.preventDefault();
    const novo = fe.email.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(novo)) return avisar(fe, "pe-msg", "Digite um e-mail válido.");
    try { await backend.trocarEmail(novo); } catch (err) { return avisar(fe, "pe-msg", err.code === "email_exists" ? "Não consegui usar esse e-mail." : "Não consegui pedir a troca agora."); }
    fe.email.value = "";
    avisar(fe, "pe-msg", "Mandei a confirmação. A troca vale depois que eu abrir o link (talvez nos dois e-mails).", true);
  });

  bindDados(root, ctx);
  bindConexoes(root, ctx);
  bindCambio(root, ctx);
  bindFuso(root, ctx);
  bindMeuMenu(root, ctx);
  bindBancosAjustes(root, ctx);
  bindPagamento(root, ctx);
  bindObjetivo(root, ctx);
  bindGerenciadorContas(root, ctx);
  bindCartoes(root, ctx);
  const sair = root.querySelector("#sair");
  if (sair) sair.onclick = async () => { await sairDaConta(ctx); ir("login"); };

  // Editando um item: só ele fica aberto; Cancelar fecha sem salvar
  root.querySelectorAll("details.row-edit").forEach((d) => d.addEventListener("toggle", () => {
    if (!d.open || !d.isConnected) return;
    root.querySelectorAll("details.row-edit[open]").forEach((o) => { if (o !== d) o.open = false; });
  }));
  root.querySelectorAll("[data-fechar-row]").forEach((b) => (b.onclick = () => {
    const d = b.closest("details.row-edit");
    const f = d.querySelector("form");
    if (f) f.reset();
    d.open = false;
    ctx.openRow = null;
  }));

  // Mantém aberto o item que estava sendo editado
  if (ctx.openRow) {
    const [k, i] = ctx.openRow.split("|");
    const form = root.querySelector(`form[data-form="${k}"][data-i="${i}"]`);
    if (form) form.closest("details").open = true;
  }
  // Confirmação depois de salvar: o item fecha e o título mostra "salvo ✓"
  if (ctx.salvoEm) {
    let summary;
    if (["metas", "ciclo", "contas"].includes(ctx.salvoEm)) summary = root.querySelector(`details[data-sec="${ctx.salvoEm}"] > summary`);
    else {
      const [k, i] = ctx.salvoEm.split("|");
      const form = root.querySelector(`form[data-form="${k}"][data-i="${i}"]`);
      summary = form && form.closest("details").querySelector("summary");
    }
    if (summary) summary.scrollIntoView({ block: "nearest" });
    toast("Salvo ✓");
    ctx.salvoEm = null;
  }

}
