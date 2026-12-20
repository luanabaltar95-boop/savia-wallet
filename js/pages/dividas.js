import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA DÍVIDAS — três abas:
//   Meu plano      (#dividas)          próximo passo, prioridade, progresso, previsão e juros
//   Cartões        (#dividas/cartoes)  lista compacta (components/cartoes.js, igual a Ajustes)
//   Outras dívidas (#dividas/outras)   lista compacta com detalhes ao tocar
// A ordem e a simulação vêm de core/debts.js e do plano; nada aqui muda a
// estratégia sozinho. Datas de quitação são previsões e aparecem assim.
// =========================================================
import { totais, simularCartoes } from "../core/debts.js";
import { serieAtaque } from "../core/plan.js";
import { nextPayday } from "../core/calendar.js";
import { money, monthYear } from "../core/format.js";
import { parte, salvarParte } from "../core/config.js";
import { esc, toast } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { listaCartoesHtml, bindCartoes } from "../components/cartoes.js";

const n = (v) => Number(v) || 0;
const pct = (v) => `${n(v).toFixed(2).replace(".", ",").replace(",00", "")}%`;
const ABAS = [{ id: "plano", label: "Meu plano" }, { id: "cartoes", label: "Cartões" }, { id: "outras", label: "Outras dívidas" }];

// Ordem dos cartões x juros (problema 10.5): a ordem do plano é a guardada
// em config.alvos (escolhida antes) + cartões novos pelos juros. Ela pode
// não ser a dos juros mais altos; aqui só se explica e se compara.
export function analisarOrdem(seed) {
  const abertos = seed.alvos.map((id) => seed.cartoes.find((c) => c.id === id)).filter((c) => c && c.saldo > 0.005);
  const semJuros = abertos.filter((c) => !n(c.apr));
  const porJuros = [...abertos].sort((a, b) => n(b.apr) - n(a.apr));
  const igual = abertos.every((c, i) => c.id === porJuros[i].id);
  return { abertos, porJuros, igual, semJuros, maisCaro: porJuros[0] || null };
}

export function renderDividas(root, ctx) {
  const { seed, state } = ctx;
  if (!seed.cartoes.length && !seed.outras.length) {
    root.innerHTML = `<header class="page-head"><h1>Minhas dívidas</h1></header>
      <section class="card vazio"><p>Cadastro meus cartões e a carteira mostra quanto falta e por onde começar.</p></section>
      <button class="btn primary block" type="button" data-cadastro="cartao">${ICO.mais} Adicionar cartão</button>
      ${syncNote(ctx)}`;
    return;
  }
  const aba = ABAS.some((a) => a.id === ctx.sub) ? ctx.sub : "plano";
  const t = totais(seed);
  const sim = simularCartoes(seed, serieAtaque(seed, state, nextPayday()));

  const resumo = `<section class="card bk-resumo dv-topo" aria-labelledby="dv-falta">
      <p class="bk-tot-lbl" id="dv-falta">Falta quitar</p>
      <b class="dv-tot num">${money(t.total, true)}</b>
      <div class="entra-cols dv-cols">
        ${seed.cartoes.length ? `<div class="ec"><span class="ec-ico" aria-hidden="true">${ICO.cartao}</span><span class="ec-txt"><small>Cartões</small><b class="num">${money(t.cartoes, true)}</b></span></div>` : ""}
        ${seed.outras.length ? `<div class="ec"><span class="ec-ico" aria-hidden="true">${ICO.alerta}</span><span class="ec-txt"><small>Outras dívidas</small><b class="num">${money(t.outras, true)}</b></span></div>` : ""}
      </div>
    </section>`;
  const abas = `<nav class="segmentado" aria-label="Partes de Minhas dívidas">${ABAS.map((a) => `<a href="/dividas/${a.id === "plano" ? "" : a.id}" class="${a.id === aba ? "on" : ""}" ${a.id === aba ? 'aria-current="page"' : ""}>${a.label}</a>`).join("")}</nav>`;
  const corpo = aba === "cartoes" ? abaCartoes(ctx, sim) : aba === "outras" ? abaOutras(ctx) : abaPlano(ctx, t, sim);

  root.innerHTML = `
    <header class="page-head"><h1>Minhas dívidas</h1></header>
    ${resumo}
    ${abas}
    ${corpo}
    ${syncNote(ctx)}`;
  bindCartoes(root, ctx);
  bindDividas(root, ctx);
}

