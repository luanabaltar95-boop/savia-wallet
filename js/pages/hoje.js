import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA HOJE — em poucos segundos: quanto tenho agora, o que precisa
// de atenção e o que fazer a seguir.
//   1. Meu plano da semana: falta cobrir (ou sobra) + recebido, previsto, já pago, contas no plano,
//      falta cobrir e saldo real nos bancos; diferença de conferência não entra. (antes: Disponível agora +
//      a entrada com a
//      data e o estado (prevista / recebida). "Ver entradas" abre a composição.
//   2. Prioridade da semana (quando há decisão): compromisso com prazo ou
//      cartão sem dinheiro → "Faltam USD X no plano" + Revisar plano.
//   3. Uma lista só: contas pendentes (tocar abre detalhes e ações; a caixinha
//      marca). Organizar mostra as alças. Adicionar: conta avulsa, gasto, cartão.
//   4. Recolhidas: Pagas · Atrasadas · Próxima semana.
// Período fechado: hojeFechada.js.
// =========================================================
import { buildWeek, allocate, rendaDa, rendaEfetiva, lyftDa, restante, pagamento, ehAgendado } from "../core/plan.js";
import { ajudaDa } from "../core/juntas.js";
import { carteiraVazia } from "./home.js";
import { poupanca, vaiParaPoupanca } from "../core/destino.js";
import { contaDestino } from "../core/objetivo.js";
import { recebidoDa } from "../core/receber.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, fromISO, semanaAberta, getCiclo, pagamentoSeguinte, weekDays } from "../core/calendar.js";
import { contasAtrasadas } from "../core/atrasos.js";
import { money, diaMes, simbolo, numero } from "../core/format.js";
import { card, field, select, linhaConta, segmented, esc, toast, barraPlano } from "../components/ui.js";
import { ICO, icoCat } from "../components/icones.js";
import { moedaBase } from "../core/cambio.js";
import { contasCorrentes, contaPrincipal, bancoDoItem, dinheiroDaSemana } from "../core/caixa.js";
import { recursos } from "../goals/recursos.js";
import { temEntradas, usaEntradas, entradasDaSemana, totalEntradas, totalAvulsas } from "../core/entradas.js";
import { entradasLinhas, bindEntradasHoje, avulsasHtml, entradasSheet, linhaExtra } from "./entradasHoje.js";
import { ICONE } from "../components/icones.js";
import { ativo } from "../core/modulos.js";
import { emOutraMoeda, aprender, fmtMoeda } from "../core/cambio.js";
import { weekNav, bindWeekNav, inicioSemana } from "../components/weekNav.js";
import { ativarArrastar } from "../components/arrastar.js";
import { compromissosDaSemana, proporPlano, registrarCompromisso } from "../core/compromissos.js";
import { renderFechada } from "./hojeFechada.js";

const r2 = (v) => Math.round(v * 100) / 100;
const contaDoGuardar = (state, i) => (state.bancos || []).find((b) => b.id === i.conta) || contaDestino(state);
const entradasTotal = (ctx, iso) => totalEntradas(entradasDaSemana(ctx.seed, ctx.state, iso));
const nomeCurto = (n) => n.replace(/ — mínimo$/, "");
const maiuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
// "12 a 18 dez" · "28 nov a 4 dez"
const intervalo = (a, b) => (a.getMonth() === b.getMonth() ? `${a.getDate()} a ${diaMes(b)}` : `${diaMes(a)} a ${diaMes(b)}`);

