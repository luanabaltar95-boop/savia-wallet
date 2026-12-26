// =========================================================
// PÁGINA MINHAS CONTAS — três áreas, cada uma com uma ação principal:
//   Bancos           (#contas ou #contas/bancos)  → "Adicionar banco"
//                    detalhe de um banco: #contas/banco:<id>
//                    (conferir saldo, editar dados, copiar dados, movimentos)
//   Gastos           (#contas/gastos)             → "Registrar gasto"
//   Contas a pagar   (#contas/pagar)              → gerenciador compartilhado (components/gerenciadorContas.js)
// Transferência e importação de extrato ficam em Bancos.
// O saldo = último conferido + entradas − pagamentos − gastos ± transferências.
// =========================================================
import { syncNote } from "../core/sync.js";
import { TIPOS, mascara, saldoBanco, salvarSaldo } from "../core/bancos.js";
import { folhaConferirSaldoHtml, ligarConferirSaldo, pendentesParaConferir } from "../components/conferirSaldo.js";
import { folhaPerguntaHtml, ligarPergunta, RESULTADO } from "../components/perguntaSaldo.js";
import { confirmarSaida } from "../core/estadoPagamento.js";
import { hojeNoFuso } from "../core/fuso.js";
import { money, shortDate } from "../core/format.js";
import { base, movimentos, previstoNaConta, transferir, apagarTransferencia } from "../core/saldo.js";
import { toISO, semanaAberta } from "../core/calendar.js";
import { parte, getSeed } from "../core/config.js";
import { pagoDe, buildWeek } from "../core/plan.js";
import { emOutraMoeda, fmtMoeda } from "../core/cambio.js";
import { listarContasPagar, FREQ_PAGAR } from "../core/contasPagar.js";
import { field, select, esc, toast, menuLinha } from "../components/ui.js";
import { ICO, ICONE, icoCat } from "../components/icones.js";
import { ativo } from "../core/modulos.js";
import { protecaoDaConta, automaticosDaSemana } from "../core/protecao.js";
import { extDoBanco } from "./hojeResumo.js";
import { gastosListaHtml, bindGastos } from "./gastos.js";
import { importarHtml, bindImportar } from "./importar.js";
import { bindWeekNav } from "../components/weekNav.js";
import { abrirCadastro } from "./cadastros.js";
import { gerenciadorContasHtml, bindGerenciadorContas } from "../components/gerenciadorContas.js";
import { secaoConexoesHtml, bindBancosConectados, marcaConectado, blocoSaldoBanco } from "./bancosConectados.js";
import { secaoConferirHtml, bindConferir } from "./conferirMovimentos.js";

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
  const abas = `<nav class="areas" aria-label="Áreas de Minhas contas">${AREAS.map((a) => `<a href="/contas/${a.id}" class="area ${a.id === area ? "on" : ""}" ${a.id === area ? 'aria-current="page"' : ""}>${a.icon}<span>${a.label}</span></a>`).join("")}</nav>`;
  const corpo = bancoId ? detalheBanco(ctx, bancoId) : area === "gastos" ? areaGastos(ctx) : area === "pagar" ? areaPagar(ctx) : areaBancos(ctx);
  root.innerHTML = `
    <header class="page-head"><h1>Contas</h1></header>
    ${abas}
    ${maisEmContas(ctx)}
    ${corpo}
    ${syncNote(ctx)}
    ${folhaConferirSaldoHtml(ctx)}${folhaPerguntaHtml(ctx)}`;
  bindContas(root, ctx, { area, bancoId });
}

