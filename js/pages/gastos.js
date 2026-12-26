// =========================================================
// GASTOS — seção da página Minhas contas.
// Registrar o que saiu (de um banco ou cartão) e ver os gastos do período.
// No cartão, o gasto vira compra e aumenta o saldo usado.
// No banco, o saldo da conta desconta o gasto.
// =========================================================
import { orcamentoDoCiclo } from "../financeiro/orcamento.js";
import { CATEGORIAS, nomeCat, somaGastos, gastosDaSemana, gastosDoMes, porCategoria, CONTA, meiosDePagamento, ehCartao, disponivel } from "../core/gastos.js";
import { saldoBanco } from "../core/bancos.js";
import { bancosDe } from "../core/gastos.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, fromISO, addDays, nextPayday, pagamentoAnterior, periodo, getCiclo } from "../core/calendar.js";
import { money, shortDate } from "../core/format.js";
import { esc, toast } from "../components/ui.js";
import { ICO, icoCat } from "../components/icones.js";
const ICO_MAIS = ICO.mais;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaCurto = (iso) => { const d = fromISO(iso); return `${DIAS[d.getDay()]} ${shortDate(d)}`; };
const PREV = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 5l-7 7 7 7"/></svg>`;
const NEXT = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 5l7 7-7 7"/></svg>`;

// Nome do banco/cartão de um gasto
function nomeMeio(seed, state, id) {
  id = id || CONTA;
  const c = seed.cartoes.find((x) => x.id === id);
  if (c) return c.nome;
  return bancosDe(state).find((b) => b.id === id)?.banco || id;
}
function notaMeio(seed, state, id) {
  const c = seed.cartoes.find((x) => x.id === id);
  if (c) return `Usado ${money(c.saldo, true)} de ${money(c.limite, true)} · disponível ${money(disponivel(c), true)}`;
  const b = bancosDe(state).find((x) => x.id === id);
  const s = b && saldoBanco(state, b);
  return s != null ? `Saldo na conta: ${money(s, true)}` : "";
}

// O formulário de gasto agora é a folha "Registrar gasto" (pages/cadastros.js).

// Resumo do período, categorias (que também filtram), busca e lista por dia.
// Tocar num gasto abre a folha com os detalhes e "Apagar" (com confirmação).
export function gastosListaHtml(ctx) {
  const { seed, state } = ctx;
  if (!ctx.payday) ctx.payday = nextPayday();
  const iso = toISO(ctx.payday);
  const hoje = new Date();
  const sem = gastosDaSemana(state, iso);
  const mes = gastosDoMes(state, hoje.getFullYear(), hoje.getMonth());
  const alim = (seed.semanais || []).find((s) => s.id === "vida");
  const alimPlano = alim ? alim.valor * (periodo(ctx.payday).dias / 7) : 0;
  const alimGasto = somaGastos(sem.filter((g) => g.cat === "alimentacao"));
  // FC-001 (F5): orçamentos ligados a categorias (Ajustes › custo da semana › "Gastos que usam este orçamento")
  // o período desta tela (ini … véspera do pagamento) é o ciclo que começou em ini
  const orc = orcamentoDoCiclo(seed, state, toISO(pagamentoAnterior(ctx.payday)));
  const ini = pagamentoAnterior(ctx.payday), fim = addDays(ctx.payday, -1);
  const cats = porCategoria(sem);
  const filtro = cats.some((c) => c.id === ctx.gsCat) ? ctx.gsCat : "";
  const busca = String(ctx.gsBusca || "").trim().toLowerCase();
  const visiveis = sem.filter((g) => (!filtro || g.cat === filtro) && (!busca || `${g.desc || ""} ${nomeCat(g.cat)} ${nomeMeio(seed, state, g.conta)}`.toLowerCase().includes(busca)));
  const porDia = {};
  visiveis.forEach((g) => (porDia[g.data] = porDia[g.data] || []).push(g));

  const linha = (g) => `<li><button type="button" class="fin-linha gs-linha" data-gs-menu="${esc(g.id)}" aria-haspopup="dialog">
      <span class="fin-ico" aria-hidden="true">${icoCat(g.cat)}</span>
      <span class="fin-txt"><b>${esc(g.desc || nomeCat(g.cat))}</b><small class="fin-sub">${g.desc ? `${esc(nomeCat(g.cat))} · ` : ""}${esc(nomeMeio(seed, state, g.conta))}</small></span>
      <span class="fin-val num">−${money(Number(g.valor), true)}</span></button></li>`;
  const dias = Object.keys(porDia).sort((a, b) => b.localeCompare(a));

  return `
    <section class="card gs-resumo" aria-labelledby="gs-tit">
      <div class="mini-nav">
        <button class="btn icon" data-week="-1" aria-label="Período anterior">${PREV}</button>
        <span>${shortDate(ini)} – ${shortDate(fim)}</span>
        <button class="btn icon" data-week="1" aria-label="Próximo período">${NEXT}</button>
      </div>
      <p class="bk-tot-lbl" id="gs-tit">Meus gastos no período</p>
      <b class="bk-tot num">${money(somaGastos(sem), true)}</b>
      <p class="bk-sub">${sem.length} ${sem.length === 1 ? "gasto" : "gastos"} · ${MESES[hoje.getMonth()]}: ${money(somaGastos(mes), true)}</p>
      ${orc.categorias.length ? orc.categorias.map((c) => `<p class="bk-nota orc-linha">${esc(c.nome)}: <span class="num">${money(c.consumido, true)}</span> de <span class="num">${money(c.planejado, true)}</span>${c.excedente > 0.005 ? ` · passei <span class="num">${money(c.excedente, true)}</span> do orçamento` : ` · restam <span class="num">${money(c.restante, true)}</span>`}</p>`).join("")
        : alimPlano ? `<p class="bk-nota">Alimentação: ${money(alimGasto, true)} de ${money(alimPlano, true)} planejados${alimGasto > alimPlano ? " · passei do plano" : ""}</p>` : ""}
      ${orc.foraDoPlano.caixa > 0.005 ? `<p class="bk-nota">Fora do plano (débito): <span class="num">${money(orc.foraDoPlano.caixa, true)}</span> · reduz o livre</p>` : ""}
    </section>
    <button class="btn primary block" type="button" data-cadastro="gasto" id="add-gasto">${ICO_MAIS} Registrar gasto</button>
    ${sem.length ? `
    <div class="gs-ferr">
      <label class="busca">${ICO.lupa}<span class="sr-only">Buscar gasto</span><input type="search" id="gs-busca" placeholder="Buscar gasto" value="${esc(ctx.gsBusca || "")}" autocomplete="off"></label>
      ${cats.length > 1 ? `<div class="gs-cats" role="group" aria-label="Filtrar por categoria">
        <button type="button" class="gs-cat ${filtro ? "" : "on"}" data-gs-cat="" aria-pressed="${!filtro}"><span>Todas</span><b class="num">${money(somaGastos(sem), true)}</b></button>
        ${cats.map((c) => `<button type="button" class="gs-cat ${filtro === c.id ? "on" : ""}" data-gs-cat="${c.id}" aria-pressed="${filtro === c.id}"><i aria-hidden="true">${icoCat(c.id)}</i><span>${esc(c.label)}</span><b class="num">${money(c.valor, true)}</b></button>`).join("")}
      </div>` : ""}
    </div>
    <section class="card gs-lista-card" aria-label="Movimentações">
      ${dias.length ? dias.map((d) => `<h3 class="gs-dia">${diaCurto(d)}</h3><ul class="fin-lista">${porDia[d].map(linha).join("")}</ul>`).join("") : `<p class="hint">Nenhum gasto com esse filtro.</p>`}
    </section>` : `<section class="card vazio"><p>Nenhum gasto neste período.</p></section>`}
    ${folhaGasto(ctx)}`;
}

