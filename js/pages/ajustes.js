// =========================================================
// PÁGINA AJUSTES — onde a carteira é montada (grupos com ícone e rótulo):
// meu pagamento · objetivos · bancos · contas a pagar (fixas por categoria,
// da semana, em atraso) · cartões · dívidas · parcelamentos.
// O dia a dia (registrar gasto, pagar, conferir saldo) fica nas próprias telas;
// o topo de Ajustes tem atalhos para elas.
// Nada muda até tocar em Salvar; aí a carteira inteira se recalcula.
// =========================================================
import { syncNote, sairDaConta } from "../core/sync.js";
import { MOEDAS, moedaBase, emOutraMoeda, converter, fmtMoeda } from "../core/cambio.js";
import { cambioHtml, bindCambio } from "./cambio.js";
import { meuMenuHtml, bindMeuMenu } from "./meuMenu.js";
import { bancosAjustesHtml, bindBancosAjustes } from "./bancosAjustes.js";
import { futurosHtml, bindFuturos } from "./futurosAjustes.js";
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
import { field, select, segmented, esc, toast } from "../components/ui.js";
import { ICONE, ICO } from "../components/icones.js";
import { contasCorrentes } from "../core/caixa.js";

// Linha resumida: nome e detalhe à esquerda, valor à direita
const resumoRow = (nome, [valor, detalhe]) => `<summary>
  <span class="name">${esc(nome || "Sem nome")}${detalhe ? `<small>${esc(detalhe)}</small>` : ""}</span>
  <span class="value">${valor}</span></summary>`;

const blocoDe = (chave) => (["mensais", "semanais"].includes(chave) ? "contas" : (SECOES.find((x) => x.chave === chave) || {}).bloco || null);

// Débito automático: o banco tira sozinho na data (o plano reserva o valor inteiro)
const opcoesDebito = (st) => [{ id: "", label: "Não, eu pago" }, ...contasCorrentes(st).map((b) => ({ id: b.id, label: `Sim, da ${b.banco}` }))];

