// =========================================================
// CARTÕES — lista compacta e folha de um cartão, usadas em Dívidas e em
// Ajustes → Cartões (um componente só; o formulário completo é a folha
// "cartao" de pages/cadastros.js).
// "Deve agora" = fatura informada + compras − pagamentos depois dela
// (core/config.js saldoAtual). A fatura informada não é confundida com
// o saldo restante: os dois aparecem com nome próprio nos detalhes.
// =========================================================
import { simularCartoes } from "../core/debts.js";
import { serieAtaque } from "../core/plan.js";
import { nextPayday } from "../core/calendar.js";
import { money, monthYear, shortDate } from "../core/format.js";
import { parte, salvarParte, movsDoCartao } from "../core/config.js";
import { contasCorrentes } from "../core/caixa.js";
import { esc, toast, field, menuLinha } from "./ui.js";
import { ICO } from "./icones.js";
import { abrirCadastro } from "../pages/cadastros.js";

const n = (v) => Number(v) || 0;
const pct = (v) => `${n(v).toFixed(2).replace(".", ",").replace(",00", "")}%`;
// Iniciais (até 2 palavras): identificação neutra, sem inventar logos
const inicial = (nome) => esc(String(nome || "?").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join("").toUpperCase() || "?");

export function simCartoes(ctx) {
  const { seed, state } = ctx;
  return simularCartoes(seed, serieAtaque(seed, state, nextPayday()));
}

function linhaCartao(c, sim) {
  const uso = c.limite ? Math.min(1, Math.max(0, c.saldo / c.limite)) : null;
  const sub = c.saldo <= 0.005 ? ["quitado ✓", n(c.apr) ? `${pct(c.apr)} a.a.` : ""].filter(Boolean).join(" · ") : [c.minimo ? `mín. ${money(c.minimo, true)}` : "mínimo a informar", c.dia ? `vence dia ${c.dia}` : "", n(c.apr) ? `${pct(c.apr)} a.a.` : "juros a informar"].filter(Boolean).join(" · ");
  return `<li><button type="button" class="ct-card" data-cartao-menu="${esc(c.id)}" aria-haspopup="dialog">
      <span class="bk-ava" style="--c:var(--lilac)" aria-hidden="true">${inicial(c.nome)}</span>
      <span class="bk-txt"><b>${esc(c.nome)}</b><small>${sub}</small></span>
      <span class="bk-val num">${money(c.saldo, true)}</span>
      ${uso != null && c.saldo > 0.005 ? `<span class="ct-uso" role="img" aria-label="${Math.round(uso * 100)}% do limite de ${money(c.limite, true)}"><i style="width:${(uso * 100).toFixed(1)}%" class="${c.saldo > c.limite ? "acima" : ""}"></i></span>` : ""}
    </button></li>`;
}

// Lista: em aberto na ordem do plano; quitados numa seção separada
export function listaCartoesHtml(ctx, sim = simCartoes(ctx)) {
  const { seed } = ctx;
  const ordem = seed.alvos.map((id) => sim.byId[id]).filter(Boolean);
  const abertos = ordem.filter((c) => c.saldo > 0.005), quitados = ordem.filter((c) => c.saldo <= 0.005);
  return `${abertos.length ? `<ul class="bk-lista ct-lista">${abertos.map((c) => linhaCartao(c, sim)).join("")}</ul>` : `<p class="hint">Nenhum cartão com saldo.</p>`}
    ${quitados.length ? `<div class="ct-quitados"><p class="ct-q-tit"><span class="ct-festa">Uma dívida a menos!</span> Quitados · ${quitados.length}</p>
      <ul class="bk-lista ct-lista">${quitados.map((c) => linhaCartao(c, sim)).join("")}</ul></div>` : ""}
    ${folhaCartao(ctx, sim)}`;
}

