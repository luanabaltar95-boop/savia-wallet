// =========================================================
// GERENCIADOR DE CONTAS A PAGAR — o mesmo em Contas → Contas a pagar e em
// Ajustes → Contas a pagar (uma interface só para as mesmas contas).
//   · busca · "+ Nova conta" · filtros Contas | Atrasadas | Futuras
//   · Contas: categorias recolhíveis (ícone, nome, quantidade, ≈ por mês)
//     com linhas compactas (nome, valor, frequência/vencimento, símbolos)
//   · tocar numa conta abre o editor compartilhado (cadastros.js → "pagar")
//   · Organizar uma categoria: segurar a alça e arrastar (↑/↓ no teclado);
//     a ordem fica salva. Categorias: renomear, mudar a ordem, remover.
// Nenhum formulário de conta fica aberto na lista.
// =========================================================
import { parte, salvarParte } from "../core/config.js";
import { FREQS, pagoDe } from "../core/plan.js";
import { money, diaMes } from "../core/format.js";
import { toISO, nextPayday, fromISO } from "../core/calendar.js";
import { emOutraMoeda, fmtMoeda } from "../core/cambio.js";
import { listarContasPagar } from "../core/contasPagar.js";
import { field, esc, toast, simbolos, GRIP } from "./ui.js";
import { ICO, ICONE, icoCat } from "./icones.js";
import { ativarArrastar } from "./arrastar.js";
import { abrirCadastro } from "../pages/cadastros.js";
import { futurosHtml, bindFuturos } from "../pages/futurosAjustes.js";

const SETA_CIMA = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 15l6-6 6 6"/></svg>`;
const SETA_BAIXO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>`;
const LUPA = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`;
const SETA = `<svg class="gr-seta" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>`;

const freqDe = (src, r) => (src === "semanais" ? "semanal" : r.freq || "mensal");
const nomeFreq = (f) => (f === "semanal" ? "Toda semana" : (FREQS.find((x) => x.id === f) || FREQS[0]).label);
const catDe = (r, ids) => (ids.has(r.categoria) ? r.categoria : "outras");
// Estimativa por mês (semanal × 52 ÷ 12; bimestral ÷ 2 …)
export const porMes = (src, r) => {
  const v = Number(r.valor || 0), f = freqDe(src, r);
  return f === "semanal" ? (v * 52) / 12 : v / ({ mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 }[f] || 1);
};
const sem = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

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

// Características da conta em símbolos pequenos (cada um com nome acessível)
function simbolosDe(src, r) {
  return simbolos([
    r.compartilhado && "dividida", r.debito && "automatico", r.cobraEm && "cartao", r.naoAtrasa && "prioridade",
    r.semParcial && "integral", r.ate && "contrato", r.grupo === "investimento" && "investimento", r.divida && "divida",
  ].filter(Boolean));
}

function linhaConta(state, x, { org, n }) {
  const r = x.r, f = freqDe(x.src, r);
  const valor = emOutraMoeda(state, r) ? fmtMoeda(r.valorMoeda, r.moeda) : money(r.valor, true);
  const cartao = r.cobraEm ? (parte(state, "cartoes").find((c) => c.id === r.cobraEm) || {}).nome : "";
  const quando = f === "semanal" ? "" : r.diaConfirmar ? "dia a confirmar" : `dia ${r.dia}`;
  const sub = [nomeFreq(f), quando, cartao ? `no ${cartao}` : ""].filter(Boolean).join(" · ");
  const id = `${x.src}|${r.id}`;
  return `<li data-id="${esc(id)}" class="${org ? "gc-org" : ""}">
    ${org ? `<button class="pl-alca" type="button" data-alca="${esc(id)}" aria-label="Mover ${esc(r.nome)}, posição ${n}. Segure e arraste, ou use as setas">${GRIP}</button>` : ""}
    <button type="button" class="fin-linha" data-gc-editar="${x.src}|${x.i}">
      <span class="fin-ico">${icoCat(r.categoria)}</span>
      <span class="fin-txt"><span class="fin-nome">${esc(r.nome || "Sem nome")}${simbolosDe(x.src, r)}</span><span class="fin-sub">${esc(sub)}</span></span>
      <span class="fin-val">${valor}</span>
    </button></li>`;
}