// ---------- Meu plano ----------
function abaPlano(ctx, t, sim) {
  const { seed } = ctx;
  const ord = analisarOrdem(seed);
  const primeiro = ord.abertos[0];
  const temOutras = seed.outras.some((o) => o.saldo > 0);

  const passo = `<section class="card passo-card dv-passo" aria-labelledby="dv-passo">
      <p class="eyebrow" id="dv-passo">Meu próximo passo</p>
      <p class="passo-txt">Manter os pagamentos essenciais e os mínimos dos cartões em dia.</p>
      ${primeiro ? `<p class="hint">Depois, o que sobrar vai para <b>${esc(primeiro.nome)}</b>.</p>` : temOutras ? `<p class="hint">Cartões em dia ✓ Agora as outras dívidas, pelas parcelas.</p>` : ""}
    </section>`;

  const prio = primeiro ? `<section class="card dv-prio" aria-labelledby="dv-prio-tit">
      <p class="eyebrow">Dívida prioritária</p>
      <div class="dv-prio-topo"><h2 id="dv-prio-tit">${esc(primeiro.nome)}</h2><b class="num">${money(primeiro.saldo, true)}</b></div>
      <p class="hint">${n(primeiro.apr) ? `${pct(primeiro.apr)} ao ano` : `<span class="pend">falta dado</span> juros`}${sim.quitacao[primeiro.id] ? ` · <span class="previsto">previsão de quitação ${monthYear(sim.quitacao[primeiro.id])}</span>` : ""}</p>
      ${ord.igual ? "" : `<p class="dv-por-que">É o primeiro da ordem que escolhi antes${ord.maisCaro && ord.maisCaro.id !== primeiro.id ? `; quem mais cobra juros é ${esc(ord.maisCaro.nome)} (${pct(ord.maisCaro.apr)})` : ""}. <a href="/dividas" data-dv-entender>Entender</a></p>`}
    </section>` : "";

  // Progresso real: quanto os cartões já caíram desde o início do plano (só quando há referência)
  const inicio = n(seed.cartoesInicio), agora = t.cartoes;
  const reduzi = inicio > 0 && inicio - agora > 0.005 ? inicio - agora : 0;
  const prog = seed.cartoes.length ? `<section class="card dv-numeros" aria-label="Progresso e previsão">
      ${reduzi ? `<div class="dv-num"><small>Já reduzi nos cartões</small><b class="num">${money(reduzi, true)}</b>
        <span class="ct-uso larga" role="img" aria-label="${Math.round((reduzi / inicio) * 100)}% do começo"><i style="width:${Math.min(100, (reduzi / inicio) * 100).toFixed(1)}%"></i></span></div>` : ""}
      <div class="dv-num"><small>Cartões quitados em</small><b>${ord.semJuros.length ? `<span class="pend">falta dado</span>` : sim.fim ? `<span class="previsto">${monthYear(sim.fim)}</span>` : "mais de 3 anos no ritmo atual"}</b>
        ${ord.semJuros.length ? `<small>Faltam os juros de ${ord.semJuros.length} ${ord.semJuros.length === 1 ? "cartão" : "cartões"} para estimar.</small>` : ""}</div>
      <div class="dv-num"><small>Juros estimados</small><b class="num">≈ ${money(t.jurosMes, true)}/mês</b>${sim.juros > 0 && !ord.semJuros.length ? `<small>≈ ${money(sim.juros, true)} até quitar</small>` : ""}</div>
    </section>` : "";

  const entender = `<details class="card dv-entender" id="dv-entender" ${ctx.dvEntender ? "open" : ""}>
      <summary class="card-head"><h2>Entender meu plano</h2></summary>
      <p>Todo pagamento cobre primeiro o essencial e os mínimos de todos os cartões. O que sobra vai inteiro para um cartão de cada vez; quando ele zera, o mínimo dele passa a reforçar o próximo.</p>
      ${ord.abertos.length > 1 ? `<p><b>Ordem do plano:</b> ${ord.abertos.map((c, i) => `${i + 1}. ${esc(c.nome)}${n(c.apr) ? ` (${pct(c.apr)})` : ""}`).join(" · ")}.</p>
        ${ord.igual ? `<p>Está pelos juros mais altos primeiro, que é o caminho que costuma custar menos.</p>`
          : `<p>Essa ordem foi escolhida antes e não segue só os juros. Pelos juros mais altos seria: ${ord.porJuros.map((c, i) => `${i + 1}. ${esc(c.nome)}`).join(" · ")}.</p>
             ${comparar(ctx, ord)}`}` : ""}
      <p class="hint">As datas são previsões: dependem do que entra, do que é pago e das taxas informadas. Não são garantia.</p>
    </details>`;

  return `${passo}${prio}${prog}${entender}
    <div class="atalhos-rapidos solto">
      ${seed.cartoes.length ? `<button type="button" class="atalho-r" data-cadastro="pagarCartao">${ICO.pagar}<span>Pagar cartão</span></button>` : ""}
      <a class="atalho-r" href="/evoluir">${ICO.objetivo}<span>Minha jornada</span></a>
    </div>`;
}

