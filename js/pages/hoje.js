import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA HOJE — quarta: digita quanto vai entrar.
// Sexta: a carteira diz o que pagar/guardar, em ordem,
// e o que fica para a próxima semana.
// =========================================================
import { buildWeek, allocate, rendaDa, rendaEfetiva, lyftDa, restante, pagamento } from "../core/plan.js";
import { ajudaDa } from "../core/juntas.js";
import { carteiraVazia } from "./home.js";
import { poupanca, vaiParaPoupanca } from "../core/destino.js";
import { contaDestino } from "../core/objetivo.js";
const contaDoGuardar = (state, i) => (state.bancos || []).find((b) => b.id === i.conta) || contaDestino(state);
import { recebidoDa } from "../core/receber.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, addDays, semanaAberta, getCiclo, pagamentoSeguinte, DIAS_SEMANA } from "../core/calendar.js";
import { contasAtrasadas } from "../core/atrasos.js";
import { money, shortDate, simbolo } from "../core/format.js";
import { card, field, select, planoRow, stats, segmented, esc, toast } from "../components/ui.js";
import { caixaDaSemana, contasCorrentes, contaPrincipal, bancoDoItem } from "../core/caixa.js";
import { temEntradas, usaEntradas, entradasDaSemana, totalEntradas, totalAvulsas } from "../core/entradas.js";
const entradasTotal = (ctx, iso) => totalEntradas(entradasDaSemana(ctx.seed, ctx.state, iso));
import { entradasLinhas, bindEntradasHoje, avulsasHtml, entradasSheet, linhaExtra } from "./entradasHoje.js";
import { ICONE } from "../components/icones.js";
import { ativo } from "../core/modulos.js";
import { emOutraMoeda, aprender, fmtMoeda } from "../core/cambio.js";
import { weekNav, bindWeekNav } from "../components/weekNav.js";


