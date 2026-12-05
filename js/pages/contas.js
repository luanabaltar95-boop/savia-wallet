// =========================================================
// PÁGINA MINHAS CONTAS — três áreas, cada uma com uma ação principal:
//   Bancos           (#contas ou #contas/bancos)  → "Adicionar banco"
//                    detalhe de um banco: #contas/banco:<id>
//                    (conferir saldo, editar dados, copiar dados, movimentos)
//   Gastos           (#contas/gastos)             → "Registrar gasto"
//   Contas a pagar   (#contas/pagar)              → "Adicionar conta a pagar"
// Transferência e importação de extrato ficam em Bancos.
// O saldo = último conferido + entradas − pagamentos − gastos ± transferências.
// =========================================================
import { syncNote } from "../core/sync.js";
import { TIPOS, mascara, saldoBanco, salvarSaldo } from "../core/bancos.js";
import { money, shortDate } from "../core/format.js";
import { base, movimentos, previstoNaConta, transferir, apagarTransferencia } from "../core/saldo.js";
import { toISO } from "../core/calendar.js";
import { parte } from "../core/config.js";
import { pagoDe } from "../core/plan.js";
import { emOutraMoeda, fmtMoeda } from "../core/cambio.js";
import { listarContasPagar, FREQ_PAGAR } from "../core/contasPagar.js";
import { field, select, esc, toast } from "../components/ui.js";
import { ICO, icoCat } from "../components/icones.js";
import { gastosListaHtml, bindGastos } from "./gastos.js";
import { importarHtml, bindImportar } from "./importar.js";
import { bindWeekNav } from "../components/weekNav.js";
import { abrirCadastro } from "./cadastros.js";

const quando = (ts) => (ts ? shortDate(new Date(ts)) : "");
const AREAS = [
  { id: "bancos", label: "Bancos", icon: ICO.banco },
  { id: "gastos", label: "Gastos", icon: ICO.gasto },
  { id: "pagar", label: "Contas a pagar", icon: ICO.pagar },
];

export function renderContas(root, ctx) {
  const sub = ctx.sub || "bancos";
  const bancoId = sub.startsWith("banco:") ? sub.slice(6) : null;
  const area = bancoId ? "bancos" : AREAS.some((a) => a.id === sub) ? sub : "bancos";
  const abas = `<nav class="areas" aria-label="Áreas de Minhas contas">${AREAS.map((a) => `<a href="#contas/${a.id}" class="area ${a.id === area ? "on" : ""}" ${a.id === area ? 'aria-current="page"' : ""}>${a.icon}<span>${a.label}</span></a>`).join("")}</nav>`;
  const corpo = bancoId ? detalheBanco(ctx, bancoId) : area === "gastos" ? areaGastos(ctx) : area === "pagar" ? areaPagar(ctx) : areaBancos(ctx);
  root.innerHTML = `
    <header class="page-head"><h1>Minhas contas</h1></header>
    ${abas}
    ${corpo}
    ${syncNote(ctx)}`;
  bindContas(root, ctx, { area, bancoId });
}