// PE-004: o que saiu do menu "Mais" mora aqui (cartões, dívidas, dividir, ganhos, parcelamentos).
// Só aparece o que está ligado; desligar continua só escondendo.
function maisEmContas(ctx) {
  const { state } = ctx;
  const itens = [
    ativo(state, "dividas") && { href: "/dividas", icon: ICO.cartao, label: "Cartões e dívidas" },
    { href: "/ajustes/ganhos", icon: ICONE.salario, label: "Meus ganhos" },
    ativo(state, "financiamentos") && { href: "/ajustes/parcelamentos", icon: ICO.transferir, label: "Parcelamentos" },
    ativo(state, "dividir") && { href: "/dividir", icon: ICO.pessoa, label: "Dividir" },
  ].filter(Boolean);
  return `<nav class="contas-mais" aria-label="Mais em Contas">${itens.map((i) => `<a href="${i.href}">${i.icon}<span>${i.label}</span></a>`).join("")}</nav>`;
}

// ---------- Bancos ----------
// Cores de identificação (não são logos: não inventamos marcas). Mesma cor na barra e na inicial.
const CORES_BANCO = ["var(--green)", "var(--lilac)", "var(--amber)", "var(--terra)", "var(--ink-2)"];
// Iniciais (até 2 palavras): identificação neutra, sem inventar logos
const inicial = (nome) => esc(String(nome || "?").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join("").toUpperCase() || "?");

// Barra de distribuição: só quando todos os saldos são conhecidos e nenhum é negativo.
// Caso contrário, explica por que não desenha uma proporção (não inventa nem zera nada).
export function distribuicaoBancos(itens) {
  if (itens.length < 2) return { barra: false, motivo: "" };
  if (itens.some((x) => x.saldo == null)) return { barra: false, motivo: "Há saldo a conferir; a distribuição aparece quando todos estiverem conferidos." };
  if (itens.some((x) => x.saldo < 0)) return { barra: false, motivo: "Há conta com saldo negativo; uma proporção simples não mostraria isso direito." };
  const tot = itens.reduce((a, x) => a + x.saldo, 0);
  if (!(tot > 0)) return { barra: false, motivo: "" };
  return { barra: true, partes: itens.map((x) => ({ ...x, pct: (x.saldo / tot) * 100 })) };
}

function areaBancos(ctx) {
  const { state } = ctx;
  const bancos = state.bancos || [];
  const itens = bancos.map((b, i) => ({ id: b.id, nome: b.banco, saldo: saldoBanco(state, b), cor: CORES_BANCO[i % CORES_BANCO.length] }));
  const conhecidos = itens.filter((x) => x.saldo != null);
  const total = conhecidos.reduce((a, x) => a + x.saldo, 0);
  const falta = itens.length - conhecidos.length;
  const dist = distribuicaoBancos(itens);
  const linha = (b, i) => {
    const s = itens[i].saldo;
    const bs = base(state, b);
    return `<li><button type="button" class="bk-linha" data-banco-menu="${esc(b.id)}" aria-haspopup="dialog">
      <span class="bk-ava" style="--c:${itens[i].cor}" aria-hidden="true">${inicial(b.banco)}</span>
      <span class="bk-txt"><b>${esc(b.banco)}</b><small>${esc(TIPOS.find((t) => t.id === b.tipo)?.label || "Conta")} · ${bs && bs.em ? `conferido ${quando(bs.em)}` : "saldo a conferir"}${marcaConectado(ctx, b.id)}</small></span>
      <span class="bk-val num ${s < 0 ? "neg" : ""}">${s == null ? "—" : `${s < 0 ? "− " : ""}${money(Math.abs(s), true)}`}</span></button></li>`;
  };
  const resumo = `<section class="card bk-resumo" aria-labelledby="bk-tot-lbl">
      <p class="bk-tot-lbl" id="bk-tot-lbl">Total nos bancos</p>
      <b class="bk-tot num ${total < 0 ? "neg" : ""}">${total < 0 ? "− " : ""}${money(Math.abs(total), true)}</b>
      <p class="bk-sub">${bancos.length} ${bancos.length === 1 ? "conta" : "contas"}${falta ? ` · ${falta} a conferir (fora do total)` : ""}</p>
      ${dist.barra ? `<div class="bk-dist" role="img" aria-label="Distribuição: ${dist.partes.map((x) => `${esc(x.nome)} ${Math.round(x.pct)}%`).join(", ")}">${dist.partes.map((x) => `<span style="width:${x.pct.toFixed(2)}%;--c:${x.cor}"></span>`).join("")}</div>
        <ul class="bk-legenda" aria-hidden="true">${dist.partes.map((x) => `<li><i style="--c:${x.cor}"></i>${esc(x.nome)} <b>${Math.round(x.pct)}%</b></li>`).join("")}</ul>`
        : dist.motivo ? `<p class="bk-nota">${dist.motivo}</p>` : ""}
    </section>`;
  const atalhos = `<div class="atalhos-rapidos solto">
      <button type="button" class="atalho-r" data-cadastro="banco" id="add-banco">${ICO.mais}<span>Banco</span></button>
      ${bancos.length > 1 ? `<button type="button" class="atalho-r" id="tf-abrir">${ICO.transferir}<span>Transferir</span></button>` : ""}
      ${bancos.length ? `<button type="button" class="atalho-r" id="imp-abrir">${ICO.importar}<span>Extrato</span></button>` : ""}
    </div>`;
  return `
    ${bancos.length ? resumo : `<section class="card vazio"><p>Cadastro o banco onde o dinheiro cai e sai. O app calcula o saldo sozinho.</p></section>`}
    ${atalhos}
    ${bancos.length ? `<section class="card bk-lista-card" aria-labelledby="bk-inst"><h2 class="sr-only" id="bk-inst">Minhas instituições</h2><ul class="bk-lista">${bancos.map(linha).join("")}</ul></section>` : ""}
    ${secaoConexoesHtml(ctx)}
    ${secaoConferirHtml(ctx)}
    ${ctx.imp ? importarHtml(ctx) : ""}
    ${folhaBanco(ctx)}${folhaTransf(ctx)}`;
}

