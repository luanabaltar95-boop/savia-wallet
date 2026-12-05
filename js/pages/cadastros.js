// =========================================================
// CADASTROS — uma folha (bottom sheet) para cada ação de adicionar:
//   gasto  → "Registrar gasto"           (uma despesa que aconteceu)
//   pagar  → "Adicionar conta a pagar"   (futura ou recorrente)
//   banco  → "Adicionar banco"           (conta bancária)
//   cartao → "Adicionar cartão"
// O estado da folha mora em ctx.cadastro e sobrevive a qualquer redesenho
// (cotação que chega, sincronização). Nada é gravado antes de Salvar;
// Cancelar, ✕, fundo ou Esc fecham sem mexer em nenhum registro.
// =========================================================
import { field, select, escolhas, esc, toast, conquista } from "../components/ui.js";
import { ICO, icoCat } from "../components/icones.js";
import { simbolo, money } from "../core/format.js";
import { toISO, fromISO, proximoPagamento } from "../core/calendar.js";
import { buildWeek, semanaDaData, pagamento as pagamentoDe } from "../core/plan.js";
import { contasCorrentes } from "../core/caixa.js";
import { parte, salvarParte, addMov } from "../core/config.js";
import { MOEDAS, moedaBase } from "../core/cambio.js";
import { CATEGORIAS, nomeCat, meiosDePagamento, ehCartao, bancosDe } from "../core/gastos.js";
import { TIPOS, conferirBanco } from "../core/bancos.js";
import { FREQ_PAGAR, conferir, formDe, salvarContaPagar, removerContaPagar } from "../core/contasPagar.js";
import { ativo } from "../core/modulos.js";

const num = (v) => Number(String(v ?? "").replace(",", ".").trim());
const TITULOS = { gasto: "Registrar gasto", pagar: "Adicionar conta a pagar", banco: "Adicionar banco", cartao: "Adicionar cartão", pagarCartao: "Pagar cartão" };
// Débito automático: em qual conta o banco tira sozinho
const opcoesDebito = (state) => [{ id: "", label: "Não, eu pago" }, ...contasCorrentes(state).map((b) => ({ id: b.id, label: `Sim, da ${b.banco}` }))];
const EDITAR = { pagar: "Editar conta a pagar", banco: "Editar banco", cartao: "Editar cartão" };

// Abre uma folha. opts: { onde } para editar, { categoria } para pré-selecionar.
export function abrirCadastro(ctx, tipo, opts = {}) {
  const { state, seed } = ctx;
  let dados = {}, onde = opts.onde ?? null;
  if (tipo === "gasto") {
    const ult = ctx.ultimoGasto || {};
    dados = { valor: "", desc: "", data: toISO(new Date()), cat: ult.cat || "alimentacao", conta: ult.conta || bancosDe(state)[0].id };
  } else if (tipo === "pagar") {
    dados = onde ? formDe(state, onde.src, parte(state, onde.src)[onde.i])
      : { nome: "", valor: "", moeda: moedaBase(state), vence: opts.vence || "", repete: false, freq: "mensal", categoria: opts.categoria || "outras" };
  } else if (tipo === "banco") {
    const b = onde ? (state.bancos || []).find((x) => x.id === onde) : null;
    dados = b ? { banco: b.banco, tipo: b.tipo || "checking", conta: b.conta || "", routing: b.routing || "", taxa: b.taxa ?? "" } : { banco: "", tipo: "checking", conta: "", routing: "", taxa: "" };
  } else if (tipo === "cartao") {
    const c = onde != null ? parte(state, "cartoes")[onde] : null;
    dados = c ? { nome: c.nome, saldo: c.saldo, minimo: c.minimo, dia: c.dia, limite: c.limite || "", apr: c.apr || "", debito: c.debito || "" } : { nome: "", saldo: "", minimo: "", dia: "", limite: "", apr: "", debito: "" };
  } else if (tipo === "pagarCartao") {
    // Data padrão: o próximo dia de pagamento (agendado para quando o dinheiro cai)
    const cartoes = parte(state, "cartoes");
    dados = { cartao: opts.cartao || (cartoes[0] || {}).id || "", valor: "", data: toISO(proximoPagamento(new Date())), banco: (contasCorrentes(state)[0] || {}).id || "" };
  }
  ctx.cadastro = { tipo, onde, dados, erros: {}, novo: true, mais: false, volta: document.activeElement && document.activeElement.id };
  desenharCadastro(ctx);
}

