// =========================================================
// SEMANA FECHADA — um fechamento para conferir de relance.
//   resultado: "Sobrou na semana · USD 76,06" (ou "Fechou no zero" / "Faltou")
//   duas linhas alinhadas: Entradas recebidas · Pagamentos
//   Ver cálculo: o caminho do resultado (reservado, taxas e câmbio, a receber…)
//   Ver pagamentos (recolhido) · Foi para a próxima · Ir para a semana atual
//   Pagamento devolvido (PE-003): registra sem reabrir a semana; o ajuste nasce no ciclo atual
//   e a linha mostra "devolvido" (rastro), sem mudar os números deste fechamento.
// Usa os registros daquele período (pagamentos, entradas, ajustes), com centavos.
// =========================================================
import { syncNote } from "../core/sync.js";
import { pagamento, ehAgendado, restante } from "../core/plan.js";
import { semanaAberta } from "../core/calendar.js";
import { money, diaMes } from "../core/format.js";
import { esc } from "../components/ui.js";
import { weekNav, bindWeekNav } from "../components/weekNav.js";
import { devolucoesDe, devolvivel } from "../core/devolucoes.js";
import { folhaDevolucaoHtml, bindDevolucao } from "./devolucaoFolha.js";

// Gatinho discreto ao lado do resultado
const GATO = `<svg class="gato-mini" viewBox="0 0 40 36" aria-hidden="true"><path d="M7 14 L9 3 L17 10 Z M33 14 L31 3 L23 10 Z" fill="#f1a94e"/><ellipse cx="20" cy="20" rx="15" ry="13" fill="#f4b45f"/><circle cx="14.5" cy="19" r="1.8" fill="#3b2f2a"/><circle cx="25.5" cy="19" r="1.8" fill="#3b2f2a"/><path d="M17 24 q3 3 6 0" stroke="#3b2f2a" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="11" cy="23.5" r="2" fill="#f19a8c" opacity=".6"/><circle cx="29" cy="23.5" r="2" fill="#f19a8c" opacity=".6"/></svg>`;

