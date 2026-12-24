// =========================================================
// A RECEBER — dinheiro que me devem (fica na página Dividir).
// Entra no plano só quando eu registro que recebi.
// =========================================================
import { lista as listaReceber } from "../core/receber.js";
import { parte, salvarParte } from "../core/config.js";
import { toISO, fromISO } from "../core/calendar.js";
import { money, shortDate, simbolo } from "../core/format.js";
import { field, esc } from "../components/ui.js";
import { ICO } from "../components/icones.js";
const ICO_MAIS = ICO.mais;

// Recebimentos futuros (separados dos acertos entre pessoas). Não contam no
// disponível: só entram quando registro que recebi.
export function receberHtml(ctx) {
  const { seed, state } = ctx;
  const rec = listaReceber(seed, state);
  const abertos = rec.filter((r) => r.falta > 0.004), recebidos = rec.filter((r) => r.falta <= 0.004);
  const hojeISO = toISO(new Date());
  const linha = (r) => {
    const aberto = ctx.receberAberto === r.id;
    const pct = r.valor ? Math.min(100, (r.recebido / r.valor) * 100) : 0;
    return `<li class="rcb">
      <div class="rcb-topo"><b class="rcb-nome">${esc(r.nome)}</b><b class="num">${money(r.valor, true)}</b></div>
      <p class="rcb-sub">${r.previsto ? `Previsto em ${shortDate(fromISO(r.previsto))}` : "Sem data prevista"}${r.falta <= 0.004 ? " · recebido ✓" : ""}</p>
      ${r.recebido > 0.004 && r.falta > 0.004 ? `<span class="ct-uso larga" role="img" aria-label="${Math.round(pct)}% recebido"><i style="width:${pct.toFixed(1)}%"></i></span>` : ""}
      <div class="rcb-pe"><small>${money(r.recebido, true)} recebido de ${money(r.valor, true)}</small>
        <span class="rcb-acoes">${r.falta > 0.004 && !aberto ? `<button class="btn mini primary" type="button" data-recebi="${esc(r.id)}">Recebi</button>` : ""}
        <button class="btn mini" type="button" data-rec-det="${esc(r.id)}" aria-expanded="${ctx.receberDet === r.id}">Detalhes</button></span></div>
      ${aberto ? `<form class="rec-form" data-recform="${esc(r.id)}" novalidate>
          <div class="fields">
            ${field({ id: `rv-${r.id}`, name: "valor", label: "Quanto recebi", value: r.falta, prefix: simbolo() })}
            ${field({ id: `rd-${r.id}`, name: "data", label: "Quando", type: "date", value: hojeISO })}
          </div>
          <div class="folha-acoes"><button class="btn" type="button" data-recebi="${esc(r.id)}">Cancelar</button><button class="btn primary" type="submit">Salvar</button></div>
        </form>` : ""}
      ${ctx.receberDet === r.id ? `<div class="rcb-det">
          ${(state.recebimentos || []).filter((x) => x.receberId === r.id).length ? `<ul class="mini-lista">${(state.recebimentos || []).filter((x) => x.receberId === r.id).map((x) => `<li>${money(Number(x.valor), true)} em ${shortDate(fromISO(x.data))} <button class="link danger" type="button" data-delrec="${esc(x.id)}">apagar</button></li>`).join("")}</ul>` : `<p class="hint">Nada recebido ainda.</p>`}
          <button class="link danger" type="button" data-rmrec="${esc(r.id)}">Remover este recebimento</button>
        </div>` : ""}
    </li>`;
  };
  return `
    <section class="card rcb-card" aria-labelledby="rcb-tit">
      <div class="card-head"><h2 id="rcb-tit">A receber</h2><span class="total num">${money(abertos.reduce((a, r) => a + r.falta, 0), true)}</span></div>
      <p class="hint">Não conta no meu disponível: entra só quando eu registro que recebi.</p>
      ${abertos.length ? `<ul class="rcb-lista">${abertos.map(linha).join("")}</ul>` : `<p class="hint">Nada a receber por aqui.</p>`}
      ${recebidos.length ? `<details class="dv-quites2"><summary>Recebidos · ${recebidos.length}</summary><ul class="rcb-lista">${recebidos.map(linha).join("")}</ul></details>` : ""}
      ${ctx.receberNovo ? `<form id="rec-novo" class="rec-form" novalidate>
          <div class="fields stack">
            ${field({ id: "rn-nome", name: "nome", label: "O que vou receber", type: "text", placeholder: "Ex.: depósito do apartamento" })}
            ${field({ id: "rn-valor", name: "valor", label: "Valor", prefix: simbolo(), placeholder: "0,00" })}
            ${field({ id: "rn-prev", name: "previsto", label: "Previsto para (opcional)", type: "date" })}
          </div>
          <div class="folha-acoes"><button class="btn" type="button" id="rn-cancel">Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
        </form>` : `<button class="btn block" type="button" id="rn-open">${ICO_MAIS} Novo a receber</button>`}
    </section>
  `;
}

export function bindReceber(root, ctx) {
  const { state } = ctx;
  const salvar = () => { ctx.persist(); ctx.rerender(); };
  root.querySelectorAll("[data-recebi]").forEach((b) => {
    b.onclick = () => { ctx.receberAberto = ctx.receberAberto === b.dataset.recebi ? null : b.dataset.recebi; ctx.rerender(); document.querySelector(`#rv-${CSS.escape(b.dataset.recebi)}`)?.focus(); };
  });
  root.querySelectorAll("[data-rec-det]").forEach((b) => (b.onclick = () => { ctx.receberDet = ctx.receberDet === b.dataset.recDet ? null : b.dataset.recDet; ctx.rerender(); document.querySelector(`[data-rec-det="${CSS.escape(b.dataset.recDet)}"]`)?.focus(); }));
  root.querySelectorAll("[data-recform]").forEach((f) => {
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      d.valor = String(d.valor).replace(",", ".");
      if (!(Number(d.valor) > 0) || !d.data) return;
      state.recebimentos = [...(state.recebimentos || []), { id: "rc-" + Date.now().toString(36), receberId: f.dataset.recform, valor: Number(d.valor), data: d.data }];
      ctx.receberAberto = null;
      salvar();
    });
  });
  root.querySelectorAll("[data-delrec]").forEach((b) => {
    b.onclick = () => { state.recebimentos = state.recebimentos.filter((x) => x.id !== b.dataset.delrec); salvar(); };
  });
  root.querySelectorAll("[data-rmrec]").forEach((b) => {
    b.onclick = () => {
      if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Toque de novo para remover"; return; }
      salvarParte(state, "receber", parte(state, "receber").filter((r) => r.id !== b.dataset.rmrec));
      state.recebimentos = (state.recebimentos || []).filter((x) => x.receberId !== b.dataset.rmrec);
      salvar();
    };
  });
  const rnOpen = root.querySelector("#rn-open");
  if (rnOpen) rnOpen.onclick = () => { ctx.receberNovo = true; ctx.rerender(); };
  const rnCancel = root.querySelector("#rn-cancel");
  if (rnCancel) rnCancel.onclick = () => { ctx.receberNovo = false; ctx.rerender(); };
  const rnForm = root.querySelector("#rec-novo");
  if (rnForm) rnForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(rnForm));
    if (!d.nome.trim() || !(Number(d.valor) > 0)) return;
    salvarParte(state, "receber", [...parte(state, "receber"), { id: "r-" + Date.now().toString(36), nome: d.nome.trim(), valor: Number(d.valor), previsto: d.previsto || "", }]);
    ctx.receberNovo = false;
    salvar();
  });

}
