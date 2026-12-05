import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA HOJE — quarta: digita quanto vai entrar.
// Sexta: a carteira diz o que pagar/guardar, em ordem,
// e o que fica para a próxima semana.
// =========================================================
import { buildWeek, allocate, rendaDa, rendaEfetiva, lyftDa, restante, pagamento, ehAgendado } from "../core/plan.js";
import { ajudaDa } from "../core/juntas.js";
import { carteiraVazia } from "./home.js";
import { poupanca, vaiParaPoupanca } from "../core/destino.js";
import { contaDestino } from "../core/objetivo.js";
const contaDoGuardar = (state, i) => (state.bancos || []).find((b) => b.id === i.conta) || contaDestino(state);
import { recebidoDa } from "../core/receber.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, fromISO, addDays, semanaAberta, getCiclo, pagamentoSeguinte, weekDays, DIAS_SEMANA } from "../core/calendar.js";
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
import { ativarArrastar } from "../components/arrastar.js";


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
  // O que fica: contas que faltam e tudo o que eu passei para a próxima (inclusive gastos da semana)
  const fica = week.ordem.filter((i) => (["contas", "minimos", "pedidos"].includes(i.grupo) || i.adiado) && falta(i) > 0.005);
  const totalFica = fica.reduce((a, i) => a + falta(i), 0);

  // Cartão (ou conta que não pode atrasar) sem dinheiro: alerta com quanto falta e um novo plano (a pessoa decide)
  const cartoesSemDinheiro = week.ordem.filter((i) => (i.cartao || i.naoAtrasa) && !pagos[i.id] && !i.adiado && falta(i) > 0.005);
  const nomeCurto = (i) => i.nome.replace(/ — mínimo$/, "");
  const faltaCartao = Math.round(cartoesSemDinheiro.reduce((a, i) => a + falta(i), 0) * 100) / 100;
  const alertaCartao = cartoesSemDinheiro.length ? `<section class="card alerta-cartao" role="alert" aria-labelledby="ac-tit">
      <h2 id="ac-tit"><span aria-hidden="true">⚠</span> Faltam ${money(faltaCartao, true)} para não atrasar ${cartoesSemDinheiro.length === 1 ? esc(nomeCurto(cartoesSemDinheiro[0])) : cartoesSemDinheiro.map((i) => esc(nomeCurto(i))).join(" e ")}</h2>
      <p class="hint">${cartoesSemDinheiro.map((i) => `${esc(i.nome)}: ${money(falta(i), true)}${i.vence ? ` (vence ${shortDate(i.vence)})` : ""}`).join(" · ")}.${cartoesSemDinheiro.some((i) => i.cartao) ? " Atrasar cartão tira crédito e pode bloquear o cartão." : ""}</p>
      <button class="btn primary block" type="button" id="novo-plano-cartao">Montar novo plano</button>
    </section>` : "";
  // Novo plano: escolho o que passa para a próxima para liberar o dinheiro do cartão, ou deixo o cartão atrasar
  const candidatos = week.ordem.filter((i) => !i.travado && !i.cartao && !i.naoAtrasa && !i.adiado && (cover[i.id] || 0) > 0.005 && !pagos[i.id]);
  const planoCartaoHtml = ctx.planoCartao && cartoesSemDinheiro.length ? `<div class="sheet-backdrop">
      <form class="sheet" id="plano-cartao" role="dialog" aria-modal="true" aria-labelledby="pc-title" novalidate>
        <div class="sheet-grip"></div>
        <h2 id="pc-title">Preciso de ${money(faltaCartao, true)} para não atrasar</h2>
        <p class="hint">Marque o que pode passar para a próxima semana. O dinheiro liberado vai para ${cartoesSemDinheiro.map((i) => esc(nomeCurto(i))).join(" e ")}.</p>
        ${candidatos.length ? `<fieldset class="vinculos"><legend class="sr-only">O que passa para a próxima</legend>
          ${candidatos.map((i) => `<label class="check-field"><input class="check" type="checkbox" name="liberar" value="${esc(i.id)}" data-v="${cover[i.id]}"><span><b>${esc(i.nome)}</b> <small>${money(cover[i.id], true)}${i.atrasado ? " · já atrasada" : ""}</small></span></label>`).join("")}
        </fieldset>` : `<p class="hint">Não há outra conta nesta semana para trocar.</p>`}
        <p class="sheet-total"><span>Liberado</span><b id="pc-liberado">${money(0, true)}</b></p>
        <p class="hint" id="pc-msg" aria-live="polite">Ainda faltam ${money(faltaCartao, true)}.</p>
        <div class="folha-acoes"><button class="btn" type="button" id="pc-cancelar">Cancelar</button><button class="btn primary" type="submit">Usar este plano</button></div>
        <button class="link" type="button" id="pc-atrasar">Deixar atrasar nesta semana</button>
      </form>
    </div>` : "";

  // Mudar a ordem de uma conta (⋯)
  const itemMover = ctx.moverItem && week.items.find((i) => i.id === ctx.moverItem);
  // Posições possíveis (as linhas que podem mudar de lugar, na ordem da lista)
  const posicoes = itemMover ? week.ordem.filter((i) => !i.travado && !i.adiado && (i.grupo === "vida" || i.incluido || !!pagos[i.id] || (cover[i.id] || 0) > 0.005)).map((i, k) => ({ id: i.id, nome: i.nome, k, n: week.ordem.indexOf(i) + 1 })) : [];
  const moverHtml = itemMover ? `<div class="sheet-backdrop">
      <div class="sheet" id="mover-sheet" role="dialog" aria-modal="true" aria-labelledby="mv-title">
        <div class="sheet-grip"></div>
        <h2 id="mv-title">${esc(itemMover.nome)}</h2>
        <p class="hint">Hoje na posição ${week.ordem.findIndex((i) => i.id === itemMover.id) + 1}. A ordem vale só para esta semana.</p>
        <div class="sheet-acoes">
          ${ehAgendado(pagamento(state, iso, itemMover.id)) ? `<button class="btn primary block" type="button" data-mv="confirmar">Confirmar que saiu</button>
          <button class="btn block" type="button" data-mv="cancelar-agendamento">Cancelar agendamento</button>` :
          itemMover.incluido ? `<button class="btn block" type="button" data-mv="devolver">Devolver para a próxima semana</button>` :
          itemMover.adiado ? `<button class="btn block" type="button" data-mv="voltar">Trazer de volta para esta semana</button>` : `
          <button class="btn primary block" type="button" data-mv="topo">Pagar primeiro</button>
          <button class="btn block" type="button" data-mv="adiar">Passar para a próxima semana</button>
          ${posicoes.length > 1 ? `<label class="field mv-pos" for="mv-pos"><span class="lbl">Ou levar para a posição</span>
            <span class="mv-pos-linha"><select id="mv-pos">${posicoes.map((p) => `<option value="${p.k}" ${p.id === itemMover.id ? "selected" : ""}>${p.id === itemMover.id ? `Onde está agora (${p.n}º)` : `Antes de ${esc(p.nome)} (${p.n}º)`}</option>`).join("")}<option value="fim">Por último</option></select>
            <button class="btn" type="button" data-mv="posicao">Mover</button></span></label>` : ""}`}
          <button class="btn block" type="button" data-mv="fechar">Cancelar</button>
        </div>
        ${!itemMover.adiado && itemMover.cartao ? `<p class="hint"><span aria-hidden="true">⚠</span> Cartão: atrasar tira crédito e pode bloquear o cartão.</p>` : ""}
      </div>
    </div>` : "";

  // Confirmação de pagamento
  const itemPagar = ctx.pagarItem && week.items.find((i) => i.id === ctx.pagarItem);
  const sugerido = itemPagar ? Math.round(((cover[itemPagar.id] || 0) > 0 && !ctx.pagarFora ? cover[itemPagar.id] : itemPagar.valor) * 100) / 100 : 0;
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
          ${field({ id: "pg-data", label: "Data do pagamento ou do agendamento", type: "date", value: toISO(new Date()), note: '<span id="pg-agendado"></span>' })}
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
  // (Disponível / Já entrou / Já saiu ficam no detalhe das entradas)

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

  // Título: o dinheiro de qual dia paga as contas de quais dias
  const dias = weekDays(payday);
  const rotuloContas = `dinheiro de ${shortDate(payday)} · contas de ${shortDate(dias[0])} a ${shortDate(dias[dias.length - 1])}`;
  const minhaOrdem = !!((state.ordem || {})[iso] || []).length || Object.keys((state.adiados || {})[iso] || {}).length > 0;
  // Risco (só aviso: a minha ordem manda)
  const avisoDe = (i, info, cabe) => {
    if (info || cabe || i.grupo === "vida" || i.acao === "guardar") return "";
    if (i.cartao) return "Cartão: atrasar tira crédito e pode bloquear o cartão.";
    if (i.naoAtrasa) return "Marcada como \"não pode atrasar\".";
    return "";
  };

  // Seções: Atrasadas · Vencem neste período · Dinheiro que entra
  const masc = PER === "mês" || PER === "período";
  const PER_NESTA = masc ? `neste ${PER}` : `nesta ${PER}`;
  // Número = posição na ordem da semana (a sugerida ou a minha)
  const posicao = new Map(week.ordem.map((i, k) => [i.id, k + 1]));
  const nomeBanco = (id) => ((state.bancos || []).find((b) => b.id === id) || {}).banco || "";
  const hojeISO = toISO(new Date());
  const linhaPlano = (i) => {
    const info = pagamento(state, iso, i.id);
    const cabe = (cover[i.id] || 0) > 0.005;
    const item = !info && !cabe && !i.adiado ? { ...i, detalhe: [i.detalhe, "não cabe no que entra agora"].filter(Boolean).join(" · ") } : i;
    const agendada = ehAgendado(info, hojeISO);
    return planoRow(item, {
      n: posicao.get(i.id), valorAgora: info && info.valor != null ? info.valor : cabe ? cover[i.id] : i.valor, pago: !!info && !agendada, info,
      destino: i.grupo === "colchao" ? contaDoGuardar(state, i).banco : vaiParaPoupanca(i, payday) ? pp.banco : "",
      agendado: agendada ? fromISO(info.data) : null,
      debito: i.debito ? nomeBanco(i.debito) || "banco" : "",
      aviso: avisoDe(i, info, cabe),
      noPlano: i.atrasado,
      menu: !i.travado || agendada,
      alca: !i.travado && !i.adiado,
    });
  };
  // Contas desta semana: uma lista só — o que vence no período e está no plano, as atrasadas
  // que o plano cobre ou que eu incluí, o que já está pago/agendado e os gastos da semana
  const naLista = (i) => !i.adiado && (i.grupo === "vida" || i.travado || i.incluido || !!pagos[i.id] || (cover[i.id] || 0) > 0.005);
  const lista = week.ordem.filter(naLista);
  const nPagos = lista.filter((i) => pagos[i.id] && !ehAgendado(pagamento(state, iso, i.id), hojeISO)).length;
  const aberto = ((ctx.hojeAberto || {})[iso]) || {};
  // Despesa única desta semana: a data sugerida fica dentro do período que estou vendo
  const diasISO = weekDays(payday).map(toISO);
  const venceSugerido = toISO(payday) >= hojeISO ? toISO(payday) : diasISO.slice(0, -1).find((d) => d >= hojeISO) || diasISO[diasISO.length - 2];
  const listaSexta = `<section class="card plano-card" id="sec-semana" aria-labelledby="tit-semana">
      <div class="card-head"><h2 id="tit-semana" tabindex="-1">Contas desta semana</h2><span class="total">${nPagos}/${lista.length} pagas</span></div>
      ${lista.length ? `<ul class="pl-lista">${lista.map(linhaPlano).join("")}</ul>` : `<p class="hint">Nada no plano desta semana.</p>`}
      <div class="sem-acoes">
        <button class="txt-acao add-unica" type="button" data-cadastro="pagar" data-vence="${venceSugerido}">${ICONE.mais}Despesa única nesta semana</button>
        <button class="txt-acao add-gasto" type="button" data-cadastro="gasto">${ICONE.mais}Registrar gasto</button>
        ${(ctx.seed.cartoes || []).length ? `<button class="txt-acao add-pgcartao" type="button" data-cadastro="pagarCartao">${ICONE.mais}Pagar cartão</button>` : ""}
      </div>
    </section>`;
  // Atrasadas (recolhida): todas as que venceram e não foram pagas; as que ainda não estão no plano
  // têm "Incluir nesta semana" (incluir é planejamento: só vira pago quando eu marcar)
  const linhaAtrasada = (i) => {
    const no = naLista(i), resto = falta(i);
    const acao = i.incluido ? `<button class="btn mini" type="button" data-tirar="${esc(i.id)}">Tirar do plano</button>`
      : !no ? `<button class="btn mini primary" type="button" data-incluir="${esc(i.id)}">Incluir nesta semana</button>`
      : resto > 0.005 ? `<button class="btn mini" type="button" data-incluir="${esc(i.id)}">Incluir o resto (${money(resto, true)})</button>`
      : `<span class="hint">no plano</span>`;
    const pagar = !no ? `<button class="btn mini" type="button" data-pagar-item="${esc(i.id)}">Registrar pagamento</button>` : "";
    return `<li class="at-linha"><div class="at-txt"><span class="pl-nome">${esc(i.nome)}</span><span class="pl-sub">${i.vence ? `venceu ${shortDate(i.vence)}` : "atrasada"}${i.incluido ? " · incluída no plano" : no ? " · no plano desta semana" : ""}</span></div><b class="num">${money(i.valor, true)}</b><div class="at-acoes">${acao}${pagar}</div></li>`;
  };
  const totalAtr = atrasados.reduce((a, b) => a + b.valor, 0);
  const secAtrasadas = `<details class="card sec-dobra sec-atrasadas" id="sec-atrasadas" data-dobra="atrasadas" ${aberto.atrasadas ? "open" : ""}>
      <summary class="card-head"><h2 id="tit-atrasadas" tabindex="-1"><span class="pend">Atrasadas</span></h2><span class="total">${atrasados.length ? `${atrasados.length} · ${money(totalAtr, true)}` : "em dia ✓"}</span></summary>
      ${atrasados.length ? `<ul class="at-lista">${atrasados.map(linhaAtrasada).join("")}</ul>` : `<p class="hint">Nenhuma conta atrasada.</p>`}
    </details>`;
  const proxima = masc ? `o próximo ${PER}` : `a próxima ${PER}`;
  const resumoFica = `<details class="card sec-dobra fica-card" data-dobra="proxima" ${aberto.proxima ? "open" : ""}>
      <summary class="card-head"><h2 id="tit-fica">Vai para ${proxima}</h2><span class="total num">${fica.length ? money(totalFica, true) : "nada"}</span></summary>
      ${fica.length ? `<ul class="resumo-lista">${fica.map((i) => { const av = avisoDe(i, null, false); const parte = (cover[i.id] || 0) > 0.005; return `<li class="${av ? "com-aviso" : ""}"><div class="rs-nome"><span>${esc(i.nome)}</span>${i.atrasado ? `<span class="pend">atrasada</span>` : ""}${parte ? `<span class="hint">resto (${money(cover[i.id], true)} no plano)</span>` : ""}${i.adiado ? `<span class="hint">passei para a próxima</span>` : ""}${av ? `<span class="pl-aviso" role="note"><span aria-hidden="true">⚠</span> ${esc(av)}</span>` : ""}</div><b class="num">${money(falta(i), true)}</b><div class="at-acoes">${i.adiado ? `<button class="btn mini" type="button" data-voltar="${esc(i.id)}">Trazer de volta</button>` : ""}${i.acao === "pagar" || i.grupo === "contas" || i.grupo === "minimos" ? `<button class="btn mini" type="button" data-pagar-item="${esc(i.id)}">Registrar pagamento</button>` : ""}</div></li>`; }).join("")}</ul>`
        : `<p class="hint">Tudo o que está no plano cabe no que entra.</p>`}
    </details>`;
  // Falta para cobrir o que está selecionado (plano inteiro: comprometido + incluídas; conta uma vez só)
  const faltaPlano = allocate(week, efetiva.valor).falta;
  // Dinheiro que entra (topo): total, quando e o detalhe das entradas
  // Antes da data é sempre previsto; depois, recebido só se o valor foi confirmado
  const quando = toISO(payday) > hojeISO ? `Previsto para ${shortDate(payday)}` : efetiva.previsao ? `Previsto · ${shortDate(payday)} (confirme quando cair)` : `Recebido · ${shortDate(payday)}`;
  root.innerHTML = `
    ${weekNav(payday, "Pagamentos", rotuloContas)}

    <section class="card entra-card" aria-labelledby="tit-entra">
      <p class="eyebrow" id="tit-entra">Dinheiro que entra na semana</p>
      <b class="entra-total num">${money(efetiva.valor, true)}</b>
      <p class="entra-quando">${quando}</p>
      <p class="entra-disp" id="disp-agora"><span>Disponível agora</span><b class="num ${disponivel < 0 ? "terra" : ""}" title="já entrou − já saiu">${money(disponivel, true)}</b></p>
      <details class="entra-det" data-dobra="entradas" ${aberto.entradas ? "open" : ""}>
        <summary>Ver entradas <span aria-hidden="true">›</span></summary>
        <div class="entra-corpo">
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
          <dl class="orc">
            <div><dt>Para o plano</dt><dd class="num">${money(efetiva.valor, true)}</dd><dd class="orc-exp">o que o plano usa para as contas${efetiva.previsao ? " (previsto)" : ""}</dd></div>
            <div><dt>Já entrou</dt><dd class="num">${money(entradasTot, true)}</dd><dd class="orc-exp">entradas registradas desta semana</dd></div>
            <div><dt>Já saiu</dt><dd class="num">${money(saidasTot, true)}</dd><dd class="orc-exp">pagamentos marcados (com juros e taxas)</dd></div>
          </dl>
        </div>
      </details>
    </section>

    ${faltaPlano ? `<p class="aviso-falta" role="alert">Faltam ${money(faltaPlano, true)} para cobrir as contas selecionadas ${PER_NESTA}.</p>` : ""}
    ${alertaCartao}
    ${minhaOrdem ? `<p class="minha-ordem" role="status">Você mudou a ordem desta ${PER}. <button class="link" type="button" id="ordem-sugerida">Voltar à ordem sugerida</button></p>` : ""}

    ${listaSexta}

    ${secAtrasadas}

    ${resumoFica}

    <p class="hint" id="fechar-aviso" role="status"></p>
    <button class="btn primary block" id="fechar-semana">Fechar ${PER}</button>

    ${syncNote(ctx)}
    ${sheetHtml}
    ${moverHtml}
    ${planoCartaoHtml}
    ${entradasSheet(ctx, iso)}
  `;

  bindWeekNav(root, ctx);
  // Vindo da Home: abre direto na seção pedida
  const alvo = ctx.sub === "atrasadas" ? "tit-atrasadas" : ctx.sub === "semana" ? "tit-semana" : null;
  if (alvo && !ctx.pagarItem && ctx.subFeito !== location.hash) {
    ctx.subFeito = location.hash;
    if (ctx.sub === "atrasadas") { const d = root.querySelector("#sec-atrasadas"); if (d) d.open = true; }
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
    if (!fs.dataset.confirma) {
      fs.dataset.confirma = "1";
      // Contas que o dinheiro cobria mas não foram marcadas como pagas
      const semMarcar = week.ordem.filter((i) => i.acao === "pagar" && (cover[i.id] || 0) > 0.005 && !pagos[i.id] && !i.travado);
      const av = root.querySelector("#fechar-aviso");
      if (semMarcar.length && av) av.innerHTML = `Sem marcar como pago: ${semMarcar.map((i) => esc(i.nome)).join(", ")}. Cartões continuam na lista até eu marcar; o resto conta como pago.`;
      fs.textContent = semMarcar.length ? `Fechar ${PER} mesmo assim` : `Confirmar: fechar ${PER}`;
      return;
    }
    state.fechadas = { ...(state.fechadas || {}), [iso]: Date.now() };
    persist();
    ctx.payday = pagamentoSeguinte(payday);
    toast("Fechado ✓");
    ctx.rerender();
    window.scrollTo(0, 0);
  };

  // Dobras (entradas, atrasadas, próxima): fechadas por padrão; lembram se abri nesta semana
  root.querySelectorAll("details[data-dobra]").forEach((d) => d.addEventListener("toggle", () => {
    if (!d.isConnected) return;
    ctx.hojeAberto = { ...(ctx.hojeAberto || {}), [iso]: { ...(((ctx.hojeAberto || {})[iso]) || {}), [d.dataset.dobra]: d.open } };
  }));
  // Incluir nesta semana / tirar do plano / trazer de volta (decisões de planejamento, por semana)
  const marcar = (chave, id, on) => {
    const m = { ...((state[chave] || {})[iso] || {}) };
    if (on) m[id] = true; else delete m[id];
    state[chave] = { ...(state[chave] || {}), [iso]: m };
  };
  root.querySelectorAll("[data-incluir]").forEach((b) => (b.onclick = () => {
    marcar("incluidos", b.dataset.incluir, true); marcar("adiados", b.dataset.incluir, false);
    persist(); toast("Incluída nesta semana"); ctx.rerender();
  }));
  root.querySelectorAll("[data-tirar]").forEach((b) => (b.onclick = () => { marcar("incluidos", b.dataset.tirar, false); persist(); toast("Saiu do plano desta semana"); ctx.rerender(); }));
  root.querySelectorAll("[data-voltar]").forEach((b) => (b.onclick = () => { marcar("adiados", b.dataset.voltar, false); persist(); toast("De volta para esta semana"); ctx.rerender(); }));
  // Registrar pagamento (pago ou agendado) de conta que está fora da lista principal
  root.querySelectorAll("[data-pagar-item]").forEach((b) => (b.onclick = () => { ctx.pagarItem = b.dataset.pagarItem; ctx.pagarFora = true; ctx.rerender(); }));
  // Agendada: continua agendada até eu confirmar que saiu
  root.querySelectorAll("[data-confirmar]").forEach((el) => el.addEventListener("change", () => {
    const id = el.dataset.confirmar, p = (state.pagos[iso] || {})[id];
    if (p && typeof p === "object") { state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, agendado: false } }; persist(); toast("Pagamento confirmado ✓"); ctx.rerender(); }
  }));

  // Novo plano para o cartão
  const npc = root.querySelector("#novo-plano-cartao");
  if (npc) npc.onclick = () => { ctx.planoCartao = true; ctx.rerender(); };
  const pc = root.querySelector("#plano-cartao");
  if (pc) {
    const fecharPc = () => { ctx.planoCartao = false; ctx.rerender(); root.querySelector("#novo-plano-cartao")?.focus(); };
    const soma = () => [...pc.querySelectorAll('input[name="liberar"]:checked')].reduce((a, x) => a + Number(x.dataset.v), 0);
    const atualiza = () => {
      const lib = soma();
      pc.querySelector("#pc-liberado").textContent = money(lib, true);
      const resta = faltaCartao - lib;
      pc.querySelector("#pc-msg").textContent = resta > 0.005 ? `Ainda faltam ${money(resta, true)}.` : "Dá para pagar o cartão ✓";
    };
    pc.addEventListener("change", atualiza);
    pc.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharPc(); });
    pc.querySelector("#pc-cancelar").onclick = fecharPc;
    root.querySelector(".sheet-backdrop:has(#plano-cartao)")?.addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fecharPc(); });
    pc.addEventListener("submit", (e) => {
      e.preventDefault();
      const ids = [...pc.querySelectorAll('input[name="liberar"]:checked')].map((x) => x.value);
      // O que marquei passa para a próxima; os cartões vão para o topo da minha ordem
      const ad = { ...((state.adiados || {})[iso] || {}) };
      ids.forEach((id) => (ad[id] = true));
      state.adiados = { ...(state.adiados || {}), [iso]: ad };
      const cartoes = cartoesSemDinheiro.map((i) => i.id);
      const lista = week.ordem.filter((i) => !i.travado).map((i) => i.id).filter((id) => !cartoes.includes(id));
      state.ordem = { ...(state.ordem || {}), [iso]: [...cartoes, ...lista] };
      ctx.planoCartao = false;
      persist(); toast(soma() + 0.005 >= faltaCartao ? "Novo plano: nada atrasa ✓" : "Novo plano salvo (ainda falta dinheiro)"); ctx.rerender();
    });
    pc.querySelector("#pc-atrasar").onclick = () => {
      const ad = { ...((state.adiados || {})[iso] || {}) };
      cartoesSemDinheiro.forEach((i) => (ad[i.id] = true));
      state.adiados = { ...(state.adiados || {}), [iso]: ad };
      ctx.planoCartao = false;
      persist(); toast("Passou para a próxima semana (vai atrasar)"); ctx.rerender();
    };
    (pc.querySelector('input[name="liberar"]') || pc.querySelector("button")).focus();
  }

  // Mudar a ordem (só desta semana): tiro a conta de onde está e ponho logo antes de outra
  // (null = no fim). Mexe só na prioridade: valor, vencimento e pagamento ficam iguais.
  function reordenar(id, antesDe) {
    const lista = week.ordem.filter((i) => !i.travado).map((i) => i.id).filter((x) => x !== id);
    const k = antesDe ? lista.indexOf(antesDe) : -1;
    lista.splice(k >= 0 ? k : lista.length, 0, id);
    state.ordem = { ...(state.ordem || {}), [iso]: lista };
  }
  // Arrastar pela alça (ou ↑/↓ nela): salva e redesenha o plano com a nova prioridade
  const focarAlca = (id) => requestAnimationFrame(() => document.querySelector(`[data-alca="${CSS.escape(id)}"]`)?.focus());
  ativarArrastar(root.querySelector("#sec-semana .pl-lista"), {
    aoSoltar: (id, antesDe) => { reordenar(id, antesDe); persist(); ctx.rerender(); toast("Ordem salva para esta semana"); },
    aoMoverTeclado: (id, delta) => {
      const vis = [...root.querySelectorAll("#sec-semana .pl-lista [data-alca]")].map((b) => b.dataset.alca);
      const k = vis.indexOf(id), para = k + delta;
      if (k < 0 || para < 0 || para >= vis.length) return;
      reordenar(id, delta < 0 ? vis[para] : vis[para + 1] || null);
      persist(); ctx.rerender(); focarAlca(id);
      toast(`Posição ${para + 1} de ${vis.length}`);
    },
  });
  root.querySelectorAll("[data-mover]").forEach((b) => (b.onclick = () => { ctx.moverItem = b.dataset.mover; ctx.rerender(); }));
  const os = root.querySelector("#ordem-sugerida");
  if (os) os.onclick = () => {
    if (state.ordem) delete state.ordem[iso];
    if (state.adiados) delete state.adiados[iso];
    persist(); toast("Ordem sugerida de volta"); ctx.rerender();
  };
  const mv = root.querySelector("#mover-sheet");
  if (mv) {
    const fecharMv = () => { const id = ctx.moverItem; ctx.moverItem = null; ctx.rerender(); const b = document.querySelector(`[data-mover="${CSS.escape(id)}"]`); if (b) b.focus(); };
    root.querySelector(".sheet-backdrop:has(#mover-sheet)")?.addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fecharMv(); });
    mv.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharMv(); });
    mv.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => {
      const acao = b.dataset.mv, id = ctx.moverItem;
      if (acao === "fechar") return fecharMv();
      if (acao === "confirmar" || acao === "cancelar-agendamento") {
        const p = (state.pagos[iso] || {})[id];
        if (acao === "confirmar") state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, agendado: false } };
        else { const pg = { ...state.pagos[iso] }; delete pg[id]; state.pagos[iso] = pg; removeMov(state, `pg:${iso}:${id}`); state.avulsos = (state.avulsos || []).filter((x) => x.id !== id); }
        toast(acao === "confirmar" ? "Pagamento confirmado ✓" : "Agendamento cancelado");
        ctx.moverItem = null; persist(); ctx.rerender(); return;
      }
      if (acao === "devolver") { marcar("incluidos", id, false); toast("Voltou para a próxima semana"); ctx.moverItem = null; persist(); ctx.rerender(); return; }
      if (acao === "adiar" || acao === "voltar") {
        const ad = { ...((state.adiados || {})[iso] || {}) };
        if (acao === "adiar") ad[id] = true; else delete ad[id];
        state.adiados = { ...(state.adiados || {}), [iso]: ad };
        toast(acao === "adiar" ? "Passei para a próxima semana" : "De volta para esta semana");
      } else if (acao === "topo") {
        reordenar(id, (week.ordem.find((i) => !i.travado && i.id !== id) || {}).id || null);
        toast("Vai ser paga primeiro");
      } else if (acao === "posicao") {
        const v = mv.querySelector("#mv-pos").value;
        const destino = v === "fim" ? null : posicoes[Number(v)];
        if (!destino || destino.id !== id) { reordenar(id, destino ? destino.id : null); toast("Ordem mudada"); }
      }
      ctx.moverItem = null;
      persist();
      ctx.rerender();
    }));
    mv.querySelector("[data-mv]").focus();
  }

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
    const fechar = () => { ctx.pagarItem = null; ctx.pagarFora = false; ctx.rerender(); };
    const total = () => {
      const v = Number(sheet.querySelector("#pg-valor").value) || 0;
      const j = Number(sheet.querySelector("#pg-juros").value) || 0;
      sheet.querySelector("#pg-total").textContent = money(v + j, true);
    };
    sheet.addEventListener("input", total);
    // Data futura = pagamento agendado: o valor já conta como comprometido
    const dt = sheet.querySelector("#pg-data"), ag = sheet.querySelector("#pg-agendado");
    const agendado = () => { if (ag) ag.textContent = dt.value > toISO(new Date()) ? "Fica agendado: esse valor já conta como comprometido." : ""; };
    dt.addEventListener("input", agendado); dt.addEventListener("change", agendado);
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
      // Data futura: agendado (fica assim até eu confirmar que saiu)
      const reg = { valor, juros, data, quitado, banco, ts: Date.now(), nome: item.nome, ...(data > toISO(new Date()) ? { agendado: true } : {}) };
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
      ctx.pagarItem = null; ctx.pagarFora = false;
      persist();
      ctx.rerender();
    });
    sheet.querySelector("#pg-valor").focus();
  }

}