export function fecharCadastro(ctx) {
  const volta = ctx.cadastro && ctx.cadastro.volta;
  ctx.cadastro = null;
  desenharCadastro(ctx);
  const el = volta && document.getElementById(volta);
  if (el) el.focus();
}

function folhaEl() {
  let el = document.getElementById("folha");
  if (!el) { el = document.createElement("div"); el.id = "folha"; document.body.appendChild(el); }
  return el;
}

// Campo com erro perto dele (e anunciado ao leitor de tela)
function campo(c, opts) {
  const msg = (c.erros || {})[opts.name || opts.id];
  const note = msg ? `<span class="erro-campo" id="er-${opts.id}" role="alert">${esc(msg)}</span>` : (opts.note || "");
  const attrs = `${opts.attrs || ""} ${msg ? `aria-invalid="true" aria-describedby="er-${opts.id}"` : ""}`;
  return field({ ...opts, note, attrs, value: c.dados[opts.name || opts.id] });
}

// Pagar cartão: lança um pagamento (ou agendamento) de qualquer valor
function corpoPagarCartao(ctx, c) {
  const { state } = ctx;
  const d = c.dados;
  const cartoes = parte(state, "cartoes").map((x) => ({ id: x.id, label: x.nome || "Cartão", icon: ICO.cartao }));
  const bancos = contasCorrentes(state).map((b) => ({ id: b.id, label: b.banco, icon: ICO.banco }));
  const agendado = d.data && d.data > toISO(new Date());
  return `
    ${cartoes.length <= 4 ? escolhas({ name: "cartao", label: "Cartão", value: d.cartao, options: cartoes }) : `<div class="fields stack">${select({ id: "cartao", label: "Cartão", options: cartoes, value: d.cartao })}</div>`}
    <div class="fields stack">
      ${campo(c, { id: "valor", name: "valor", label: "Valor", prefix: simbolo(), placeholder: "0,00", type: "text", attrs: 'inputmode="decimal" autocomplete="off"' })}
      ${campo(c, { id: "data", name: "data", label: "Data do pagamento ou do agendamento", type: "date", note: agendado ? "Fica agendado: o valor já conta como comprometido nessa semana." : "" })}
    </div>
    ${bancos.length > 1 ? (bancos.length <= 4 ? escolhas({ name: "banco", label: "Sai de", value: d.banco, options: bancos }) : `<div class="fields stack">${select({ id: "banco", label: "Sai de", options: bancos, value: d.banco })}</div>`) : ""}`;
}

function corpoGasto(ctx, c) {
  const { seed, state } = ctx;
  const d = c.dados;
  const meios = meiosDePagamento(seed, state);
  return `
    <div class="fields stack">
      ${campo(c, { id: "valor", name: "valor", label: "Valor", prefix: simbolo(), placeholder: "0,00", type: "text", attrs: 'inputmode="decimal" autocomplete="off"' })}
      ${campo(c, { id: "desc", name: "desc", label: "O que foi", type: "text", placeholder: "Ex.: mercado", attrs: 'autocomplete="off"' })}
    </div>
    ${meios.length <= 4 ? escolhas({ name: "conta", label: "Pago com", value: d.conta, options: meios.map((m) => ({ ...m, icon: ehCartao(seed, m.id) ? ICO.cartao : ICO.banco })) })
      : `<div class="fields stack">${select({ id: "conta", label: "Pago com", options: meios, value: d.conta })}</div>`}
    ${escolhas({ name: "cat", label: "Categoria", value: d.cat, cls: "cats", options: CATEGORIAS.map((x) => ({ ...x, icon: icoCat(x.id) })) })}
    <div class="fields stack">${campo(c, { id: "data", name: "data", label: "Data", type: "date" })}</div>`;
}