function abaContas(ctx) {
  const { state } = ctx;
  const busca = sem(ctx.gcBusca);
  const grupos = gruposCategoria(state);
  const vis = grupos.map((g) => ({ ...g, its: busca ? g.its.filter((x) => sem(x.r.nome).includes(busca)) : g.its }));
  // Categoria vazia não ocupa espaço (aparece para editar ou quando é a única)
  const html = vis.filter((g) => g.its.length || ctx.catEdit === g.id || (!busca && !vis.some((x) => x.its.length))).map((g, gi) => {
    const total = g.its.reduce((t, x) => t + porMes(x.src, x.r), 0);
    const org = ctx.gcOrg === g.id;
    if (ctx.catEdit === g.id) {
      return `<form class="cat-edit" data-cat-form="${esc(g.id)}" novalidate>
        ${field({ id: `cat-n-${g.id}`, label: "Nome da categoria", type: "text", value: g.label })}
        <div class="cat-edit-ord">
          <button class="btn icon" type="button" data-cat-mover="${esc(g.id)}|-1" aria-label="Subir a categoria" ${gi === 0 || g.virtual ? "disabled" : ""}>${SETA_CIMA}</button>
          <button class="btn icon" type="button" data-cat-mover="${esc(g.id)}|1" aria-label="Descer a categoria" ${gi >= grupos.filter((x) => !x.virtual).length - 1 || g.virtual ? "disabled" : ""}>${SETA_BAIXO}</button>
        </div>
        <div class="folha-acoes"><button class="btn" type="button" data-cat-cancel>Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
        ${g.id !== "outras" ? `<button class="link danger-link" type="button" data-cat-rm="${esc(g.id)}">Remover categoria</button>${g.its.length ? `<p class="hint">As ${g.its.length} contas vão para Outras.</p>` : ""}` : ""}
      </form>`;
    }
    const aberta = busca || org || (ctx.gcAbertas || {})[g.id];
    return `<details class="grupo-rec" data-gc-cat="${esc(g.id)}" ${aberta ? "open" : ""}>
      <summary><span class="fin-ico">${icoCat(g.id)}</span><span class="gr-nome">${esc(g.label)}<small>${g.its.length}</small></span><span class="gr-tot">${g.its.length ? `≈ ${money(total, true)}/mês` : ""}</span>${SETA}</summary>
      <div class="gr-corpo">
        ${g.its.length ? `<ul class="fin-lista ${org ? "gc-lista-org" : ""}" data-gc-lista="${esc(g.id)}">${g.its.map((x, k) => linhaConta(state, x, { org, n: k + 1 })).join("")}</ul>` : `<p class="hint">Nenhuma conta aqui ainda.</p>`}
        <div class="gr-acoes">
          <button class="txt-acao" type="button" data-cadastro="pagar" data-cat="${esc(g.id)}">${ICONE.mais}Nova conta</button>
          ${g.its.length > 1 && !busca ? `<button class="link" type="button" data-gc-org="${esc(g.id)}">${org ? "Pronto" : "Organizar"}</button>` : ""}
          ${org ? `<button class="link" type="button" data-por-dia="${esc(g.id)}">por dia</button>` : ""}
          <button class="link" type="button" data-cat-edit="${esc(g.id)}" aria-label="Editar a categoria ${esc(g.label)}">Editar</button>
        </div>
        ${org ? `<p class="hint">Segure e arraste. <span class="discreto">A ordem fica salva.</span></p>` : ""}
      </div>
    </details>`;
  }).join("");
  return `${html || `<p class="hint">${busca ? "Nada encontrado." : "Nenhuma conta ainda."}</p>`}
    ${ctx.novaCat
      ? `<form class="nova-cat" id="form-cat" novalidate>${field({ id: "cat-nome", label: "Nova categoria", type: "text", value: "" })}<div class="folha-acoes"><button class="btn" type="button" data-cat-cancel>Cancelar</button><button class="btn primary" type="submit">Criar</button></div></form>`
      : busca ? "" : `<button class="txt-acao" type="button" id="add-cat">${ICONE.mais}Nova categoria</button>`}`;
}