function folhaCartao(ctx, sim) {
  const { seed, state } = ctx;
  const c = ctx.cartaoMenu && seed.cartoes.find((x) => x.id === ctx.cartaoMenu);
  if (!c) return "";
  const movs = movsDoCartao(state, c);
  const compras = movs.filter((m) => m.tipo === "compra").reduce((a, m) => a + n(m.valor), 0);
  const pagos = movs.filter((m) => m.tipo === "pagamento").reduce((a, m) => a + n(m.valor), 0);
  const devolvidos = movs.filter((m) => m.tipo === "devolucao").reduce((a, m) => a + n(m.valor), 0);
  const banco = c.debito && contasCorrentes(state).find((b) => b.id === c.debito);
  const linha = (rot, v, cls = "") => `<div class="${cls}"><dt>${rot}</dt><dd>${v}</dd></div>`;
  const jurosMes = (c.saldo * n(c.apr)) / 1200;
  return `<div class="sheet-backdrop"><div class="sheet" id="ct-sheet" role="dialog" aria-modal="true" aria-labelledby="ct-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="bk-sheet-topo"><span class="bk-ava" style="--c:var(--lilac)" aria-hidden="true">${inicial(c.nome)}</span>
      <div><h2 id="ct-tit">${esc(c.nome)}</h2><small>${c.saldo > 0.005 ? (sim.quitacao[c.id] ? `<span class="previsto">previsão de quitação ${monthYear(sim.quitacao[c.id])}</span>` : "previsão de quitação: mais de 3 anos no ritmo atual") : "Quitado ✓"}</small></div>
      <button type="button" class="btn icon" data-ct-fechar aria-label="Fechar">✕</button></div>
    <p class="bk-sheet-saldo"><span>Devo agora</span><b class="num">${money(c.saldo, true)}</b></p>
    <dl class="calc ct-det">
      ${linha("Fatura informada", `${money(c.saldoInformado, true)}${c.saldoEm ? ` <small>em ${shortDate(new Date(c.saldoEm))}</small>` : ""}`)}
      ${pagos ? linha("Pagamentos depois", `− ${money(pagos, true)}`) : ""}
      ${compras ? linha("Compras depois", `+ ${money(compras, true)}`) : ""}
      ${devolvidos ? linha("Pagamentos devolvidos", `+ ${money(devolvidos, true)}`) : ""}
      ${linha("Pagamento mínimo", c.minimo ? money(c.minimo, true) : `<span class="pend">falta dado</span>`)}
      ${linha("Vencimento", c.dia ? `dia ${c.dia}` : "—")}
      ${linha("Juros ao ano", n(c.apr) ? `${pct(c.apr)} <small>≈ ${money(jurosMes, true)}/mês</small>` : `<span class="pend">falta dado</span>`)}
      ${linha("Limite", c.limite ? `${money(c.limite, true)} <small>${Math.round((c.saldo / c.limite) * 100)}% usado</small>` : "—")}
      ${linha("Pagamento automático", banco ? `mínimo, de ${esc(banco.banco)}` : "não")}
    </dl>
    <details class="mais-det ct-rapido" ${ctx.cartaoRapido ? "open" : ""}><summary>Atualizar fatura, mínimo ou vencimento</summary>
      <form id="ct-rapido" data-id="${esc(c.id)}" novalidate>
        <div class="fields ct-3">
          ${field({ id: "cr-saldo", name: "saldo", label: "Fatura", type: "text", attrs: 'inputmode="decimal"', value: c.saldoInformado ?? "", placeholder: "0,00" })}
          ${field({ id: "cr-minimo", name: "minimo", label: "Mínimo", type: "text", attrs: 'inputmode="decimal"', value: c.minimo ?? "", placeholder: "0,00" })}
          ${field({ id: "cr-dia", name: "dia", label: "Dia", type: "text", attrs: 'inputmode="numeric"', value: c.dia ?? "", placeholder: "1–31" })}
        </div>
        <p class="erro-campo" id="cr-erro" role="alert"></p>
        <button class="btn primary block" type="submit">Salvar só isso</button>
      </form>
    </details>
    <ul class="menu-lista bk-acoes">
      ${c.saldo > 0.005 ? menuLinha({ attrs: `data-ct-pagar="${esc(c.id)}"`, icon: ICO.pagar, nome: "Pagar cartão" }) : ""}
      ${menuLinha({ attrs: `data-ct-editar="${esc(c.id)}"`, icon: ICO.cartao, nome: "Editar cartão" })}
    </ul>
  </div></div>`;
}