function corpoPagar(ctx, c) {
  const { state } = ctx;
  const d = c.dados;
  const semanal = d.repete && d.freq === "semanal";
  const moedas = MOEDAS.filter((m) => m.id === moedaBase(state) || m.id === d.moeda || ativo(state, "moedas"));
  const cats = parte(state, "categorias");
  const dividas = parte(state, "outras");
  const det = [
    d.repete ? campo(c, { id: "ate", name: "ate", label: "Termina em (opcional)", type: "date" }) : "",
    !semanal && dividas.length ? select({ id: "divida", label: "Abate a dívida", options: [{ id: "", label: "Nenhuma" }, ...dividas.map((o) => ({ id: o.id, label: o.nome || "Sem nome" }))], value: d.divida || "" }) : "",
    !semanal ? `<label class="check-field"><input class="check" type="checkbox" name="semParcial" ${d.semParcial ? "checked" : ""}><span>Só aceita o valor inteiro</span></label>` : "",
    !semanal ? `<label class="check-field"><input class="check" type="checkbox" name="naoAtrasa" ${d.naoAtrasa ? "checked" : ""}><span>Não pode atrasar (ex.: aluguel)</span></label>` : "",
    !semanal && !d.cobraEm && contasCorrentes(state).length ? select({ id: "debito", label: "Débito automático", options: opcoesDebito(state), value: d.debito || "", note: "O banco tira sozinho na data: o plano reserva o valor inteiro." }) : "",
    d.repete && !semanal ? `<label class="check-field"><input class="check" type="checkbox" name="investimento" ${d.investimento ? "checked" : ""}><span>É investimento</span></label>` : "",
    semanal && ativo(state, "dividir") ? `<label class="check-field"><input class="check" type="checkbox" name="compartilhado" ${d.compartilhado ? "checked" : ""}><span>Dividida com outra pessoa</span></label>` : "",
  ].filter(Boolean).join("");
  return `
    <div class="fields stack">
      ${campo(c, { id: "nome", name: "nome", label: "Nome", type: "text", placeholder: "Ex.: internet", attrs: 'autocomplete="off"' })}
    </div>
    <div class="valor-moeda">
      ${campo(c, { id: "valor", name: "valor", label: "Valor", type: "text", placeholder: "0,00", attrs: 'inputmode="decimal" autocomplete="off"' })}
      ${moedas.length > 1 ? select({ id: "moeda", label: "Moeda", options: moedas.map((m) => ({ id: m.id, label: m.id })), value: d.moeda }) : `<input type="hidden" name="moeda" value="${esc(d.moeda)}"><span class="moeda-fixa" aria-label="Moeda">${esc(d.moeda)}</span>`}
    </div>
    ${semanal ? "" : `<div class="fields stack">${campo(c, { id: "vence", name: "vence", label: d.repete ? "Próximo vencimento" : "Vencimento", type: "date" })}</div>`}
    ${escolhas({ name: "repete", label: "Repete?", value: d.repete ? "sim" : "nao", cls: "seg2", options: [{ id: "nao", label: "Não, uma vez" }, { id: "sim", label: "Sim" }] })}
    ${d.repete ? escolhas({ name: "freq", label: "De quanto em quanto tempo", value: d.freq, cls: "freqs", options: FREQ_PAGAR }) : ""}
    ${d.repete && !semanal && parte(state, "cartoes").length ? `<div class="fields stack">${select({ id: "cobraEm", label: "Como pago", options: [{ id: "", label: "Pelo banco (sai do caixa)" }, ...parte(state, "cartoes").map((x) => ({ id: x.id, label: `Cobrar no cartão → ${x.nome || "Cartão"}` }))], value: d.cobraEm || "", note: d.cobraEm ? "Entra na fatura do cartão. O dinheiro sai quando eu pago o cartão." : "" })}</div>` : ""}
    ${escolhas({ name: "categoria", label: "Categoria", value: d.categoria, cls: "cats", options: cats.map((x) => ({ ...x, icon: icoCat(x.id) })) })}
    ${det ? `<details class="mais-det" ${c.mais ? "open" : ""}><summary>Mais detalhes</summary><div class="fields stack">${det}</div></details>` : ""}
    ${c.onde ? `<button class="link danger-link" type="button" id="cad-remover">${c.confirmaRemover ? "Confirmar: remover esta conta" : "Remover esta conta"}</button>` : ""}`;
}

