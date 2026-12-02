// =========================================================
// GASTOS — seção da página Minhas contas.
// Registrar o que saiu (de um banco ou cartão) e ver os gastos do período.
// No cartão, o gasto vira compra e aumenta o saldo usado.
// No banco, o saldo da conta desconta o gasto.
// =========================================================
import { CATEGORIAS, nomeCat, somaGastos, gastosDaSemana, gastosDoMes, porCategoria, CONTA, meiosDePagamento, ehCartao, disponivel } from "../core/gastos.js";
import { saldoBanco } from "../core/bancos.js";
import { bancosDe } from "../core/gastos.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, fromISO, addDays, nextPayday, pagamentoAnterior, periodo, getCiclo } from "../core/calendar.js";
import { money, shortDate } from "../core/format.js";
import { card, field, select, esc, toast } from "../components/ui.js";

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

// Lista do período + resumo do mês (fica embaixo das contas)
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
  const ini = pagamentoAnterior(ctx.payday), fim = addDays(ctx.payday, -1);

  const linhas = sem.map((g) => `<li class="reg">
    <span class="reg-dia">${diaCurto(g.data)}</span>
    <span class="reg-info">${g.desc ? `${esc(g.desc)}<small> · ${esc(nomeCat(g.cat))}</small>` : esc(nomeCat(g.cat))}<small> · ${esc(nomeMeio(seed, state, g.conta))}</small></span>
    <span class="reg-val">−${money(Number(g.valor), true)}</span>
    <button class="link" type="button" data-delg="${esc(g.id)}" aria-label="Apagar gasto ${esc(g.desc || nomeCat(g.cat))}">apagar</button></li>`).join("");
  const cats = porCategoria(mes).map((c) => `<li><span>${esc(c.label)}</span><span>${money(c.valor, true)}</span></li>`).join("");

  return `
    <section class="card">
      <div class="card-head"><h2>Meus gastos</h2><span class="total">${money(somaGastos(sem), true)}</span></div>
      <div class="mini-nav">
        <button class="btn icon" data-week="-1" aria-label="Período anterior">${PREV}</button>
        <span>${shortDate(ini)} – ${shortDate(fim)}</span>
        <button class="btn icon" data-week="1" aria-label="Próximo período">${NEXT}</button>
      </div>
      ${alimPlano ? `<p class="hint">Alimentação: ${money(alimGasto, true)} de ${money(alimPlano, true)} planejados${alimGasto > alimPlano ? " · passei do plano" : ""}</p>` : ""}
      ${linhas ? `<ul class="regs">${linhas}</ul>` : `<p class="hint">Nenhum gasto neste período.</p>`}
    </section>
    ${card({ title: `Gastos de ${MESES[hoje.getMonth()]}`, total: money(somaGastos(mes), true), body: cats ? `<ul class="cat-list">${cats}</ul>` : `<p class="hint">Sem gastos no mês.</p>` })}`;
}

export function bindGastos(root, ctx) {
  const { seed, state, persist } = ctx;
  root.querySelectorAll("[data-delg]").forEach((b) => {
    b.onclick = () => {
      if (!b.dataset.confirma) { b.dataset.confirma = "1"; b.textContent = "confirmar"; return; }
      state.gastos = state.gastos.filter((g) => g.id !== b.dataset.delg);
      removeMov(state, `gs:${b.dataset.delg}`);
      persist(); ctx.rerender();
    };
  });
}