// ---------- Bancos ----------
function areaBancos(ctx) {
  const { state } = ctx;
  const bancos = state.bancos || [];
  const total = bancos.reduce((a, b) => a + (saldoBanco(state, b) || 0), 0);
  const linha = (b) => {
    const s = saldoBanco(state, b);
    const bs = base(state, b);
    return `<li><a class="linha-item" href="#contas/banco:${esc(b.id)}">
      <span class="li-ico">${ICO.banco}</span>
      <span class="li-txt"><b>${esc(b.banco)}</b><small>${esc(TIPOS.find((t) => t.id === b.tipo)?.label || "")}${bs && bs.em ? ` · conferido ${quando(bs.em)}` : " · saldo a conferir"}</small></span>
      <span class="li-val num ${s < 0 ? "neg" : ""}">${s == null ? "—" : money(s, true)}</span>
      <span class="li-seta">${ICO.seta}</span></a></li>`;
  };
  const opcoes = bancos.map((b) => ({ id: b.id, label: b.banco }));
  const transf = bancos.length > 1 && ctx.transfAberta ? `<form class="card" id="form-transf" novalidate>
      <div class="card-head"><h2>Transferir entre contas</h2></div>
      <div class="fields stack">
        ${select({ id: "tf-de", label: "De", options: opcoes, value: bancos[0].id })}
        ${select({ id: "tf-para", label: "Para", options: opcoes, value: bancos[1].id })}
        ${field({ id: "tf-saiu", name: "saiu", label: "Saiu", type: "text", attrs: 'inputmode="decimal"', placeholder: "0,00" })}
        ${field({ id: "tf-chegou", name: "chegou", label: "Chegou (se for diferente: taxa ou câmbio)", type: "text", attrs: 'inputmode="decimal"', placeholder: "igual" })}
        ${field({ id: "tf-data", name: "data", label: "Quando", type: "date", value: toISO(new Date()) })}
      </div>
      <p class="erro-campo" id="tf-erro" role="alert"></p>
      <div class="folha-acoes"><button class="btn" type="button" id="tf-cancel">Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
    </form>` : "";
  return `
    ${bancos.length ? `<section class="card resumo-total"><span class="rs-lbl">Total nos bancos</span><b class="num ${total < 0 ? "neg" : ""}">${money(total, true)}</b></section>
      <ul class="lista-linhas card">${bancos.map(linha).join("")}</ul>`
      : `<section class="card vazio"><p>Cadastro o banco onde o dinheiro cai e sai. O app calcula o saldo sozinho.</p></section>`}
    <button class="btn primary block" type="button" data-cadastro="banco" id="add-banco">${ICO.mais} Adicionar banco</button>
    ${bancos.length ? `<div class="acoes-sec">
      ${bancos.length > 1 && !ctx.transfAberta ? `<button class="btn" type="button" id="tf-abrir">${ICO.transferir} Transferir</button>` : ""}
      ${!ctx.imp ? `<button class="btn" type="button" id="imp-abrir">${ICO.importar} Importar extrato</button>` : ""}
    </div>` : ""}
    ${transf}
    ${ctx.imp ? importarHtml(ctx) : ""}`;
}

function detalheBanco(ctx, id) {
  const { state } = ctx;
  const b = (state.bancos || []).find((x) => x.id === id);
  if (!b) return `<p class="hint">Esse banco não está mais na carteira. <a href="#contas/bancos">Ver meus bancos</a></p>`;
  const ver = ctx.verConta || {};
  const saldo = saldoBanco(state, b);
  const bs = base(state, b);
  const movs = bs ? movimentos(state, b.id, bs.em) : [];
  const vai = previstoNaConta(state, b.id);
  const dado = (campo, label) => {
    const v = b[campo];
    if (!v) return `<div class="acc-row"><span class="acc-lbl">${label}</span><span class="acc-num">—</span></div>`;
    const aberto = ver[`${b.id}:${campo}`] || campo === "routing";
    return `<div class="acc-row"><span class="acc-lbl">${label}</span><span class="acc-num">${aberto ? esc(v) : mascara(v)}</span>
      ${campo === "conta" ? `<button class="link" type="button" data-ver="${esc(b.id)}:${campo}">${aberto ? "ocultar" : "mostrar"}</button>` : ""}
      <button class="btn icon" type="button" data-copy="${esc(v)}" aria-label="Copiar ${label}">${ICO.copiar}</button></div>`;
  };
  return `
    <a class="voltar" href="#contas/bancos">‹ Bancos</a>
    <section class="card banco-det">
      <div class="card-head"><h2>${esc(b.banco)}</h2><span class="chip">${esc(TIPOS.find((t) => t.id === b.tipo)?.label || b.tipo)}</span></div>
      <div class="big num ${saldo < 0 ? "neg" : ""}">${saldo == null ? "—" : money(saldo, true)}</div>
      <p class="hint">${bs && bs.em ? `Conferido em ${quando(bs.em)}${movs.length ? ` · ${movs.length} movimento${movs.length > 1 ? "s" : ""} depois` : ""}` : "Confira o saldo uma vez para o app calcular sozinho."}</p>
      ${vai.length ? `<p class="hint">Previsto cair: ${vai.map((x) => `${money(x.valor, true)} (${esc(x.nome)})`).join(" + ")}</p>` : ""}
    </section>
    <form class="card saldo-form" data-saldo="${esc(b.id)}" novalidate>
      <div class="card-head"><h2>Conferir saldo</h2></div>
      ${field({ id: `sd-${b.id}`, label: "Quanto o banco mostra agora", type: "text", attrs: 'inputmode="decimal"', value: "", placeholder: "0,00" })}
      <p class="erro-campo" id="sd-erro" role="alert"></p>
      <button class="btn primary block" type="submit">Conferir</button>
    </form>
    <section class="card">
      <div class="card-head"><h2>Dados bancários</h2><button class="btn" type="button" id="banco-editar">Editar dados</button></div>
      ${dado("conta", "Conta")}
      ${dado("routing", "Routing / agência")}
      <p class="hint">${Number(b.taxa) > 0 ? `Taxa mensal ${money(Number(b.taxa), true)}` : "Sem taxa mensal"}</p>
    </section>
    ${movs.length ? `<details class="card movs"><summary class="card-head"><h2>Movimentos</h2><span class="total">${movs.length}</span></summary><ul class="resumo-lista">${movs.slice(0, 30).map((m) => `<li><div class="rs-nome"><span>${esc(m.desc)}</span><small class="hint">${quando(m.ts)}</small></div><b class="num ${m.valor < 0 ? "" : "pos"}">${m.valor > 0 ? "+" : "−"}${money(Math.abs(m.valor), true)}</b>${m.transf ? `<button class="link danger" type="button" data-rm-transf="${esc(m.transf)}">apagar</button>` : ""}</li>`).join("")}</ul></details>` : ""}`;
}