export function renderFechada(root, ctx, { week, payday, iso, din, extraFeito, pagos, cover, PER, rotulo, subRotulo }) {
  const { state } = ctx;
  const Per = PER[0].toUpperCase() + PER.slice(1);
  const masc = PER === "mês" || PER === "período";
  const pagamentos = Math.round((din.saiu + din.agendado) * 100) / 100;
  const res = din.disponivel;
  const titulo = res > 0.005 ? `Sobrou ${masc ? "no" : "na"} ${PER}` : res < -0.005 ? `Faltou ${masc ? "no" : "na"} ${PER}` : "Fechou no zero";
  const linha = (rotuloL, valor, sinal = "", cls = "") => `<div class="${cls}"><dt>${rotuloL}</dt><dd class="num">${sinal}${money(Math.abs(valor), true)}</dd></div>`;
  const calc = [
    linha("Entradas recebidas", din.recebido),
    din.aReceber > 0.005 ? `<div class="obs"><dt>Ainda não recebido (fora da conta)</dt><dd class="num">${money(din.aReceber, true)}</dd></div>` : "",
    linha("Pagamentos", din.saiu - extraFeito, "− "),
    extraFeito > 0.005 ? linha("A mais na dívida", extraFeito, "− ") : "",
    din.agendado > 0.005 ? linha("Agendado (sai depois)", din.agendado, "− ") : "",
    din.reservado > 0.005 ? linha("Reservado para compromissos", din.reservado, "− ") : "",
    linha(titulo, res, res < -0.005 ? "− " : "", "total"),
  ].join("");
  const pagosLista = week.items.filter((i) => pagos[i.id]).map((i) => {
    const p = pagamento(state, iso, i.id) || {};
    const v = (Number(p.valor) || 0) + (Number(p.juros) || 0);
    const dv = devolucoesDe(state, iso, i.id).reduce((a, d) => a + d.valor, 0);
    const tag = dv > 0.005 ? (dv >= (Number(p.valor) || 0) - 0.005 ? "devolvido" : `${money(dv, true)} devolvido`) : ehAgendado(p) ? "processando" : p.reserva ? "reservado" : !p.quitado && p.quitado !== undefined ? "uma parte" : "";
    const pode = !p.reserva && devolvivel(state, iso, i.id) > 0.005;
    return `<li><div class="rs-nome"><span>${esc(i.nome)}</span>${tag ? `<span class="hint ${dv > 0.005 ? "terra" : ""}">${tag}</span>` : ""}${p.data ? `<span class="hint">${diaMes(p.data)}</span>` : ""}</div><b class="num">${money(v, true)}</b>${pode ? `<button class="link" type="button" data-dv-abrir="${esc(i.id)}">foi devolvido?</button>` : ""}</li>`;
  });
  const fica = week.ordem.filter((i) => (["contas", "minimos", "pedidos"].includes(i.grupo) || i.adiado) && restante(state, iso, i, cover[i.id]) > 0.005);
  const totalFica = fica.reduce((a, i) => a + restante(state, iso, i, cover[i.id]), 0);
  const atual = semanaAberta(state);
  root.innerHTML = `
    ${weekNav(payday, "Pagamentos", subRotulo, "", rotulo)}
    <section class="card fech-card" aria-labelledby="fech-tit">
      <p class="eyebrow">${Per} fechad${masc ? "o" : "a"} ✓</p>
      <div class="fech-res ${res < -0.005 ? "neg" : ""}">${GATO}<div><span id="fech-tit">${titulo}</span><b class="num">${res < -0.005 ? "− " : ""}${money(Math.abs(res), true)}</b></div></div>
      <dl class="fech-linhas">
        <div><dt>Entradas recebidas</dt><dd class="num">${money(din.recebido, true)}</dd></div>
        <div><dt>Pagamentos</dt><dd class="num">− ${money(pagamentos, true)}</dd></div>
      </dl>
      <details class="fech-calc"><summary>Ver cálculo</summary><dl class="calc">${calc}</dl></details>
    </section>
    <details class="card sec-dobra" id="fech-pagos">
      <summary class="card-head"><h2>${din.reservado > 0.005 ? "Ver pagamentos e reservas" : "Ver pagamentos"}</h2><span class="total">${pagosLista.length} · ${money(pagamentos + din.reservado, true)}</span></summary>
      ${pagosLista.length ? `<ul class="resumo-lista">${pagosLista.join("")}</ul>` : `<p class="hint">Nada marcado como pago.</p>`}
    </details>
    ${fica.length ? `<details class="card sec-dobra"><summary class="card-head"><h2>Foi para ${masc ? `o próximo ${PER}` : `a próxima ${PER}`}</h2><span class="total">${fica.length} · ${money(totalFica, true)}</span></summary>
      <ul class="resumo-lista">${fica.map((i) => `<li><div class="rs-nome"><span>${esc(i.nome)}</span></div><b class="num">${money(restante(state, iso, i, cover[i.id]), true)}</b></li>`).join("")}</ul></details>` : ""}
    ${atual.getTime() !== payday.getTime() ? `<button class="btn primary block" type="button" id="ir-atual">Ir para ${masc ? `o ${PER} atual` : `a ${PER} atual`}</button>` : ""}
    <button class="link fech-reabrir" type="button" id="reabrir">Reabrir ${PER}</button>
    ${syncNote(ctx)}
    ${folhaDevolucaoHtml(ctx)}`;
  bindWeekNav(root, ctx);
  bindDevolucao(root, ctx);
  root.querySelectorAll("[data-dv-abrir]").forEach((b) => (b.onclick = () => { ctx.devolver = { iso, id: b.dataset.dvAbrir }; ctx.rerender(); }));
  const ir = root.querySelector("#ir-atual");
  if (ir) ir.onclick = () => { ctx.payday = atual; ctx.rerender(); window.scrollTo(0, 0); };
  root.querySelector("#reabrir").onclick = () => { const f = { ...(state.fechadas || {}) }; delete f[iso]; state.fechadas = f; state.updatedAt = Date.now(); ctx.persist(); ctx.rerender(); };
}
