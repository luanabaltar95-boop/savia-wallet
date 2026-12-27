// =========================================================
// DIVIDIR › GRUPOS (DIV-002.1) — viagens, casa, casal, eventos.
//   Lista compacta (aba Grupos) e página do grupo em /dividir/g-<id>:
//   cabeçalho com voltar e ajustes · identidade e participantes · saldo em
//   destaque com Acertar · Despesas | Saldos | Resumo · um "Adicionar despesa".
//   Linhas: tocar abre os detalhes; deslizar mostra Editar e Excluir
//   (components/deslizar.js; alternativa sem gesto nos detalhes).
//   Regras em core/grupos.js. Grupo continua só na minha carteira (DIV-002.4).
// =========================================================
import { EU, grupos, grupoPorId, membros, criarGrupo, editarGrupo, adicionarParticipante, removerParticipante, podeApagarGrupo,
  despesasDo, acertosDo, detalheDespesa, resumoDoGrupo, porParticipante } from "../core/grupos.js";
import { criarContato } from "../core/contatos.js";
import { pessoas } from "../core/divisao.js";
import { fromISO, toISO } from "../core/calendar.js";
import { money, simbolo } from "../core/format.js";
import { nomeCat } from "../core/gastos.js";
import { field, esc, toast } from "../components/ui.js";
import { icoCat, iconeDaConta } from "../components/icones.js";
import { ativarDeslizar } from "../components/deslizar.js";
import { ir } from "../core/rotas.js";