function corpoBanco(ctx, c) {
  return `
    <div class="fields stack">
      ${campo(c, { id: "banco", name: "banco", label: "Banco", type: "text", placeholder: "Ex.: Wise, Nubank", attrs: 'autocomplete="off"' })}
    </div>
    ${escolhas({ name: "tipo", label: "Tipo", value: c.dados.tipo, cls: "seg2", options: TIPOS })}
    <details class="mais-det" ${c.mais || Object.keys(c.erros).some((k) => k !== "banco") ? "open" : ""}><summary>Mais detalhes</summary>
      <div class="fields stack">
        ${campo(c, { id: "conta", name: "conta", label: "Número da conta (opcional)", type: "text", attrs: 'inputmode="numeric" autocomplete="off"' })}
        ${campo(c, { id: "routing", name: "routing", label: "Routing (EUA) ou agência (Brasil)", type: "text", attrs: 'inputmode="numeric" autocomplete="off"', note: "Routing: 9 dígitos. Agência: 4 dígitos." })}
        ${campo(c, { id: "taxa", name: "taxa", label: "Taxa mensal (opcional)", type: "text", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
      </div>
    </details>
    ${c.onde && (ctx.state.bancos || []).length > 1 ? `<button class="link danger-link" type="button" id="cad-remover">${c.confirmaRemover ? "Confirmar: remover este banco" : "Remover este banco"}</button>` : ""}`;
}

function corpoCartao(ctx, c) {
  return `
    <div class="fields stack">
      ${campo(c, { id: "nome", name: "nome", label: "Nome do cartão", type: "text", placeholder: "Ex.: cartão do banco", attrs: 'autocomplete="off"' })}
      ${campo(c, { id: "saldo", name: "saldo", label: "Quanto devo hoje (fatura)", type: "text", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
      ${campo(c, { id: "minimo", name: "minimo", label: "Pagamento mínimo", type: "text", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
      ${campo(c, { id: "dia", name: "dia", label: "Dia do vencimento", type: "text", placeholder: "1 a 31", attrs: 'inputmode="numeric"' })}
    </div>
    <details class="mais-det" ${c.mais ? "open" : ""}><summary>Mais detalhes</summary>
      <div class="fields stack">
        ${campo(c, { id: "limite", name: "limite", label: "Limite (opcional)", type: "text", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
        ${campo(c, { id: "apr", name: "apr", label: "Juros ao ano, % (opcional)", type: "text", placeholder: "0", attrs: 'inputmode="decimal"' })}
        ${contasCorrentes(ctx.state).length ? select({ id: "debito", label: "Pagamento automático do mínimo", options: opcoesDebito(ctx.state), value: c.dados.debito || "" }) : ""}
      </div>
    </details>`;
}

export function cadastroHtml(ctx) {
  const c = ctx.cadastro;
  if (!c || !ctx.usuario) return "";
  const titulo = c.onde != null && EDITAR[c.tipo] ? EDITAR[c.tipo] : TITULOS[c.tipo];
  const corpo = { gasto: corpoGasto, pagar: corpoPagar, banco: corpoBanco, cartao: corpoCartao, pagarCartao: corpoPagarCartao }[c.tipo](ctx, c);
  return `<div class="sheet-backdrop" id="folha-fundo">
    <form class="sheet folha" id="cadastro" data-tipo="${c.tipo}" role="dialog" aria-modal="true" aria-labelledby="folha-titulo" novalidate>
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="folha-topo"><h2 id="folha-titulo">${esc(titulo)}</h2>
        <button class="btn icon" type="button" data-folha-fechar aria-label="Fechar sem salvar">✕</button></div>
      ${corpo}
      <div class="folha-acoes">
        <button class="btn" type="button" data-folha-fechar>Cancelar</button>
        <button class="btn primary" type="submit">Salvar</button>
      </div>
    </form>
  </div>`;
}

// Lê o formulário para ctx.cadastro.dados (sem redesenhar)
function ler(form, c) {
  const d = { ...c.dados };
  form.querySelectorAll("[name]").forEach((el) => {
    if (el.type === "radio") { if (el.checked) d[el.name] = el.value; }
    else if (el.type === "checkbox") d[el.name] = el.checked;
    else d[el.name] = el.value;
  });
  if (c.tipo === "pagar") d.repete = d.repete === "sim" || d.repete === true;
  c.dados = d;
}