export function renderHoje(root, ctx) {
  const { seed, state, persist } = ctx;
  if (carteiraVazia(seed)) {
    root.innerHTML = `<header class="page-head"><p class="eyebrow">Pagamentos</p><h1>Falta pouco</h1></header>
      ${card({ title: "Agora, minhas contas", body: `<p class="hint">Cadastro o que pago (aluguel, celular, cartões) e a lista de cada pagamento aparece aqui.</p><button class="btn primary" type="button" data-cadastro="pagar">Adicionar conta a pagar</button>` })}`;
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
  const plano = allocate(week, efetiva.valor);
  const { cover } = plano;
  const extraFeito = (state.movs || []).filter((m) => m.semana === iso && m.extra).reduce((a, m) => a + Number(m.valor), 0);
  const hojeISO = toISO(new Date());
  const din = dinheiroDaSemana(seed, state, iso, efetiva.valor, extraFeito);

  const PER = { semanal: "semana", quinzenal: "quinzena", mensal: "mês" }[getCiclo().tipo] || "período";
  const masc = PER === "mês" || PER === "período";
  const PER_NESTA = masc ? `neste ${PER}` : `nesta ${PER}`;
  const PER_DESTA = masc ? `deste ${PER}` : `desta ${PER}`;
  const proxima = masc ? `o próximo ${PER}` : `a próxima ${PER}`;
  const dias = weekDays(payday);
  const fimContas = dias[dias.length - 1];
  // Seletor: a semana em que estou (termina no dia do pagamento), como no resto do app.
  // As contas da lista vencem depois do pagamento (cada uma mostra a sua data).
  const rotulo = `Semana de ${intervalo(inicioSemana(payday), payday)}`;
  const subRotulo = `pagamento de ${diaMes(payday)}`;

  if ((state.fechadas || {})[iso]) return renderFechada(root, ctx, { week, payday, iso, din, extraFeito, pagos, cover, PER, rotulo, subRotulo });

  const falta = (i) => restante(state, iso, i, cover[i.id]);
  const porId = new Map(week.items.map((i) => [i.id, i]));
  const infoDe = (i) => pagamento(state, iso, i.id);
  const agendadaDe = (i) => ehAgendado(infoDe(i), hojeISO);
  const pagaDe = (i) => !!infoDe(i) && !agendadaDe(i);

  // ---- Compromissos (futuras agrupadas pelas ligações; prazo integral) ----
  const comps = compromissosDaSemana(seed, state, week, cover, hojeISO).map((c) => ({ ...c, integral: c.partes.some((p) => (porId.get(p.id) || {}).naoAtrasa) }));
  const compDe = new Map();
  comps.filter((c) => c.futura).forEach((c) => c.ids.forEach((id) => compDe.set(id, c)));
  const compPorId = new Map(comps.map((c) => [c.id, c]));

  // ---- Prioridades da semana: compromisso com prazo ou cartão sem dinheiro ----
  const prioridades = [
    ...comps.filter((c) => c.integral && c.prazoNaSemana && c.falta > 0.005 && !c.partes.every((p) => p.adiado))
      .map((c) => ({ tipo: "compromisso", id: c.id, titulo: `${c.nome} · Pagar por inteiro até ${diaMes(c.vence)}`, nome: c.nome, falta: c.falta, ids: c.partes.filter((p) => !p.travado).map((p) => p.id), vence: c.vence, comp: c })),
    ...week.ordem.filter((i) => i.cartao && !infoDe(i) && !i.adiado && falta(i) > 0.005 && (!i.vence || i.vence <= fimContas))
      .map((i) => ({ tipo: "cartao", id: i.id, titulo: `${nomeCurto(i.nome)} · Pagar o mínimo${i.vence ? ` até ${diaMes(i.vence)}` : ""}`, nome: nomeCurto(i.nome), falta: r2(falta(i)), ids: [i.id], vence: i.vence, item: i })),
  ].sort((a, b) => (a.vence ? a.vence.getTime() : Infinity) - (b.vence ? b.vence.getTime() : Infinity));

  // ---- Lista da semana: linhas e compromissos (uma linha só por compromisso) ----
  const naLista = (i) => !i.adiado && (i.grupo === "vida" || i.travado || i.incluido || !!pagos[i.id] || (cover[i.id] || 0) > 0.005);
  const entradas = [];
  const vistos = new Set();
  // A linha do compromisso fica onde está a primeira parte ainda aberta (a parte já
  // reservada/paga fica no topo do plano, mas não deve prender a linha lá)
  const ancora = new Map();
  comps.filter((c) => c.futura).forEach((c) => {
    const aberta = week.ordem.find((i) => c.ids.includes(i.id) && !i.travado);
    ancora.set(c.id, (aberta || week.ordem.find((i) => c.ids.includes(i.id)) || {}).id);
  });
  week.ordem.forEach((i) => {
    const c = compDe.get(i.id);
    if (c) {
      if (vistos.has(c.id) || ancora.get(c.id) !== i.id) return;
      vistos.add(c.id);
      const partes = c.partes.map((p) => porId.get(p.id)).filter(Boolean);
      if (partes.some(naLista) || (c.integral && c.prazoNaSemana && c.falta > 0.005)) entradas.push({ comp: c, partes });
      return;
    }
    if (naLista(i)) entradas.push({ item: i });
  });
  const feitaDe = (e) => (e.comp ? e.partes.length > 0 && e.partes.every((p) => p.travado && !agendadaDe(p)) : pagaDe(e.item));
  const pendentes = entradas.filter((e) => !feitaDe(e));
  const feitas = entradas.filter(feitaDe);
  const organizar = !!((ctx.organizar || {})[iso]);
  const organizarLista = organizar;
  const minhaOrdem = !!((state.ordem || {})[iso] || []).length || Object.keys((state.adiados || {})[iso] || {}).length > 0;
  const pp = poupanca(state);
  const nomeBanco = (id) => ((state.bancos || []).find((b) => b.id === id) || {}).banco || "";

  // Segunda linha: só o dado mais útil (e "estimativa" quando o valor não é certo)
  const subDe = (i) => {
    const info = infoDe(i), cabe = (cover[i.id] || 0) > 0.005;
    const est = i.estimativa ? " · estimativa" : "";
    if (agendadaDe(i)) return [`agendada para ${diaMes(info.data)}`, ""];
    if (info) return [info.reserva ? "reservado" : info.data ? `paga em ${diaMes(info.data)}` : "paga", ""];
    if (i.debito) return [`Débito automático${nomeBanco(i.debito) ? ` · ${nomeBanco(i.debito)}` : ""}`, ""];
    if (!cabe && !i.incluido && i.grupo !== "vida") return ["não cabe no que entra agora", "warn"];
    if (cabe && cover[i.id] < i.valor - 0.005) return [`${money(cover[i.id], true)} agora · resto ${proxima === "o próximo mês" ? "no próximo mês" : "na próxima"}`, "warn"];
    if (i.atrasado) return [`${i.vence ? `venceu ${diaMes(i.vence)}` : ""}${i.incluido ? `${i.vence ? " · " : ""}incluída nesta semana` : ""}${est}`.replace(/^ · /, ""), "terra"];
    if (i.detalhe) return [maiuscula(i.detalhe) + est, ""];
    if (i.grupo === "colchao") return [`→ ${contaDoGuardar(state, i).banco}`, ""];
    if (vaiParaPoupanca(i, payday)) return [`→ ${pp.banco}`, ""];
    if (i.vence && i.acao === "pagar") return [`vence ${diaMes(i.vence)}${est}`, ""];
    return [est.slice(3), ""];
  };
  const estadoDe = (i) => agendadaDe(i) ? ["Agendada", "lilac"] : pagaDe(i) ? [(infoDe(i) || {}).reserva ? "Reservado" : "Paga", "ok"]
    : i.debito ? ["Automático", "lilac"] : i.atrasado ? ["Atrasada", "terra"] : i.acao === "guardar" ? ["Guardar", "lilac"] : i.grupo === "vida" ? ["Para usar", ""] : ["A pagar", ""];
  const valorDe = (i) => { const info = infoDe(i); return info && info.valor != null ? Number(info.valor) + (Number(info.juros) || 0) : (cover[i.id] || 0) > 0.005 ? cover[i.id] : i.valor; };
  // Ícone: categoria da conta; sem categoria, o tipo (cartão, despesa da semana, guardar)
  const iconeDe = (i) => (i.cartao ? ICO.cartao : i.grupo === "vida" ? icoCat(i.categoria || "alimentacao") : i.grupo === "colchao" || i.acao === "guardar" ? ICO.estrela : icoCat(i.categoria || "outras"));
  let pos = 0;
  const linha = (e, organizar = organizarLista) => {
    if (e.comp) {
      const c = e.comp, feita = feitaDe(e);
      const reservado = e.partes.some((p) => (infoDe(p) || {}).reserva);
      const valorSemana = r2(e.partes.reduce((a, p) => a + (infoDe(p) ? Number(infoDe(p).valor) || 0 : cover[p.id] || 0), 0));
      const sub = c.integral ? `até ${diaMes(c.vence)} · ${c.falta > 0.005 ? `faltam ${money(c.falta, true)}` : "coberto ✓"}` : `${e.partes.length} partes · até ${diaMes(c.vence)}`;
      return linhaConta({
        id: ancora.get(c.id) || e.partes[0].id, abrir: `c:${c.id}`, nome: c.nome, sub, subCls: c.falta > 0.005 && c.integral ? "warn" : "",
        valor: numero(valorSemana), done: feita, organizar, alca: !feita, n: ++pos, icone: ICO.estrela,
        estado: feita ? [reservado ? "Reservado" : "Paga", "ok"] : ["Reservar", "lilac"],
        input: `<input class="check" type="checkbox" data-comp="${esc(c.id)}" ${feita ? "checked" : ""} aria-label="${feita ? `${esc(c.nome)}: registrado. Desmarcar para desfazer` : `Reservar ou pagar ${esc(c.nome)}`}">`,
      });
    }
    const i = e.item, ag = agendadaDe(i), pg = pagaDe(i);
    const [sub, subCls] = subDe(i);
    return linhaConta({
      id: i.id, nome: i.nome, sub, subCls, valor: numero(valorDe(i)), estado: estadoDe(i), done: pg, organizar, alca: !i.travado, n: ++pos, icone: iconeDe(i),
      input: ag ? `<input class="check" type="checkbox" data-confirmar="${esc(i.id)}" aria-label="${esc(i.nome)}: agendada. Marcar para confirmar que saiu">`
        : i.debito && !pg ? "" : `<input class="check" type="checkbox" data-pago="${esc(i.id)}" ${pg ? "checked" : ""} aria-label="${pg ? `${esc(i.nome)}: paga. Desmarcar para desfazer` : `Marcar ${esc(i.nome)} como pago`}">`,
    });
  };

  // ---- Atrasadas e próxima semana (recolhidas) ----
  const atrasados = contasAtrasadas(seed, state, payday).itens;
  const totalAtr = r2(atrasados.reduce((a, b) => a + b.valor, 0));
  const linhaAtrasada = (i) => {
    // "Já no plano" só quando o plano cobre tudo; coberta em parte ainda pode ser incluída inteira
    const no = naLista(i) && (i.incluido || falta(i) <= 0.005);
    const acao = no ? `<span class="chip ok">Já no plano</span>${i.incluido ? `<button class="link" type="button" data-tirar="${esc(i.id)}">tirar</button>` : ""}`
      : `<button class="btn mini primary" type="button" data-incluir="${esc(i.id)}">Incluir nesta semana</button>`;
    return `<li class="at-linha"><div class="at-txt"><span class="pl-nome">${esc(i.nome)}</span><span class="pl-sub">${i.vence ? `venceu ${diaMes(i.vence)}` : "atrasada"}</span></div><b class="num">${money(i.valor, true)}</b><div class="at-acoes">${acao}${!no ? `<button class="link" type="button" data-pagar-item="${esc(i.id)}">já paguei</button>` : ""}</div></li>`;
  };
  // O que vai para a próxima: conta uma vez cada (compromisso uma vez só)
  const ficaItens = week.ordem.filter((i) => (["contas", "minimos", "pedidos"].includes(i.grupo) || i.adiado) && falta(i) > 0.005);
  const fica = [];
  const ficaVistos = new Set();
  ficaItens.forEach((i) => {
    const c = compDe.get(i.id);
    if (c) {
      if (ficaVistos.has(c.id)) return; ficaVistos.add(c.id);
      // Prazo antes do próximo dinheiro: não é adiamento, é falta de cobertura (fica na Prioridade)
      if (c.integral && c.vence && c.vence < pagamentoSeguinte(payday)) return;
      fica.push({ comp: c, valor: r2(c.partes.reduce((a, p) => a + (porId.get(p.id) ? falta(porId.get(p.id)) : 0), 0)) }); return;
    }
    fica.push({ item: i, valor: r2(falta(i)) });
  });
  const totalFica = r2(fica.reduce((a, f) => a + f.valor, 0));
  const linhaFica = (f) => {
    if (f.comp) {
      const c = f.comp, antes = c.integral && c.vence && c.vence < pagamentoSeguinte(payday);
      return `<li><div class="rs-nome"><span>${esc(c.nome)}</span><span class="${antes ? "warn" : "hint"}">${antes ? `prazo ${diaMes(c.vence)} vem antes do próximo dinheiro` : `até ${diaMes(c.vence)}`}</span></div><b class="num">${money(f.valor, true)}</b><div class="at-acoes"><button class="link" type="button" data-abrir="c:${esc(c.id)}">ver</button></div></li>`;
    }
    const i = f.item;
    return `<li><div class="rs-nome"><span>${esc(i.nome)}</span>${i.adiado ? `<span class="hint">passei para a próxima</span>` : i.atrasado ? `<span class="hint">atrasada</span>` : (cover[i.id] || 0) > 0.005 ? `<span class="hint">o resto</span>` : ""}</div><b class="num">${money(f.valor, true)}</b><div class="at-acoes">${i.adiado ? `<button class="link" type="button" data-voltar="${esc(i.id)}">trazer de volta</button>` : `<button class="link" type="button" data-pagar-item="${esc(i.id)}">já paguei</button>`}</div></li>`;
  };
  const aberto = ((ctx.hojeAberto || {})[iso]) || {};
  const dobra = (id, titulo, resumo, corpo, cls = "") => `<details class="card sec-dobra ${cls}" id="sec-${id}" data-dobra="${id}" ${aberto[id] ? "open" : ""}>
      <summary class="card-head"><h2 id="tit-${id}" tabindex="-1">${titulo}</h2><span class="total">${resumo}</span></summary>${corpo}</details>`;

  // ---- Topo: dinheiro da semana ----
  const aPagarPlano = r2(pendentes.reduce((a, e) => a + (e.comp ? e.partes.reduce((s, p) => s + (infoDe(p) ? 0 : cover[p.id] || 0), 0) : infoDe(e.item) ? 0 : cover[e.item.id] || 0), 0));
  const ent = usaEntradas(state, iso) ? entradasLinhas(ctx, iso) : { html: "" };
  const lyftSolto = usaEntradas(state, iso) ? renda - entradasTotal(ctx, iso) - totalAvulsas(state, iso) - (Number(r.extras) || 0) - ajuda - receb.valor : 0;
  const comp = (rot, v, sinal = "", exp = "", cls = "") => `<div class="${cls}"><dt>${rot}${exp ? `<small>${exp}</small>` : ""}</dt><dd class="num">${sinal}${money(Math.abs(v), true)}</dd></div>`;
  // O plano da semana usa o que entra (recebido + previsto) para organizar os pagamentos antes.
  // Falta cobrir = contas desta semana que o plano não alcança (mesma regra de "Próxima semana" e da Prioridade).
  const faltaCobrir = r2(ficaItens.reduce((a, i) => a + falta(i), 0));
  const jaPago = r2(din.saiu + din.agendado + din.reservado);
  const sobra = r2(din.previsto - jaPago - aPagarPlano);
  // Saldo real dos bancos (conferido + movimentos registrados): mesmo número da Home e de Bancos
  const rec = recursos(seed, state, semanaAberta(state));
  const nosBancos = rec.saldo;
  const temBanco = contasCorrentes(state).length > 0;
  const bancosNota = !temBanco ? "nenhum banco" : rec.saldoFonte === "confirmado" ? "saldo real" : rec.saldoFonte === "estimativa" ? "parte a conferir" : "a conferir";
  const composicao = [
    comp("Entra na semana", din.previsto, "", efetiva.previsao ? "previsão: recebido + previsto" : "recebido + previsto"),
    comp("Já pago", din.saiu, "− ", "pagamentos marcados, com juros"),
    din.agendado > 0.005 ? comp("Agendado", din.agendado, "− ", "sai na data marcada") : "",
    din.reservado > 0.005 ? comp("Reservado", din.reservado, "− ", "separado para compromissos") : "",
    comp("Contas no plano", aPagarPlano, "− ", "a pagar com este dinheiro"),
    comp(sobra < -0.005 ? "Passa do que entra" : "Sobra no plano", sobra, sobra < -0.005 ? "− " : "", sobra < -0.005 ? "" : "vai para dívidas e objetivos", "total"),
    faltaCobrir > 0.005 ? comp("Falta cobrir", faltaCobrir, "", "contas desta semana sem dinheiro no plano", "obs") : "",
    din.aReceber > 0.005 ? comp("Ainda não recebido", din.aReceber, "", "já está no plano, mas ainda não caiu na conta", "obs") : "",
    comp("Nos bancos agora", nosBancos, nosBancos < 0 ? "− " : "", "saldo real; não entra nesta conta", "obs"),
  ].join("");
  const nEntradas = (usaEntradas(state, iso) ? entradasDaSemana(seed, state, iso).length : 0) + (state.renda[iso] && (state.renda[iso].avulsas || []).length || 0);
  const RELOGIO = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>`;
  const ENTRA = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>`;
  const cel = (rot, val, nota = "", cls = "") => `<div class="hj-c ${cls}"><dt>${rot}</dt><dd><b class="num">${val}</b>${nota ? `<small>${nota}</small>` : ""}</dd></div>`;
  const destaqueFalta = faltaCobrir > 0.005;
  const topo = `<section class="card entra-card" aria-label="Meu plano desta semana">
      <p class="entra-disp-lbl">${destaqueFalta ? "Falta cobrir" : "Sobra no plano"}</p>
      <b class="entra-disp num ${destaqueFalta ? "terra" : ""}" id="plano-num">${money(destaqueFalta ? faltaCobrir : Math.max(0, sobra), true)}</b>
      <p class="hj-sub">${destaqueFalta ? "contas desta semana que o dinheiro previsto ainda não cobre" : `depois das contas, com o que entra até ${diaMes(payday)}`}</p>
      <dl class="hj-grid">
        ${cel("Recebido", money(din.recebido, true), "já caiu", "ok")}
        ${cel(`Previsto${din.aReceber > 0.005 ? ` · ${diaMes(payday)}` : ""}`, din.aReceber > 0.005 ? money(din.aReceber, true) : "tudo recebido ✓", din.aReceber > 0.005 ? "ainda não caiu" : "")}
        ${cel("Já pago", money(jaPago, true), din.agendado + din.reservado > 0.005 ? "com agendado e reservado" : "nesta semana")}
        ${cel("Contas no plano", money(aPagarPlano, true), "a pagar com o que entra")}
        ${cel("Falta cobrir", money(faltaCobrir, true), faltaCobrir > 0.005 ? "sem dinheiro no plano" : "tudo coberto ✓", faltaCobrir > 0.005 ? "falta" : "")}
        ${cel("Nos bancos", temBanco && rec.saldoFonte !== "pendente" ? `${nosBancos < 0 ? "− " : ""}${money(Math.abs(nosBancos), true)}` : "—", bancosNota)}
      </dl>
      <details class="entra-det" data-dobra="entradas" ${aberto.entradas ? "open" : ""}>
        <summary>Entradas${nEntradas ? ` <span class="cont">${nEntradas}</span>` : ""}</summary>
        <div class="entra-corpo">
          ${ativo(state, "metas") && week.piso > 0 ? `<span class="piso-pill ${renda >= week.piso ? "ok" : "warn"}">${renda >= week.piso ? "Piso ✓" : `faltam ${money(week.piso - renda)} p/ o piso`}</span>` : ""}
          ${usaEntradas(state, iso) ? `<ul class="rc-lista">
              ${ent.html}
              ${avulsasHtml(ctx, iso)}
              ${lyftSolto > 0.004 ? linhaExtra("extra", "Dinheiro extra", "registrado antes", lyftSolto) : ""}
              ${Number(r.extras) ? linhaExtra("avulsa", "Outras entradas", "lançado antes", Number(r.extras)) : ""}
              ${receb.valor ? linhaExtra("pessoa", `De ${receb.de.join(", ")}`, "A receber", receb.valor) : ""}
              ${ajuda ? linhaExtra("pessoa", "Ajuda", "Dividir", ajuda) : ""}
            </ul>` : `
            ${!temEntradas(state) ? `<p class="hint"><a href="/ajustes" data-abrir-sec="ciclo">Cadastre seu salário</a> e não precisa digitar toda semana.</p>` : ""}
            <div class="fields">
              ${field({ id: "salario", label: "Salário + extras", value: r.salario, prefix: simbolo(), placeholder: "0,00" })}
              ${lyft.turnos
                ? field({ id: "lyft", label: "Dinheiro extra", value: lyft.valor.toFixed(2), readonly: true, prefix: simbolo(), note: `${lyft.turnos} registro(s)` })
                : field({ id: "lyft", label: "Dinheiro extra", value: r.lyft, prefix: simbolo(), placeholder: "0,00" })}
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
            <a class="txt-acao" href="/ajustes" data-abrir-sec="ciclo" aria-label="Configurar meus ganhos">${ICONE.config}Meus ganhos</a>
          </div>
        </div>
      </details>
      <details class="entra-det calc" data-dobra="calculo" ${aberto.calculo ? "open" : ""}>
        <summary>Como a Savia calculou</summary>
        <dl class="orc">${composicao}</dl>
      </details>
    </section>`;

  // ---- Prioridade da semana ----
  const p0 = prioridades[0];
  const ESCUDO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/></svg>`;
  let prioHtml = "";
  if (p0) {
    const c = p0.comp;
    const total = c ? c.total : p0.item.valor;
    const pago = c ? c.pago + c.agendado : 0, reservado = c ? c.reservado : 0;
    const noPlano = c ? c.noPlano : r2(cover[p0.item.id] || 0);
    const partes = [
      { cls: "pago", rotulo: "Pago", valor: pago, texto: money(pago, true) },
      { cls: "reservado", rotulo: "Reservado", valor: reservado, texto: money(reservado, true) },
      { cls: "plano", rotulo: "No plano", valor: noPlano, texto: money(noPlano, true) },
      { cls: "falta", rotulo: "Falta planejar", valor: p0.falta, texto: money(p0.falta, true) },
    ];
    const tipo = c ? "Pagamento integral" : `Mínimo do cartão${p0.item.estimativa ? " · estimado" : ""}`;
    prioHtml = `<section class="card prio-card" aria-labelledby="prio-tit">
      <div class="prio-topo"><span class="prio-ico" aria-hidden="true">${ESCUDO}</span>
        <div class="prio-txt"><p class="eyebrow">Prioridade da semana</p><h2 id="prio-tit">${esc(p0.nome)}</h2><p class="prio-sub">${p0.vence ? `Até ${diaMes(p0.vence)} · ` : ""}${tipo}</p></div>
        <b class="num prio-total" aria-label="Valor total ${money(total, true)}">${money(total, true)}</b></div>
      ${barraPlano(total, partes.slice(0, 3))}
      <ul class="bp-legenda">${partes.filter((x) => x.valor > 0.005 || x.cls === "plano" || x.cls === "falta").map((x) => `<li class="${x.cls}"><i aria-hidden="true"></i>${x.rotulo} <b class="${x.cls === "falta" ? "prio-falta" : ""}">${x.texto}</b></li>`).join("")}</ul>
      <div class="prio-acoes"><button class="btn mini primary" type="button" id="revisar-abrir">Revisar plano</button>
        ${c ? `<button class="link" type="button" data-abrir="c:${esc(c.id)}">Detalhes</button>` : ""}</div>
      ${prioridades.length > 1 ? `<p class="hint prio-mais">Também: ${prioridades.slice(1).map((p) => `${esc(p.nome)} (falta ${money(p.falta, true)})`).join(" · ")}</p>` : ""}
    </section>`;
  }

  // ---- Lista da semana ----
  const vencePara = toISO(payday) >= hojeISO ? toISO(payday) : dias.map(toISO).slice(0, -1).find((d) => d >= hojeISO) || toISO(dias[dias.length - 2] || payday);
  const temCartao = (seed.cartoes || []).length > 0;
  const listaHtml = `<section class="card plano-card ${organizar ? "organizando" : ""}" id="sec-semana" aria-labelledby="tit-semana">
      <div class="card-head"><h2 id="tit-semana" tabindex="-1">Contas desta ${PER}<small class="moeda-sec">em ${esc(moedaBase(state))}</small></h2>
        <button class="btn mini ${organizar ? "primary" : ""}" type="button" id="organizar" aria-pressed="${organizar}">${organizar ? "Pronto" : "Organizar"}</button></div>
      ${organizar ? `<div class="org-dica" role="status"><p>Segure e arraste. <span class="discreto">Só nesta ${PER}.</span></p>
          ${minhaOrdem ? `<button class="link" type="button" id="ordem-sugerida">Restaurar ordem</button>` : ""}</div>` : ""}
      ${plano.falta ? `<p class="aviso-falta" role="alert">Faltam ${money(plano.falta, true)} para cobrir as contas ${PER_DESTA}.</p>` : ""}
      ${pendentes.length ? `<ul class="pl-lista ct-lista">${pendentes.map((e) => linha(e)).join("")}</ul>` : `<p class="hint">${feitas.length ? "Tudo pago ✓" : "Nada no plano desta semana."}</p>`}
      <div class="atalhos-rapidos" role="group" aria-label="Adicionar">
        <button type="button" class="atalho-r" data-cadastro="pagar" data-vence="${vencePara}">${ICO.pagar}<span>Nova conta</span></button>
        <button type="button" class="atalho-r" data-cadastro="gasto">${ICO.gasto}<span>Gasto</span></button>
        ${temCartao ? `<button type="button" class="atalho-r" data-cadastro="pagarCartao">${ICO.cartao}<span>Pagar cartão</span></button>` : ""}
      </div>
    </section>`;
  const pagasHtml = feitas.length ? dobra("pagas", "Pagas", `${feitas.length} · ${money(r2(feitas.reduce((a, e) => a + (e.comp ? e.partes.reduce((s, p) => s + valorDe(p), 0) : valorDe(e.item)), 0)), true)}`,
    `<ul class="pl-lista ct-lista">${feitas.map((e) => linha(e, false)).join("")}</ul>`) : "";
  const atrasadasHtml = dobra("atrasadas", `<span class="pend">Atrasadas</span>`, atrasados.length ? `${atrasados.length} · ${money(totalAtr, true)}` : "em dia ✓",
    atrasados.length ? `<p class="hint">Incluir põe no plano desta ${PER}, mesmo que falte dinheiro.</p><ul class="at-lista">${atrasados.map(linhaAtrasada).join("")}</ul>` : `<p class="hint">Nenhuma conta atrasada.</p>`, "sec-atrasadas");
  const ficaHtml = dobra("proxima", maiuscula(proxima.replace(/^(a|o) /, "")), fica.length ? `${fica.length} · ${money(totalFica, true)}` : "nada",
    fica.length ? `<ul class="resumo-lista">${fica.map(linhaFica).join("")}</ul>` : `<p class="hint">Tudo o que está no plano cabe no que entra.</p>`, "fica-card");

  root.innerHTML = `
    ${weekNav(payday, "Pagamentos", subRotulo, "", rotulo)}
    ${topo}
    ${prioHtml}
    ${listaHtml}
    ${pagasHtml}
    ${atrasadasHtml}
    ${ficaHtml}
    <p class="hint" id="fechar-aviso" role="status"></p>
    <button class="btn block" id="fechar-semana">Fechar ${PER}</button>
    ${syncNote(ctx)}
    ${folhaPagar()}
    ${folhaDetalhe()}
    ${folhaRevisar()}
    ${folhaCompromisso()}
    ${entradasSheet(ctx, iso)}
  `;

  // =========================================================
  // Folhas (bottom sheets)
  // =========================================================
  function folhaPagar() {
    const itemPagar = ctx.pagarItem && porId.get(ctx.pagarItem);
    if (!itemPagar) return "";
    const sugerido = r2((cover[itemPagar.id] || 0) > 0 && !ctx.pagarFora ? cover[itemPagar.id] : itemPagar.valor);
    const moedaItem = emOutraMoeda(state, itemPagar) ? itemPagar.moeda : null;
    const contasPg = contasCorrentes(state).map((b) => ({ id: b.id, label: b.banco }));
    return `<div class="sheet-backdrop">
      <form class="sheet" id="pay-sheet" role="dialog" aria-modal="true" aria-labelledby="pg-title" novalidate>
        <div class="sheet-grip"></div>
        <h2 id="pg-title">Confirmar pagamento</h2>
        <p class="hint">${esc(itemPagar.nome)} · previsto ${money(itemPagar.valor, true)}${moedaItem ? ` (${fmtMoeda(Math.round(itemPagar.valorMoeda), moedaItem)})` : ""}</p>
        <div class="fields">
          ${moedaItem ? field({ id: "pg-orig", label: `Paguei em ${moedaItem}`, value: Math.round(itemPagar.valorMoeda) }) : ""}
          ${field({ id: "pg-valor", label: moedaItem ? "Saiu da conta" : "Valor pago", value: sugerido, prefix: simbolo() })}
          ${field({ id: "pg-juros", label: "Juros / multa", value: "", prefix: simbolo(), placeholder: "0,00" })}
          ${field({ id: "pg-data", label: "Data do pagamento ou do agendamento", type: "date", value: hojeISO, note: '<span id="pg-agendado"></span>' })}
          ${contasPg.length > 1 ? select({ id: "pg-banco", label: "Saiu de", options: contasPg, value: bancoDoItem(state, itemPagar.id) }) : ""}
        </div>
        ${itemPagar.semParcial ? `<p class="hint">Essa conta só aceita o valor inteiro.</p>` : segmented({ name: "pg-tipo", label: "Essa conta", options: [{ id: "tudo", label: "Paguei tudo" }, { id: "parte", label: "Paguei uma parte" }], value: "tudo" })}
        <div class="sheet-total"><span>Total que saiu</span><b id="pg-total">${money(sugerido, true)}</b></div>
        <div class="folha-acoes"><button class="btn" type="button" id="pg-cancel">Cancelar</button><button class="btn primary" type="submit">Confirmar pagamento</button></div>
      </form>
    </div>`;
  }

  // Detalhes de uma conta (tocar na linha): os dados e as ações
  function folhaDetalhe() {
    const alvo = ctx.detalhe;
    if (!alvo) return "";
    if (alvo.startsWith("c:")) {
      const c = compPorId.get(alvo.slice(2));
      if (!c) return "";
      const lin = (rot, v, cls = "") => `<div class="${cls}"><dt>${rot}</dt><dd class="num">${money(v, true)}</dd></div>`;
      return `<div class="sheet-backdrop"><div class="sheet" id="det-sheet" role="dialog" aria-modal="true" aria-labelledby="det-tit">
        <div class="sheet-grip"></div>
        <h2 id="det-tit">${esc(c.nome)}</h2>
        <p class="hint">${c.integral ? `Pagar por inteiro até ${diaMes(c.vence)}.` : `Até ${diaMes(c.vence)}.`} Reservar separa o dinheiro; pagar é quando sai.</p>
        <dl class="calc">
          ${lin("Total", c.total)}
          ${lin("Já pago", c.pago)}
          ${c.agendado > 0.005 ? lin("Agendado", c.agendado) : ""}
          ${lin("Reservado", c.reservado)}
          ${lin(`No plano ${PER_NESTA}`, c.noPlano)}
          ${c.aFuturo > 0.005 ? lin("Em semanas seguintes", c.aFuturo) : ""}
          ${lin(c.falta > 0.005 ? "Falta" : "Falta ✓", c.falta, c.falta > 0.005 ? "total warn" : "total")}
        </dl>
        <details class="det-partes"><summary>Como está dividido (${c.partes.length} ${c.partes.length === 1 ? "parte" : "partes"})</summary>
          <ul class="resumo-lista">${c.partes.map((p) => { const it = porId.get(p.id) || {}; const inf = infoDe(it); return `<li><div class="rs-nome"><span>Parte de ${diaMes(p.origem)}</span><span class="hint">${inf ? (inf.reserva ? "reservada" : ehAgendado(inf, hojeISO) ? "agendada" : "paga") : p.adiado ? "passei para a próxima" : p.cover >= p.valor - 0.005 ? "coberta pelo plano" : p.cover > 0.005 ? `${money(p.cover, true)} no plano` : "sem dinheiro no plano"}</span></div><b class="num">${money(p.valor, true)}</b></li>`; }).join("")}</ul>
        </details>
        <div class="sheet-acoes">
          ${c.falta + c.noPlano > 0.005 ? `<button class="btn primary block" type="button" data-dt="reservar">Reservar dinheiro</button>
          <button class="btn block" type="button" data-dt="pagar-comp">Paguei</button>` : ""}
          ${c.falta > 0.005 && c.integral && c.prazoNaSemana ? `<button class="btn block" type="button" data-dt="revisar">Revisar plano</button>` : ""}
          <button class="btn block" type="button" data-dt="fechar">Fechar</button>
        </div>
      </div></div>`;
    }
    const i = porId.get(alvo);
    if (!i) return "";
    const info = infoDe(i), ag = agendadaDe(i), pg = pagaDe(i);
    const [sub] = subDe(i);
    const posicoes = pendentes.filter((e) => !e.comp && !e.item.travado).map((e) => e.item);
    const k = posicoes.findIndex((x) => x.id === i.id);
    const fatos = [
      i.vence ? `<div><dt>${i.atrasado ? "Venceu" : "Vence"}</dt><dd>${diaMes(i.vence)}</dd></div>` : "",
      `<div><dt>Valor</dt><dd class="num">${money(i.original ?? i.valor, true)}${i.estimativa ? " · estimativa" : ""}</dd></div>`,
      !info && (cover[i.id] || 0) > 0.005 && cover[i.id] < i.valor - 0.005 ? `<div><dt>No plano ${PER_NESTA}</dt><dd class="num">${money(cover[i.id], true)}</dd></div>` : "",
      info ? `<div><dt>${ag ? "Agendada" : info.reserva ? "Reservado" : "Pago"}</dt><dd class="num">${money(Number(info.valor) + (Number(info.juros) || 0), true)}${info.data ? ` · ${diaMes(info.data)}` : ""}</dd></div>` : "",
      i.debito ? `<div><dt>Débito automático</dt><dd>${esc(nomeBanco(i.debito) || "banco")}</dd></div>` : "",
      i.naoAtrasa ? `<div><dt>Prazo</dt><dd>não pode atrasar</dd></div>` : "",
    ].join("");
    return `<div class="sheet-backdrop"><div class="sheet" id="det-sheet" role="dialog" aria-modal="true" aria-labelledby="det-tit">
      <div class="sheet-grip"></div>
      <h2 id="det-tit">${esc(i.nome)}</h2>
      ${sub ? `<p class="hint">${esc(sub)}</p>` : ""}
      <dl class="det-fatos">${fatos}</dl>
      <div class="sheet-acoes">
        ${ag ? `<button class="btn primary block" type="button" data-dt="confirmar">Confirmar que saiu</button>
          <button class="btn block" type="button" data-dt="cancelar-agendamento">Cancelar agendamento</button>`
        : pg ? `<button class="btn block" type="button" data-dt="desfazer">Desfazer pagamento</button>`
        : `${!i.debito ? `<button class="btn primary block" type="button" data-dt="pagar">Marcar como paga</button>` : ""}
          ${i.incluido ? `<button class="btn block" type="button" data-dt="devolver">Tirar desta semana</button>`
            : i.adiado ? `<button class="btn block" type="button" data-dt="voltar">Trazer de volta para esta semana</button>`
            : !i.travado ? `<button class="btn block" type="button" data-dt="topo">Pagar primeiro</button>
              <button class="btn block" type="button" data-dt="adiar">Passar para ${proxima}</button>
              ${posicoes.length > 1 ? `<label class="field mv-pos" for="mv-pos"><span class="lbl">Mudar a posição</span>
                <span class="mv-pos-linha"><select id="mv-pos">${posicoes.map((p, n) => `<option value="${n}" ${p.id === i.id ? "selected" : ""}>${p.id === i.id ? `${n + 1}º (agora)` : `${n + 1}º · antes de ${esc(p.nome)}`}</option>`).join("")}<option value="fim">Por último</option></select>
                <button class="btn" type="button" data-dt="posicao">Mover</button></span></label>` : ""}` : ""}`}
        <button class="btn block" type="button" data-dt="fechar">Fechar</button>
      </div>
      ${!i.adiado && i.cartao && !pg ? `<p class="hint"><span aria-hidden="true">⚠</span> Cartão: atrasar tira crédito e pode bloquear o cartão.</p>` : ""}
      <span hidden data-k="${k}"></span>
    </div></div>`;
  }

  // Revisar plano: mostra o que muda antes de aplicar
  function folhaRevisar() {
    if (!ctx.revisar || !prioridades.length) return "";
    const ids = prioridades.flatMap((p) => p.ids);
    const prop = proporPlano(week, efetiva.valor, ids);
    const nomeDe = (id) => { const it = porId.get(id); const c = compDe.get(id); return c ? c.nome : it ? it.nome : id; };
    // Agrupa as partes de um compromisso numa linha só
    const agg = new Map();
    prop.mudancas.forEach((m) => { const c = compDe.get(m.id); const k = c ? `c:${c.id}` : m.id; const a = agg.get(k) || { nome: nomeDe(m.id), antes: 0, depois: 0, item: m.item, conflito: false }; a.antes += m.antes; a.depois += m.depois; if (prop.conflitos.some((x) => x.id === m.id)) a.conflito = true; agg.set(k, a); });
    const linhas = [...agg.values()].filter((a) => Math.abs(a.antes - a.depois) > 0.005);
    const extra = (a) => {
      if (!a.conflito) return "";
      const it = a.item, cartao = it.cartao && (seed.cartoes || []).find((c) => c.id === it.cartao);
      const det = [it.vence ? `vence ${diaMes(it.vence)}` : "", cartao ? `mínimo ${money(cartao.minimo, true)}` : "", cartao && Number(cartao.apr) ? `juros ${String(cartao.apr).replace(".", ",")}% ao ano` : "", cartao && Number(cartao.multa) ? `multa ${money(cartao.multa, true)}` : "", it.estimativa ? "valor estimado" : ""].filter(Boolean).join(" · ");
      return `<span class="rv-conf"><span aria-hidden="true">⚠</span> Conflito: também tem prazo nesta ${PER}${det ? ` (${det})` : ""}</span>`;
    };
    const temCartao = prioridades.some((p) => p.tipo === "cartao");
    // Escolha manual: o que está no plano e pode passar para a próxima (inclusive despesas da semana)
    const candidatos = week.ordem.filter((i) => !i.travado && !ids.includes(i.id) && !i.adiado && !pagos[i.id] && (cover[i.id] || 0) > 0.005);
    const faltaPrio = r2(prioridades.reduce((a, p) => a + p.falta, 0));
    return `<div class="sheet-backdrop"><div class="sheet" id="rev-sheet" role="dialog" aria-modal="true" aria-labelledby="rev-tit">
      <div class="sheet-grip"></div>
      <h2 id="rev-tit">Revisar plano</h2>
      <ul class="rv-prio">${prioridades.map((p) => `<li><b>${esc(p.titulo)}</b><span>faltam ${money(p.falta, true)}</span></li>`).join("")}</ul>
      ${linhas.length ? `<p class="hint">Se eu aplicar, o dinheiro desta ${PER} muda assim:</p>
        <ul class="rv-lista">${linhas.map((a) => `<li class="${a.depois > a.antes ? "sobe" : "desce"}"><span class="rv-nome">${esc(a.nome)}${extra(a)}</span><span class="rv-val num">${money(a.antes, true)} <span aria-hidden="true">→</span><span class="sr-only">para</span> <b>${money(a.depois, true)}</b></span></li>`).join("")}</ul>`
        : `<p class="hint">Depois das despesas da semana (comida, casa), o plano já põe isso em primeiro.</p>`}
      ${prop.faltaPrioridade > 0.005 ? `<p class="aviso-falta" role="status">Mesmo assim faltam ${money(prop.faltaPrioridade, true)}. A conta continua na lista com o valor que falta.</p>` : linhas.length ? `<p class="ok-msg">Com essa ordem, a prioridade fica coberta ✓</p>` : ""}
      <div class="folha-acoes"><button class="btn" type="button" id="rv-cancelar">Cancelar</button>${linhas.length ? `<button class="btn primary" type="button" id="rv-aplicar">Aplicar</button>` : ""}</div>
      ${candidatos.length && faltaPrio > 0.005 ? `<details class="rv-escolha" ${linhas.length ? "" : "open"}><summary>Ou escolho eu o que passa para ${proxima}</summary>
        <fieldset class="vinculos"><legend class="sr-only">O que passa para ${proxima}</legend>
          ${candidatos.map((i) => `<label class="check-field"><input class="check" type="checkbox" name="liberar" value="${esc(i.id)}" data-v="${cover[i.id]}"><span><b>${esc(i.nome)}</b> <small>${money(cover[i.id], true)}${i.grupo === "vida" ? " · despesa da semana" : i.atrasado ? " · já atrasada" : ""}</small></span></label>`).join("")}
        </fieldset>
        <p class="sheet-total"><span>Liberado</span><b id="rv-liberado">${money(0, true)}</b></p>
        <p class="hint" id="rv-msg" aria-live="polite">Ainda faltam ${money(faltaPrio, true)}.</p>
        <button class="btn block" type="button" id="rv-escolha">Usar esta escolha</button>
      </details>` : ""}
      ${temCartao ? `<button class="link" type="button" id="rv-atrasar">Deixar o cartão atrasar ${PER_NESTA}</button>` : ""}
    </div></div>`;
  }

  // Reservar ou pagar um compromisso
  function folhaCompromisso() {
    const reg = ctx.regComp;
    const c = reg && compPorId.get(reg.id);
    if (!c) return "";
    const tipo = reg.tipo || "reserva";
    const sugerido = tipo === "reserva" ? (c.noPlano > 0.005 ? c.noPlano : c.falta) : r2(c.total - c.pago - c.agendado - c.reservado);
    const contasPg = contasCorrentes(state).map((b) => ({ id: b.id, label: b.banco }));
    return `<div class="sheet-backdrop"><form class="sheet" id="comp-sheet" role="dialog" aria-modal="true" aria-labelledby="cp-tit" novalidate>
      <div class="sheet-grip"></div>
      <h2 id="cp-tit">${esc(c.nome)}</h2>
      ${segmented({ name: "cp-tipo", label: "O que eu fiz", options: [{ id: "reserva", label: "Reservei" }, { id: "pagamento", label: "Paguei" }], value: tipo })}
      <p class="hint">${tipo === "reserva" ? "O dinheiro fica separado para este compromisso: sai do disponível, mas não conta como pago." : c.reservado > 0.005 ? `O que já estava reservado (${money(c.reservado, true)}) vira pagamento sem sair de novo.` : "Registro o que saiu da conta."}</p>
      <div class="fields">
        ${field({ id: "cp-valor", label: tipo === "reserva" ? "Quanto reservei" : "Quanto saiu agora", value: sugerido.toFixed(2), prefix: simbolo() })}
        ${field({ id: "cp-data", label: "Data", type: "date", value: hojeISO })}
        ${contasPg.length > 1 ? select({ id: "cp-banco", label: tipo === "reserva" ? "Está em" : "Saiu de", options: contasPg, value: bancoDoItem(state, c.ids[0]) }) : ""}
      </div>
      <div class="folha-acoes"><button class="btn" type="button" id="cp-cancelar">Cancelar</button><button class="btn primary" type="submit">${tipo === "reserva" ? "Reservar" : "Paguei"}</button></div>
    </form></div>`;
  }

  // =========================================================
  // Comportamento
  // =========================================================
  bindWeekNav(root, ctx);
  // Vindo da Home: abre direto na seção pedida
  const alvoSub = ctx.sub === "atrasadas" ? "tit-atrasadas" : ctx.sub === "semana" ? "tit-semana" : null;
  if (alvoSub && !ctx.pagarItem && ctx.subFeito !== location.pathname) {
    ctx.subFeito = location.pathname;
    if (ctx.sub === "atrasadas") { const d = root.querySelector("#sec-atrasadas"); if (d) d.open = true; }
    const h = root.querySelector(`#${alvoSub}`) || root.querySelector("#tit-semana");
    if (h) requestAnimationFrame(() => { h.scrollIntoView({ block: "start" }); h.focus({ preventScroll: true }); });
  }
  bindEntradasHoje(root, ctx, iso);
  root.querySelectorAll("[data-abrir-sec]").forEach((a) => (a.onclick = () => { ctx.openSec = a.dataset.abrirSec; }));
  ["salario", "lyft", "extras"].forEach((id) => {
    const el = root.querySelector(`#${id}`);
    if (!el || el.readOnly) return;
    el.addEventListener("input", (e) => { state.renda[iso] = { ...(state.renda[iso] || {}), [id]: e.target.value }; persist(); ctx.rerender({ focus: id }); });
  });
  root.querySelectorAll("[data-porbanco]").forEach((el) => el.addEventListener("input", (e) => {
    const atual = state.renda[iso] || {};
    state.renda[iso] = { ...atual, porBanco: { ...(atual.porBanco || {}), [el.dataset.porbanco]: e.target.value } };
    persist(); ctx.rerender({ focus: el.id });
  }));

  // Dobras: fechadas ao abrir a página; lembram se abri nesta semana (enquanto o app está aberto)
  root.querySelectorAll("details[data-dobra]").forEach((d) => d.addEventListener("toggle", () => {
    if (!d.isConnected) return;
    ctx.hojeAberto = { ...(ctx.hojeAberto || {}), [iso]: { ...(((ctx.hojeAberto || {})[iso]) || {}), [d.dataset.dobra]: d.open } };
  }));
  // Adicionar: fecha o menu ao escolher
  const add = root.querySelector(".add-menu");
  if (add) add.querySelectorAll("[data-cadastro]").forEach((b) => b.addEventListener("click", () => { add.open = false; }));

  const marcar = (chave, id, on) => {
    const m = { ...((state[chave] || {})[iso] || {}) };
    if (on) m[id] = true; else delete m[id];
    state[chave] = { ...(state[chave] || {}), [iso]: m };
  };
  const salvar = (msg) => { persist(); if (msg) toast(msg); ctx.rerender(); };
  root.querySelectorAll("[data-incluir]").forEach((b) => (b.onclick = () => { marcar("incluidos", b.dataset.incluir, true); marcar("adiados", b.dataset.incluir, false); salvar("Incluída nesta semana"); }));
  root.querySelectorAll("[data-tirar]").forEach((b) => (b.onclick = () => { marcar("incluidos", b.dataset.tirar, false); salvar("Saiu do plano desta semana"); }));
  root.querySelectorAll("[data-voltar]").forEach((b) => (b.onclick = () => { marcar("adiados", b.dataset.voltar, false); salvar("De volta para esta semana"); }));
  root.querySelectorAll("[data-pagar-item]").forEach((b) => (b.onclick = () => { ctx.pagarItem = b.dataset.pagarItem; ctx.pagarFora = true; ctx.rerender(); }));
  root.querySelectorAll("[data-confirmar]").forEach((el) => el.addEventListener("change", () => {
    const id = el.dataset.confirmar, p = (state.pagos[iso] || {})[id];
    if (p && typeof p === "object") { state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, agendado: false } }; salvar("Pagamento confirmado ✓"); }
  }));

  // Tocar na conta abre os detalhes (a caixinha e a alça têm alvo próprio)
  const abrirDetalhe = (id) => { ctx.detalhe = id; ctx.rerender(); };
  root.querySelectorAll("[data-abrir]").forEach((b) => (b.onclick = () => abrirDetalhe(b.dataset.abrir)));
  root.querySelectorAll(".ct-linha").forEach((li) => li.addEventListener("click", (e) => {
    if (e.target.closest(".pl-ctrl, .pl-alca, .ct-abrir")) return;
    const b = li.querySelector("[data-abrir]"); if (b) abrirDetalhe(b.dataset.abrir);
  }));

  // Organizar: mostra as alças; arrastar (segurar ~500 ms) ou ↑/↓ na alça
  const org = root.querySelector("#organizar");
  if (org) org.onclick = () => { ctx.organizar = { ...(ctx.organizar || {}), [iso]: !organizar }; ctx.rerender(); requestAnimationFrame(() => document.querySelector("#organizar")?.focus()); };
  const os = root.querySelector("#ordem-sugerida");
  if (os) os.onclick = () => { if (state.ordem) delete state.ordem[iso]; if (state.adiados) delete state.adiados[iso]; salvar("Ordem sugerida de volta"); };
  // Mudar a ordem (só desta semana). Uma linha de compromisso leva todas as partes juntas.
  const idsDaLinha = (id) => { const c = compDe.get(id); return c ? c.ids : [id]; };
  function reordenar(id, antesDe) {
    const mover = idsDaLinha(id);
    const lista = week.ordem.filter((i) => !i.travado).map((i) => i.id).filter((x) => !mover.includes(x));
    // Antes de uma linha de compromisso: antes da primeira parte dela que ainda está aberta
    const k = antesDe ? Math.min(...idsDaLinha(antesDe).map((x) => lista.indexOf(x)).filter((x) => x >= 0), Infinity) : -1;
    lista.splice(k >= 0 && k !== Infinity ? k : lista.length, 0, ...mover);
    state.ordem = { ...(state.ordem || {}), [iso]: lista };
  }
  const focarAlca = (id) => requestAnimationFrame(() => document.querySelector(`[data-alca="${CSS.escape(id)}"]`)?.focus());
  if (organizar) ativarArrastar(root.querySelector("#sec-semana .ct-lista"), {
    aoSoltar: (id, antesDe) => { reordenar(id, antesDe); salvar("Ordem salva para esta semana"); },
    aoMoverTeclado: (id, delta) => {
      const vis = [...root.querySelectorAll("#sec-semana .ct-lista [data-alca]")].map((b) => b.dataset.alca);
      const k = vis.indexOf(id), para = k + delta;
      if (k < 0 || para < 0 || para >= vis.length) return;
      reordenar(id, delta < 0 ? vis[para] : vis[para + 1] || null);
      persist(); ctx.rerender(); focarAlca(id);
      toast(`Posição ${para + 1} de ${vis.length}`);
    },
  });

  // Folhas: fechar com o fundo, Esc ou Cancelar
  const ligarFolha = (sel, fechar) => {
    const f = root.querySelector(sel);
    if (!f) return null;
    f.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
    f.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    return f;
  };

  // Detalhes
  const det = ligarFolha("#det-sheet", () => { const id = ctx.detalhe; ctx.detalhe = null; ctx.rerender(); document.querySelector(`[data-abrir="${CSS.escape(id)}"]`)?.focus(); });
  if (det) {
    const id = ctx.detalhe;
    det.querySelectorAll("[data-dt]").forEach((b) => (b.onclick = () => {
      const a = b.dataset.dt;
      ctx.detalhe = null;
      if (a === "fechar") return ctx.rerender();
      if (id.startsWith("c:")) {
        if (a === "reservar" || a === "pagar-comp") { ctx.regComp = { id: id.slice(2), tipo: a === "reservar" ? "reserva" : "pagamento" }; return ctx.rerender(); }
        if (a === "revisar") { ctx.revisar = true; return ctx.rerender(); }
        return ctx.rerender();
      }
      if (a === "pagar") { ctx.pagarItem = id; ctx.pagarFora = false; return ctx.rerender(); }
      if (a === "confirmar" || a === "cancelar-agendamento") {
        const p = (state.pagos[iso] || {})[id];
        if (a === "confirmar") state.pagos[iso] = { ...state.pagos[iso], [id]: { ...p, agendado: false } };
        else { const pg = { ...state.pagos[iso] }; delete pg[id]; state.pagos[iso] = pg; removeMov(state, `pg:${iso}:${id}`); state.avulsos = (state.avulsos || []).filter((x) => x.id !== id); }
        return salvar(a === "confirmar" ? "Pagamento confirmado ✓" : "Agendamento cancelado");
      }
      if (a === "desfazer") { const pg = { ...state.pagos[iso] }; delete pg[id]; state.pagos[iso] = pg; removeMov(state, `pg:${iso}:${id}`); return salvar("Pagamento desfeito"); }
      if (a === "devolver") { marcar("incluidos", id, false); return salvar(`Voltou para ${proxima}`); }
      if (a === "adiar" || a === "voltar") { marcar("adiados", id, a === "adiar"); return salvar(a === "adiar" ? `Passei para ${proxima}` : "De volta para esta semana"); }
      if (a === "topo") { const prim = pendentes.find((e) => (e.comp ? e.comp.ids[0] : e.item.id) !== id && !(e.item && e.item.travado)); reordenar(id, prim ? (prim.comp ? prim.comp.ids[0] : prim.item.id) : null); return salvar("Vai ser paga primeiro"); }
      if (a === "posicao") {
        const v = det.querySelector("#mv-pos").value;
        const posicoes = pendentes.filter((e) => !e.comp && !e.item.travado).map((e) => e.item);
        const alvoP = v === "fim" ? null : posicoes[Number(v)];
        if (!alvoP || alvoP.id !== id) {
          const k = posicoes.findIndex((x) => x.id === id);
          // Indo para baixo: fica logo depois da escolhida
          const antes = !alvoP ? null : Number(v) > k ? (posicoes[Number(v) + 1] || {}).id || null : alvoP.id;
          reordenar(id, antes);
          return salvar("Ordem mudada");
        }
        return ctx.rerender();
      }
      ctx.rerender();
    }));
    det.querySelector("[data-dt]").focus();
  }

  // Prioridade → Revisar plano
  const ra = root.querySelector("#revisar-abrir");
  if (ra) ra.onclick = () => { ctx.revisar = true; ctx.rerender(); };
  const rev = ligarFolha("#rev-sheet", () => { ctx.revisar = false; ctx.rerender(); document.querySelector("#revisar-abrir")?.focus(); });
  if (rev) {
    rev.querySelector("#rv-cancelar").onclick = () => { ctx.revisar = false; ctx.rerender(); };
    const ap = rev.querySelector("#rv-aplicar");
    if (ap) ap.onclick = () => {
      const prop = proporPlano(week, efetiva.valor, prioridades.flatMap((p) => p.ids));
      state.ordem = { ...(state.ordem || {}), [iso]: prop.ordem };
      ctx.revisar = false;
      salvar(prop.faltaPrioridade > 0.005 ? `Plano aplicado · ainda faltam ${money(prop.faltaPrioridade, true)}` : "Plano aplicado ✓");
    };
    // Escolha manual: soma o que libera; usar = passa para a próxima e põe as prioridades no topo
    const faltaPrio = r2(prioridades.reduce((a, p) => a + p.falta, 0));
    const soma = () => [...rev.querySelectorAll('input[name="liberar"]:checked')].reduce((a, x) => a + Number(x.dataset.v), 0);
    rev.addEventListener("change", (e) => {
      if (e.target.name !== "liberar") return;
      const lib = soma(), resta = faltaPrio - lib;
      rev.querySelector("#rv-liberado").textContent = money(lib, true);
      rev.querySelector("#rv-msg").textContent = resta > 0.005 ? `Ainda faltam ${money(resta, true)}.` : "Dá para cobrir a prioridade ✓";
    });
    const esc2 = rev.querySelector("#rv-escolha");
    if (esc2) esc2.onclick = () => {
      const lib = soma();
      [...rev.querySelectorAll('input[name="liberar"]:checked')].forEach((x) => marcar("adiados", x.value, true));
      const prio = prioridades.flatMap((p) => p.ids);
      const resto = week.ordem.filter((i) => !i.travado).map((i) => i.id).filter((id) => !prio.includes(id));
      state.ordem = { ...(state.ordem || {}), [iso]: [...prio, ...resto] };
      ctx.revisar = false;
      salvar(lib + 0.005 >= faltaPrio ? "Novo plano: a prioridade fica coberta ✓" : "Novo plano salvo (ainda falta dinheiro)");
    };
    const at = rev.querySelector("#rv-atrasar");
    if (at) at.onclick = () => {
      prioridades.filter((p) => p.tipo === "cartao").forEach((p) => marcar("adiados", p.id, true));
      ctx.revisar = false; salvar(`Cartão passou para ${proxima} (vai atrasar)`);
    };
    (rev.querySelector("#rv-aplicar") || rev.querySelector("#rv-cancelar")).focus();
  }

  // Compromisso: caixinha da linha abre "Reservei / Paguei"; desmarcar desfaz o desta semana
  root.querySelectorAll("[data-comp]").forEach((el) => el.addEventListener("change", () => {
    const c = compPorId.get(el.dataset.comp);
    if (el.checked) { el.checked = false; ctx.regComp = { id: c.id, tipo: "reserva" }; return ctx.rerender(); }
    const pg = { ...(state.pagos[iso] || {}) };
    c.ids.forEach((id) => delete pg[id]);
    state.pagos[iso] = pg;
    salvar("Desfeito");
  }));
  const cs = ligarFolha("#comp-sheet", () => { ctx.regComp = null; ctx.rerender(); });
  if (cs) {
    cs.querySelector("#cp-cancelar").onclick = () => { ctx.regComp = null; ctx.rerender(); };
    cs.querySelectorAll('input[name="cp-tipo"]').forEach((x) => x.addEventListener("change", () => { ctx.regComp = { ...ctx.regComp, tipo: x.value }; ctx.rerender(); }));
    cs.addEventListener("submit", (e) => {
      e.preventDefault();
      const c = compPorId.get(ctx.regComp.id);
      const valor = Number(String(cs.querySelector("#cp-valor").value).replace(",", "."));
      if (!(valor > 0)) { cs.querySelector("#cp-valor").focus(); return toast("Digite um valor"); }
      const data = cs.querySelector("#cp-data").value || hojeISO;
      const banco = cs.querySelector("#cp-banco") ? cs.querySelector("#cp-banco").value : contaPrincipal(state);
      registrarCompromisso(state, iso, c, { tipo: ctx.regComp.tipo || "reserva", valor, data, banco });
      const tipo = ctx.regComp.tipo || "reserva";
      ctx.regComp = null;
      salvar(tipo === "reserva" ? `Reservado ${money(valor, true)}` : `Pagamento de ${money(valor, true)} registrado`);
    });
    cs.querySelector("#cp-valor").focus();
  }

  // Fechar semana: o que faltou já vai para a próxima; abro a próxima
  const fs = root.querySelector("#fechar-semana");
  if (fs) fs.onclick = () => {
    if (!fs.dataset.confirma) {
      fs.dataset.confirma = "1";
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

  // Marcar: abre a confirmação (valor + juros). Desmarcar: desfaz na hora.
  root.querySelectorAll("[data-pago]:not([disabled])").forEach((el) => el.addEventListener("change", () => {
    const id = el.dataset.pago;
    if (el.checked) { el.checked = false; ctx.pagarItem = id; ctx.pagarFora = false; return ctx.rerender(); }
    const resto = { ...(state.pagos[iso] || {}) };
    delete resto[id];
    state.pagos[iso] = resto;
    removeMov(state, `pg:${iso}:${id}`);
    salvar();
  }));

  const sheet = ligarFolha("#pay-sheet", () => { ctx.pagarItem = null; ctx.pagarFora = false; ctx.rerender(); });
  if (sheet) {
    const item = porId.get(ctx.pagarItem);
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
      const reg = { valor, juros, data, quitado, banco, ts: Date.now(), nome: item.nome, ...(data > toISO(new Date()) ? { agendado: true } : {}) };
      if (item.grupo === "colchao") reg.para = contaDoGuardar(state, item).id;
      const origEl = sheet.querySelector("#pg-orig");
      if (origEl && Number(origEl.value) > 0) { reg.moeda = item.moeda; reg.valorMoeda = Number(origEl.value); aprender(state, item.moeda, reg.valorMoeda, valor); }
      state.pagos[iso] = { ...(state.pagos[iso] || {}), [item.id]: reg };
      if (item.cartao) addMov(state, { id: `pg:${iso}:${item.id}`, cartao: item.cartao, tipo: "pagamento", valor, semana: iso, desc: item.nome, data });
      ctx.pagarItem = null; ctx.pagarFora = false;
      salvar();
    });
    sheet.querySelector("#pg-valor").focus();
  }
}