// Compara as duas ordens antes de qualquer troca (a pessoa decide)
function comparar(ctx, ord) {
  if (ord.semJuros.length) return `<p class="hint"><span class="pend">falta dado</span> Sem os juros de todos os cartões não dá para comparar as ordens.</p>`;
  const { seed, state } = ctx;
  const serie = serieAtaque(seed, state, nextPayday());
  const atual = simularCartoes(seed, serie);
  const alt = simularCartoes({ ...seed, alvos: [...ord.porJuros.map((c) => c.id), ...seed.alvos.filter((id) => !ord.porJuros.some((c) => c.id === id))] }, serie);
  const dif = atual.juros - alt.juros;
  return `<div class="dv-comp">
      <p><b>Comparação (estimativa):</b> na ordem atual, ≈ ${money(atual.juros, true)} de juros${atual.fim ? `, quitação ≈ ${monthYear(atual.fim)}` : ""}. Pelos juros mais altos, ≈ ${money(alt.juros, true)}${alt.fim ? `, quitação ≈ ${monthYear(alt.fim)}` : ""}.</p>
      ${Math.abs(dif) > 0.5 ? `<p>${dif > 0 ? `Trocar economizaria ≈ ${money(dif, true)}.` : `A ordem atual sai ≈ ${money(-dif, true)} mais barata.`}</p>` : `<p>A diferença é pequena.</p>`}
      ${dif > 0.5 ? `<button type="button" class="btn" id="dv-usar-juros">Usar juros mais altos primeiro</button>` : ""}
    </div>`;
}

// ---------- Cartões ----------
function abaCartoes(ctx, sim) {
  const { seed } = ctx;
  return `<section class="card bk-lista-card" aria-label="Meus cartões">${listaCartoesHtml(ctx, sim)}</section>
    <div class="atalhos-rapidos solto">
      ${seed.cartoes.some((c) => c.saldo > 0) ? `<button type="button" class="atalho-r" data-cadastro="pagarCartao">${ICO.pagar}<span>Pagar cartão</span></button>` : ""}
      <button type="button" class="atalho-r" data-cadastro="cartao">${ICO.mais}<span>Adicionar cartão</span></button>
    </div>`;
}

// ---------- Outras dívidas ----------
function abaOutras(ctx) {
  const { seed } = ctx;
  if (!seed.outras.length) return `<section class="card vazio"><p>Nenhuma outra dívida cadastrada.</p></section>
    <a class="btn block" href="/ajustes/dividas">${ICO.mais} Adicionar em Ajustes</a>`;
  const linha = (o) => `<li><button type="button" class="fin-linha gs-linha" data-outra-menu="${esc(o.id)}" aria-haspopup="dialog">
      <span class="fin-ico" aria-hidden="true">${ICO.alerta}</span>
      <span class="fin-txt"><b>${esc(o.nome)}</b><small class="fin-sub">${[o.parcela ? `${money(o.parcela, true)}/mês` : "", o.saldo <= 0.005 ? "quitada ✓" : o.pago ? `${money(o.pago, true)} já pago` : ""].filter(Boolean).join(" · ") || "&nbsp;"}</small></span>
      <span class="fin-val num">${money(o.saldo, true)}</span></button></li>`;
  return `<section class="card gs-lista-card" aria-label="Outras dívidas"><ul class="fin-lista">${seed.outras.map(linha).join("")}</ul></section>
    <a class="btn block" href="/ajustes/dividas">${ICO.mais} Adicionar ou editar em Ajustes</a>
    ${folhaOutra(ctx)}`;
}