function folhaGasto(ctx) {
  const { seed, state } = ctx;
  const g = ctx.gastoMenu && (state.gastos || []).find((x) => x.id === ctx.gastoMenu);
  if (!g) return "";
  const linha = (rot, v) => `<div><dt>${rot}</dt><dd>${v}</dd></div>`;
  return `<div class="sheet-backdrop"><div class="sheet" id="gs-sheet" role="dialog" aria-modal="true" aria-labelledby="gs-sheet-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="bk-sheet-topo"><span class="fin-ico" aria-hidden="true">${icoCat(g.cat)}</span>
      <div><h2 id="gs-sheet-tit">${esc(g.desc || nomeCat(g.cat))}</h2><small>${diaCurto(g.data)}</small></div>
      <button type="button" class="btn icon" data-gs-fechar aria-label="Fechar">✕</button></div>
    <p class="bk-sheet-saldo"><span>Valor</span><b class="num">−${money(Number(g.valor), true)}</b></p>
    <dl class="calc gs-det">
      ${linha("Categoria", esc(nomeCat(g.cat)))}
      ${linha(ehCartao(seed, g.conta) ? "Cartão" : "Saiu de", esc(nomeMeio(seed, state, g.conta)))}
      ${notaMeio(seed, state, g.conta) ? linha("Agora", esc(notaMeio(seed, state, g.conta))) : ""}
    </dl>
    <div class="folha-acoes"><button class="btn" type="button" data-gs-fechar>Fechar</button><button class="btn danger-txt" type="button" data-delg="${esc(g.id)}">Apagar gasto</button></div>
  </div></div>`;
}

export function bindGastos(root, ctx) {
  const { state, persist } = ctx;
  const busca = root.querySelector("#gs-busca");
  if (busca) busca.addEventListener("input", () => {
    ctx.gsBusca = busca.value; const pos = busca.selectionStart;
    ctx.rerender(); const n = document.querySelector("#gs-busca"); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
  });
  root.querySelectorAll("[data-gs-cat]").forEach((b) => (b.onclick = () => { ctx.gsCat = b.dataset.gsCat; ctx.rerender(); document.querySelector(`[data-gs-cat="${b.dataset.gsCat}"]`)?.focus(); }));
  root.querySelectorAll("[data-gs-menu]").forEach((b) => (b.onclick = () => { ctx.gastoMenu = b.dataset.gsMenu; ctx.rerender(); document.querySelector("#gs-sheet [data-gs-fechar]")?.focus(); }));
  const sh = root.querySelector("#gs-sheet");
  if (sh) {
    const id = ctx.gastoMenu;
    const fechar = () => { ctx.gastoMenu = null; ctx.rerender(); document.querySelector(`[data-gs-menu="${CSS.escape(id)}"]`)?.focus(); };
    sh.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
    sh.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    sh.querySelectorAll("[data-gs-fechar]").forEach((b) => (b.onclick = fechar));
  }
  root.querySelectorAll("[data-delg]").forEach((b) => {
    b.onclick = () => {
      if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "Toque de novo para apagar"; return; }
      state.gastos = state.gastos.filter((g) => g.id !== b.dataset.delg);
      removeMov(state, `gs:${b.dataset.delg}`);
      ctx.gastoMenu = null; persist(); ctx.rerender(); toast("Gasto apagado");
    };
  });
}
