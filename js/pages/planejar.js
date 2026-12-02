// =========================================================
// PÁGINA PLANEJAR UMA COMPRA — para datas e ocasiões.
// Cada opção mostra "Quanto custa" e "Como muda sua semana".
// Você diz o que quer, quanto e quando; a carteira mostra as
// opções e o impacto na quitação antes de você aprovar.
// =========================================================
import { syncNote } from "../core/sync.js";
import { opcoes, impacto, novoPedido, parcelasTexto } from "../core/pedidos.js";
import { toISO, fromISO, addDays } from "../core/calendar.js";
import { money, fullDate, shortDate, dayLabel, simbolo } from "../core/format.js";
import { card, field, chip, esc } from "../components/ui.js";

function textoImpacto(im) {
  if (im.dias == null) return "Muda pouco a previsão dos cartões.";
  if (im.dias <= 0) return `Não atrasa a quitação dos cartões (${fullDate(im.fimDepois)}).`;
  return `Atrasa a quitação dos cartões em <b>${im.dias} dias</b> (${fullDate(im.fimAntes)} → ${fullDate(im.fimDepois)}).`;
}

export function renderPlanejar(root, ctx) {
  const { seed, state, persist } = ctx;
  const draft = ctx.planDraft || {};
  const pedidos = state.pedidos || [];
  const fmt = { date: shortDate, money: (v) => money(v, true) };

  const opcoesHtml = draft.ops
    ? card({
        title: `${esc(draft.nome)} até ${dayLabel(fromISO(draft.data))}`,
        hint: "",
        body: `<div class="sim-custo"><span>Quanto custa</span><b class="num">${money(Number(draft.valor), true)}</b></div>
          <ul class="missions">${draft.ops.map((o, k) => {
            const vals = Object.values(o.parcelas);
            const maior = Math.max(...vals);
            return `
          <li class="option">
            <div class="name">${esc(o.label)}</div>
            <p class="sim-semana"><span>Como muda sua semana</span><b>${vals.length > 1 && vals.every((v) => Math.abs(v - vals[0]) < 0.01) ? `−${money(vals[0], true)} em ${vals.length} pagamentos` : `até −${money(maior, true)} por pagamento`}</b></p>
            <div class="hint">${parcelasTexto(o, fmt)}</div>
            <p class="hint">${textoImpacto(o.im)}</p>
            ${o.im.naoFecha ? `<div class="banner">Com o piso de ${money(seed.metas.piso)}, essa opção não fecha até a data.</div>` : ""}
            <button class="btn primary" type="button" data-aprovar="${k}">Escolher esta opção</button>
          </li>`; }).join("")}</ul>
          <button class="link" id="cancelar">Cancelar pedido</button>`,
      })
    : "";

  const lista = pedidos.length
    ? `<ul class="missions">${pedidos.map((p) => `
        <li class="mission">
          <span></span>
          <div>
            <div class="name">${esc(p.nome)}</div>
            <div class="meta">${chip(`até ${shortDate(fromISO(p.data))}`, "plan")}</div>
            <div class="hint">${parcelasTexto(p, fmt)}</div>
          </div>
          <div class="value">${money(p.valor, true)}<div><button class="link" data-remover="${esc(p.id)}">remover</button></div></div>
        </li>`).join("")}</ul>`
    : `<p class="hint">Nenhuma compra planejada ainda.</p>`;

  const protegidos = seed.pedidos.map((p) => {
    const total = Object.values(p.parcelas).reduce((a, b) => a + b, 0);
    return `<li class="mission"><span></span><div><div class="name">${esc(p.nome)}</div><div class="meta">${chip("protegido", "plan")}${chip(`vence ${shortDate(fromISO(p.vence))}`)}</div></div><div class="value">${money(total, true)}</div></li>`;
  }).join("");

  root.innerHTML = `
    <header class="page-head">
      <p class="eyebrow">Planejar</p>
      <h1>Planejar uma compra</h1>
    </header>

    <form class="card" id="pedido" novalidate>
      <div class="card-head"><h2>O que quero comprar</h2></div>
      <div class="fields stack">
        ${field({ id: "nome", label: "O quê", type: "text", value: draft.nome, placeholder: "Ex.: presente, viagem" })}
        ${field({ id: "valor", label: "Quanto custa", value: draft.valor, prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
        ${field({ id: "data", label: "Até quando", type: "date", value: draft.data || toISO(addDays(new Date(), 21)) })}
      </div>
      <p class="preview" id="msg"></p>
      <button class="btn primary block" type="submit">Ver como muda minha semana</button>
    </form>

    ${opcoesHtml}

    ${card({ title: "Compras planejadas", total: pedidos.length ? money(pedidos.reduce((a, p) => a + p.valor, 0)) : null, body: lista })}

    ${protegidos ? card({ title: "Já no plano", hint: "", body: `<ul class="missions">${protegidos}</ul>` }) : ""}

    ${syncNote(ctx)}
  `;

  const form = root.querySelector("#pedido");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    f.valor = String(f.valor || "").replace(",", ".").trim(); // aceita vírgula
    if (!f.nome.trim() || !(Number(f.valor) > 0) || !f.data) {
      root.querySelector("#msg").innerHTML = `<span class="erro-campo" role="alert">Preencha o quê, quanto custa e até quando.</span>`;
      return;
    }
    root.querySelector("#msg").textContent = "Calculando…";
    setTimeout(() => {
      const ops = opcoes(Number(f.valor), f.data).map((o) => {
        const p = novoPedido(f, o);
        return { ...o, im: impacto(seed, state, p) };
      });
      ctx.planDraft = { ...f, ops };
      ctx.rerender();
    }, 10);
  });

  root.querySelectorAll("[data-aprovar]").forEach((b) => {
    b.onclick = () => {
      const o = draft.ops[Number(b.dataset.aprovar)];
      state.pedidos = [...pedidos, novoPedido(draft, o)];
      ctx.planDraft = null;
      persist();
      ctx.rerender();
    };
  });
  const cancelar = root.querySelector("#cancelar");
  if (cancelar) cancelar.onclick = () => { ctx.planDraft = null; ctx.rerender(); };

  root.querySelectorAll("[data-remover]").forEach((b) => {
    b.onclick = () => {
      state.pedidos = pedidos.filter((p) => p.id !== b.dataset.remover);
      persist();
      ctx.rerender();
    };
  });
}