// Folha de um banco: saldo, última conferência e ações que já existem
function folhaBanco(ctx) {
  const { state } = ctx;
  const b = ctx.bancoMenu && (state.bancos || []).find((x) => x.id === ctx.bancoMenu);
  if (!b) return "";
  const s = saldoBanco(state, b), bs = base(state, b);
  const movs = bs ? movimentos(state, b.id, bs.em) : [];
  const varios = (state.bancos || []).length > 1;
  return `<div class="sheet-backdrop"><div class="sheet" id="bk-sheet" role="dialog" aria-modal="true" aria-labelledby="bk-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="bk-sheet-topo"><span class="bk-ava" style="--c:${CORES_BANCO[(state.bancos || []).indexOf(b) % CORES_BANCO.length]}" aria-hidden="true">${inicial(b.banco)}</span>
      <div><h2 id="bk-tit">${esc(b.banco)}</h2><small>${esc(TIPOS.find((t) => t.id === b.tipo)?.label || "Conta")}</small></div>
      <button type="button" class="btn icon" data-bk-fechar aria-label="Fechar">✕</button></div>
    <p class="bk-sheet-saldo"><span>Saldo</span><b class="num ${s < 0 ? "neg" : ""}">${s == null ? "a conferir" : `${s < 0 ? "− " : ""}${money(Math.abs(s), true)}`}</b></p>
    ${blocoSaldoBanco(ctx, b)}
    <p class="hint">${bs && bs.em ? `Última conferência: ${quando(bs.em)}${movs.length ? ` · ${movs.length} movimento${movs.length > 1 ? "s" : ""} depois` : ""}` : "Ainda não conferido."}</p>
    <form class="saldo-form" data-saldo="${esc(b.id)}" novalidate>
      ${field({ id: `sd-${b.id}`, label: "Atualizar saldo (quanto o banco mostra agora)", type: "text", attrs: 'inputmode="decimal"', value: "", placeholder: "0,00", prefix: "" })}
      <p class="erro-campo" id="sd-erro" role="alert"></p>
      <button class="btn primary block" type="submit">Atualizar saldo</button>
    </form>
    <ul class="menu-lista bk-acoes">
      ${varios ? menuLinha({ attrs: `data-bk-transf="${esc(b.id)}"`, icon: ICO.transferir, nome: "Transferir dinheiro" }) : ""}
      ${menuLinha({ href: `/contas/banco:${encodeURIComponent(b.id)}`, attrs: "data-bk-ir", icon: ICO.gasto, nome: "Ver movimentações e dados", info: movs.length || "" })}
      ${menuLinha({ attrs: "data-bk-imp", icon: ICO.importar, nome: "Importar extrato" })}
      ${menuLinha({ attrs: `data-bk-editar="${esc(b.id)}"`, icon: ICO.banco, nome: "Editar banco" })}
    </ul>
  </div></div>`;
}