// Atualiza só fatura, mínimo e vencimento (o resto do cartão fica como está)
export function atualizarCartao(state, id, { saldo, minimo, dia }) {
  const lista = parte(state, "cartoes");
  const k = lista.findIndex((x) => x.id === id);
  if (k < 0) return { erro: "Esse cartão não está mais na carteira." };
  const num = (v) => Number(String(v).replace(",", ".").trim());
  const s = num(saldo), m = num(minimo), d = num(dia);
  if (String(saldo).trim() === "" || !(s >= 0)) return { erro: "Coloque a fatura (zero ou mais)." , campo: "cr-saldo" };
  if (String(minimo).trim() !== "" && !(m >= 0)) return { erro: "O mínimo precisa ser zero ou mais.", campo: "cr-minimo" };
  if (!(Number.isInteger(d) && d >= 1 && d <= 31)) return { erro: "Use um dia de 1 a 31.", campo: "cr-dia" };
  const antes = lista[k];
  const novo = { ...antes, saldo: s, minimo: String(minimo).trim() === "" ? antes.minimo : m, dia: d, confirmado: true };
  if (s !== n(antes.saldo)) novo.saldoEm = Date.now();
  salvarParte(state, "cartoes", lista.map((x, i) => (i === k ? novo : x)));
  return { ok: true };
}

export function bindCartoes(root, ctx) {
  const { state, persist } = ctx;
  root.querySelectorAll("[data-cartao-menu]").forEach((b) => (b.onclick = () => { ctx.cartaoMenu = b.dataset.cartaoMenu; ctx.cartaoRapido = false; ctx.rerender(); document.querySelector("#ct-sheet [data-ct-fechar]")?.focus(); }));
  const sh = root.querySelector("#ct-sheet");
  if (!sh) return;
  const id = ctx.cartaoMenu;
  const fechar = () => { ctx.cartaoMenu = null; ctx.rerender(); document.querySelector(`[data-cartao-menu="${CSS.escape(id)}"]`)?.focus(); };
  sh.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
  sh.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
  sh.querySelector("[data-ct-fechar]").onclick = fechar;
  sh.querySelectorAll("[data-ct-pagar]").forEach((b) => (b.onclick = () => { ctx.cartaoMenu = null; ctx.rerender(); abrirCadastro(ctx, "pagarCartao", { cartao: id }); }));
  sh.querySelectorAll("[data-ct-editar]").forEach((b) => (b.onclick = () => {
    const k = parte(state, "cartoes").findIndex((x) => x.id === id);
    ctx.cartaoMenu = null; ctx.rerender(); if (k >= 0) abrirCadastro(ctx, "cartao", { onde: k });
  }));
  const f = sh.querySelector("#ct-rapido");
  if (f) f.addEventListener("submit", (e) => {
    e.preventDefault();
    const r = atualizarCartao(state, f.dataset.id, { saldo: f.saldo.value, minimo: f.minimo.value, dia: f.dia.value });
    if (r.erro) { f.querySelector("#cr-erro").textContent = r.erro; const el = r.campo && f.querySelector(`#${r.campo}`); if (el) { el.setAttribute("aria-invalid", "true"); el.focus(); } return; }
    ctx.cartaoRapido = false; persist(); ctx.rerender(); toast("Cartão atualizado");
    document.querySelector("#ct-sheet [data-ct-fechar]")?.focus();
  });
}