function abaAtrasadas(ctx) {
  const { state } = ctx;
  const busca = sem(ctx.gcBusca);
  const st = parte(state, "pontuais").map((r, i) => {
    const p = pagoDe(state, r.id);
    const falta = Math.max(0, Number(r.valor || 0) - p.total);
    return { r, i, p, falta, paga: p.quitado || falta <= 0.005 };
  }).filter((x) => !busca || sem(x.r.nome).includes(busca));
  const abertas = st.filter((x) => !x.paga), pagas = st.filter((x) => x.paga);
  const linha = (x) => `<li class="gc-atr"><button type="button" class="fin-linha" data-gc-editar="pontuais|${x.i}">
      <span class="fin-ico">${icoCat(x.r.categoria)}</span>
      <span class="fin-txt"><span class="fin-nome">${esc(x.r.nome || "Sem nome")}${simbolosDe("pontuais", x.r)}</span><span class="fin-sub ${x.r.atrasado ? "warn" : ""}">${x.r.atrasado ? "atrasada" : "uma vez"}${x.r.venceEm ? ` · ${diaMes(x.r.venceEm)}` : ""}${x.p.total ? ` · paguei ${money(x.p.total, true)}` : ""}</span></span>
      <span class="fin-val">${money(x.falta || x.r.valor, true)}</span></button>
      <button class="link" type="button" data-ja-paguei="${x.i}">Já paguei</button></li>`;
  return `${abertas.length ? `<ul class="fin-lista">${abertas.map(linha).join("")}</ul>` : `<p class="hint">Nada em atraso.</p>`}
    ${pagas.length ? `<details class="grupo-rec"><summary><span class="fin-ico">${ICO.estrela}</span><span class="gr-nome">Pagas<small>${pagas.length}</small></span><span class="gr-tot"></span>${SETA}</summary>
      <ul class="fin-lista">${pagas.map((x) => `<li><div class="fin-linha" role="group"><span class="fin-ico">${icoCat(x.r.categoria)}</span><span class="fin-txt"><span class="fin-nome">${esc(x.r.nome)}</span><span class="fin-sub">paga${x.p.data ? ` em ${diaMes(x.p.data)}` : ""}</span></span><span class="fin-val">${money(x.p.total || x.r.valor, true)}</span></div></li>`).join("")}</ul></details>` : ""}`;
}

export function gerenciadorContasHtml(ctx) {
  const { state } = ctx;
  const aba = ctx.contasAba || "fixas";
  const nAtr = parte(state, "pontuais").filter((r) => { const p = pagoDe(state, r.id); return !(p.quitado || Number(r.valor || 0) - p.total <= 0.005); }).length;
  const abas = [
    { id: "fixas", label: "Contas", n: parte(state, "mensais").length + parte(state, "semanais").length },
    { id: "atraso", label: "Atrasadas", n: nAtr },
    { id: "futuras", label: "Futuras", n: parte(state, "pedidos").length },
  ];
  const corpo = aba === "atraso" ? abaAtrasadas(ctx) : aba === "futuras" ? futurosHtml(ctx) : abaContas(ctx);
  return `<section class="gc" aria-label="Contas a pagar">
    <div class="gc-topo">
      ${aba !== "futuras" ? `<label class="busca">${LUPA}<span class="sr-only">Buscar conta</span><input type="search" id="gc-busca" placeholder="Buscar conta" value="${esc(ctx.gcBusca || "")}" autocomplete="off"></label>` : ""}
      <button class="btn primary gc-add" type="button" data-cadastro="pagar">${ICO.mais}<span>Nova conta</span></button>
    </div>
    <div class="segmentado" role="tablist" aria-label="Tipo de conta">${abas.map((a) => `<button type="button" role="tab" aria-selected="${a.id === aba}" data-aba="${a.id}">${a.label}<span>${a.n}</span></button>`).join("")}</div>
    <div class="card gc-corpo">${corpo}</div>
  </section>`;
}