const fmt = (v) => money(v, true);
const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const grupoDaSub = (sub) => (/^g-./.test(sub || "") ? sub.slice(2) : null);
export const linkGrupo = (id) => `/dividir/g-${id}`;
const nomes = (state) => { const m = { [EU]: "Eu" }; pessoas(state).forEach((p) => (m[p.id] = p.nome)); return (id) => m[id] || "alguém"; };
export const inicial = (n) => (String(n || "?").replace(/^@/, "").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();
const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const diaPorExtenso = (iso) => { const d = fromISO(iso); return `${d.getDate()} de ${MES[d.getMonth()]}`; };
export const icoDespesa = (d) => (d.cat ? icoCat(d.cat) : iconeDaConta({ nome: d.nome || "" }));
export const ICO_MAIS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
const ICO_ACERTO = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>`;

// Ícones de grupo (o usuário escolhe; sem escolha, a inicial do nome)
export const ICONES_GRUPO = [
  { id: "viagem", e: "✈️", tom: "lilac", rot: "Viagem" }, { id: "praia", e: "🌴", tom: "green", rot: "Praia" },
  { id: "casa", e: "🏡", tom: "amber", rot: "Casa" }, { id: "casal", e: "💛", tom: "terra", rot: "Casal" },
  { id: "comida", e: "🍽️", tom: "amber", rot: "Comida" }, { id: "festa", e: "🎉", tom: "lilac", rot: "Evento" },
  { id: "carro", e: "🚗", tom: "green", rot: "Carro" }, { id: "amigos", e: "👥", tom: "neutro", rot: "Amigos" },
];
export function iconeDoGrupo(g, tam = "") {
  const ic = ICONES_GRUPO.find((x) => x.id === (g && g.icone));
  return ic ? `<span class="cg-ic tom-${ic.tom} ${tam}" aria-hidden="true">${ic.e}</span>`
    : `<span class="cg-ic tom-neutro ${tam}" aria-hidden="true">${esc(inicial(g && g.nome))}</span>`;
}
const escolherIcone = (atual) => `<fieldset class="cg-icones"><legend class="lbl">Ícone</legend><div class="cg-icones-g">
    ${ICONES_GRUPO.map((ic) => `<label class="cg-ic-op"><input type="radio" name="icone" value="${ic.id}" ${atual === ic.id ? "checked" : ""}><span class="cg-ic tom-${ic.tom}" aria-hidden="true">${ic.e}</span><span class="sr-only">${ic.rot}</span></label>`).join("")}
  </div></fieldset>`;

// Meu saldo num grupo (para o resumo da página inicial)
export const meuSaldoDoGrupo = (state, id) => resumoDoGrupo(state, id).meuSaldo;

// ---- Aba Grupos (página inicial) ----
export function gruposListaHtml(state) {
  const gs = grupos(state).filter((g) => !g.arquivado).map((g) => ({ g, s: meuSaldoDoGrupo(state, g.id), n: membros(g).length, tem: despesasDo(state, g.id).length }));
  const linha = ({ g, s, n, tem }) => {
    const st = s < -0.004 ? `<span class="cg-st deve"><small>Você deve</small><b class="num">${fmt(-s)}</b></span>`
      : s > 0.004 ? `<span class="cg-st recebe"><small>Você recebe</small><b class="num">${fmt(s)}</b></span>`
      : `<span class="cg-st ok"><small>${tem ? "Tudo acertado ✓" : "Sem despesas"}</small></span>`;
    return `<li><a class="cg-item" href="${linkGrupo(g.id)}">${iconeDoGrupo(g)}
      <span class="cg-txt"><b>${esc(g.nome)}</b><small>${n} ${n === 1 ? "participante" : "participantes"}</small></span>${st}
      <span class="cg-chev" aria-hidden="true">›</span></a></li>`;
  };
  // Quitados vão para o fim; com muitos grupos em aberto, ficam recolhidos
  const abertos = gs.filter((x) => Math.abs(x.s) > 0.004), quites = gs.filter((x) => Math.abs(x.s) <= 0.004);
  const recolher = quites.length && abertos.length >= 4;
  return `<section class="card cg-lista" aria-labelledby="cg-tit">
      <div class="dv-sec-topo"><h2 id="cg-tit" class="dv-g-tit">Meus grupos</h2>
        <button type="button" class="ph-acao" id="cg-nova" aria-label="Novo grupo">${ICO_MAIS}</button></div>
      ${gs.length ? `<ul class="cg-itens">${abertos.map(linha).join("")}${recolher ? "" : quites.map(linha).join("")}</ul>
        ${recolher ? `<details class="cg-quites"><summary>Acertados · ${quites.length}</summary><ul class="cg-itens">${quites.map(linha).join("")}</ul></details>` : ""}`
      : `<p class="hint">Crie um grupo para uma viagem, a casa ou um evento, coloque quem participa e vá lançando as despesas.</p>`}
    </section>`;
}

// ---- Página do grupo ----
export function grupoHtml(state, id, v) {
  const g = grupoPorId(state, id);
  if (!g) return `<p class="hint">Não encontrei esse grupo.</p>`;
  const nm = nomes(state), r = resumoDoGrupo(state, id), s = r.meuSaldo;
  const meus = r.transferencias.filter((t) => t.de === EU || t.para === EU);
  const quem = (lst) => [...new Set(lst)].map(nm).join(", ");
  const credores = meus.filter((t) => t.de === EU).map((t) => t.para), devedores = meus.filter((t) => t.para === EU).map((t) => t.de);
  const frase = s < -0.004 ? `Você deve${credores.length ? ` a ${esc(quem(credores))}` : ""}`
    : s > 0.004 ? `${esc(quem(devedores) || "O grupo")} ${new Set(devedores).size > 1 ? "te devem" : "te deve"}`
    : despesasDo(state, id).length ? "Tudo acertado ✓" : "Nenhuma despesa ainda";
  const ms = membros(g);
  const aba = ["despesas", "saldos", "resumo"].includes(v.cgAba) ? v.cgAba : "despesas";
  const abas = `<div class="segmentado cg-abas" role="tablist" aria-label="Partes do grupo">${[["despesas", "Despesas"], ["saldos", "Saldos"], ["resumo", "Resumo"]].map(([k, l]) =>
    `<button type="button" role="tab" id="cg-tab-${k}" aria-selected="${aba === k}" aria-controls="cg-painel" data-cg-aba="${k}">${l}</button>`).join("")}</div>`;
  const corpo = aba === "saldos" ? saldosHtml(state, id, r, nm) : aba === "resumo" ? resumoHtml(state, id, r) : despesasHtml(state, id, nm);
  return `
    <section class="card cg-topo" aria-label="Saldo no grupo">
      <div class="cg-ident">${iconeDoGrupo(g, "g")}
        <ul class="cg-avas" aria-label="${ms.length} participantes">${ms.slice(0, 5).map((p) => `<li class="fd-ava" title="${esc(nm(p))}">${esc(inicial(nm(p)))}</li>`).join("")}${ms.length > 5 ? `<li class="fd-ava mais">+${ms.length - 5}</li>` : ""}</ul>
        <span class="cg-n">${ms.length} ${ms.length === 1 ? "pessoa" : "pessoas"}</span></div>
      <p class="cg-frase">${frase}</p>
      <div class="cg-valor-linha">
        <b class="num cg-valor ${s < -0.004 ? "deve" : s > 0.004 ? "recebe" : ""}">${Math.abs(s) > 0.004 ? fmt(Math.abs(s)) : fmt(0)}</b>
        ${r.transferencias.length ? `<button type="button" class="btn" id="cg-acertar">Acertar</button>` : ""}
      </div>
      <dl class="cg-mini">
        <div><dt>Total do grupo</dt><dd class="num">${fmt(r.total)}</dd></div>
        <div><dt>Minha parte</dt><dd class="num">${fmt(r.minha)}</dd></div>
        <div><dt>Eu paguei</dt><dd class="num">${fmt(r.paguei)}</dd></div>
      </dl>
    </section>
    ${abas}
    <div id="cg-painel" role="tabpanel" aria-labelledby="cg-tab-${aba}">${corpo}</div>
    <div class="dv-fab"><button type="button" class="btn primary" data-dv-add="g:${esc(id)}">${ICO_MAIS} Adicionar despesa</button></div>`;
}

// Linha de despesa (padrão deslizar): ícone · nome / total e quem pagou · meu valor / responsabilidade
export function linhaDespesaGrupo(d, nm, { contexto = "" } = {}) {
  const det = detalheDespesa(d);
  const quem = d.pagou === EU ? "Você pagou" : `${nm(d.pagou)} pagou`;
  const [val, rot, cls] = det.naoDivide ? ["—", d.pagou === EU ? "só seu" : "não dividida", ""]
    : det.efeito > 0.004 ? [fmt(det.efeito), "te devem", "recebe"]
    : det.efeito < -0.004 ? [fmt(-det.efeito), "você deve", "deve"]
    : ["—", det.envolve ? "sem efeito" : "não envolve você", ""];
  return `<li class="dz-linha dv-mov" data-dz data-id="${esc(d.id)}">
    <div class="dz-frente">
      <span class="dz-ic" aria-hidden="true">${icoDespesa(d)}</span>
      <button type="button" class="dv-mov-abrir" data-det="g|${esc(d.id)}" aria-haspopup="dialog">
        <span class="dz-txt"><b>${esc(d.nome)}</b><small><span class="num">${fmt(d.total)}</span> · ${esc(quem)}${contexto ? ` · ${esc(contexto)}` : ""}</small></span>
      </button>
      <span class="dv-mov-val ${cls}"><b class="num">${val}</b><small>${rot}</small></span>
    </div>
    <div class="dz-acoes" aria-label="Ações de ${esc(d.nome)}"><button type="button" data-mov-editar="g|${esc(d.id)}">Editar</button><button type="button" class="dz-excluir" data-mov-excluir="g|${esc(d.id)}">Excluir</button></div>
  </li>`;
}

export function linhaAcertoGrupo(a, nm, { contexto = "" } = {}) {
  const cls = a.de === EU ? "deve" : a.para === EU ? "recebe" : "";
  return `<li class="dz-linha dv-mov acerto um" data-dz data-id="${esc(a.id)}">
    <div class="dz-frente">
      <span class="dz-ic" aria-hidden="true">${ICO_ACERTO}</span>
      <span class="dz-txt"><b>Acerto</b><small>${esc(nm(a.de))} → ${esc(nm(a.para))}${contexto ? ` · ${esc(contexto)}` : ""}</small></span>
      <span class="dv-mov-val ${cls}"><b class="num">${fmt(a.valor)}</b><small>${a.de === EU ? "você pagou" : a.para === EU ? "você recebeu" : "entre eles"}</small></span>
    </div>
    <div class="dz-acoes" aria-label="Ações do acerto"><button type="button" class="dz-excluir" data-ac-excluir="${esc(a.id)}">Excluir</button></div>
  </li>`;
}

// Agrupa por data (mais recente primeiro)
export function porData(itens) {
  const m = new Map();
  [...itens].sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.ord || 0) - (a.ord || 0)).forEach((it) => { if (!m.has(it.data)) m.set(it.data, []); m.get(it.data).push(it); });
  return [...m.entries()].map(([data, l]) => `<h3 class="dv-dia">${esc(data ? diaPorExtenso(data) : "Sem data")}</h3><ul class="dz-lista dv-movs">${l.map((x) => x.html).join("")}</ul>`).join("");
}

function despesasHtml(state, id, nm) {
  const its = [
    ...despesasDo(state, id).map((d, i) => ({ data: d.data, ord: i, html: linhaDespesaGrupo(d, nm) })),
    ...acertosDo(state, id).map((a, i) => ({ data: a.data, ord: 1000 + i, html: linhaAcertoGrupo(a, nm) })),
  ];
  return its.length ? `<section class="card dv-hist">${porData(its)}</section>`
    : `<section class="card vazio"><p>Nada ainda. Toque em “Adicionar despesa”.</p></section>`;
}

function saldosHtml(state, id, r, nm) {
  const ps = porParticipante(state, id);
  return `<section class="card cg-saldos" aria-label="Saldo de cada um">
      <ul class="cg-ps">${ps.map((p) => `<li><span class="fd-ava" aria-hidden="true">${esc(inicial(nm(p.id)))}</span>
        <span class="cg-p-txt"><b>${esc(nm(p.id))}</b><small>pagou <span class="num">${fmt(p.pagou)}</span> · consumiu <span class="num">${fmt(p.parte)}</span></small></span>
        <b class="num ${p.saldo < -0.004 ? "deve" : p.saldo > 0.004 ? "recebe" : ""}">${p.saldo > 0.004 ? "+" : p.saldo < -0.004 ? "−" : ""}${fmt(Math.abs(p.saldo))}</b></li>`).join("")}</ul>
    </section>
    ${r.transferencias.length ? `<section class="card" aria-labelledby="cg-sug-tit"><h2 id="cg-sug-tit" class="dv-g-tit">Sugestão para acertar</h2>
      <p class="hint">O menor número de pagamentos para zerar. As despesas originais não mudam.</p>
      <ul class="cg-trs">${r.transferencias.map((t) => `<li class="cg-tr"><span><b>${esc(nm(t.de))}</b> → <b>${esc(nm(t.para))}</b></span>
        <b class="num ${t.de === EU ? "deve" : t.para === EU ? "recebe" : ""}">${fmt(t.valor)}</b>
        <button class="btn mini" type="button" data-cg-acertar='${esc(JSON.stringify(t))}'>Acertar</button></li>`).join("")}</ul></section>` : ""}`;
}

function resumoHtml(state, id, r) {
  const cats = new Map();
  despesasDo(state, id).forEach((d) => { const k = d.cat || "outros"; cats.set(k, (cats.get(k) || 0) + Number(d.total)); });
  const n = despesasDo(state, id).length;
  return `<section class="card" aria-label="Resumo do grupo">
      <dl class="calc cg-res2">
        <div><dt>Total do grupo</dt><dd class="num">${fmt(r.total)}</dd></div>
        <div><dt>Minha parte (o que consumi)</dt><dd class="num">${fmt(r.minha)}</dd></div>
        <div><dt>Eu paguei</dt><dd class="num">${fmt(r.paguei)}</dd></div>
        <div class="tot"><dt>${r.meuSaldo < -0.004 ? "Falta eu pagar" : "Falta eu receber"}</dt><dd class="num ${r.meuSaldo < -0.004 ? "deve" : r.meuSaldo > 0.004 ? "recebe" : ""}">${fmt(Math.abs(r.meuSaldo))}</dd></div>
      </dl>
      <p class="hint">${n} ${n === 1 ? "despesa" : "despesas"} · acertos já descontados.</p>
    </section>
    ${cats.size ? `<section class="card" aria-label="Por categoria"><h2 class="dv-g-tit">Por categoria</h2>
      <ul class="cg-cats">${[...cats.entries()].sort((a, b) => b[1] - a[1]).map(([k, val]) => `<li><span class="dz-ic" aria-hidden="true">${icoCat(k)}</span><span>${esc(nomeCat(k))}</span><b class="num">${fmt(val)}</b></li>`).join("")}</ul></section>` : ""}`;
}

// ---- Folhas do grupo ----
export function grupoFolhaHtml(state, v, casca) {
  const nm = nomes(state);
  if (v.cgNova) {
    const contatos = pessoas(state);
    return casca("cg-sh-nova", "Novo grupo", `<form id="cg-form-nova" class="dv-form" novalidate autocomplete="off">
        <div class="fields stack">
          ${field({ id: "cgn-nome", name: "nome", label: "Nome", type: "text", placeholder: "Ex.: Viagem para Miami" })}
          ${escolherIcone("")}
          ${contatos.length ? `<fieldset class="cg-quem"><legend class="lbl">Quem participa (além de mim)</legend><div class="cg-chips">${contatos.map((p) => `<label class="cg-chip"><input type="checkbox" name="part" value="${esc(p.id)}"><span>${esc(p.nome)}</span></label>`).join("")}</div></fieldset>` : ""}
          ${field({ id: "cgn-novos", name: "novos", label: contatos.length ? "Outras pessoas (opcional)" : "Quem participa (além de mim)", type: "text", placeholder: "Nomes ou @, separados por vírgula" })}
        </div>
        <p class="hint">Quem não tem conta no Savia fica só na sua agenda. Dá para colocar mais gente depois.</p>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Criar</button></div>
      </form>`);
  }
  const g = grupoPorId(state, v.cgAjustes || v.cgAcertar);
  if (!g) return "";
  if (v.cgAjustes) {
    const fora = pessoas(state).filter((p) => !g.participantes.includes(p.id));
    const usado = (p) => despesasDo(state, g.id).some((d) => d.pagou === p || d.entre.includes(p)) || acertosDo(state, g.id).some((a) => a.de === p || a.para === p);
    return casca("cg-sh-ajustes", "Ajustes do grupo", `<form id="cg-form-ajustes" class="dv-form" novalidate autocomplete="off">
        <div class="fields stack">
          ${field({ id: "cga-nome", name: "nome", label: "Nome", type: "text", value: g.nome })}
          ${escolherIcone(g.icone || "")}
        </div>
        <div class="folha-acoes"><button class="btn primary" type="submit">Salvar nome e ícone</button></div>
      </form>
      <h3 class="dv-sub">Participantes</h3>
      <ul class="cg-ps cg-ps-aj">${membros(g).map((p) => `<li><span class="fd-ava" aria-hidden="true">${esc(inicial(nm(p)))}</span><span class="cg-p-txt"><b>${esc(nm(p))}</b>${p !== EU && usado(p) ? `<small>tem despesas aqui</small>` : ""}</span>
        ${p !== EU && !usado(p) ? `<button type="button" class="btn mini" data-cg-rmpart="${esc(p)}">Tirar</button>` : ""}</li>`).join("")}</ul>
      <form id="cg-form-part" class="dv-form cg-add-part" novalidate autocomplete="off">
        ${fora.length ? `<label class="field" for="cgp-quem"><span class="lbl">Adicionar dos contatos</span><select id="cgp-quem"><option value="">Outra pessoa</option>${fora.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join("")}</select></label>` : ""}
        ${field({ id: "cgp-nome", name: "nome", label: "Nome ou @ (outra pessoa)", type: "text", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false"' })}
        <button class="btn" type="submit">Adicionar participante</button>
      </form>
      <div class="cg-perigo">${podeApagarGrupo(state, g.id) ? `<button type="button" class="btn danger" data-cg-rmgrupo="${esc(g.id)}">Apagar grupo</button>`
        : `<p class="hint">Este grupo tem despesas e acertos, por isso não pode ser apagado. Arquivar e encerrar chegam na próxima etapa.</p>`}</div>`);
  }
  // Acertar
  const sugs = resumoDoGrupo(state, g.id).transferencias;
  const pre = v.cgAcertarT ? sugs.findIndex((t) => t.de === v.cgAcertarT.de && t.para === v.cgAcertarT.para) : sugs.findIndex((t) => t.de === EU || t.para === EU);
  const i0 = pre >= 0 ? pre : 0;
  return casca("cg-sh-acertar", "Acertar", sugs.length ? `<form id="cg-form-acertar" class="dv-form" novalidate>
      <fieldset class="cg-acertos"><legend class="lbl">Quem paga quem</legend>
        ${sugs.map((t, i) => `<label class="pg-modo"><input type="radio" name="t" value="${i}" data-valor="${t.valor}" ${i === i0 ? "checked" : ""}>
          <span class="fd-ava" aria-hidden="true">${esc(inicial(nm(t.de)))}</span><span><b>${esc(nm(t.de))} → ${esc(nm(t.para))}</b><small class="num">${fmt(t.valor)}</small></span></label>`).join("")}
      </fieldset>
      <div class="fields">
        ${field({ id: "cgac-valor", name: "valor", label: "Valor", value: sugs[i0].valor, prefix: simbolo(), attrs: 'inputmode="decimal"' })}
        ${field({ id: "cgac-data", name: "data", label: "Quando", type: "date", value: toISO(new Date()) })}
      </div>
      <p class="hint">Pode ser um valor menor (acerto parcial). As despesas não mudam.</p>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Registrar acerto</button></div>
    </form>` : `<p class="hint">Tudo acertado neste grupo.</p><div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Fechar</button></div>`);
}

// ---- Ações ----
export function bindGrupos(root, ctx, { salvar, fechar, grupoAtual }) {
  const { state } = ctx;
  const v = (ctx.dv ||= {});
  const abrir = (k, val, extra = {}) => () => { fechar(); v[k] = val; Object.assign(v, extra); ctx.rerender(); };
  const num = (x) => Number(String(x || "").replace(",", "."));
  const contatoDoNome = (nome) => {
    const k = (n) => String(n || "").trim().replace(/^@+/, "").toLowerCase();
    const ja = pessoas(state).find((p) => k(p.nome) === k(nome));
    if (ja) return { pessoa: ja };
    return criarContato(state, { nome }, { id: novoId("pe-"), hoje: toISO(new Date()) });
  };

  root.querySelector("#cg-nova")?.addEventListener("click", abrir("cgNova", true));
  root.querySelector("#cg-acertar")?.addEventListener("click", abrir("cgAcertar", grupoAtual, { cgAcertarT: null }));
  root.querySelector("#cg-ajustes")?.addEventListener("click", abrir("cgAjustes", grupoAtual));
  root.querySelectorAll("[data-cg-aba]").forEach((b) => (b.onclick = () => { v.cgAba = b.dataset.cgAba; ctx.rerender(); document.querySelector(`[data-cg-aba="${v.cgAba}"]`)?.focus(); }));
  root.querySelectorAll("[data-cg-acertar]").forEach((b) => (b.onclick = abrir("cgAcertar", grupoAtual, { cgAcertarT: JSON.parse(b.dataset.cgAcertar) })));

  const fn = root.querySelector("#cg-form-nova");
  if (fn) fn.addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = fn.nome.value.trim();
    if (!nome) return toast("Dê um nome para o grupo");
    if (grupos(state).some((g) => g.nome.trim().toLowerCase() === nome.toLowerCase())) return toast("Já tenho um grupo com esse nome");
    const ids = [...fn.querySelectorAll('input[name="part"]:checked')].map((i) => i.value);
    for (const n of fn.novos.value.split(",").map((x) => x.trim()).filter(Boolean)) {
      const r = contatoDoNome(n); if (r.erro) return toast(`${n}: ${r.erro}`); ids.push(r.pessoa.id);
    }
    const icone = fn.querySelector('input[name="icone"]:checked')?.value || "";
    const r = criarGrupo(state, { nome, participantes: ids, icone }, { id: novoId("g"), hoje: toISO(new Date()) });
    if (r.erro) return toast(r.erro);
    fechar(); ctx.persist(); toast("Grupo criado ✓"); ir(`dividir/g-${r.grupo.id}`);
  });

  const fa = root.querySelector("#cg-form-ajustes");
  if (fa) fa.addEventListener("submit", (e) => {
    e.preventDefault();
    const r = editarGrupo(state, v.cgAjustes, { nome: fa.nome.value, icone: fa.querySelector('input[name="icone"]:checked')?.value || "" });
    if (r.erro) return toast(r.erro);
    salvar(); toast("Salvo ✓");
  });
  const fp = root.querySelector("#cg-form-part");
  if (fp) fp.addEventListener("submit", (e) => {
    e.preventDefault();
    const sel = fp.querySelector("#cgp-quem")?.value || "", nome = fp.nome.value.trim();
    let id = sel;
    if (!id) { if (!nome) return toast("Escreva o nome da pessoa"); const r = contatoDoNome(nome); if (r.erro) return toast(r.erro); id = r.pessoa.id; }
    const r = adicionarParticipante(state, v.cgAjustes, id);
    if (r.erro) return toast(r.erro);
    salvar(); toast("Participante adicionado ✓");
  });
  root.querySelectorAll("[data-cg-rmpart]").forEach((b) => (b.onclick = () => { const r = removerParticipante(state, v.cgAjustes || grupoAtual, b.dataset.cgRmpart); if (r.erro) return toast(r.erro); salvar(); }));
  root.querySelectorAll("[data-cg-rmgrupo]").forEach((b) => (b.onclick = () => {
    if (!podeApagarGrupo(state, b.dataset.cgRmgrupo)) return toast("Este grupo tem histórico e não pode ser apagado");
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Toque de novo para apagar"; return; }
    state.grupos = grupos(state).filter((g) => g.id !== b.dataset.cgRmgrupo);
    fechar(); ctx.persist(); ir("dividir", { substituir: true });
  }));

  const fc = root.querySelector("#cg-form-acertar");
  if (fc) {
    fc.addEventListener("change", (e) => { if (e.target.name === "t") fc.valor.value = e.target.dataset.valor; });
    fc.addEventListener("submit", (e) => {
      e.preventDefault();
      const sugs = resumoDoGrupo(state, v.cgAcertar).transferencias;
      const t = sugs[Number(fc.querySelector('input[name="t"]:checked')?.value)];
      const valor = num(fc.valor.value);
      if (!t) return toast("Escolha quem paga quem");
      if (!(valor > 0)) return toast("Escreva o valor");
      if (valor > t.valor + 0.004) return toast(`O máximo para zerar é ${fmt(t.valor)}`);
      state.acertosGrupo = [...(state.acertosGrupo || []), { id: novoId("ag-"), grupo: v.cgAcertar, de: t.de, para: t.para, valor: Math.round(valor * 100) / 100, data: fc.data.value || toISO(new Date()) }];
      fechar(); salvar(); toast("Acerto registrado ✓");
    });
  }

  // Excluir acerto (com desfazer)
  root.querySelectorAll("[data-ac-excluir]").forEach((b) => (b.onclick = () => {
    const l = state.acertosGrupo || [], i = l.findIndex((a) => a.id === b.dataset.acExcluir);
    if (i < 0) return;
    const item = l[i];
    state.acertosGrupo = l.filter((_, j) => j !== i); salvar();
    toast("Acerto excluído", { acao: "Desfazer", aoTocar: () => { const a = state.acertosGrupo || []; if (a.some((x) => x.id === item.id)) return; state.acertosGrupo = [...a.slice(0, i), item, ...a.slice(i)]; salvar(); } });
  }));
}