// ---------- Gastos ----------
function areaGastos(ctx) {
  return `<button class="btn primary block" type="button" data-cadastro="gasto" id="add-gasto">${ICO.mais} Registrar gasto</button>
    ${gastosListaHtml(ctx)}`;
}

// ---------- Contas a pagar ----------
function areaPagar(ctx) {
  const { state } = ctx;
  const cats = parte(state, "categorias");
  const filtro = ctx.filtroCat && cats.some((c) => c.id === ctx.filtroCat) ? ctx.filtroCat : "";
  const todas = listarContasPagar(state).filter((x) => x.src !== "pontuais" || !(pagoDe(state, x.r.id).quitado || pagoDe(state, x.r.id).total >= Number(x.r.valor || 0) - 0.005));
  const lista = todas.filter((x) => !filtro || x.categoria === filtro);
  const freqTxt = (x) => (x.repete ? (FREQ_PAGAR.find((f) => f.id === x.freq) || {}).label : "Uma vez");
  const cartaoDe = (r) => (r.cobraEm ? (parte(state, "cartoes").find((c) => c.id === r.cobraEm) || {}).nome || "" : "");
  const valorTxt = (r) => (emOutraMoeda(state, r) ? fmtMoeda(r.valorMoeda, r.moeda) : money(r.valor, true));
  const linha = (x) => {
    const atrasada = x.src === "pontuais" && x.r.atrasado;
    const data = x.src === "semanais" ? "" : x.r.diaConfirmar ? "dia a confirmar" : x.proxima ? `vence ${shortDate(x.proxima)}` : "";
    return `<li><button type="button" class="linha-item" data-editar-pagar="${x.src}|${x.i}">
      <span class="li-ico">${icoCat(x.categoria)}</span>
      <span class="li-txt"><b>${esc(x.r.nome || "Sem nome")}${cartaoDe(x.r) ? ` · ${esc(cartaoDe(x.r))}` : ""}</b><small>${[freqTxt(x), data, cartaoDe(x.r) ? "no cartão" : ""].filter(Boolean).map(esc).join(" · ")}</small></span>
      <span class="li-val"><b class="num">${valorTxt(x.r)}</b>${atrasada ? `<span class="pend">atrasada</span>` : ""}</span>
      <span class="li-seta">${ICO.seta}</span></button></li>`;
  };
  const n = (id) => todas.filter((x) => x.categoria === id).length;
  return `
    <button class="btn primary block" type="button" data-cadastro="pagar" ${filtro ? `data-cat="${esc(filtro)}"` : ""} id="add-pagar">${ICO.mais} Adicionar conta a pagar</button>
    <div class="filtros" role="group" aria-label="Filtrar por categoria">
      <button type="button" class="filtro ${!filtro ? "on" : ""}" aria-pressed="${!filtro}" data-filtro="">Todas<span>${todas.length}</span></button>
      ${cats.map((c) => `<button type="button" class="filtro ${filtro === c.id ? "on" : ""}" aria-pressed="${filtro === c.id}" data-filtro="${esc(c.id)}">${icoCat(c.id)}${esc(c.label)}<span>${n(c.id)}</span></button>`).join("")}
    </div>
    ${lista.length ? `<ul class="lista-linhas card">${lista.map(linha).join("")}</ul>`
      : `<section class="card vazio"><p>${filtro ? "Nenhuma conta nesta categoria ainda." : "Cadastro o que pago todo mês (aluguel, celular, assinaturas) e o que vence uma vez só."}</p></section>`}
    <p class="hint centro"><a href="#ajustes" data-abrir-sec="contas">Organizar categorias e a ordem das contas</a></p>`;
}