export function desenharCadastro(ctx) {
  const el = folhaEl();
  const c = ctx.cadastro;
  const foco = document.activeElement && el.contains(document.activeElement)
    ? { name: document.activeElement.name, value: document.activeElement.type === "radio" ? document.activeElement.value : null } : null;
  el.innerHTML = cadastroHtml(ctx);
  document.body.classList.toggle("com-folha", !!(c && ctx.usuario));
  if (!c || !ctx.usuario) return;
  const form = el.querySelector("#cadastro");
  // Foco: no primeiro campo ao abrir; no mesmo controle depois de redesenhar
  if (c.novo) { c.novo = false; form.querySelector("input:not([type=hidden]), select")?.focus(); }
  else if (foco && foco.name) form.querySelector(foco.value ? `[name="${foco.name}"][value="${foco.value}"]` : `[name="${foco.name}"]`)?.focus();

  form.addEventListener("input", () => ler(form, c));
  form.addEventListener("change", (e) => {
    ler(form, c);
    // Escolhas que mudam os campos visíveis redesenham só a folha
    if (["repete", "freq", "data"].includes(e.target.name)) desenharCadastro(ctx);
  });
  const det = form.querySelector("details.mais-det");
  if (det) det.addEventListener("toggle", () => { if (det.isConnected) c.mais = det.open; });
  form.querySelectorAll("[data-folha-fechar]").forEach((b) => (b.onclick = () => fecharCadastro(ctx)));
  el.querySelector("#folha-fundo").addEventListener("click", (e) => { if (e.target.id === "folha-fundo") fecharCadastro(ctx); });
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); fecharCadastro(ctx); } });
  const rm = form.querySelector("#cad-remover");
  if (rm) rm.onclick = () => {
    if (!c.confirmaRemover) { c.confirmaRemover = true; return desenharCadastro(ctx); }
    if (c.tipo === "pagar") removerContaPagar(ctx.state, c.onde);
    if (c.tipo === "banco") ctx.state.bancos = (ctx.state.bancos || []).filter((x) => x.id !== c.onde);
    concluir(ctx, "Removido");
  };
  form.addEventListener("submit", (e) => { e.preventDefault(); ler(form, c); salvar(ctx, c); });
}

function concluir(ctx, msg, festa = false) {
  ctx.cadastro = null;
  desenharCadastro(ctx);
  ctx.persist();
  ctx.rerender();
  if (festa) { ctx.gatoFeliz = Date.now(); conquista(msg); } else toast(msg);
}

function erro(ctx, c, erros) {
  c.erros = erros;
  if (!Object.keys(erros).length) return false;
  desenharCadastro(ctx);
  document.querySelector(`#cadastro [aria-invalid="true"]`)?.focus();
  return true;
}