function folhaOutra(ctx) {
  const o = ctx.outraMenu && ctx.seed.outras.find((x) => x.id === ctx.outraMenu);
  if (!o) return "";
  const linha = (rot, v) => `<div><dt>${rot}</dt><dd>${v}</dd></div>`;
  return `<div class="sheet-backdrop"><div class="sheet" id="ou-sheet" role="dialog" aria-modal="true" aria-labelledby="ou-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="bk-sheet-topo"><span class="fin-ico" aria-hidden="true">${ICO.alerta}</span><div><h2 id="ou-tit">${esc(o.nome)}</h2>${o.nota ? `<small>${esc(o.nota)}</small>` : ""}</div>
      <button type="button" class="btn icon" data-ou-fechar aria-label="Fechar">✕</button></div>
    <p class="bk-sheet-saldo"><span>Falta</span><b class="num">${money(o.saldo, true)}</b></p>
    <dl class="calc ct-det">
      ${linha("Saldo informado", money(o.saldoInformado, true))}
      ${o.pago ? linha("Pago pelas contas ligadas", `− ${money(o.pago, true)}`) : ""}
      ${linha("Parcela", o.parcela ? `${money(o.parcela, true)}/mês` : "—")}
      ${o.ate ? linha("Previsão de quitar", `<span class="previsto">${esc(o.ate)}</span>`) : ""}
    </dl>
    <p class="hint">Pagamentos de contas ligadas a esta dívida já descontam daqui (não contam duas vezes).</p>
    <div class="folha-acoes"><button class="btn" type="button" data-ou-fechar>Fechar</button><a class="btn primary" href="/ajustes/dividas">Editar</a></div>
  </div></div>`;
}

function bindDividas(root, ctx) {
  const { state, persist, seed } = ctx;
  root.querySelectorAll("[data-dv-entender]").forEach((a) => (a.onclick = (e) => {
    e.preventDefault(); ctx.dvEntender = true; ctx.rerender(); document.querySelector("#dv-entender summary")?.focus();
    document.querySelector("#dv-entender")?.scrollIntoView({ block: "start" });
  }));
  const det = root.querySelector("#dv-entender");
  if (det) det.addEventListener("toggle", () => { ctx.dvEntender = det.open; });
  const usar = root.querySelector("#dv-usar-juros");
  if (usar) usar.onclick = () => {
    if (!usar.dataset.confirma) { usar.dataset.confirma = "1"; usar.textContent = "Confirmar: mudar a ordem do plano"; return; }
    const ord = analisarOrdem(seed);
    salvarParte(state, "alvos", [...ord.porJuros.map((c) => c.id), ...seed.alvos.filter((id) => !ord.porJuros.some((c) => c.id === id))]);
    persist(); ctx.rerender(); toast("Ordem do plano: juros mais altos primeiro");
  };
  root.querySelectorAll("[data-outra-menu]").forEach((b) => (b.onclick = () => { ctx.outraMenu = b.dataset.outraMenu; ctx.rerender(); document.querySelector("#ou-sheet [data-ou-fechar]")?.focus(); }));
  const sh = root.querySelector("#ou-sheet");
  if (sh) {
    const id = ctx.outraMenu;
    const fechar = () => { ctx.outraMenu = null; ctx.rerender(); document.querySelector(`[data-outra-menu="${CSS.escape(id)}"]`)?.focus(); };
    sh.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
    sh.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    sh.querySelectorAll("[data-ou-fechar]").forEach((b) => (b.onclick = fechar));
    sh.querySelector("a[href='#ajustes/dividas']")?.addEventListener("click", () => { ctx.outraMenu = null; });
  }
}