export function renderHoje(root, ctx) {
  const { seed, state, persist } = ctx;
  if (carteiraVazia(seed)) {
    root.innerHTML = `<header class="page-head"><p class="eyebrow">Pagamentos</p><h1>Falta pouco</h1></header>
      ${card({ title: "Agora, minhas contas", body: `<p class="hint">Cadastro o que pago (aluguel, celular, cartões) e a lista de cada pagamento aparece aqui.</p><button class="btn primary" type="button" data-cadastro="pagar">Adicionar conta a pagar</button>` })}`;
    root.querySelectorAll("[data-abrir-sec]").forEach((a) => (a.onclick = () => { ctx.openSec = a.dataset.abrirSec; }));
    return;
  }
  // Abre no pagamento em aberto (o mesmo recorte da Home)
  if (!ctx.payday) ctx.payday = semanaAberta(state);
  const payday = ctx.payday;
  const week = buildWeek(seed, state, payday);
  const iso = week.iso;
  const r = state.renda[iso] || {};
  const renda = rendaDa(state, iso);
  const lyft = lyftDa(state, iso);
  const ajuda = ajudaDa(state, iso);
  const receb = recebidoDa(seed, state, iso);
  const pagos = state.pagos[iso] || {};
  const efetiva = rendaEfetiva(seed, state, iso);
  const { cover } = allocate(week, efetiva.valor);
  const ent = usaEntradas(state, iso) ? entradasLinhas(ctx, iso) : { html: "", pendentes: [] };
  const lyftSolto = usaEntradas(state, iso) ? renda - entradasTotal(ctx, iso) - totalAvulsas(state, iso) - (Number(r.extras) || 0) - ajuda - receb.valor : 0;
  const extraFeito = (state.movs || []).filter((m) => m.semana === iso && m.extra).reduce((a, m) => a + Number(m.valor), 0);

  // Fonte única dos atrasos (a Home conta igual, no mesmo período)
  const atrasados = contasAtrasadas(seed, state, payday).itens;
  const fazer = week.ordem.filter((i) => (cover[i.id] || 0) > 0.005 || pagos[i.id]);
  const falta = (i) => restante(state, iso, i, cover[i.id]);
  const fica = week.ordem.filter((i) => ["contas", "minimos", "pedidos"].includes(i.grupo) && falta(i) > 0.005);
  const totalFica = fica.reduce((a, i) => a + falta(i), 0);

  // Confirmação de pagamento
  const itemPagar = ctx.pagarItem && week.items.find((i) => i.id === ctx.pagarItem);
  const sugerido = itemPagar ? Math.round(((cover[itemPagar.id] || 0) > 0 ? cover[itemPagar.id] : itemPagar.valor) * 100) / 100 : 0;
  const moedaItem = itemPagar && emOutraMoeda(state, itemPagar) ? itemPagar.moeda : null;
  const contasPg = contasCorrentes(state).map((b) => ({ id: b.id, label: b.banco }));
  const sheetHtml = itemPagar ? `<div class="sheet-backdrop">
      <form class="sheet" id="pay-sheet" role="dialog" aria-modal="true" aria-labelledby="pg-title" novalidate>
        <div class="sheet-grip"></div>
        <h2 id="pg-title">Confirmar pagamento</h2>
        <p class="hint">${esc(itemPagar.nome)} · previsto ${money(itemPagar.valor, true)}${moedaItem ? ` (${fmtMoeda(Math.round(itemPagar.valorMoeda), moedaItem)})` : ""}</p>
        <div class="fields">
          ${moedaItem ? field({ id: "pg-orig", label: `Paguei em ${moedaItem}`, value: Math.round(itemPagar.valorMoeda) }) : ""}
          ${field({ id: "pg-valor", label: moedaItem ? "Saiu da conta" : "Valor pago", value: sugerido, prefix: simbolo() })}
          ${field({ id: "pg-juros", label: "Juros / multa", value: "", prefix: simbolo(), placeholder: "0,00" })}
          ${field({ id: "pg-data", label: "Data do pagamento", type: "date", value: toISO(new Date()) })}
          ${contasPg.length > 1 ? select({ id: "pg-banco", label: "Saiu de", options: contasPg, value: bancoDoItem(state, itemPagar.id) }) : ""}
        </div>
        ${itemPagar.semParcial ? `<p class="hint">Essa conta só aceita o valor inteiro.</p>` : segmented({ name: "pg-tipo", label: "Essa conta", options: [{ id: "tudo", label: "Paguei tudo" }, { id: "parte", label: "Paguei uma parte" }], value: "tudo" })}
        <div class="sheet-total"><span>Total que saiu</span><b id="pg-total">${money(sugerido, true)}</b></div>
        
        <div class="folha-acoes"><button class="btn" type="button" id="pg-cancel">Cancelar</button><button class="btn primary" type="submit">Confirmar pagamento</button></div>
      </form>
    </div>` : "";

  // Reserva de longo prazo vai para a poupança (aparece no item)
  const pp = poupanca(state);
  // Disponível: o que entra menos o que já paguei nesta semana (com juros e extra na dívida)
  // por conta corrente; "Ajustar com o banco" acerta taxas e câmbio
  const cx = caixaDaSemana(state, iso, efetiva.valor, extraFeito);

  // Ajuste com o banco: perdi (taxas) = saída; tinha a mais = entrada. Nunca "saída negativa".
  const entradasTot = cx.total.entra + Math.max(0, -cx.total.ajuste);
  const saidasTot = cx.total.paguei + Math.max(0, cx.total.ajuste);
  const disponivel = entradasTot - saidasTot;
  const resumoSemana = `<section class="card resumo-sem" aria-label="Resumo da semana">
      <div class="rs-disp"><span class="rs-lbl">Disponível</span><b class="num ${disponivel < 0 ? "terra" : "verde"}">${money(disponivel, true)}</b></div>
      <div class="rs-mini"><span class="rs-lbl">Entradas</span><b class="num verde">${money(entradasTot, true)}</b></div>
      <div class="rs-mini"><span class="rs-lbl">Saídas</span><b class="num terra">${saidasTot ? "−" : ""}${money(saidasTot, true)}</b></div>
    </section>`;

  // Período fechado: só o resumo do que paguei; o que faltou já está no próximo
  const PER = { semanal: "semana", quinzenal: "quinzena", mensal: "mês" }[getCiclo().tipo] || "período";
  if ((state.fechadas || {})[iso]) {
    const ficaIds = new Set(fica.map((i) => i.id));
    const linhaResumo = (nome, valor, tag = "") => `<li><div class="rs-nome"><span>${esc(nome)}</span>${tag}</div><b>${money(valor, true)}</b></li>`;
    const pagosLista = week.items.filter((i) => pagos[i.id]).map((i) => {
      const p = pagamento(state, iso, i.id) || {};
      return linhaResumo(i.nome, (Number(p.valor) || 0) + (Number(p.juros) || 0), ficaIds.has(i.id) ? `<span class="chip miss">paguei uma parte</span>` : "");
    }).join("");
    root.innerHTML = `
      ${weekNav(payday, "Pagamentos")}
      ${card({
        title: `${PER[0].toUpperCase() + PER.slice(1)} fechad${PER === "mês" ? "o" : "a"} ✓`,
        body: `${stats([
            { label: "Entrou", valor: money(cx.total.entra, true) },
            { label: "Paguei", valor: money(cx.total.paguei, true) },
            { label: "Sobrou", valor: money(cx.total.disponivel, true) },
          ])}
          ${cx.total.ajuste ? `<p class="hint">taxas e câmbio ${money(cx.total.ajuste, true)}</p>` : ""}
          ${extraFeito ? `<p class="hint">a mais na dívida ${money(extraFeito, true)}</p>` : ""}`,
      })}
      ${card({ title: "O que eu paguei", total: money(cx.total.paguei), body: pagosLista ? `<ul class="resumo-lista">${pagosLista}</ul>` : `<p class="hint">Nada marcado como pago.</p>` })}
      ${fica.length ? card({ title: `Foi para ${PER === "mês" ? "o próximo mês" : `a próxima ${PER}`}`, total: money(totalFica),
          body: `<ul class="resumo-lista">${fica.map((i) => linhaResumo(i.nome, falta(i))).join("")}</ul>` }) : ""}
      <div class="fechada"><button class="btn block" id="reabrir">Reabrir ${PER}</button></div>
      ${syncNote(ctx)}`;
    bindWeekNav(root, ctx);
    root.querySelector("#reabrir").onclick = () => { const f = { ...(state.fechadas || {}) }; delete f[iso]; state.fechadas = f; state.updatedAt = Date.now(); ctx.persist(); ctx.rerender(); };
    return;
  }

  // Seções: Atrasadas · Vencem neste período · Dinheiro que entra
  const masc = PER === "mês" || PER === "período";
  const PER_NESTA = masc ? `neste ${PER}` : `nesta ${PER}`;
  const linhaPlano = (i, k) => {
    const info = pagamento(state, iso, i.id);
    const cabe = (cover[i.id] || 0) > 0.005;
    const item = !info && !cabe ? { ...i, detalhe: [i.detalhe, "não cabe no que entra agora"].filter(Boolean).join(" · ") } : i;
    return planoRow(item, { n: k + 1, valorAgora: info && info.valor != null ? info.valor : cabe ? cover[i.id] : i.valor, pago: !!info, info, destino: i.grupo === "colchao" ? contaDoGuardar(state, i).banco : vaiParaPoupanca(i, payday) ? pp.banco : "" });
  };
  const atrasadosTodos = week.ordem.filter((i) => i.atrasado);
  const semana = fazer.filter((i) => !i.atrasado);
  const nPagosSem = semana.filter((i) => pagos[i.id]).length;
  const secAtrasadas = atrasadosTodos.length ? `<section class="card plano-card sec-atrasadas" id="sec-atrasadas" aria-labelledby="tit-atrasadas">
      <div class="card-head"><h2 id="tit-atrasadas" tabindex="-1"><span class="pend">Atrasadas</span></h2><span class="total">${atrasados.length ? `${atrasados.length} · ${money(atrasados.reduce((a, b) => a + b.valor, 0), true)}` : "em dia ✓"}</span></div>
      <p class="hint">Já venceram e ainda não foram pagas (até ${shortDate(payday)}). Pagar primeiro evita juros e multa.</p>
      <ul class="pl-lista">${atrasadosTodos.map(linhaPlano).join("")}</ul>
    </section>` : "";
  const listaSexta = `<section class="card plano-card" id="sec-semana" aria-labelledby="tit-semana">
      <div class="card-head"><h2 id="tit-semana" tabindex="-1">Vencem ${PER_NESTA}</h2><span class="total">${nPagosSem}/${semana.length} pagas</span></div>
      ${semana.length ? `<ul class="pl-lista">${semana.map(linhaPlano).join("")}</ul>` : `<p class="hint">Nada para pagar com o que entra agora.</p>`}
    </section>`;
  const proxima = masc ? `o próximo ${PER}` : `a próxima ${PER}`;
  const resumoFica = `<section class="card fica-card" aria-labelledby="tit-fica">
      <div class="card-head"><h2 id="tit-fica">Vai para ${proxima}</h2><span class="total num">${fica.length ? money(totalFica, true) : "nada"}</span></div>
      ${fica.length ? `<ul class="resumo-lista">${fica.map((i) => `<li><div class="rs-nome"><span>${esc(i.nome)}</span>${i.atrasado ? `<span class="pend">atrasada</span>` : ""}</div><b class="num">${money(falta(i), true)}</b></li>`).join("")}</ul>`
        : `<p class="hint">Tudo o que vence ${PER_NESTA} cabe no que entra.</p>`}
    </section>`;

  root.innerHTML = `
    ${weekNav(payday, "Pagamentos")}

    ${secAtrasadas}

    ${listaSexta}

    <h2 class="sec-tit" id="tit-entra">Dinheiro que entra</h2>
    <section class="card rc-card" aria-labelledby="tit-entra">
      <div class="rc-topo">
        <div><span class="rs-lbl">Vai entrar</span><b class="rc-total num">${money(renda, true)}</b></div>
        ${ativo(state, "metas") && week.piso > 0 ? `<span class="piso-pill ${renda >= week.piso ? "ok" : "warn"}">${renda >= week.piso ? "Piso ✓" : `faltam ${money(week.piso - renda)} p/ o piso`}</span>` : ""}
      </div>
      ${ativo(state, "metas") && week.piso > 0 ? `<div class="track thin"><div class="fill" style="width:${Math.min(100, (renda / week.piso) * 100)}%"></div></div>` : ""}
      ${usaEntradas(state, iso) ? `<ul class="rc-lista">
          ${ent.html}
          ${avulsasHtml(ctx, iso)}
          ${lyftSolto > 0.004 ? linhaExtra("extra", "Dinheiro extra", "calculadoras", lyftSolto, ` · <a href="#extra">ver</a>`) : ""}
          ${Number(r.extras) ? linhaExtra("avulsa", "Outras entradas", "lançado antes", Number(r.extras)) : ""}
          ${receb.valor ? linhaExtra("pessoa", `De ${receb.de.join(", ")}`, "A receber", receb.valor) : ""}
          ${ajuda ? linhaExtra("pessoa", "Ajuda", "Dividir", ajuda) : ""}
        </ul>` : `
        ${!temEntradas(state) ? `<p class="hint"><a href="#ajustes" data-abrir-sec="ciclo">Cadastre seu salário</a> e não precisa digitar toda semana.</p>` : ""}
        <div class="fields">
          ${field({ id: "salario", label: "Salário + extras", value: r.salario, prefix: simbolo(), placeholder: "0,00" })}
          ${lyft.turnos
            ? field({ id: "lyft", label: "Dinheiro extra", value: lyft.valor.toFixed(2), readonly: true, prefix: simbolo(), note: `${lyft.turnos} registro(s) · <a href="#extra">ver</a>` })
            : field({ id: "lyft", label: "Dinheiro extra", value: r.lyft, prefix: simbolo(), placeholder: "0,00", note: '<a href="#extra">registrar</a>' })}
          ${Number(r.extras) ? field({ id: "extras", label: "Outras entradas", value: r.extras, prefix: simbolo(), placeholder: "0,00" }) : ""}
        </div>
        ${contasCorrentes(state).length > 1 ? `<div class="fields">
          ${contasCorrentes(state).filter((b) => b.id !== contaPrincipal(state)).map((b) => field({ id: `pb-${b.id}`, label: `Do salário, caiu no ${b.banco}`, value: (r.porBanco || {})[b.id], prefix: simbolo(), placeholder: "0,00", attrs: `data-porbanco="${esc(b.id)}"` })).join("")}
        </div>` : ""}
        <ul class="rc-lista">${avulsasHtml(ctx, iso)}
          ${receb.valor ? linhaExtra("pessoa", `De ${receb.de.join(", ")}`, "A receber", receb.valor) : ""}
          ${ajuda ? linhaExtra("pessoa", "Ajuda", "Dividir", ajuda) : ""}</ul>`}
      <div class="rc-acoes">
        <button class="txt-acao" type="button" id="av-abrir">${ICONE.mais}Outra entrada</button>
        <a class="txt-acao" href="#ajustes" data-abrir-sec="ciclo" aria-label="Configurar meu pagamento">${ICONE.config}Meu pagamento</a>
      </div>
    </section>

    ${resumoSemana}

    ${resumoFica}

    <button class="btn primary block" id="fechar-semana">Fechar ${PER}</button>

    ${syncNote(ctx)}
    ${sheetHtml}
    ${entradasSheet(ctx, iso)}
  `;

  bindWeekNav(root, ctx);
  // Vindo da Home: abre direto na seção pedida
  const alvo = ctx.sub === "atrasadas" ? "tit-atrasadas" : ctx.sub === "semana" ? "tit-semana" : null;
  if (alvo && !ctx.pagarItem && ctx.subFeito !== location.hash) {
    ctx.subFeito = location.hash;
    const h = root.querySelector(`#${alvo}`) || root.querySelector("#tit-semana");
    if (h) requestAnimationFrame(() => { h.scrollIntoView({ block: "start" }); h.focus({ preventScroll: true }); });
  }

  bindEntradasHoje(root, ctx, iso);
  root.querySelectorAll("[data-abrir-sec]").forEach((a) => (a.onclick = () => { ctx.openSec = a.dataset.abrirSec; }));
  ["salario", "lyft", "extras"].forEach((id) => {
    const el = root.querySelector(`#${id}`);
    if (!el || el.readOnly) return;
    el.addEventListener("input", (e) => {
      state.renda[iso] = { ...(state.renda[iso] || {}), [id]: e.target.value };
      persist();
      ctx.rerender({ focus: id });
    });
  });

  root.querySelectorAll("[data-porbanco]").forEach((el) => el.addEventListener("input", (e) => {
    const atual = state.renda[iso] || {};
    state.renda[iso] = { ...atual, porBanco: { ...(atual.porBanco || {}), [el.dataset.porbanco]: e.target.value } };
    persist();
    ctx.rerender({ focus: el.id });
  }));


  // Fechar semana: o que faltou já vai para a próxima; abro a próxima semana
  const fs = root.querySelector("#fechar-semana");
  if (fs) fs.onclick = () => {
    if (!fs.dataset.confirma) { fs.dataset.confirma = "1"; fs.textContent = `Confirmar: fechar ${PER}`; return; }
    state.fechadas = { ...(state.fechadas || {}), [iso]: Date.now() };
    persist();
    ctx.payday = pagamentoSeguinte(payday);
    toast("Fechado ✓");
    ctx.rerender();
    window.scrollTo(0, 0);
  };

  // Marcar: abre a confirmação (valor + juros). Desmarcar: desfaz na hora.
  root.querySelectorAll("[data-pago]:not([disabled])").forEach((el) => {
    el.addEventListener("change", () => {
      const id = el.dataset.pago;
      if (el.checked) {
        el.checked = false;
        ctx.pagarItem = id;
        ctx.rerender();
        return;
      }
      const resto = { ...(state.pagos[iso] || {}) };
      delete resto[id];
      state.pagos[iso] = resto;
      removeMov(state, `pg:${iso}:${id}`);
      persist();
      ctx.rerender();
    });
  });

  const sheet = root.querySelector("#pay-sheet");
  if (sheet) {
    const item = week.items.find((i) => i.id === ctx.pagarItem);
    const fechar = () => { ctx.pagarItem = null; ctx.rerender(); };
    const total = () => {
      const v = Number(sheet.querySelector("#pg-valor").value) || 0;
      const j = Number(sheet.querySelector("#pg-juros").value) || 0;
      sheet.querySelector("#pg-total").textContent = money(v + j, true);
    };
    sheet.addEventListener("input", total);
    sheet.querySelector("#pg-cancel").onclick = fechar;
    root.querySelector(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
    sheet.addEventListener("submit", (e) => {
      e.preventDefault();
      const valor = Number(sheet.querySelector("#pg-valor").value);
      const juros = Number(sheet.querySelector("#pg-juros").value) || 0;
      const data = sheet.querySelector("#pg-data").value || toISO(new Date());
      if (!(valor >= 0)) return;
      const tipoEl = sheet.querySelector('input[name="pg-tipo"]:checked');
      const quitado = !tipoEl || tipoEl.value === "tudo";
      const bancoEl = sheet.querySelector("#pg-banco");
      const banco = bancoEl ? bancoEl.value : contaPrincipal(state);
      const reg = { valor, juros, data, quitado, banco, ts: Date.now(), nome: item.nome };
      // Guardar: o dinheiro sai da conta e entra na conta do objetivo
      if (item.grupo === "colchao") reg.para = contaDoGuardar(state, item).id;
      const origEl = sheet.querySelector("#pg-orig");
      if (origEl && Number(origEl.value) > 0) {
        // Cotação real deste pagamento (com taxas) vira a cotação das próximas contas
        reg.moeda = item.moeda; reg.valorMoeda = Number(origEl.value);
        aprender(state, item.moeda, reg.valorMoeda, valor);
      }
      state.pagos[iso] = { ...(state.pagos[iso] || {}), [item.id]: reg };
      // Cartão: o valor pago (sem os juros) baixa o saldo
      if (item.cartao) addMov(state, { id: `pg:${iso}:${item.id}`, cartao: item.cartao, tipo: "pagamento", valor, semana: iso, desc: item.nome, data });
      ctx.pagarItem = null;
      persist();
      ctx.rerender();
    });
    sheet.querySelector("#pg-valor").focus();
  }

}