function folhaTransf(ctx) {
  const bancos = ctx.state.bancos || [];
  if (!(bancos.length > 1 && ctx.transfAberta)) return "";
  const opcoes = bancos.map((b) => ({ id: b.id, label: b.banco }));
  const de = bancos.some((b) => b.id === ctx.transfDe) ? ctx.transfDe : bancos[0].id;
  const para = bancos.find((b) => b.id !== de).id;
  return `<div class="sheet-backdrop"><form class="sheet" id="form-transf" role="dialog" aria-modal="true" aria-labelledby="tf-tit" novalidate>
      <div class="sheet-grip" aria-hidden="true"></div>
      <h2 id="tf-tit">Transferir entre contas</h2>
      <div class="fields stack">
        ${select({ id: "tf-de", label: "De", options: opcoes, value: de })}
        ${select({ id: "tf-para", label: "Para", options: opcoes, value: para })}
        ${field({ id: "tf-saiu", name: "saiu", label: "Saiu", type: "text", attrs: 'inputmode="decimal"', placeholder: "0,00" })}
        ${field({ id: "tf-chegou", name: "chegou", label: "Chegou (se for diferente: taxa ou câmbio)", type: "text", attrs: 'inputmode="decimal"', placeholder: "igual" })}
        ${field({ id: "tf-data", name: "data", label: "Quando", type: "date", value: toISO(new Date()) })}
      </div>
      <p class="erro-campo" id="tf-erro" role="alert"></p>
      <div class="folha-acoes"><button class="btn" type="button" id="tf-cancel">Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
    </form></div>`;
}