export function bindGerenciadorContas(root, ctx) {
  const { state, persist } = ctx;
  const gc = root.querySelector(".gc");
  if (!gc) return;
  const salvar = (msg) => { persist(); ctx.rerender(); if (msg) toast(msg); };
  gc.querySelectorAll("[data-aba]").forEach((b) => (b.onclick = () => { ctx.contasAba = b.dataset.aba; ctx.rerender(); }));
  const bu = gc.querySelector("#gc-busca");
  if (bu) bu.addEventListener("input", () => { ctx.gcBusca = bu.value; ctx.rerender({ focus: "gc-busca" }); });
  gc.querySelectorAll("[data-gc-editar]").forEach((b) => (b.onclick = () => {
    const [src, i] = b.dataset.gcEditar.split("|");
    abrirCadastro(ctx, "pagar", { onde: { src, i: Number(i) } });
  }));
  // Categoria aberta fica aberta enquanto o app está aberto
  gc.querySelectorAll("details[data-gc-cat]").forEach((d) => d.addEventListener("toggle", () => {
    if (!d.isConnected || ctx.gcBusca) return;
    ctx.gcAbertas = { ...(ctx.gcAbertas || {}), [d.dataset.gcCat]: d.open };
  }));

  // Organizar uma categoria (arrastar ou ↑/↓)
  gc.querySelectorAll("[data-gc-org]").forEach((b) => (b.onclick = () => { ctx.gcOrg = ctx.gcOrg === b.dataset.gcOrg ? null : b.dataset.gcOrg; ctx.rerender(); }));
  const moverConta = (id, antesDe) => {
    const [src, rid] = id.split("|");
    const lista = parte(state, src).slice();
    const k = lista.findIndex((r) => r.id === rid);
    if (k < 0) return;
    const [item] = lista.splice(k, 1);
    const [srcA, ridA] = (antesDe || "").split("|");
    let j = srcA === src ? lista.findIndex((r) => r.id === ridA) : -1;
    if (j < 0) {
      // fim da categoria, na mesma lista
      const ids = new Set(parte(state, "categorias").map((c) => c.id));
      const ult = lista.map((r, x) => [r, x]).filter(([r]) => catDe(r, ids) === catDe(item, ids)).pop();
      j = ult ? ult[1] + 1 : lista.length;
    }
    lista.splice(j, 0, item);
    salvarParte(state, src, lista);
  };
  gc.querySelectorAll("[data-gc-lista]").forEach((ul) => ativarArrastar(ul, {
    aoSoltar: (id, antesDe) => { moverConta(id, antesDe); salvar("Ordem salva"); },
    aoMoverTeclado: (id, delta) => {
      const vis = [...ul.querySelectorAll("[data-alca]")].map((b) => b.dataset.alca);
      const k = vis.indexOf(id), para = k + delta;
      if (k < 0 || para < 0 || para >= vis.length) return;
      moverConta(id, delta < 0 ? vis[para] : vis[para + 1] || null);
      persist(); ctx.rerender();
      requestAnimationFrame(() => document.querySelector(`[data-alca="${CSS.escape(id)}"]`)?.focus());
      toast(`Posição ${para + 1} de ${vis.length}`);
    },
  }));
  gc.querySelectorAll("[data-por-dia]").forEach((b) => (b.onclick = () => {
    const ids = new Set(parte(state, "categorias").map((c) => c.id));
    const naCat = (r) => catDe(r, ids) === b.dataset.porDia;
    const lista = parte(state, "mensais");
    const grupo = lista.filter(naCat).sort((a, c) => (Number(a.dia) || 99) - (Number(c.dia) || 99));
    let k = 0;
    salvarParte(state, "mensais", lista.map((r) => (naCat(r) ? grupo[k++] : r)));
    salvar("Ordenadas pelo dia");
  }));

  // Atrasada que já paguei (fora do app ou o resto): marca quitada e o plano refaz
  gc.querySelectorAll("[data-ja-paguei]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Confirmar"; return; }
    const r = parte(state, "pontuais")[Number(b.dataset.jaPaguei)];
    const p = pagoDe(state, r.id);
    const s = r.semana || toISO(nextPayday());
    const atual = (state.pagos[s] || {})[r.id];
    const valor = atual && typeof atual === "object" ? Number(atual.valor) || 0 : Math.max(0, Number(r.valor || 0) - p.total);
    state.pagos[s] = { ...(state.pagos[s] || {}), [r.id]: { ...(typeof atual === "object" ? atual : {}), valor, juros: 0, data: toISO(new Date()), quitado: true, nome: r.nome, ts: atual && atual.ts ? atual.ts : 1 } }; // pago fora do app: não mexe no saldo
    salvar("Paga ✓ · plano atualizado");
  }));

  // Categorias: editar nome, ordem, remover; criar
  const fimCat = () => { ctx.catEdit = null; ctx.novaCat = false; };
  gc.querySelectorAll("[data-cat-edit]").forEach((b) => (b.onclick = () => { ctx.catEdit = b.dataset.catEdit; ctx.novaCat = false; ctx.rerender(); document.querySelector("[data-cat-form] input")?.focus(); }));
  gc.querySelectorAll("[data-cat-cancel]").forEach((b) => (b.onclick = () => { fimCat(); ctx.rerender(); }));
  gc.querySelectorAll("[data-cat-form]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = f.dataset.catForm, nome = f.querySelector("input").value.trim();
    if (!nome) return toast("Dê um nome à categoria");
    const cats = parte(state, "categorias");
    salvarParte(state, "categorias", cats.some((c) => c.id === id) ? cats.map((c) => (c.id === id ? { ...c, label: nome } : c)) : [...cats, { id, label: nome }]);
    fimCat(); salvar("Pronto!");
  }));
  gc.querySelectorAll("[data-cat-mover]").forEach((b) => (b.onclick = () => {
    const [id, dir] = b.dataset.catMover.split("|");
    const cats = parte(state, "categorias").slice();
    const i = cats.findIndex((c) => c.id === id), j = i + Number(dir);
    if (i < 0 || j < 0 || j >= cats.length) return;
    [cats[i], cats[j]] = [cats[j], cats[i]];
    salvarParte(state, "categorias", cats);
    salvar();
  }));
  gc.querySelectorAll("[data-cat-rm]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Confirmar: remover categoria"; return; }
    const id = b.dataset.catRm;
    const cats = parte(state, "categorias").filter((c) => c.id !== id);
    if (!cats.some((c) => c.id === "outras")) cats.push({ id: "outras", label: "Outras" });
    salvarParte(state, "categorias", cats);
    ["semanais", "mensais"].forEach((src) => salvarParte(state, src, parte(state, src).map((r) => (r.categoria === id ? { ...r, categoria: "outras" } : r))));
    fimCat(); salvar("Categoria removida");
  }));
  const addCat = gc.querySelector("#add-cat");
  if (addCat) addCat.onclick = () => { ctx.novaCat = true; ctx.catEdit = null; ctx.rerender(); document.querySelector("#cat-nome")?.focus(); };
  const formCat = gc.querySelector("#form-cat");
  if (formCat) formCat.addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = formCat.querySelector("#cat-nome").value.trim();
    ctx.novaCat = false;
    if (nome) {
      const id = nome.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "c-" + Date.now().toString(36);
      const cats = parte(state, "categorias");
      if (!cats.some((c) => c.id === id)) salvarParte(state, "categorias", [...cats, { id, label: nome }]);
    }
    salvar(nome ? "Pronto! Categoria criada." : "");
  });
  bindFuturos(root, ctx);
}