function bindContas(root, ctx, { area, bancoId }) {
  const { state, persist } = ctx;
  bindWeekNav(root, ctx);
  if (area === "gastos") bindGastos(root, ctx);
  if (area === "bancos" && !bancoId) bindImportar(root, ctx);

  root.querySelectorAll("[data-filtro]").forEach((b) => (b.onclick = () => { ctx.filtroCat = b.dataset.filtro; ctx.rerender(); }));
  root.querySelectorAll("[data-editar-pagar]").forEach((b) => (b.onclick = () => {
    const [src, i] = b.dataset.editarPagar.split("|");
    abrirCadastro(ctx, "pagar", { onde: { src, i: Number(i) } });
  }));
  const ed = root.querySelector("#banco-editar");
  if (ed) ed.onclick = () => abrirCadastro(ctx, "banco", { onde: bancoId });
  root.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => { const v = ctx.verConta || {}; ctx.verConta = { ...v, [b.dataset.ver]: !v[b.dataset.ver] }; ctx.rerender(); }));
  root.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copiado"); } catch { toast("Não consegui copiar neste navegador"); }
  }));
  root.querySelectorAll("[data-saldo]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = f.querySelector("input").value.replace(",", ".").trim();
    const v = Number(raw);
    if (raw === "" || !Number.isFinite(v)) { f.querySelector("#sd-erro").textContent = "Digite o saldo que o banco mostra."; f.querySelector("input").setAttribute("aria-invalid", "true"); return; }
    const dif = salvarSaldo(state, (state.bancos || []).find((x) => x.id === f.dataset.saldo), v);
    persist(); ctx.rerender();
    toast(Math.abs(dif) > 0.004 ? `Conferido · ${money(Math.abs(dif), true)} de ${dif > 0 ? "taxas e câmbio" : "a mais"}` : "Saldo conferido");
  }));
  const ta = root.querySelector("#tf-abrir");
  if (ta) ta.onclick = () => { ctx.transfAberta = true; ctx.rerender(); root.querySelector("#tf-saiu")?.focus(); };
  const tc = root.querySelector("#tf-cancel");
  if (tc) tc.onclick = () => { ctx.transfAberta = false; ctx.rerender(); };
  const tf = root.querySelector("#form-transf");
  if (tf) tf.addEventListener("submit", (e) => {
    e.preventDefault();
    const bancos = state.bancos || [];
    const de = tf.querySelector("#tf-de").value, para = tf.querySelector("#tf-para").value;
    const saiu = Number(tf.saiu.value.replace(",", ".")), chegou = Number(tf.chegou.value.replace(",", ".")) || saiu;
    const er = tf.querySelector("#tf-erro");
    if (de === para) { er.textContent = "Escolha contas diferentes."; return; }
    if (!(saiu > 0)) { er.textContent = "Coloque quanto saiu."; tf.saiu.focus(); return; }
    transferir(state, { de, para, saiu, chegou, data: tf.data.value }, Object.fromEntries(bancos.map((b) => [b.id, b.banco])));
    ctx.transfAberta = false; persist(); ctx.rerender();
    toast(chegou < saiu ? `Transferido · taxa ${money(saiu - chegou, true)}` : "Transferido");
  });
  root.querySelectorAll("[data-rm-transf]").forEach((b) => (b.onclick = () => {
    if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "confirmar"; return; }
    apagarTransferencia(state, b.dataset.rmTransf); persist(); ctx.rerender();
  }));
}