function detalheBanco(ctx, id) {
  const { state } = ctx;
  const b = (state.bancos || []).find((x) => x.id === id);
  if (!b) return `<p class="hint">Esse banco não está mais na carteira. <a href="/contas/bancos">Ver meus bancos</a></p>`;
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
    <a class="voltar" href="/contas/bancos">‹ Bancos</a>
    <section class="card banco-det">
      <div class="card-head"><h2>${esc(b.banco)}</h2><span class="chip">${esc(TIPOS.find((t) => t.id === b.tipo)?.label || b.tipo)}</span></div>
      <div class="big num ${saldo < 0 ? "neg" : ""}">${saldo == null ? "—" : money(saldo, true)}</div>
      <p class="hint">${bs && bs.em ? `Conferido em ${quando(bs.em)}${movs.length ? ` · ${movs.length} movimento${movs.length > 1 ? "s" : ""} depois` : ""}` : "Confira o saldo uma vez para o app calcular sozinho."}</p>
      ${vai.length ? `<p class="hint">Previsto cair: ${vai.map((x) => `${money(x.valor, true)} (${esc(x.nome)})`).join(" + ")}</p>` : ""}
    </section>
    ${b.tipo !== "savings" ? protecaoHtml(ctx, b) : ""}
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

// PE-004.2: quanto desta conta posso usar e a reserva de segurança dela
function protecaoHtml(ctx, b) {
  const { state } = ctx;
  const week = buildWeek(getSeed(state), state, semanaAberta(state));
  const p = protecaoDaConta(state, b, { ext: extDoBanco(ctx, b.id), automaticos: automaticosDaSemana(state, week)[b.id] || [] });
  const linha = (rot, v) => `<div><dt>${rot}</dt><dd class="num">${v == null ? "—" : `${v < 0 ? "−" : ""}${money(Math.abs(v), true)}`}</dd></div>`;
  const estado = p.base.estado === "desatualizado" ? "Saldo desatualizado: confira para voltar a contar." : p.base.estado === "desconhecido" ? "Sem saldo conhecido: confira uma vez." : "";
  return `<section class="card prot-card" aria-labelledby="prot-t">
      <h2 id="prot-t">Disponível para usar nesta conta</h2>
      <p class="disp-val ${p.livre != null && p.livre < 0 ? "neg" : ""}">${p.livre == null ? "—" : `${p.livre < 0 ? "−" : ""}${money(Math.abs(p.livre), true)}`}</p>
      ${estado ? `<p class="disp-avisos">${estado}</p>` : ""}
      <dl class="disp-linhas">
        ${linha(p.base.fonte === "banco" ? (p.base.qual === "disponivel" ? "Disponível no banco" : "Saldo no banco") : "Saldo (Savia)", p.base.valor)}
        ${p.vaiSair > 0.004 ? linha("Ainda vai sair", -p.vaiSair) : ""}
        ${p.refletidos.length ? `<div><dt>Já descontado pelo banco</dt><dd class="num">${money(p.refletidos.reduce((a, x) => a + x.valor, 0), true)}</dd></div>` : ""}
        ${p.auto > 0.004 ? linha("Débitos automáticos", -p.auto) : ""}
        ${p.reserva > 0.004 ? linha("Reserva de segurança", -p.reserva) : ""}
      </dl>
      <form class="reserva-form" data-reserva="${esc(b.id)}" novalidate>
        ${field({ id: `rs-${b.id}`, label: "Deixar sempre nesta conta", type: "text", attrs: 'inputmode="decimal"', value: b.reserva ? String(b.reserva) : "", placeholder: "0,00", note: "Proteção do seu plano. O dinheiro continua no banco." })}
        <button class="btn block" type="submit">Salvar reserva</button>
      </form>
    </section>`;
}

// ---------- Gastos ----------
function areaGastos(ctx) {
  return gastosListaHtml(ctx);
}

// ---------- Contas a pagar: o mesmo gerenciador de Ajustes → Contas a pagar ----------
function areaPagar(ctx) {
  return gerenciadorContasHtml(ctx);
}

function bindContas(root, ctx, { area, bancoId }) {
  const { state, persist } = ctx;
  bindWeekNav(root, ctx);
  if (area === "gastos") bindGastos(root, ctx);
  if (area === "bancos" && !bancoId) { bindImportar(root, ctx); bindBancosConectados(root, ctx); bindConferir(root, ctx); }

  if (area === "pagar") bindGerenciadorContas(root, ctx);
  const ed = root.querySelector("#banco-editar");
  if (ed) ed.onclick = () => abrirCadastro(ctx, "banco", { onde: bancoId });
  root.querySelectorAll("[data-ver]").forEach((b) => (b.onclick = () => { const v = ctx.verConta || {}; ctx.verConta = { ...v, [b.dataset.ver]: !v[b.dataset.ver] }; ctx.rerender(); }));
  root.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copiado"); } catch { toast("Não consegui copiar neste navegador"); }
  }));
  root.querySelectorAll("[data-reserva]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const b = (ctx.state.bancos || []).find((x) => x.id === f.dataset.reserva);
    if (!b) return;
    const txt = String(f.querySelector("input").value || "").trim().replace(/\./g, "").replace(",", ".");
    const v = txt === "" ? 0 : Number(txt);
    if (!(v >= 0)) { toast("Valor inválido"); return; }
    b.reserva = Math.round(v * 100) / 100;
    ctx.persist(); ctx.rerender(); toast(v > 0 ? "Reserva salva" : "Sem reserva");
  }));
  root.querySelectorAll("[data-saldo]").forEach((f) => f.addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = f.querySelector("input").value.replace(",", ".").trim();
    const v = Number(raw);
    if (raw === "" || !Number.isFinite(v)) { f.querySelector("#sd-erro").textContent = "Digite o saldo que o banco mostra."; f.querySelector("input").setAttribute("aria-invalid", "true"); return; }
    const b = (state.bancos || []).find((x) => x.id === f.dataset.saldo);
    // FC-001: com pagamentos em curso nesta conta, pergunta antes quais já aparecem nesse saldo
    const itens = pendentesParaConferir(state, b.id, { ext: extDoBanco(ctx, b.id), hoje: hojeNoFuso() });
    ctx.bancoMenu = null;
    if (itens.length) { ctx.conferirSaldo = { banco: b.id, nome: b.banco, valor: v, origem: "manual", itens }; return ctx.rerender(); }
    salvarSaldo(state, b, v);
    persist(); ctx.rerender();
    toast("Saldo atualizado");
  }));
  ligarPergunta(root, ctx, { responder: (p, resp) => {
    if (p.tipo === "pagamento") confirmarSaida(state, p.iso, p.id, { refletido: resp });
    persist(); ctx.rerender(); toast(RESULTADO[p.tipo][resp]);
  } });
  ligarConferirSaldo(root, ctx, { salvar: (c, opcoes) => {
    const b = (state.bancos || []).find((x) => x.id === c.banco);
    if (b) salvarSaldo(state, b, c.valor, opcoes);
    persist(); ctx.rerender();
    toast(opcoes.refletidos.length ? `Saldo atualizado · ${opcoes.refletidos.length} pagamento${opcoes.refletidos.length > 1 ? "s" : ""} já saíram` : "Saldo atualizado");
  } });
  const abrirTransf = (de) => { ctx.bancoMenu = null; ctx.transfAberta = true; ctx.transfDe = de || null; ctx.rerender(); document.querySelector("#tf-saiu")?.focus(); };
  const ta = root.querySelector("#tf-abrir");
  if (ta) ta.onclick = () => abrirTransf();
  const fecharTransf = () => { ctx.transfAberta = false; ctx.rerender(); document.querySelector("#tf-abrir")?.focus(); };
  const tc = root.querySelector("#tf-cancel");
  if (tc) tc.onclick = fecharTransf;
  const tfs = root.querySelector("#form-transf");
  if (tfs) {
    tfs.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fecharTransf(); });
    tfs.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharTransf(); });
  }
  // Folha do banco
  root.querySelectorAll("[data-banco-menu]").forEach((b) => (b.onclick = () => { ctx.bancoMenu = b.dataset.bancoMenu; ctx.rerender(); document.querySelector("#bk-sheet [data-bk-fechar]")?.focus(); }));
  const bk = root.querySelector("#bk-sheet");
  if (bk) {
    const id = ctx.bancoMenu;
    const fechar = () => { ctx.bancoMenu = null; ctx.rerender(); document.querySelector(`[data-banco-menu="${CSS.escape(id)}"]`)?.focus(); };
    bk.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
    bk.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    bk.querySelector("[data-bk-fechar]").onclick = fechar;
    bk.querySelectorAll("[data-bk-transf]").forEach((x) => (x.onclick = () => abrirTransf(x.dataset.bkTransf)));
    bk.querySelector("[data-bk-ir]").addEventListener("click", () => { ctx.bancoMenu = null; });
    bk.querySelector("[data-bk-imp]").onclick = () => { ctx.bancoMenu = null; ctx.imp = { conta: id }; ctx.rerender(); document.querySelector("#imp-arq")?.focus(); };
    bk.querySelector("[data-bk-editar]").onclick = () => { ctx.bancoMenu = null; ctx.rerender(); abrirCadastro(ctx, "banco", { onde: id }); };
  }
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