// ---------- Contas: uma lista só, por frequência ----------
const FREQ_CONTAS = [{ id: "semanal", label: "Toda semana" }, ...FREQS];
const freqDe = (src, r) => (src === "semanais" ? "semanal" : r.freq || "mensal");
// Campos e em que frequência aparecem ("mes" = qualquer uma menos semanal)
const CAMPOS_CONTA = [
  { f: "nome", label: "Nome", type: "text" },
  { f: "moeda", label: "Moeda", type: "select", options: (st) => opcoesMoeda(st) },
  { f: "valor", label: "Valor" },
  { f: "freq", label: "Frequência", type: "select", options: () => FREQ_CONTAS },
  { f: "dia", label: "Dia do vencimento", so: "mes" },
  { f: "categoria", label: "Categoria", type: "select", options: (st) => opcoesCategoria(st) },
  { f: "desde", label: "Começa em", type: "date" },
  { f: "ate", label: "Termina em (fim do contrato, opcional)", type: "date" },
  { f: "divida", label: "Abate a dívida", type: "select", options: (st) => opcoesDivida(st), so: "mes" },
  { f: "investimento", label: "É investimento", type: "checkbox", so: "mes" },
  { f: "semParcial", label: "Só aceita o valor inteiro (sem pagamento parcial)", type: "checkbox", so: "mes" },
  { f: "debito", label: "Débito automático", type: "select", options: (st) => opcoesDebito(st), so: "mes" },
  { f: "naoAtrasa", label: "Não pode atrasar (ex.: aluguel)", type: "checkbox", so: "mes" },
  { f: "compartilhado", label: "Dividido (aba Dividir)", type: "checkbox", so: "semanal" },
];
function linhaConta(src, r, i, state) {
  const freq = freqDe(src, r);
  const vis = (c) => !c.so || (c.so === "semanal" ? freq === "semanal" : freq !== "semanal");
  const campos = CAMPOS_CONTA.map((c) => {
    const id = `ct-${src}-${i}-${c.f}`;
    const attrs = `data-f="${c.f}"`;
    const so = c.so ? `data-so="${c.so}" ${vis(c) ? "" : "hidden"}` : "";
    if (c.type === "select") {
      const v = c.f === "freq" ? freq : c.f === "moeda" ? (r.moeda || moedaBase(state)) : String(r[c.f] ?? "");
      return `<label class="field" for="${id}" ${so}><span class="lbl">${esc(c.label)}</span>
        <select id="${id}" ${attrs}>${c.options(state).map((o) => `<option value="${esc(o.id)}" ${String(o.id) === v ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`;
    }
    if (c.type === "checkbox") {
      const on = c.f === "investimento" ? r.grupo === "investimento" : !!r[c.f];
      return `<label class="check-field" for="${id}" ${so}><input class="check" id="${id}" type="checkbox" ${on ? "checked" : ""} ${attrs}><span>${esc(c.label)}</span></label>`;
    }
    // Conta em outra moeda: o valor aparece na moeda dela
    const valor = c.f === "valor" && emOutraMoeda(state, r) ? r.valorMoeda : r[c.f];
    const note = c.f === "valor" && emOutraMoeda(state, r) && r.valor ? `≈ ${money(r.valor, true)} hoje` : "";
    return field({ id, label: c.label, type: c.type || "number", value: valor, attrs, note }).replace('<label class="field"', `<label class="field" ${so}`);
  }).join("");
  // Agrupado por categoria: a linha mostra a frequência
  const [valor0, det] = freq === "semanal" ? [money(r.valor, true), "toda semana"] : SECOES[0].resumo(r);
  const valor = emOutraMoeda(state, r) ? fmtMoeda(r.valorMoeda, r.moeda) : valor0;
  const fim = r.ate ? `termina ${shortDate(fromISO(r.ate))}` : "";
  const fq = freq !== "semanal" && freq !== "mensal" ? nomeFreq(freq) : "";
  const resumo = [valor, [det, fq, fim].filter(Boolean).join(" · ")];
  return `<details class="row-edit">
    ${resumoRow(r.nome, resumo)}
    <form class="conta-form" data-src="${src}" data-i="${i}" novalidate>
      <div class="fields stack">${campos}</div>
      ${r.ate ? `<button class="link" type="button" data-renovar="${src}|${i}">+ Novo contrato a partir de ${shortDate(addDays(fromISO(r.ate), 1))}</button>` : ""}
      <div class="save-bar">
        <button class="btn primary" type="submit">Salvar</button>
        <button class="btn" type="button" data-fechar-row>Cancelar</button>
        <span class="save-msg" aria-live="polite"></span>
        <button class="link danger-link" type="button" data-rmconta="${src}" data-i="${i}">remover</button>
      </div>
    </form>
  </details>`;
}
// Organizar: no grupo aberto, cada conta ganha ↑ ↓ (a ordem fica salva)
let organizando = null;
const SETA_CIMA = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 15l6-6 6 6"/></svg>`;
const SETA_BAIXO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>`;

function linhaOrdem(x, pos, n, state) {
  const v = emOutraMoeda(state, x.r) ? fmtMoeda(x.r.valorMoeda, x.r.moeda) : money(x.r.valor, true);
  return `<div class="ordem-row">
    <div class="ordem-info"><span class="name">${esc(x.r.nome || "Sem nome")}</span><span class="hint">${x.r.dia ? `dia ${x.r.dia} · ` : ""}${v}</span></div>
    <button class="btn icon" data-mover="${x.src}|${x.i}|-1" aria-label="Subir" ${pos === 0 ? "disabled" : ""}>${SETA_CIMA}</button>
    <button class="btn icon" data-mover="${x.src}|${x.i}|1" aria-label="Descer" ${pos === n - 1 ? "disabled" : ""}>${SETA_BAIXO}</button>
  </div>`;
}

// Categorias das contas: as minhas + "Outras" para o que ficou sem categoria
const catDe = (r, ids) => (ids.has(r.categoria) ? r.categoria : "outras");
const porMes = (src, r) => {
  const v = Number(r.valor || 0), f = freqDe(src, r);
  return f === "semanal" ? (v * 52) / 12 : v / ({ mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 }[f] || 1);
};
function gruposCategoria(state) {
  const cats = parte(state, "categorias");
  const ids = new Set(cats.map((c) => c.id));
  const todas = [
    ...parte(state, "semanais").map((r, i) => ({ src: "semanais", r, i })),
    ...parte(state, "mensais").map((r, i) => ({ src: "mensais", r, i })),
  ];
  const lista = ids.has("outras") || !todas.some((x) => !ids.has(x.r.categoria)) ? cats : [...cats, { id: "outras", label: "Outras", virtual: true }];
  return lista.map((c) => ({ ...c, its: todas.filter((x) => catDe(x.r, ids) === c.id) }));
}
const ICO_MENU = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`;

function contasHtml(state, ctx) {
  const grupos = gruposCategoria(state);
  const html = grupos.map((g, gi) => {
    const total = g.its.reduce((t, x) => t + porMes(x.src, x.r), 0);
    const org = organizando === g.id;
    const editando = ctx.catEdit === g.id;
    const head = editando
      ? `<form class="cat-edit" data-cat-form="${esc(g.id)}" novalidate>
          ${field({ id: `cat-n-${g.id}`, label: "Nome da categoria", type: "text", value: g.label })}
          <div class="cat-edit-ord">
            <button class="btn icon" type="button" data-cat-mover="${esc(g.id)}|-1" aria-label="Subir" ${gi === 0 || g.virtual ? "disabled" : ""}>${SETA_CIMA}</button>
            <button class="btn icon" type="button" data-cat-mover="${esc(g.id)}|1" aria-label="Descer" ${gi >= grupos.filter((x) => !x.virtual).length - 1 || g.virtual ? "disabled" : ""}>${SETA_BAIXO}</button>
          </div>
          <div class="save-bar">
            <button class="btn primary" type="submit">Salvar</button>
            <button class="btn" type="button" data-cat-cancel>Cancelar</button>
            ${g.id !== "outras" ? `<button class="link danger-link" type="button" data-cat-rm="${esc(g.id)}">remover</button>` : ""}
          </div>
          ${g.id !== "outras" && g.its.length ? `<p class="hint">Ao remover, as ${g.its.length} contas vão para Outras.</p>` : ""}
        </form>`
      : `<div class="cat-head"><h4>${esc(g.label)}</h4>
          <span class="cat-tot">${g.its.length ? `≈ ${money(total, true)}/mês` : ""}</span>
          <button class="rc-menu" type="button" data-cat-edit="${esc(g.id)}" aria-label="Editar categoria ${esc(g.label)}">${ICO_MENU}</button></div>`;
    return `<div class="cat-grupo">
      ${head}
      ${g.its.length > 1 && !editando ? `<div class="ordem-acoes">
        <button class="link" data-organizar="${esc(g.id)}">${org ? "Pronto" : "Organizar"}</button>
        ${org ? `<button class="link" data-por-dia="${esc(g.id)}">por dia do vencimento</button>` : ""}
      </div>` : ""}
      <div class="rows">${org ? g.its.map((x, k) => linhaOrdem(x, k, g.its.length, state)).join("") : g.its.map((x) => linhaConta(x.src, x.r, x.i, state)).join("")}</div>
      <button class="txt-acao" type="button" data-cadastro="pagar" data-cat="${esc(g.id)}">${ICONE.mais} Adicionar em ${esc(g.label)}</button>
    </div>`;
  }).join("");
  return `<section class="sub" data-sub="contas">
    ${html || `<p class="hint">Nenhuma conta ainda.</p>`}
    ${ctx.novaCat
      ? `<form class="nova-cat" id="form-cat" novalidate>${field({ id: "cat-nome", label: "Nova categoria", type: "text", value: "" })}<div class="save-bar"><button class="btn primary" type="submit">Criar</button><button class="btn" type="button" data-cat-cancel>Cancelar</button></div></form>`
      : `<button class="btn primary add-btn" id="add-cat">+ Adicionar categoria</button>`}
  </section>`;
}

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
const opcoesMoeda = (state) => MOEDAS.map((m) => ({ id: m.id, label: m.id === moedaBase(state) ? `${m.label} · principal` : m.label }));
const opcoesDivida = (state) => [{ id: "", label: "Nenhuma" }, ...parte(state, "outras").map((o) => ({ id: o.id, label: o.nome || "Sem nome" }))];
const opcoesCategoria = (state) => parte(state, "categorias");
const nomeFreq = (id) => (FREQS.find((f) => f.id === id) || FREQS[0]).label.toLowerCase();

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
    resumo: (r) => [money(r.valor, true), `dia ${r.dia}${r.ate ? ` · até ${shortDate(fromISO(r.ate))}` : ""}`],
  },
];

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
    ${resumoRow(r.nome, sec.resumo(r))}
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

export function renderAjustes(root, ctx) {
  const { state, persist } = ctx;
  const ciclo = parte(state, "ciclo");
  // Link direto para uma seção: #ajustes/<seção> (abre uma vez por navegação)
  if (ctx.sub && ctx.subAjustes !== location.hash) { ctx.openSec = ctx.sub; ctx.subAjustes = location.hash; }
  if (!ctx.sub) ctx.subAjustes = null;

  // Uma lista (subseção) dentro de um bloco
  const lista = (sec, _, todas) => {
    if (sec.unificada) return contasHtml(state, ctx);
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

  // Atrasadas: o que falta pagar em cima; as já pagas ficam guardadas embaixo
  const atrasadasHtml = () => {
    const sec = SECOES.find((x) => x.chave === "pontuais");
    const rows = parte(state, "pontuais");
    const st = rows.map((r, i) => {
      const p = pagoDe(state, r.id);
      const falta = Math.max(0, Number(r.valor || 0) - p.total);
      return { r, i, p, falta, paga: p.quitado || falta <= 0.005 };
    });
    const abertas = st.filter((x) => !x.paga), pagas = st.filter((x) => x.paga);
    const linhaAberta = (x) => `<div class="atraso-linha">${linha(sec, x.r, x.i, state)}
      <div class="atraso-st">${x.p.total ? `<span class="chip">paguei ${money(x.p.total, true)} · faltam ${money(x.falta, true)}</span>` : ""}
        <button class="link" type="button" data-ja-paguei="${x.i}">Já paguei</button></div></div>`;
    return `<section class="sub" data-sub="pontuais">
      ${abertas.length ? `<div class="rows">${abertas.map(linhaAberta).join("")}</div>` : `<p class="hint">Nada em atraso. 🎉</p>`}
      <button class="btn primary add-btn" type="button" data-cadastro="pagar">+ Adicionar conta a pagar</button>
      ${pagas.length ? `<details class="sub pagas"><summary class="sub-head"><h3>Pagas</h3><span class="total">${pagas.length}</span></summary>
        <ul class="resumo-lista">${pagas.map((x) => `<li><div class="rs-nome"><span>${esc(x.r.nome)}</span><small class="hint">paga${x.p.data ? ` em ${shortDate(fromISO(x.p.data))}` : ""}</small></div><b>${money(x.p.total || x.r.valor, true)}</b></li>`).join("")}</ul></details>` : ""}
    </section>`;
  };

  // Minhas contas em abas: uma lista por vez (página curta)
  const contasAbas = () => {
    const aba = ctx.contasAba || "fixas";
    const abas = [
      { id: "fixas", label: "Contas", n: parte(state, "mensais").length + parte(state, "semanais").length },
      { id: "atraso", label: "Atrasadas", n: parte(state, "pontuais").length },
      { id: "futuras", label: "Futuras", n: parte(state, "pedidos").length },
    ];
    const corpo = aba === "atraso" ? atrasadasHtml()
      : aba === "futuras" ? futurosHtml(ctx)
      : contasHtml(state, ctx);
    return `<div class="abas" role="tablist">${abas.map((a) => `<button type="button" role="tab" class="aba ${a.id === aba ? "on" : ""}" aria-selected="${a.id === aba}" data-aba="${a.id}">${a.label}<span>${a.n}</span></button>`).join("")}</div>
      <div class="aba-corpo">${corpo}</div>`;
  };

  const resumoBloco = (b) => {
    if (b.id === "ciclo") return esc(resumoPagamento(ciclo));
    const n = SECOES.filter((x) => x.bloco === b.id).reduce((t, x) => t + (x.unificada ? parte(state, "mensais").length + parte(state, "semanais").length : parte(state, x.chave).length), 0);
    return String(n);
  };


  // Blocos de módulos desligados não aparecem (numeração segue a ordem)
  const blocos = BLOCOS.filter((b) => blocoLiberado(state, b.id)).map((b) => `
    <details class="card sec" data-sec="${b.id}" ${ctx.openSec === b.id ? "open" : ""}>
      <summary class="sec-head"><h2>${ico(b.icone)}${b.titulo}</h2><span class="total">${resumoBloco(b)}</span></summary>
      <div class="sec-body">
        ${b.id === "ciclo" ? pagamentoHtml(ctx) : b.id === "contas" ? contasAbas() : SECOES.filter((x) => x.bloco === b.id).map(lista).join("")}
      </div>
    </details>${b.id === "ciclo" ? `<details class="card sec" data-sec="objetivo" ${ctx.openSec === "objetivo" ? "open" : ""}>
        <summary class="sec-head"><h2>${ico(ICO.estrela)}Meus objetivos</h2><span class="total">${objetivoResumo(ctx)}</span></summary>
        <div class="sec-body">${objetivoHtml(ctx)}</div></details>` + bancosAjustesHtml(ctx) : ""}`).join("");
  const grupo = (titulo, html) => (html.trim() ? `<section class="grupo"><h3 class="grupo-t">${titulo}</h3><div class="grupo-card">${html}</div></section>` : "");


  root.innerHTML = `
    <header class="page-head">
      <p class="eyebrow">Ajustes</p>
      <h1>Meus números</h1>
    </header>

    <nav class="atalhos-dia" aria-label="No dia a dia">
      <button type="button" class="atalho" data-cadastro="gasto">${ICO.gasto}<span>Registrar gasto</span></button>
      <a class="atalho" href="#hoje">${ICO.pagar}<span>Pagar contas</span></a>
      <a class="atalho" href="#contas/bancos">${ICO.banco}<span>Conferir saldo</span></a>
      <a class="atalho" href="#home">${ICO.estrela}<span>Meu caminho</span></a>
    </nav>

    ${grupo("Meu dinheiro", blocos)}

    ${grupo("Meu app", `${meuMenuHtml(ctx)}${ativo(state, "moedas") ? cambioHtml(ctx) : ""}${ativo(state, "dividir") ? conexoesHtml(ctx) : ""}`)}

    ${grupo("Minha conta", `<details class="card sec" data-sec="perfil" ${ctx.openSec === "perfil" ? "open" : ""}>
      <summary class="sec-head"><h2>Meu perfil</h2><span class="total">@${esc(ctx.usuario || "")}</span></summary>
      <div class="sec-body stack">
      <form id="form-perfil" novalidate autocomplete="on">
        <h3 class="sub-titulo">Trocar senha</h3>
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
      </form>
      <form id="form-email" novalidate autocomplete="off">
        <h3 class="sub-titulo">Trocar e-mail</h3>
        <div class="fields stack">
          ${field({ id: "pf-email", name: "email", label: "Novo e-mail", type: "email", attrs: 'autocapitalize="none" inputmode="email" autocomplete="email"' })}
        </div>
        <p class="preview" id="pe-msg" aria-live="polite"></p>
        <button class="btn block" type="submit">Mandar confirmação</button>
      </form>
      </div>
    </details>

    ${dadosHtml(ctx)}`)}

    <button class="btn danger block" id="sair">Sair</button>

    ${syncNote(ctx)}
  `;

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

  // Contas (lista única): mostrar só os campos da frequência escolhida
  root.querySelectorAll("form.conta-form").forEach((form) => {
    const sel = form.querySelector('[data-f="freq"]');
    sel.addEventListener("change", () => {
      const sem = sel.value === "semanal";
      form.querySelectorAll("label[data-so]").forEach((lbl) => { lbl.hidden = lbl.dataset.so === "semanal" ? !sem : sem; });
    });
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const src = form.dataset.src, i = Number(form.dataset.i);
      const antes = parte(state, src)[i];
      const v = (f) => form.querySelector(`[data-f="${f}"]`);
      const freq = v("freq").value;
      const moeda = v("moeda").value;
      const digitado = Number(v("valor").value) || 0;
      const base = { ...antes, nome: v("nome").value, valor: digitado, categoria: v("categoria").value };
      if (moeda !== moedaBase(state)) {
        // Guardo o valor na moeda; o valor convertido fica como referência
        base.moeda = moeda; base.valorMoeda = digitado;
        base.valor = converter(state, digitado, moeda) ?? antes.valor ?? 0;
      } else { delete base.moeda; delete base.valorMoeda; }
      if (digitado !== (antes.valorMoeda ?? antes.valor)) base.estimativa = false;
      let destino, novo;
      if (freq === "semanal") {
        destino = "semanais";
        novo = { ...base, grupo: "vida", compartilhado: v("compartilhado").checked };
        ["freq", "dia", "divida", "diaConfirmar"].forEach((k) => delete novo[k]);
        ["desde", "ate"].forEach((f) => { if (v(f).value) novo[f] = v(f).value; else delete novo[f]; });
        if (antes.estimativa && base.valor === antes.valor) novo.estimativa = true;
      } else {
        destino = "mensais";
        novo = { ...base, freq, dia: Number(v("dia").value) || 1, grupo: v("investimento").checked ? "investimento" : "contas" };
        delete novo.compartilhado;
        if (Number(v("dia").value)) novo.diaConfirmar = false;
        ["desde", "ate"].forEach((f) => { if (v(f).value) novo[f] = v(f).value; else delete novo[f]; });
        if (v("divida").value) novo.divida = v("divida").value; else delete novo.divida;
        if (v("semParcial").checked) novo.semParcial = true; else delete novo.semParcial;
        if (v("debito") && v("debito").value) novo.debito = v("debito").value; else delete novo.debito;
        if (v("naoAtrasa") && v("naoAtrasa").checked) novo.naoAtrasa = true; else delete novo.naoAtrasa;
      }
      if (destino === src) {
        salvarParte(state, src, parte(state, src).map((x, k) => (k === i ? novo : x)));
      } else {
        // mudou de semanal para mensal (ou o contrário): troca de lista
        salvarParte(state, src, parte(state, src).filter((_, k) => k !== i));
        salvarParte(state, destino, [...parte(state, destino), novo]);
      }
      ctx.openRow = null;
      ctx.openSec = "contas";
      ctx.salvoEm = "contas";
      salvar();
    });
  });
  root.querySelectorAll("[data-rmconta]").forEach((b) => {
    b.onclick = () => {
      salvarParte(state, b.dataset.rmconta, parte(state, b.dataset.rmconta).filter((_, i) => i !== Number(b.dataset.i)));
      ctx.openSec = "contas";
      salvar();
    };
  });
  // Atrasada que já paguei (fora do app ou o resto): marca quitada e o plano refaz
  root.querySelectorAll("[data-ja-paguei]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Confirmar: já paguei"; return; }
    const r = parte(state, "pontuais")[Number(b.dataset.jaPaguei)];
    const p = pagoDe(state, r.id);
    const sem = r.semana || toISO(nextPayday());
    const atual = (state.pagos[sem] || {})[r.id];
    const valor = atual && typeof atual === "object" ? Number(atual.valor) || 0 : Math.max(0, Number(r.valor || 0) - p.total);
    state.pagos[sem] = { ...(state.pagos[sem] || {}), [r.id]: { ...(typeof atual === "object" ? atual : {}), valor, juros: 0, data: toISO(new Date()), quitado: true, nome: r.nome, ts: atual && atual.ts ? atual.ts : 1 } }; // pago fora do app: não mexe no saldo
    ctx.openSec = "contas"; ctx.contasAba = "atraso";
    persist(); ctx.rerender(); toast("Paga ✓ · plano atualizado");
  }));

  // Renovar: a conta termina numa data; o novo contrato começa no dia seguinte
  root.querySelectorAll("[data-renovar]").forEach((b) => (b.onclick = () => {
    const [src, i] = b.dataset.renovar.split("|");
    const lista = parte(state, src);
    const velho = lista[Number(i)];
    const novo = { ...velho, id: novoId(), nome: `${velho.nome} (novo)`, desde: toISO(addDays(fromISO(velho.ate), 1)) };
    delete novo.ate;
    salvarParte(state, src, [...lista, novo]);
    ctx.openSec = "contas"; ctx.contasAba = "fixas"; ctx.openRow = `${src}|${lista.length}`;
    persist(); ctx.rerender(); toast("Novo contrato criado · ajuste o valor");
  }));

  // Organizar a ordem das contas
  root.querySelectorAll("[data-organizar]").forEach((b) => (b.onclick = () => {
    organizando = organizando === b.dataset.organizar ? null : b.dataset.organizar;
    ctx.openSec = "contas"; ctx.rerender();
  }));
  root.querySelectorAll("[data-mover]").forEach((b) => (b.onclick = () => {
    const [src, i, dir] = b.dataset.mover.split("|");
    const lista = parte(state, src).slice();
    const ids = new Set(parte(state, "categorias").map((c) => c.id));
    const cat = catDe(lista[i], ids);
    // vizinho da mesma categoria (na mesma lista)
    let j = Number(i) + Number(dir);
    while (j >= 0 && j < lista.length && catDe(lista[j], ids) !== cat) j += Number(dir);
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    salvarParte(state, src, lista);
    ctx.openSec = "contas"; persist(); ctx.rerender();
  }));
  root.querySelectorAll("[data-por-dia]").forEach((b) => (b.onclick = () => {
    const ids = new Set(parte(state, "categorias").map((c) => c.id));
    const naCat = (r) => catDe(r, ids) === b.dataset.porDia;
    const lista = parte(state, "mensais");
    const grupo = lista.filter(naCat).sort((a, c) => (Number(a.dia) || 99) - (Number(c.dia) || 99));
    let k = 0;
    salvarParte(state, "mensais", lista.map((r) => (naCat(r) ? grupo[k++] : r)));
    ctx.openSec = "contas"; persist(); ctx.rerender();
  }));

  // Categorias: editar nome, ordem, remover; adicionar conta dentro de uma
  const fimCat = () => { ctx.catEdit = null; ctx.novaCat = false; ctx.openSec = "contas"; ctx.contasAba = "fixas"; };
  root.querySelectorAll("[data-cat-edit]").forEach((b) => (b.onclick = () => { ctx.catEdit = b.dataset.catEdit; ctx.novaCat = false; ctx.openSec = "contas"; ctx.rerender(); root.querySelector(`[data-cat-form] input`)?.focus(); }));
  root.querySelectorAll("[data-cat-cancel]").forEach((b) => (b.onclick = () => { fimCat(); ctx.rerender(); }));
  root.querySelectorAll("[data-cat-form]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = f.dataset.catForm, nome = f.querySelector("input").value.trim();
    if (!nome) return toast("Dê um nome à categoria");
    const cats = parte(state, "categorias");
    salvarParte(state, "categorias", cats.some((c) => c.id === id) ? cats.map((c) => (c.id === id ? { ...c, label: nome } : c)) : [...cats, { id, label: nome }]);
    fimCat(); salvar(); toast("Salvo ✓");
  }));
  root.querySelectorAll("[data-cat-mover]").forEach((b) => (b.onclick = () => {
    const [id, dir] = b.dataset.catMover.split("|");
    const cats = parte(state, "categorias").slice();
    const i = cats.findIndex((c) => c.id === id), j = i + Number(dir);
    if (i < 0 || j < 0 || j >= cats.length) return;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    salvarParte(state, "categorias", cats);
    ctx.openSec = "contas"; persist(); ctx.rerender();
  }));
  root.querySelectorAll("[data-cat-rm]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Confirmar remoção"; return; }
    const id = b.dataset.catRm;
    const cats = parte(state, "categorias").filter((c) => c.id !== id);
    if (!cats.some((c) => c.id === "outras")) cats.push({ id: "outras", label: "Outras" });
    salvarParte(state, "categorias", cats);
    ["semanais", "mensais"].forEach((src) => salvarParte(state, src, parte(state, src).map((r) => (r.categoria === id ? { ...r, categoria: "outras" } : r))));
    fimCat(); salvar(); toast("Categoria removida");
  }));
  if (ctx.abrirConta) {
    const [src, i] = ctx.abrirConta.split("|");
    const f = root.querySelector(`form.conta-form[data-src="${src}"][data-i="${i}"]`);
    if (f) { f.closest("details").open = true; f.scrollIntoView({ block: "center" }); f.querySelector('[data-f="nome"]').focus(); }
    ctx.abrirConta = null;
  }

  // Meu perfil: trocar senha (o Supabase pede a senha atual e, se a sessão
  // for antiga, um código de reautenticação mandado para o meu e-mail)
  const fp = root.querySelector("#form-perfil");
  fp.addEventListener("submit", async (e) => {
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
  fe.addEventListener("submit", async (e) => {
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
  bindMeuMenu(root, ctx);
  bindBancosAjustes(root, ctx);
  bindFuturos(root, ctx);
  bindPagamento(root, ctx);
  bindObjetivo(root, ctx);
  root.querySelectorAll("[data-aba]").forEach((b) => (b.onclick = () => { ctx.contasAba = b.dataset.aba; ctx.openSec = "contas"; ctx.openRow = null; ctx.rerender(); }));

  root.querySelector("#sair").onclick = async () => { await sairDaConta(ctx); location.hash = "home"; ctx.rerender(); };

  // + Nova categoria (contas fixas)
  const addCat = root.querySelector("#add-cat");
  if (addCat) addCat.onclick = () => { ctx.novaCat = true; ctx.catEdit = null; ctx.openSec = "contas"; ctx.contasAba = "fixas"; ctx.rerender(); root.querySelector("#cat-nome")?.focus(); };
  const formCat = root.querySelector("#form-cat");
  if (formCat) formCat.addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = root.querySelector("#cat-nome").value.trim();
    ctx.novaCat = false;
    if (nome) {
      const id = nome.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || novoId();
      const cats = parte(state, "categorias");
      if (!cats.some((c) => c.id === id)) salvarParte(state, "categorias", [...cats, { id, label: nome }]);
    }
    ctx.openSec = "contas";
    salvar();
  });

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