function salvar(ctx, c) {
  const { state, seed } = ctx;
  const d = c.dados;
  if (c.tipo === "gasto") {
    const e = {};
    if (!(num(d.valor) > 0)) e.valor = "Coloque um valor maior que zero.";
    if (!d.data) e.data = "Escolha a data.";
    if (erro(ctx, c, e)) return;
    const g = { id: "s" + Date.now().toString(36), data: d.data, valor: num(d.valor), desc: (d.desc || "").trim(), cat: d.cat, conta: d.conta, ts: Date.now() };
    state.gastos = [...(state.gastos || []), g];
    if (ehCartao(seed, d.conta)) addMov(state, { id: `gs:${g.id}`, cartao: d.conta, tipo: "compra", valor: g.valor, data: g.data, desc: g.desc || nomeCat(d.cat) });
    ctx.ultimoGasto = { cat: d.cat, conta: d.conta };
    return concluir(ctx, `Gasto de ${money(g.valor, true)} registrado`);
  }
  if (c.tipo === "pagar") {
    if (erro(ctx, c, conferir(d))) return;
    const primeira = !parte(state, "mensais").length && !parte(state, "semanais").length && !parte(state, "pontuais").length;
    salvarContaPagar(state, d, c.onde);
    return concluir(ctx, c.onde ? "Conta atualizada" : primeira ? "Sua primeira conta já está no plano" : "Conta a pagar salva", !c.onde);
  }
  if (c.tipo === "banco") {
    if (erro(ctx, c, conferirBanco(d))) return;
    const dados = { banco: d.banco.trim(), tipo: d.tipo, conta: String(d.conta || "").replace(/\s/g, ""), routing: String(d.routing || "").replace(/\s/g, ""), taxa: num(d.taxa) || 0 };
    const lista = state.bancos || [];
    state.bancos = c.onde ? lista.map((x) => (x.id === c.onde ? { ...x, ...dados } : x)) : [...lista, { id: "b" + Date.now().toString(36), ...dados }];
    return concluir(ctx, c.onde ? "Banco atualizado" : `${dados.banco} já está na carteira`, !c.onde);
  }
  if (c.tipo === "cartao") {
    const e = {};
    if (!String(d.nome || "").trim()) e.nome = "Escreva o nome do cartão.";
    if (String(d.saldo).trim() !== "" && !(num(d.saldo) >= 0)) e.saldo = "Use um valor igual ou maior que zero.";
    if (String(d.minimo).trim() !== "" && !(num(d.minimo) >= 0)) e.minimo = "Use um valor igual ou maior que zero.";
    const dia = num(d.dia);
    if (!(Number.isInteger(dia) && dia >= 1 && dia <= 31)) e.dia = "Use um dia de 1 a 31.";
    if (erro(ctx, c, e)) return;
    const lista = parte(state, "cartoes");
    const antes = c.onde != null ? lista[c.onde] : null;
    const cartao = { ...(antes || { id: "u-" + Date.now().toString(36) }), nome: d.nome.trim(), saldo: num(d.saldo) || 0, minimo: num(d.minimo) || 0, dia, limite: num(d.limite) || 0, apr: num(d.apr) || 0, confirmado: true };
    if (d.debito) cartao.debito = d.debito; else delete cartao.debito;
    if (!antes || cartao.saldo !== antes.saldo) cartao.saldoEm = Date.now();
    salvarParte(state, "cartoes", antes ? lista.map((x, k) => (k === c.onde ? cartao : x)) : [...lista, cartao]);
    return concluir(ctx, antes ? "Cartão atualizado" : "Seu cartão já está na carteira", !antes);
  }
  if (c.tipo === "pagarCartao") {
    const e = {};
    const cartao = parte(state, "cartoes").find((x) => x.id === d.cartao);
    if (!cartao) e.cartao = "Escolha o cartão.";
    if (!(num(d.valor) > 0)) e.valor = "Coloque um valor maior que zero.";
    if (!d.data) e.data = "Escolha a data.";
    if (erro(ctx, c, e)) return;
    const valor = num(d.valor);
    // Semana do dinheiro que paga: o último dia de pagamento até a data
    const payday = semanaDaData(fromISO(d.data));
    const iso = toISO(payday);
    const w = buildWeek(seed, state, payday);
    // Se há mínimo desse cartão em aberto nessa semana (do mês ou atrasado), o pagamento é dele
    const minimo = w.ordem.find((i) => i.cartao === cartao.id && !i.avulso && !pagamentoDe(state, iso, i.id));
    const reg = { valor, juros: 0, data: d.data, banco: d.banco || (contasCorrentes(state)[0] || {}).id, ts: Date.now(), ...(d.data > toISO(new Date()) ? { agendado: true } : {}) };
    let id;
    if (minimo) {
      id = minimo.id;
      state.pagos[iso] = { ...(state.pagos[iso] || {}), [id]: { ...reg, quitado: valor >= minimo.valor - 0.005, nome: minimo.nome } };
    } else {
      id = "pc" + Date.now().toString(36);
      state.avulsos = [...(state.avulsos || []), { id, nome: `${cartao.nome} — pagamento`, valor, data: d.data, banco: reg.banco, cartao: cartao.id, semana: iso }];
      state.pagos[iso] = { ...(state.pagos[iso] || {}), [id]: { ...reg, quitado: true, nome: `${cartao.nome} — pagamento` } };
    }
    addMov(state, { id: `pg:${iso}:${id}`, cartao: cartao.id, tipo: "pagamento", valor, semana: iso, desc: `${cartao.nome} — pagamento`, data: d.data });
    const agendado = d.data > toISO(new Date());
    return concluir(ctx, `${agendado ? "Agendado" : "Pago"}: ${money(valor, true)} no ${cartao.nome}${minimo ? " (cobre o mínimo)" : ""}`);
  }
}
