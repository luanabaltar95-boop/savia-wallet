import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA DÍVIDAS — primeiro "Quanto falta pagar" e "Por onde começar";
// depois a ordem de ataque completa e as outras dívidas.
// Regras de sempre: a ordem e a simulação vêm de core/debts.js e do
// plano (a sobra de cada pagamento vai para o cartão de juros mais alto).
// Datas de quitação são previsões e aparecem marcadas assim.
// =========================================================
import { totais, simularCartoes } from "../core/debts.js";
import { serieAtaque } from "../core/plan.js";
import { nextPayday } from "../core/calendar.js";
import { money, monthYear } from "../core/format.js";
import { chip, debtRow, esc } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { movsDoCartao } from "../core/config.js";

export function renderDividas(root, ctx) {
  const { seed, state } = ctx;
  if (!seed.cartoes.length && !seed.outras.length) {
    root.innerHTML = `<header class="page-head"><p class="eyebrow">Dívidas</p><h1>Nada cadastrado ainda</h1></header>
      <section class="card vazio"><p>Cadastro meus cartões e a carteira mostra quanto falta e por onde começar.</p></section>
      <button class="btn primary block" type="button" data-cadastro="cartao">${ICO.mais} Adicionar cartão</button>
      ${syncNote(ctx)}`;
    return;
  }
  const t = totais(seed);
  const sim = simularCartoes(seed, serieAtaque(seed, state, nextPayday()));
  const apr = (c) => `${Number(c.apr || 0).toFixed(2).replace(".", ",")}% ao ano`;

  // Por onde começar: o primeiro da ordem de ataque que ainda tem saldo
  const primeiro = seed.alvos.map((id) => sim.byId[id]).find((c) => c && c.saldo > 0);
  const semJuros = seed.cartoes.filter((c) => c.saldo > 0 && !Number(c.apr)).length;
  const comecar = primeiro ? `<section class="card passo-card" aria-labelledby="dv-comecar">
      <p class="eyebrow" id="dv-comecar">Por onde começar</p>
      <p class="passo-txt">${esc(primeiro.nome)}</p>
      <p class="hint">${Number(primeiro.apr) ? `É o que mais cobra juros (${apr(primeiro)}). Pago o mínimo de todos e o que sobrar vai para ele.` : "Pago o mínimo de todos e o que sobrar vai para ele."}
        ${sim.quitacao[primeiro.id] ? ` <span class="previsto">previsão de quitação ${monthYear(sim.quitacao[primeiro.id])}</span>` : ""}</p>
      ${semJuros ? `<p class="hint"><span class="pend">falta dado</span> Juros de ${semJuros} ${semJuros === 1 ? "cartão" : "cartões"}: sem isso a ordem pode mudar. <a href="#ajustes" data-abrir-sec="cartoes">Completar</a></p>` : ""}
    </section>` : seed.outras.some((o) => o.saldo > 0) ? `<section class="card passo-card"><p class="eyebrow">Por onde começar</p><p class="passo-txt">Cartões em dia ✓</p><p class="hint">Agora as outras dívidas abaixo, pelas parcelas.</p></section>` : "";

  const cartoes = seed.alvos.map((id, k) => {
    const c = sim.byId[id];
    const uso = c.limite ? c.saldo / c.limite : null;
    const tags = [chip(apr(c), c.apr >= 29 ? "miss" : "part")];
    if (c.limite && c.saldo > c.limite) tags.push(chip("acima do limite", "miss"));
    const movs = movsDoCartao(state, c);
    const compras = movs.filter((m) => m.tipo === "compra").reduce((a, m) => a + Number(m.valor), 0);
    const pagos = movs.filter((m) => m.tipo === "pagamento").reduce((a, m) => a + Number(m.valor), 0);
    if (c.saldo <= 0) tags.push(chip("quitado ✓", "ok"));
    else if (sim.quitacao[id]) tags.push(chip(`previsão ${monthYear(sim.quitacao[id])}`, "plan"));
    if (compras) tags.push(chip(`+${money(compras)} em compras novas`, "miss"));
    if (pagos) tags.push(chip(`−${money(pagos)} pago`, "ok"));
    return debtRow({ rank: k + 1, nome: c.nome, saldo: c.saldo, tags, uso,
      sub: `${uso != null ? `${Math.round(uso * 100)}% do limite de ${money(c.limite)} · ` : ""}mínimo ≈ ${money(c.minimo)} · vence dia ${c.dia}` });
  }).join("");

  const outras = seed.outras.map((o) => debtRow({
    nome: o.nome, saldo: o.saldo,
    tags: o.pago ? [chip(`−${money(o.pago, true)} pagos`, "ok")] : [],
    sub: [o.parcela ? `${money(o.parcela, true)}/mês` : "", o.nota || ""].filter(Boolean).map(esc).join(" · "),
  })).join("");

  root.innerHTML = `
    <header class="page-head"><p class="eyebrow">Dívidas</p><h1>Minhas dívidas</h1></header>

    <section class="card objetivo-card" aria-labelledby="dv-falta">
      <p class="eyebrow" id="dv-falta">Quanto falta pagar</p>
      <div class="big num">${money(t.total)}</div>
      <p class="ob-resumo">${[seed.cartoes.length ? `Cartões ${money(t.cartoes)}` : "", seed.outras.length ? `outras ${money(t.outras)}` : ""].filter(Boolean).join(" · ")}</p>
      ${seed.cartoes.length ? `<p class="hint">${sim.fim ? `<span class="previsto">previsão: cartões quitados em ${monthYear(sim.fim)}</span>` : "No ritmo atual, os cartões levam mais de 3 anos."} · juros ≈ ${money(t.jurosMes)} por mês</p>` : ""}
    </section>

    ${comecar}

    ${seed.cartoes.length ? `<section class="card"><div class="card-head"><h2>Ordem dos cartões</h2></div>
      <p class="hint">Juros mais altos primeiro.</p><ul class="debts">${cartoes}</ul></section>` : ""}

    ${seed.outras.length ? `<section class="card"><div class="card-head"><h2>Outras dívidas</h2></div><ul class="debts">${outras}</ul></section>` : ""}

    <div class="acoes-sec">
      ${seed.cartoes.length ? `<button class="btn primary" type="button" data-cadastro="pagarCartao">${ICO.mais} Pagar cartão</button>` : ""}
      <button class="btn" type="button" data-cadastro="cartao">${ICO.mais} Adicionar cartão</button>
    </div>
    <p class="foot">Previsões aproximadas: dependem do que entra e do que é pago; juros estimados em alguns cartões e mínimos a confirmar nas faturas. Juros totais até quitar ≈ ${money(sim.juros)}.</p>
    ${syncNote(ctx)}
  `;
  root.querySelectorAll("[data-abrir-sec]").forEach((a) => (a.onclick = () => { ctx.openSec = a.dataset.abrirSec; }));
}
