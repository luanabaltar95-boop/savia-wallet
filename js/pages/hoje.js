import { syncNote } from "../core/sync.js";
// =========================================================
// PÁGINA HOJE — em poucos segundos: quanto tenho agora, o que precisa
// de atenção e o que fazer a seguir.
//   1. Dinheiro previsto do ciclo + barra (já pago · planejado · livre). Entradas recolhidas;
//      saldo real dos bancos discreto (não entra na conta). Sem "Falta cobrir" (core/ciclo.js).
//   2. Precisa de atenção: vence antes do próximo pagamento e não tem dinheiro garantido
//      (por inteiro, mínimo de cartão, essencial, conta do ciclo) → "Encontrar uma solução".
//   3. Uma lista só: contas pendentes (tocar abre detalhes e ações; a caixinha
//      marca). Organizar mostra as alças. Adicionar: conta avulsa, gasto, cartão.
//   4. Recolhidas: Pagas · Atrasadas · Próxima semana.
//   PE-003: Precisa de atenção recolhida (contagem + urgentes visíveis); Organizar move entre
//   ciclos (arrastar ~500 ms ou tocar e escolher o destino), traz contas futuras, substitui,
//   desfaz e restaura as sugestões (core/planoManual.js). Pagamento processando e devolvido
//   (core/estadoPagamento.js, core/devolucoes.js, folha em devolucaoFolha.js).
// Período fechado: hojeFechada.js.
// =========================================================
import { buildWeek, allocate, rendaDa, rendaEfetiva, lyftDa, restante, pagamento, ehAgendado } from "../core/plan.js";
import { ajudaDa } from "../core/juntas.js";
import { carteiraVazia } from "./home.js";
import { poupanca, vaiParaPoupanca } from "../core/destino.js";
import { contaDestino } from "../core/objetivo.js";
import { recebidoDa } from "../core/receber.js";
import { addMov, removeMov } from "../core/config.js";
import { toISO, fromISO, addDays, semanaAberta, getCiclo, pagamentoSeguinte, weekDays, contasNoDia } from "../core/calendar.js";
import { money, diaMes, simbolo, numero, periodoCurto } from "../core/format.js";
import { card, field, select, linhaConta, linhaFin, segmented, esc, toast, barraPlano } from "../components/ui.js";
import { ICO, icoCat, iconeDaConta, ICO_SEC } from "../components/icones.js";
import { secaoHtml, ligarSecoes } from "../components/secao.js";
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
import { classificarCiclo, distribuicao } from "../core/ciclo.js";
import * as PM from "../core/planoManual.js";
import { estadoPagamento, ROTULO, confirmarSaida, registroDePagamento } from "../core/estadoPagamento.js";
import { folhaPagamentoHtml, ligarFolhaPagamento, lerFolha } from "./pagamentoFolha.js";
import { impactoDoPagamento, automaticosDaSemana, disponivelParaUsar } from "../core/protecao.js";
import { resumoCicloHtml, bancoLinhaHtml, bancoAvisosHtml, extDoBanco, animarResumo, ligarEntradasResumo } from "./hojeResumo.js";
import { folhaPerguntaHtml, ligarPergunta, RESULTADO } from "../components/perguntaSaldo.js";
import { orcamentoDoCiclo, livreAposPlanejamento } from "../financeiro/orcamento.js";
import { confirmar as confirmarEntrada, regraNova } from "../core/entradas.js";
import { ativarDeslizar } from "../components/deslizar.js";
import { devolucoesDe, devolvivel, devolvidoAoCaixa, taxasDevolucao, desfazerDevolucao } from "../core/devolucoes.js";
import { totalSaindo } from "../core/saldo.js";
import { folhaDevolucaoHtml, bindDevolucao } from "./devolucaoFolha.js";
import { disponivel as bancoConectadoDisponivel, podeTerBancos } from "../integracao/servico.js";
import { carregarBancos } from "./bancosConectados.js";
import { pendentesDeConferir } from "./conferirMovimentos.js";

const r2 = (v) => Math.round(v * 100) / 100;
const MOTIVO_TXT = { saldo: "saldo insuficiente", recusado: "recusado pelo banco", cancelado: "cancelado", outro: "outro motivo", nao_sei: "motivo não informado" };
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
  // Ciclo novo (contas no dia do pagamento): "Ciclo de 11 a 17 dez" = do pagamento até a véspera do próximo
  // PE-004.4: "25 – 31 dezembro" · "Recebimento · 25 dez"
  const rotulo = contasNoDia(payday) ? periodoCurto(payday, addDays(pagamentoSeguinte(payday), -1)) : periodoCurto(inicioSemana(payday), payday);
  const subRotulo = `Recebimento · ${diaMes(payday)}`;

  ctx.isoVisto = iso;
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

  // ---- Classificação do ciclo: no plano, precisa de atenção, próximos ciclos, pendências anteriores ----
  const cls = classificarCiclo(seed, state, payday, hojeISO);
  const TIT = { compromisso: (x) => `${x.nome} · Pagar por inteiro até ${diaMes(x.vence)}`, cartao: (x) => `${nomeCurto(x.nome)} · Pagar o mínimo${x.vence ? ` até ${diaMes(x.vence)}` : ""}`,
    essencial: (x) => `${x.nome} · Não pode atrasar${x.vence ? ` · ${diaMes(x.vence)}` : ""}`, conta: (x) => `${x.nome}${x.vence ? ` · vence ${diaMes(x.vence)}` : ""}` };
  const prioridades = cls.atencao.map((x) => ({ ...x, nome: x.tipo === "cartao" ? nomeCurto(x.nome) : x.nome, titulo: TIT[x.tipo](x) }));

  // ---- Lista da semana: linhas e compromissos (uma linha só por compromisso) ----
  // Antecipada (trouxe de um ciclo futuro) fica na lista mesmo sem dinheiro: foi decisão minha
  const naLista = (i) => !i.adiado && (i.grupo === "vida" || i.travado || i.incluido || !!i.antecipadoDe || !!pagos[i.id] || (cover[i.id] || 0) > 0.005);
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
  // PE-004.4: sem modo Organizar; reorganizar é segurar e arrastar na própria lista
  const organizar = false;
  const organizarLista = organizar;
  const minhaOrdem = !!((state.ordem || {})[iso] || []).length || Object.keys((state.adiados || {})[iso] || {}).length > 0;
  const desfazerAqui = ctx.desfazer && ctx.desfazer.iso === iso ? ctx.desfazer : null;
  const pp = poupanca(state);
  const nomeBanco = (id) => ((state.bancos || []).find((b) => b.id === id) || {}).banco || "";

  // Segunda linha: só o dado mais útil (e "estimativa" quando o valor não é certo)
  const subDe = (i) => {
    const info = infoDe(i), cabe = (cover[i.id] || 0) > 0.005;
    const est = i.estimativa ? " · estimativa" : "";
    if (agendadaDe(i) || (info && info.agendado === true)) {
      const ep = estadoPagamento(state, iso, i.id, hojeISO);
      if (ep.estado === "processando") return [`processando${nomeBanco(info.banco) ? ` · ${nomeBanco(info.banco)}` : ""}`, ""];
      if (ep.estado === "agendado") return [`agendada para ${diaMes(info.data)}`, ""];
    }
    if (info && !info.reserva) {
      const dvs = devolucoesDe(state, iso, i.id);
      if (dvs.length) { const d = dvs[dvs.length - 1]; return [`${d.total ? "devolvido" : `${money(d.valor, true)} devolvido`} · ${d.destino === "proximo" ? `volta em ${diaMes(fromISO(d.isoDestino))}` : d.destino === "este" ? "de volta ao plano" : "para organizar"}`, "terra"]; }
    }
    if (info) return [info.reserva ? "reservado" : info.data ? `paga em ${diaMes(info.data)}` : "paga", ""];
    if (i.debito) return [nomeBanco(i.debito) ? `sai sozinho · ${nomeBanco(i.debito)}` : "sai sozinho", ""];
    if (!cabe && !i.incluido && i.grupo !== "vida") return ["não cabe no que entra agora", "warn"];
    if (cabe && cover[i.id] < i.valor - 0.005) return [`${money(cover[i.id], true)} agora · resto ${proxima === "o próximo mês" ? "no próximo mês" : "na próxima"}`, "warn"];
    if (i.atrasado) return [`${i.vence ? `venceu ${diaMes(i.vence)}` : ""}${i.incluido ? `${i.vence ? " · " : ""}incluída nesta semana` : ""}${est}`.replace(/^ · /, ""), "terra"];
    if (i.detalhe) return [maiuscula(i.detalhe) + est, ""];
    if (i.grupo === "colchao") return [`→ ${contaDoGuardar(state, i).banco}`, ""];
    if (vaiParaPoupanca(i, payday)) return [`→ ${pp.banco}`, ""];
    if (i.vence && i.acao === "pagar") return [`vence ${diaMes(i.vence)}${est}`, ""];
    return [est.slice(3), ""];
  };
  const estadoDe = (i) => agendadaDe(i) || pagaDe(i) ? ROTULO[estadoPagamento(state, iso, i.id, hojeISO).estado] || ["Paga", "ok"]
    : i.debito ? ["Automático", "lilac"] : i.atrasado ? ["Atrasada", "terra"] : i.acao === "guardar" ? ["Guardar", "lilac"] : i.grupo === "vida" ? ["Para usar", ""] : ["A pagar", ""];
  const valorDe = (i) => { const info = infoDe(i); return info && info.valor != null ? Number(info.valor) + (Number(info.juros) || 0) : (cover[i.id] || 0) > 0.005 ? cover[i.id] : i.valor; };
  // Ícone: categoria da conta; sem categoria, o tipo (cartão, despesa da semana, guardar)
  const iconeDe = (i) => (i.grupo === "colchao" || i.acao === "guardar" ? ICO.estrela : iconeDaConta({ nome: i.nome, categoria: i.categoria, cartao: !!i.cartao, grupo: i.grupo }));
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
    const idE = esc(i.id);
    // PE-004.4: deslizar revela; nenhum botão paga sozinho (Já paguei abre a folha e pede a data)
    const ac = (k, rot) => ({ rot: `${ICO_SEC[k === "japaguei" ? "check" : k === "corrigir" ? "editar" : k]}<span>${rot}</span>`, data: `data-rap="${k}" data-rap-id="${idE}"`, k });
    const acoes = !ag && !pg
      ? [...(!i.travado ? [ac("priorizar", "Priorizar"), ac("adiar", "Adiar")] : []), ...(!i.debito ? [ac("japaguei", "Já paguei")] : []), ac("editar", "Editar")]
      : [ac("detalhes", "Detalhes"), ...(devolvivel(state, iso, i.id) > 0.005 ? [ac("devolucao", "Devolução")] : []), ac("corrigir", "Corrigir")];
    return linhaConta({
      id: i.id, nome: i.nome, sub, subCls, valor: numero(valorDe(i)), estado: estadoDe(i), done: pg, organizar, alca: !i.travado, n: ++pos, icone: iconeDe(i),
      acoes, segurar: !ag && !pg && !i.travado, tipo: `${ag ? "proc" : ""}${i.id === recem ? " recem" : ""}`,
      input: ag ? `<input class="check" type="checkbox" data-confirmar="${esc(i.id)}" aria-label="${esc(i.nome)}: ${estadoPagamento(state, iso, i.id, hojeISO).estado === "processando" ? "processando" : "agendada"}. Marcar para confirmar que saiu da conta">`
        : i.debito && !pg ? "" : `<input class="check" type="checkbox" data-pago="${esc(i.id)}" ${pg ? "checked" : ""} aria-label="${pg ? `${esc(i.nome)}: paga. Desmarcar para desfazer` : `Marcar ${esc(i.nome)} como pago`}">`,
    });
  };

  // ---- Atrasadas e próxima semana (recolhidas) ----
  const atrasados = cls.anteriores;
  const totalAtr = cls.totalAnteriores;
  const linhaAtrasada = (i) => {
    // "Já no plano" só quando o plano cobre tudo; coberta em parte ainda pode ser incluída inteira
    const no = naLista(i) && (i.incluido || falta(i) <= 0.005);
    // PE-004.5: mesma linha financeira do app; no plano = só o selo (+ "Tirar" se fui eu que incluí)
    return linhaFin({
      icone: iconeDe(i), nome: i.nome, sub: i.vence ? `venceu ${diaMes(i.vence)}` : "atrasada", subCls: "terra", valor: numero(i.valor), cls: "at-linha",
      selo: no ? `<span class="selo-st ok">${ICO_SEC.check}No plano</span>` : "",
      acoes: no ? (i.incluido ? `<button class="btn mini alt" type="button" data-tirar="${esc(i.id)}">Tirar</button>` : "")
        : `<button class="btn mini sec" type="button" data-incluir="${esc(i.id)}">${ICO_SEC.priorizar}Incluir no plano</button><button class="btn mini alt" type="button" data-pagar-item="${esc(i.id)}">${ICO_SEC.check}Já paguei</button>`,
    });
  };
  // Organizar: o que está fora do plano e pode entrar (adiadas, pendências, contas dos próximos 2 ciclos)
  const ciclosProx = PM.ciclosSeguintes(payday, 4);
  const fora = [];
  {
    const vistosF = new Set();
    const addF = (f) => { if (!vistosF.has(f.id)) { vistosF.add(f.id); fora.push(f); } };
    [...cls.atencao.filter((x) => x.adiadoPorMim && x.item).map((x) => x.item), ...cls.proximos.filter((f) => f.item && f.item.adiado).map((f) => f.item)]
      .forEach((i) => addF({ id: i.id, tipo: "ciclo", nome: i.nome, valor: falta(i), sub: `passei para depois${i.vence ? ` · vence ${diaMes(i.vence)}` : ""}` }));
    cls.anteriores.filter((i) => !naLista(i)).forEach((i) => addF({ id: i.id, tipo: "anterior", nome: i.nome, valor: Number(i.valor) || 0, sub: `atrasada${i.vence ? ` · venceu ${diaMes(i.vence)}` : ""}` }));
    PM.futuras(seed, state, payday, 2).forEach((f) => addF({ id: f.chave, tipo: "futura", itemId: f.id, deIso: f.deIso, nome: f.nome, valor: f.valor, sub: `ciclo de ${diaMes(f.dePayday)}${f.vence ? ` · vence ${diaMes(f.vence)}` : ""}` }));
  }
  const foraPorId = new Map(fora.map((f) => [f.id, f]));
  const ROT_FORA = { ciclo: "Fora", anterior: "Atrasada", futura: "Futura" };
  const linhaFora = (f) => linhaConta({ id: f.id, nome: f.nome, sub: f.sub, subCls: f.tipo === "anterior" ? "terra" : "", valor: numero(f.valor), estado: [ROT_FORA[f.tipo], f.tipo === "anterior" ? "terra" : ""], organizar: true, alca: true, n: "", icone: "" });

  // Fora do plano atual: próximos ciclos (datas depois do próximo pagamento, adiadas, opcionais)
  const fica = cls.proximos;
  const totalFica = cls.totalProximos;
  const linhaFica = (f) => {
    if (f.comp) {
      const c = f.comp, antes = c.integral && c.vence && c.vence < pagamentoSeguinte(payday);
      return linhaFin({ icone: ICO_SEC.proximos, nome: c.nome, sub: antes ? `prazo ${diaMes(c.vence)} vem antes do próximo dinheiro` : `até ${diaMes(c.vence)}`, subCls: antes ? "warn" : "", valor: numero(f.valor),
        acoes: `<button class="btn mini alt" type="button" data-abrir="c:${esc(c.id)}">${ICO_SEC.detalhes}Ver</button>` });
    }
    const i = f.item;
    const sit = i.adiado ? "passei para a próxima" : i.atrasado ? "atrasada" : (cover[i.id] || 0) > 0.005 ? "o resto" : i.vence ? `vence ${diaMes(i.vence)}` : "";
    return linhaFin({ icone: iconeDe(i), nome: i.nome, sub: sit, valor: numero(f.valor),
      acoes: i.adiado ? `<button class="btn mini sec" type="button" data-voltar="${esc(i.id)}">${ICO_SEC.priorizar}Incluir no plano</button>` : `<button class="btn mini alt" type="button" data-pagar-item="${esc(i.id)}">${ICO_SEC.check}Já paguei</button>` });
  };
  const aberto = ((ctx.hojeAberto || {})[iso]) || {};
  // PE-004.4: seções secundárias dentro de um único cartão (.sec-grupo), cada uma recolhida,
  // com ícone da mesma família (ICO_SEC), mesmo tamanho e fundo
  // PE-004.5: todas as seções secundárias usam o mesmo componente (components/secao.js)
  const dobra = (id, titulo, qtd, total, corpo, cls = "", ic = "pagas", aviso = "", tom = "") =>
    secaoHtml({ id, icone: ICO_SEC[ic], titulo, qtd, total, corpo, aberto: !!aberto[id], cls: `sec-dobra sec-item ${cls}`, aviso, tom });
  const nContasTxt = (n) => `${n} ${n === 1 ? "conta" : "contas"}`;

  // ---- Topo: dinheiro da semana ----
  const aPagarPlano = r2(pendentes.reduce((a, e) => a + (e.comp ? e.partes.reduce((s, p) => s + (infoDe(p) ? 0 : cover[p.id] || 0), 0) : infoDe(e.item) ? 0 : cover[e.item.id] || 0), 0));
  const ent = usaEntradas(state, iso) ? entradasLinhas(ctx, iso) : { html: "" };
  const lyftSolto = usaEntradas(state, iso) ? renda - entradasTotal(ctx, iso) - totalAvulsas(state, iso) - (Number(r.extras) || 0) - ajuda - receb.valor : 0;
  const comp = (rot, v, sinal = "", exp = "", k = "") => `<div class="${k}"><dt>${rot}${exp ? `<small>${exp}</small>` : ""}</dt><dd class="num">${sinal}${money(Math.abs(v), true)}</dd></div>`;
  // Dinheiro previsto do ciclo (recebido + a receber) e para onde ele vai. Não é saldo do banco.
  const dist0 = distribuicao(din.previsto, r2(din.saiu + din.agendado + din.reservado), aPagarPlano);
  // FC-001 (F5): gasto dentro do orçamento não mexe no livre; excedente e gasto fora do plano (no débito) mexem
  const orc = regraNova(state, iso) ? orcamentoDoCiclo(seed, state, iso, { planejadoDe: (o) => (week.items.find((i) => i.id === o.id) || {}).valor }) : null;
  const dist = orc ? { ...dist0, ...livreAposPlanejamento(dist0, orc) } : dist0;
  // Saldo real dos bancos (conferido + movimentos registrados): mesmo número da Home e de Bancos
  const rec = recursos(seed, state, semanaAberta(state));
  const temBanco = contasCorrentes(state).length > 0;
  // Processando: o banco ainda mostra o dinheiro, mas ele não está livre
  const saindo = r2(contasCorrentes(state).reduce((a, b) => a + totalSaindo(state, b.id), 0));
  const bancosTxt = !temBanco || rec.saldoFonte === "pendente" ? "" : `${rec.saldo < 0 ? "− " : ""}${money(Math.abs(rec.saldo), true)}${rec.saldoFonte === "estimativa" ? " · parte a conferir" : ""}`;
  const voltou = devolvidoAoCaixa(state, iso), taxaDv = taxasDevolucao(state, iso);
  // B5 (preview/demonstração): quantos movimentos do banco esperam minha decisão. Só lê o Supabase.
  if (podeTerBancos()) carregarBancos(ctx); // só carrega se o servidor liberou esta pessoa
  let nConferir = 0;
  try { nConferir = bancoConectadoDisponivel() ? pendentesDeConferir(ctx) : 0; } catch { nConferir = 0; }
  const composicao = [
    comp("Dinheiro previsto", din.previsto, "", efetiva.previsao ? "previsão: recebido + a receber" : "recebido + a receber"),
    comp("Já pago", din.saiu, "− ", "pagamentos marcados, com juros"),
    din.agendado > 0.005 ? comp("Agendado", din.agendado, "− ", "sai na data marcada") : "",
    din.reservado > 0.005 ? comp("Reservado", din.reservado, "− ", "separado para compromissos") : "",
    comp("Planejado", aPagarPlano, "− ", "contas do plano ainda abertas"),
    orc && orc.reduzLivre > 0.005 ? comp("Gastos além do plano", orc.reduzLivre, "− ", "acima do orçamento ou fora dele, no débito") : "",
    orc && din.gastos > 0.005 ? comp("Gastos do ciclo no débito", din.gastos, "", "já saíram do que recebi; dentro do orçamento não mudam o livre", "obs") : "",
    dist.passa > 0.005 ? comp("Passa do previsto", dist.passa, "− ", "o que já está comprometido é maior que o previsto", "total") : comp("Livre", dist.livre, "", "sem destino ainda", "total"),
    din.aReceber > 0.005 ? comp("Ainda não recebido", din.aReceber, "", "já está no plano, mas ainda não caiu na conta", "obs") : "",
    cls.totalAtencao > 0.005 ? comp("Precisa de atenção", cls.totalAtencao, "", "vence antes do próximo pagamento, sem dinheiro no plano", "obs") : "",
    voltou > 0.005 ? comp("Pagamento devolvido", voltou, "", "o dinheiro não saiu ou voltou; já está no previsto", "obs") : "",
    taxaDv > 0.005 ? comp("Taxa de devolução", taxaDv, "− ", "informada por mim; já descontada", "obs") : "",
    bancosTxt ? comp("Nos bancos agora", rec.saldo, rec.saldo < 0 ? "− " : "", "saldo informado pelo banco; não entra nesta conta", "obs") : "",
    bancosTxt && saindo > 0.005 ? comp("Processando", saindo, "− ", "pagamentos que ainda não saíram do banco: não estão livres", "obs") : "",
  ].join("");
  const nEntradas = (usaEntradas(state, iso) ? entradasDaSemana(seed, state, iso).length : 0) + (state.renda[iso] && (state.renda[iso].avulsas || []).length || 0);
  const msgPlano = dist.previsto <= 0.005 ? "Nenhuma entrada prevista neste ciclo ainda."
    : dist.passa > 0.005 ? `O que já está comprometido passa ${money(dist.passa, true)} do previsto.`
    : dist.livre > 0.005 ? `${money(dist.livre, true)} ainda sem destino.`
    : "Seu dinheiro previsto já tem destino.";
  const partesDist = [
    { cls: "pago", rotulo: "Já pago", valor: dist.jaPago, texto: money(dist.jaPago, true) },
    { cls: "plano", rotulo: "Planejado", valor: dist.planejado, texto: money(dist.planejado, true) },
    { cls: "livre", rotulo: "Livre", valor: dist.livre, texto: money(dist.livre, true) },
  ];
  // Proteção do banco (PE-004.2): uma linha no resumo; o detalhe fica em Contas.
  const autosSemana = automaticosDaSemana(state, week);
  const disp = disponivelParaUsar(state, { week, extDe: (id) => extDoBanco(ctx, id) });
  const quandoTxt = (d) => { if (!d) return ""; const k = Math.round((fromISO(toISO(d)) - fromISO(hojeISO)) / 86400000); return k < 0 ? "já venceu" : k === 0 ? "vence hoje" : k === 1 ? "vence amanhã" : `vence ${diaMes(d)}`; };
  // PE-004.3: um resumo só (previsto antes de cair; o que resta depois), com o banco numa linha
  const emCurso = Object.values(pagos).filter((p) => p && typeof p === "object" && !p.anterior && ehAgendado(p, hojeISO));
  const nProc = emCurso.filter((p) => !p.data || p.data <= hojeISO).length;
  const rotCurso = !emCurso.length ? "" : nProc === emCurso.length ? "Processando" : nProc ? "Processando e agendado" : "Agendado";
  const emProc = (e) => !e.comp && agendadaDe(e.item);
  // Recém-paga: fica um instante no checklist com o círculo animando, depois vai para Pagas/Processando
  const recem = ctx.recemPago && Date.now() - ctx.recemPago.ts < 2500 ? ctx.recemPago.id : null;
  const ehRecem = (e) => !e.comp && recem && e.item.id === recem;
  const abertas = entradas.filter((e) => ehRecem(e) || (!feitaDe(e) && !emProc(e)));
  const processandoL = pendentes.filter((e) => emProc(e) && !ehRecem(e));
  const feitasL = feitas.filter((e) => !ehRecem(e));
  // Contas do ciclo resolvidas (pagas, processando ou quitadas antes) — "8 de 17 contas pagas"
  const nContas = entradas.length, nResolvidas = entradas.filter((e) => feitaDe(e) || emProc(e)).length;
  // Mensagens curtas que variam (sem repetir em seguida); todas pagas = conquista do ciclo
  const FRASES = ["Mais uma conta resolvida!", "Cada pagamento é um passo à frente.", "Você está evoluindo.", "Olha o quanto você avançou!"];
  const celebracao = () => {
    const n = entradas.filter((e) => feitaDe(e) || emProc(e)).length + 1;
    if (n >= nContas && nContas > 0) return "Todas as contas do ciclo resolvidas! 🌱";
    return FRASES[n % FRASES.length];
  };
  const urgentesAt = prioridades.filter((p) => p.urgente);
  const resumoArgs = {
    din, payday: diaMes(payday), aPagar: aPagarPlano, rotCurso, ciclo: periodoCurto(dias[0], fimContas), contas: { n: nContas, feitas: nResolvidas },
    urgente: urgentesAt.length ? { nome: urgentesAt[0].nome, quando: quandoTxt(urgentesAt[0].vence), falta: urgentesAt[0].falta, mais: urgentesAt.length - 1 } : null,
  };
  const entradasDet = `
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
      </details>`;
  const calcHtml = dobra("calculo", "Como a Savia calculou", "", "",
    `<dl class="orc secao-orc">${composicao}</dl>
        <p class="secao-nota">Contas de ${intervalo(dias[0], dias[dias.length - 1])} entram neste ciclo. As de outros ciclos continuam registradas, com a data original.</p>`, "calc-card", "calculo");

  // ---- Precisa de atenção: vence antes do próximo pagamento e não está coberto ----
  const SUB = { compromisso: "pagar por inteiro", cartao: "mínimo do cartão", essencial: "não pode atrasar", conta: "conta do ciclo" };
  // Quando vence, em palavras (para os urgentes, visíveis com a seção fechada)
  const quando = quandoTxt;
  // PE-004.5: cada compromisso num bloco creme — nome e valor, vencimento, quanto falta reservar;
  // Priorizar e Já paguei lado a lado. "No plano" só quando há algo reservado.
  const linhaAtencao = (p) => {
    const b1 = p.adiadoPorMim ? `<button class="btn mini sec" type="button" data-voltar-ids="${esc(p.ids.join(","))}">${ICO_SEC.priorizar}Incluir no plano</button>`
      : p.ids.length ? `<button class="btn mini sec" type="button" data-priorizar="${esc(p.ids.join(","))}">${ICO_SEC.priorizar}Priorizar</button>` : "";
    const b2 = p.item ? `<button class="btn mini alt" type="button" data-pagar-item="${esc(p.id)}">${ICO_SEC.check}Já paguei</button>`
      : p.comp ? `<button class="btn mini alt" type="button" data-abrir="c:${esc(p.comp.id)}">${ICO_SEC.detalhes}Detalhes</button>` : "";
    const nota = p.adiadoPorMim ? "Passei para depois, mas vence antes." : p.ordemManual ? "Ficou depois de outras na minha ordem." : "";
    return `<li class="at-item at-bloco ${p.urgente ? "urgente" : ""}">
      <div class="atb-top"><span class="atb-nome">${esc(p.nome)}</span><b class="num atb-val">${numero(p.total != null ? p.total : r2(p.noPlano + p.falta))}</b></div>
      <p class="atb-sub">${[p.vence ? (p.urgente ? `<b>${quando(p.vence)}</b>` : `Vence ${diaMes(p.vence)}`) : "", p.tipo !== "conta" || !p.vence ? esc(SUB[p.tipo] || "") : "", p.item && p.item.estimativa ? "estimado" : ""].filter(Boolean).join(" · ")}</p>
      <p class="atb-falta">${p.noPlano > 0.005 ? `No plano ${numero(p.noPlano)} · ` : ""}Falta reservar <b class="num">${money(p.falta, true)}</b>.${nota ? ` <span>${nota}</span>` : ""}</p>
      ${b1 || b2 ? `<div class="atb-acoes ${b1 && b2 ? "duas" : ""}">${b1}${b2}</div>` : ""}
    </li>`;
  };
  // Recolhida por padrão: mostra quantos e só os urgentes (vence em até 2 dias); valores ao abrir
  const urgentes = prioridades.filter((p) => p.urgente);
  const faltaAt = r2(prioridades.reduce((a, p) => a + (Number(p.falta) || 0), 0));
  const prioHtml = prioridades.length ? dobra("atencao", "Precisa de atenção", `${prioridades.length} para revisar`, numero(faltaAt),
    `<p class="secao-nota">Vencem antes do próximo pagamento.</p>
        <ul class="at-itens">${prioridades.map(linhaAtencao).join("")}</ul>
        <button class="btn block primary" type="button" id="revisar-abrir">Ajustar meu plano</button>`,
    `prio-card prio-dobra ${urgentes.length ? "tem-urgente" : ""}`, "atencao",
    urgentes.length ? `<span class="prio-urg">${urgentes.map((p) => `<span><b>${esc(p.nome)}</b> ${quando(p.vence)}</span>`).join("")}</span>` : "", "atencao") : "";

  // ---- Lista da semana ----
  const vencePara = toISO(payday) >= hojeISO ? toISO(payday) : dias.map(toISO).slice(0, -1).find((d) => d >= hojeISO) || toISO(dias[dias.length - 2] || payday);
  const temCartao = (seed.cartoes || []).length > 0;
  // PE-004.3: checklist = só o que ainda vou pagar; processando/agendado tem seção própria
  const somaE = (l) => r2(l.reduce((a, e) => a + (e.comp ? e.partes.reduce((s2, p) => s2 + (infoDe(p) ? 0 : cover[p.id] || 0), 0) : valorDe(e.item)), 0));
  const addMenu = `<details class="add-menu mini">
      <summary class="add-btn" aria-label="Adicionar">${ICONE.mais}</summary>
      <div class="add-opcoes" role="group" aria-label="Adicionar">
        <button type="button" class="add-op" data-cadastro="pagar" data-vence="${vencePara}"><b>Nova conta</b></button>
        <button type="button" class="add-op" data-cadastro="gasto"><b>Gasto</b></button>
        <button type="button" class="add-op" id="ar-entrada"><b>Entrada</b></button>
        ${temCartao ? `<button type="button" class="add-op" data-cadastro="pagarCartao"><b>Pagar cartão</b></button>` : ""}
      </div></details>`;
  const listaHtml = `<section class="card plano-card" id="sec-semana" aria-labelledby="tit-semana">
      <div class="card-head ck-cab"><span class="sec-ic" aria-hidden="true">${ICO_SEC.pagar}</span><h2 id="tit-semana" tabindex="-1">Para pagar<small class="moeda-sec">${abertas.length ? `${abertas.length} · ${numero(somaE(abertas))} ` : ""}${esc(moedaBase(state))}</small></h2>${addMenu}</div>
      ${abertas.length ? `<ul class="pl-lista ct-lista" data-destino="plano" aria-describedby="ck-dica">${abertas.map((e) => linha(e)).join("")}</ul>
        <p class="sr-only" id="ck-dica">Segure uma conta para mudar a ordem, ou toque nela para ver as opções.</p>
        ${minhaOrdem || PM.temDecisoes(state, iso) ? `<div class="ck-rodape"><button class="btn mini alt" type="button" id="ordem-sugerida">Voltar à ordem sugerida</button></div>` : ""}` : `<p class="hint ck-vazio">${feitas.length || processandoL.length ? "Tudo pago ✓" : "Nada no plano desta semana."}</p>`}
    </section>`;
  const procHtml = processandoL.length ? dobra("processando", rotCurso || "Processando", `${nContasTxt(processandoL.length)} · ainda não saiu do banco`, numero(somaE(processandoL)),
    `<ul class="pl-lista ct-lista">${processandoL.map((e) => linha(e, false)).join("")}</ul>`, "proc-card", "processando", "", "lilas") : "";
  const pagasHtml = feitasL.length ? dobra("pagas", "Pagas", nContasTxt(feitasL.length), numero(r2(feitasL.reduce((a, e) => a + (e.comp ? e.partes.reduce((s, p) => s + valorDe(p), 0) : valorDe(e.item)), 0))),
    `<ul class="pl-lista ct-lista">${feitasL.map((e) => linha(e, false)).join("")}</ul>`, "", "pagas") : "";
  const atrasadasHtml = dobra("atrasadas", "Pendências anteriores", atrasados.length ? nContasTxt(atrasados.length) : "em dia ✓", atrasados.length ? numero(totalAtr) : "",
    atrasados.length ? `<p class="secao-nota">Incluir põe no plano, mesmo que falte dinheiro.</p><ul class="lf-lista">${atrasados.map(linhaAtrasada).join("")}</ul>` : `<p class="secao-nota">Nenhuma conta atrasada.</p>`, `sec-atrasadas ${atrasados.length ? "tem-pend" : ""}`, "anteriores", "", atrasados.length ? "atencao" : "");
  const futurasF = fora.filter((f) => f.tipo === "futura");
  const ficaHtml = dobra("proxima", "Próximos ciclos", fica.length ? nContasTxt(fica.length) : futurasF.length ? `${futurasF.length} para antecipar` : "nada fora do plano", fica.length ? numero(totalFica) : "",
    `${fica.length ? `<p class="secao-nota">Fora do plano atual, com a data original.</p><ul class="lf-lista">${fica.map(linhaFica).join("")}</ul>` : ""}
     ${futurasF.length ? `<h3 class="secao-sub">Posso antecipar</h3><ul class="lf-lista">${futurasF.map((f) => linhaFin({ icone: ICO_SEC.proximos, nome: f.nome, sub: esc(f.sub), valor: numero(f.valor), acoes: `<button class="btn mini sec" type="button" data-fora="${esc(f.id)}">${ICO_SEC.priorizar}Incluir no plano</button>` })).join("")}</ul>` : ""}`, "fica-card", "proximos");

  root.innerHTML = `
    ${weekNav(payday, "Hoje", subRotulo, "", rotulo)}
    ${resumoCicloHtml({ ...resumoArgs, entradas: entradasDet })}
    ${temBanco ? bancoLinhaHtml({ disp, nConferir }) : ""}
    ${temBanco ? bancoAvisosHtml({ disp }) : ""}
    ${listaHtml}
    <section class="card sec-grupo" aria-label="Outras seções">
    ${prioHtml}
    ${procHtml}
    ${pagasHtml}
    ${atrasadasHtml}
    ${ficaHtml}
    ${calcHtml}
    </section>
    <p class="hint" id="fechar-aviso" role="status"></p>
    <button class="btn block sec" id="fechar-semana">${ICO_SEC.pagas}Fechar ${PER}</button>
    ${syncNote(ctx)}
    ${folhaPagar()}
    ${folhaDetalhe()}
    ${folhaMover()}
    ${folhaDevolucaoHtml(ctx)}
    ${folhaRevisar()}
    ${folhaCompromisso()}
    ${entradasSheet(ctx, iso)}
    ${folhaPerguntaHtml(ctx)}
  `;

  // =========================================================
  // Folhas (bottom sheets)
  // =========================================================
  function folhaPagar() {
    const itemPagar = ctx.pagarItem && porId.get(ctx.pagarItem);
    if (!itemPagar) return "";
    const sugerido = r2((cover[itemPagar.id] || 0) > 0 && !ctx.pagarFora ? cover[itemPagar.id] : itemPagar.valor);
    const moedaItem = emOutraMoeda(state, itemPagar) ? itemPagar.moeda : null;
    // PE-004.4: "Já paguei" (deslizar) abre em "Já tinha pago" sem data; "Corrigir" reabre o registro
    const atual = ctx.pagarModo === "corrigir" ? pagos[itemPagar.id] : null;
    const modoIni = atual ? (atual.anterior ? "anterior" : atual.processando || atual.agendado ? "processando" : "agora") : ctx.pagarModo === "anterior" ? "anterior" : "agora";
    return folhaPagamentoHtml({
      modoInicial: modoIni, dataInicial: atual ? atual.data : ctx.pagarModo === "anterior" ? "" : undefined, titulo: atual ? "Corrigir" : "",
      item: itemPagar, sugerido: atual ? r2(Number(atual.valor) || 0) : sugerido, moedaItem, valorMoeda: itemPagar.valorMoeda,
      fmtOrig: moedaItem ? fmtMoeda(Math.round(itemPagar.valorMoeda), moedaItem) : "",
      contas: contasCorrentes(state).filter((b) => b.tipo !== "savings").map((b) => ({ id: b.id, label: b.banco })),
      bancoPadrao: (atual && atual.banco) || bancoDoItem(state, itemPagar.id), hoje: hojeISO, semParcial: itemPagar.semParcial,
    });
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
    const dvs = info ? devolucoesDe(state, iso, i.id) : [];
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
        ${ag ? `<button class="btn primary block" type="button" data-dt="confirmar">Saiu da conta</button>
          ${devolvivel(state, iso, i.id) > 0.005 ? `<button class="btn block" type="button" data-dt="devolvido">Pagamento devolvido</button>` : ""}
          <button class="btn block" type="button" data-dt="cancelar-agendamento">${estadoPagamento(state, iso, i.id, hojeISO).estado === "processando" ? "Desfazer: ainda não paguei" : "Cancelar agendamento"}</button>`
        : pg ? `${!info.reserva && devolvivel(state, iso, i.id) > 0.005 ? `<button class="btn block" type="button" data-dt="devolvido">Pagamento devolvido</button>` : ""}
          ${dvs.length ? `<ul class="resumo-lista dv-lista">${dvs.map((d) => `<li><div class="rs-nome"><span>Devolvido ${diaMes(fromISO(d.data))}</span><span class="hint">${esc(MOTIVO_TXT[d.motivo] || "")}${d.voltou || d.processando ? " · dinheiro de volta" : ""}${d.taxa ? ` · taxa ${money(d.taxa, true)}` : ""}</span></div><b class="num">${money(d.valor, true)}</b><button class="link" type="button" data-dv-desfazer="${esc(d.id)}">desfazer</button></li>`).join("")}</ul>`
            : `<button class="btn block" type="button" data-dt="desfazer">Desfazer pagamento</button>`}`
        : `${!i.debito ? `<button class="btn primary block" type="button" data-dt="pagar">Marcar como paga</button>` : ""}
          ${i.incluido ? `<button class="btn block" type="button" data-dt="devolver">Tirar desta semana</button>`
            : i.adiado ? `<button class="btn block" type="button" data-dt="voltar">Trazer de volta para esta semana</button>`
            : !i.travado ? `<button class="btn block" type="button" data-dt="topo">Pagar primeiro</button>
              <button class="btn block" type="button" data-dt="adiar">Passar para ${proxima}</button>
              <button class="btn block alt" type="button" data-dt="mover">Outro ciclo ou trocar…</button>
              ${posicoes.length > 1 ? `<label class="field mv-pos" for="mv-pos"><span class="lbl">Mudar a posição</span>
                <span class="mv-pos-linha"><select id="mv-pos">${posicoes.map((p, n) => `<option value="${n}" ${p.id === i.id ? "selected" : ""}>${p.id === i.id ? `${n + 1}º (agora)` : `${n + 1}º · antes de ${esc(p.nome)}`}</option>`).join("")}<option value="fim">Por último</option></select>
                <button class="btn" type="button" data-dt="posicao">Mover</button></span></label>` : ""}` : ""}`}
        <button class="btn block" type="button" data-dt="fechar">Fechar</button>
      </div>
      ${!i.adiado && i.cartao && !pg ? `<p class="hint"><span aria-hidden="true">⚠</span> Cartão: atrasar tira crédito e pode bloquear o cartão.</p>` : ""}
      <span hidden data-k="${k}"></span>
    </div></div>`;
  }

  // Organizar › tocar numa conta: escolher para onde ela vai (alternativa acessível ao arrastar)
  function folhaMover() {
    const id = ctx.mover;
    if (!id) return "";
    const f = foraPorId.get(id);
    const i = f ? null : porId.get(id);
    if (!f && (!i || i.travado)) return "";
    const nome = f ? f.nome : i.nome;
    const vence = f ? f.sub : i.vence ? `${i.atrasado ? "venceu" : "vence"} ${diaMes(i.vence)}` : "";
    const op = (acao, rotulo, extra = "") => `<button class="mv-op" type="button" data-mv="${esc(acao)}"><span>${rotulo}</span>${extra ? `<small>${extra}</small>` : ""}</button>`;
    let ops = "";
    if (f) {
      ops = op("trazer", `Trazer para ${PER_NESTA === "nesta semana" ? "esta semana" : PER_NESTA.replace(/^n/, "")}`, f.tipo === "futura" ? "paga antes; o vencimento continua o mesmo" : f.tipo === "anterior" ? "entra mesmo que falte dinheiro" : "");
      const noPlano = pendentes.filter((e) => !e.comp && !e.item.travado).map((e) => e.item);
      if (noPlano.length) ops += `<details class="mv-trocar"><summary>Trocar por uma conta do plano</summary><div class="mv-ops">${noPlano.map((x) => op(`trocar-por:${x.id}`, esc(x.nome), `${money(cover[x.id] || 0, true)} no plano → vai para ${proxima}`)).join("")}</div></details>`;
    } else {
      const posicoes = pendentes.filter((e) => !e.comp && !e.item.travado).map((e) => e.item);
      const dest = PM.destinoDe(seed, state, iso, id);
      ops = [
        i.adiado ? op("voltar", "Trazer de volta para o plano", dest ? `estava para o ciclo de ${diaMes(fromISO(dest))}` : "") : op("topo", "Pagar primeiro"),
        !i.adiado ? op(`ciclo:${ciclosProx[0].iso}`, `Próximo ciclo`, diaMes(ciclosProx[0].payday)) : "",
        ...ciclosProx.slice(1).map((c) => op(`ciclo:${c.iso}`, `Ciclo de ${diaMes(c.payday)}`)),
        i.incluido ? op("tirar", "Voltar para pendências anteriores") : "",
        i.antecipadoDe ? op("devolver-ant", `Devolver para o ciclo de ${diaMes(fromISO(i.antecipadoDe))}`) : "",
      ].join("");
      const cands = PM.futuras(seed, state, payday, 2).map((x) => ({ id: x.chave, tipo: "futura", itemId: x.id, deIso: x.deIso, nome: x.nome, valor: x.valor }))
        .concat(cls.anteriores.filter((x) => !naLista(x)).map((x) => ({ id: x.id, tipo: "anterior", nome: x.nome, valor: Number(x.valor) || 0 })))
        .concat(cls.atencao.filter((x) => x.adiadoPorMim && x.item).map((x) => ({ id: x.item.id, tipo: "ciclo", nome: x.nome, valor: x.falta })));
      ctx.candidatos = cands;
      if (!i.adiado && cands.length) ops += `<details class="mv-trocar"><summary>Trocar por outra conta</summary><p class="hint">${esc(i.nome)} vai para ${proxima}; a escolhida fica no lugar dela.</p><div class="mv-ops">${cands.map((x) => op(`trocar:${x.id}`, esc(x.nome), `${money(x.valor, true)} · ${x.tipo === "futura" ? "de um ciclo futuro" : x.tipo === "anterior" ? "atrasada" : "passei para depois"}`)).join("")}</div></details>`;
      if (!i.adiado && posicoes.length > 1) ops += `<label class="field mv-pos" for="mv-pos2"><span class="lbl">Mudar a posição</span>
        <span class="mv-pos-linha"><select id="mv-pos2">${posicoes.map((x, k) => `<option value="${k}" ${x.id === id ? "selected" : ""}>${x.id === id ? `${k + 1}º (agora)` : `${k + 1}º · antes de ${esc(x.nome)}`}</option>`).join("")}<option value="fim">Por último</option></select>
        <button class="btn" type="button" data-mv="posicao">Mover</button></span></label>`;
    }
    return `<div class="sheet-backdrop"><div class="sheet" id="mv-sheet" role="dialog" aria-modal="true" aria-labelledby="mv-tit">
      <div class="sheet-grip"></div>
      <h2 id="mv-tit">${esc(nome)}</h2>
      <p class="hint">${vence ? `${esc(maiuscula(vence))} · a data não muda.` : "Nenhuma data de vencimento muda."}</p>
      <div class="mv-ops">${ops}</div>
      <button class="btn block" type="button" data-mv="fechar">Fechar</button>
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
  bindDevolucao(root, ctx);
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
  // FC-001 (F2): "Saiu da conta" depois de atualizar o saldo pergunta se o pagamento já estava nele
  const pedirSaida = (isoP, id) => {
    const r = confirmarSaida(state, isoP, id);
    if (r && r.perguntar) {
      const p = (state.pagos[isoP] || {})[id] || {};
      ctx.detalhe = null;
      ctx.perguntaSaldo = { tipo: "pagamento", iso: isoP, id, nome: p.nome || id, valor: r2((Number(p.valor) || 0) + (Number(p.juros) || 0)), banco: r.conferencia.banco, bancoNome: nomeBanco(r.conferencia.banco), conferencia: r.conferencia };
      return ctx.rerender();
    }
    if (r) return salvar("Saiu da conta ✓");
    ctx.rerender();
  };
  ligarPergunta(root, ctx, { responder: (p, resp) => {
    if (p.tipo === "pagamento") confirmarSaida(state, p.iso, p.id, { refletido: resp });
    else confirmarEntrada(state, p.iso, p.id, p.valor, { refletido: resp });
    salvar(RESULTADO[p.tipo][resp]);
  } });
  root.querySelectorAll("[data-confirmar]").forEach((el) => el.addEventListener("change", () => pedirSaida(iso, el.dataset.confirmar)));
  // Incerto (o saldo do banco caiu sem prova): eu respondo; nada muda sozinho
  root.querySelectorAll("[data-inc-saiu]").forEach((b) => (b.onclick = () => { const [i, id] = b.dataset.incSaiu.split("|"); pedirSaida(i, id); }));
  root.querySelectorAll("[data-inc-nao]").forEach((b) => (b.onclick = () => {
    const [i, id, conta] = b.dataset.incNao.split("|");
    const p = (state.pagos[i] || {})[id];
    if (!p) return;
    const pc = disp.contas.find((c) => c.id === conta);
    const chave = `banco:${pc && pc.base ? pc.base.em : "?"}`; // vale para este saldo do banco; um saldo novo pergunta de novo
    const { conferir: _c, ...resto } = p;
    state.pagos[i] = { ...state.pagos[i], [id]: { ...resto, refletido: { ...(p.refletido || {}), [chave]: "nao" } } };
    salvar("Continua processando · o dinheiro fica protegido");
  }));

  // Tocar na conta abre os detalhes (a caixinha e a alça têm alvo próprio)
  const abrirDetalhe = (id) => { if (organizar && !String(id).startsWith("c:")) ctx.mover = id; else ctx.detalhe = id; ctx.rerender(); };
  root.querySelectorAll("[data-abrir]").forEach((b) => (b.onclick = () => abrirDetalhe(b.dataset.abrir)));
  root.querySelectorAll(".ct-linha").forEach((li) => li.addEventListener("click", (e) => {
    if (e.target.closest(".pl-ctrl, .pl-alca, .ct-abrir")) return;
    const b = li.querySelector("[data-abrir]"); if (b) abrirDetalhe(b.dataset.abrir);
  }));

  // Toda decisão do Organizar pode ser desfeita (retrato antes de mudar)
  const aplicar = (msg, fn) => {
    const antes = PM.retrato(state);
    const r = fn();
    if (r === false) return;
    ctx.mover = null;
    ctx.desfazer = { iso, retrato: antes, msg };
    persist();
    toast(msg, { acao: "Desfazer", aoTocar: desfazerUltima });
    ctx.rerender();
  };
  function desfazerUltima() {
    const d = ctx.desfazer;
    if (!d) return;
    PM.restaurarRetrato(state, d.retrato);
    ctx.desfazer = null;
    persist(); toast("Desfeito"); ctx.rerender();
  }
  const od = root.querySelector("#org-desfazer");
  if (od) od.onclick = desfazerUltima;
  const os = root.querySelector("#ordem-sugerida");
  if (os) os.onclick = () => aplicar("Sugestões da Savia de volta", () => PM.restaurarSugestoes(state, iso));
  const proxIso = ciclosProx[0].iso;
  const moverIds = (id, isoDestino) => idsDaLinha(id).forEach((x) => PM.moverPara(seed, state, iso, x, isoDestino));
  const trazer = (f) => {
    if (f.tipo === "futura") return PM.antecipar(state, iso, f.itemId, f.deIso);
    if (f.tipo === "anterior") return PM.incluir(state, iso, f.id, true);
    return PM.voltar(seed, state, iso, f.id);
  };
  // Atenção: pôr primeiro / trazer de volta (o risco continua sendo calculado, não é apagado)
  root.querySelectorAll("[data-priorizar]").forEach((b) => (b.onclick = () => aplicar("Vai primeiro no plano", () => { const ids = b.dataset.priorizar.split(","); ids.forEach((x) => PM.voltar(seed, state, iso, x)); PM.primeiro(seed, state, iso, ids); })));
  root.querySelectorAll("[data-voltar-ids]").forEach((b) => (b.onclick = () => aplicar("De volta para o plano", () => b.dataset.voltarIds.split(",").forEach((x) => PM.voltar(seed, state, iso, x)))));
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
  if (organizar) ativarArrastar(root.querySelector("#sec-semana .ct-lista:not(.org-fora)"), {
    aoSoltar: (id, antesDe) => aplicar("Ordem salva", () => reordenar(id, antesDe)),
    aoSoltarEm: (id, destino) => {
      if (destino === "proximo") return aplicar(`Foi para ${proxima}`, () => moverIds(id, proxIso));
      if (destino === "escolher") { ctx.mover = id; ctx.rerender(); }
    },
    aoMoverTeclado: (id, delta) => {
      const vis = [...root.querySelectorAll("#sec-semana .ct-lista [data-alca]")].map((b) => b.dataset.alca);
      const k = vis.indexOf(id), para = k + delta;
      if (k < 0 || para < 0 || para >= vis.length) return;
      reordenar(id, delta < 0 ? vis[para] : vis[para + 1] || null);
      persist(); ctx.rerender(); focarAlca(id);
      toast(`Posição ${para + 1} de ${vis.length}`);
    },
  });
  // PE-004.3: fora do Organizar, segurar a linha e arrastar muda a ordem (alternativa: detalhes › posição)
  if (!organizar) ativarArrastar(root.querySelector("#sec-semana .ct-lista"), {
    seletor: "[data-segurar]",
    aoSoltar: (id, antesDe) => aplicar("Ordem salva", () => reordenar(id, antesDe)),
  });
  // Fora do plano → arrastar para a lista do plano (ou tocar e escolher)
  if (organizar) ativarArrastar(root.querySelector("#sec-semana .org-fora"), {
    reordenar: false,
    aoSoltar: () => {},
    aoSoltarEm: (id, destino) => { const f = foraPorId.get(id); if (f && destino === "plano") aplicar("Entrou no plano", () => trazer(f)); },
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
  // PE-004.3: "+" (Entrada abre as entradas), ações ao deslizar, risco urgente e barra fixa
  root.querySelector("#ar-entrada")?.addEventListener("click", () => {
    const m = root.querySelector(".add-menu"); if (m) m.open = false;
    const d = root.querySelector('[data-dobra="entradas"]'); if (d) d.open = true;
    root.querySelector("#av-abrir")?.click();
  });
  root.querySelectorAll("[data-rap]").forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    const id = b.dataset.rapId, a = b.dataset.rap;
    // reorganizar, adiar e priorizar: com Desfazer; pagar/corrigir abrem a folha (nada sai sozinho)
    if (a === "adiar") return aplicar(`Passei para ${proxima}`, () => marcar("adiados", id, true));
    if (a === "priorizar") return aplicar("Vai primeiro no plano", () => { PM.voltar(seed, state, iso, id); PM.primeiro(seed, state, iso, [id]); });
    if (a === "devolucao") { ctx.devolver = { iso, id }; return ctx.rerender(); }
    if (a === "japaguei") { ctx.pagarItem = id; ctx.pagarFora = false; ctx.pagarModo = "anterior"; return ctx.rerender(); }
    if (a === "corrigir") { ctx.pagarItem = id; ctx.pagarFora = false; ctx.pagarModo = "corrigir"; return ctx.rerender(); }
    ctx.detalhe = id; ctx.rerender();
  }));
  root.querySelectorAll("[data-fora]").forEach((b) => (b.onclick = () => { ctx.mover = b.dataset.fora; ctx.rerender(); }));
  ligarSecoes(root);
  ativarDeslizar(root);
  animarResumo(root);
  ligarEntradasResumo(root);
  if (recem) {
    const reduz = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    clearTimeout(ctx.__tRecem);
    ctx.__tRecem = setTimeout(() => { ctx.recemPago = null; ctx.rerender(); }, reduz ? 0 : 1100);
  }
  const cu = root.querySelector("#cr-urgente");
  if (cu) cu.onclick = () => { const d = root.querySelector("#sec-atencao"); if (d) { d.open = true; d.scrollIntoView({ block: "start", behavior: "smooth" }); } };
  const cr = root.querySelector("#ciclo-resumo"), rf = root.querySelector("#resta-fixa");
  if (cr && rf && "IntersectionObserver" in window) {
    if (ctx.__obsResta) ctx.__obsResta.disconnect();
    ctx.__obsResta = new IntersectionObserver(([en]) => rf.classList.toggle("ver", !en.isIntersecting && en.boundingClientRect.top < 0), { threshold: 0 });
    ctx.__obsResta.observe(cr);
  }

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
      if (a === "devolvido") { ctx.devolver = { iso, id }; return ctx.rerender(); }
      if (a === "confirmar" || a === "cancelar-agendamento") {
        const p = (state.pagos[iso] || {})[id];
        if (a === "confirmar") return pedirSaida(iso, id);
        const pg = { ...state.pagos[iso] }; delete pg[id]; state.pagos[iso] = pg; removeMov(state, `pg:${iso}:${id}`); state.avulsos = (state.avulsos || []).filter((x) => x.id !== id);
        return salvar("Cancelado");
      }
      if (a === "mover") { ctx.detalhe = null; ctx.mover = id; return ctx.rerender(); }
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
    det.querySelectorAll("[data-dv-desfazer]").forEach((b) => (b.onclick = () => {
      const r = desfazerDevolucao(state, b.dataset.dvDesfazer);
      ctx.detalhe = null;
      if (!r.ok) { toast("Já paguei de novo: desfaça esse pagamento antes"); return ctx.rerender(); }
      salvar("Devolução desfeita");
    }));
    det.querySelector("[data-dt]").focus();
  }

  // Folha "Mover"
  const mv = ligarFolha("#mv-sheet", () => { const id = ctx.mover; ctx.mover = null; ctx.rerender(); document.querySelector(`[data-abrir="${CSS.escape(id)}"]`)?.focus(); });
  if (mv) {
    const id = ctx.mover;
    const f = foraPorId.get(id);
    mv.querySelectorAll("[data-mv]").forEach((b) => (b.onclick = () => {
      const a = b.dataset.mv;
      if (a === "fechar") { ctx.mover = null; return ctx.rerender(); }
      if (a === "trazer") return aplicar("Entrou no plano", () => trazer(f));
      if (a.startsWith("trocar-por:")) {
        const sai = a.slice(11);
        return aplicar("Trocado", () => PM.substituir(seed, state, iso, sai, f.tipo === "futura" ? { tipo: "futura", id: f.itemId, deIso: f.deIso } : { tipo: f.tipo, id: f.id }));
      }
      if (a.startsWith("trocar:")) {
        const c = (ctx.candidatos || []).find((x) => x.id === a.slice(7));
        if (!c) return;
        return aplicar("Trocado", () => PM.substituir(seed, state, iso, id, c.tipo === "futura" ? { tipo: "futura", id: c.itemId, deIso: c.deIso } : { tipo: c.tipo, id: c.id }));
      }
      if (a.startsWith("ciclo:")) { const d = a.slice(6); return aplicar(d === proxIso ? `Foi para ${proxima}` : `Foi para o ciclo de ${diaMes(fromISO(d))}`, () => moverIds(id, d)); }
      if (a === "voltar") return aplicar("De volta para o plano", () => idsDaLinha(id).forEach((x) => PM.voltar(seed, state, iso, x)));
      if (a === "topo") { const prim = pendentes.find((e) => (e.comp ? e.comp.ids[0] : e.item.id) !== id && !(e.item && e.item.travado)); return aplicar("Vai ser paga primeiro", () => reordenar(id, prim ? (prim.comp ? prim.comp.ids[0] : prim.item.id) : null)); }
      if (a === "tirar") return aplicar("Voltou para pendências anteriores", () => PM.incluir(state, iso, id, false));
      if (a === "devolver-ant") return aplicar("Voltou para o ciclo de origem", () => PM.devolverAntecipada(state, iso, id));
      if (a === "posicao") {
        const v = mv.querySelector("#mv-pos2").value;
        const posicoes = pendentes.filter((e) => !e.comp && !e.item.travado).map((e) => e.item);
        const alvoP = v === "fim" ? null : posicoes[Number(v)];
        if (alvoP && alvoP.id === id) { ctx.mover = null; return ctx.rerender(); }
        const k = posicoes.findIndex((x) => x.id === id);
        const antes = !alvoP ? null : Number(v) > k ? (posicoes[Number(v) + 1] || {}).id || null : alvoP.id;
        return aplicar("Ordem mudada", () => reordenar(id, antes));
      }
    }));
    mv.querySelector("[data-mv]").focus();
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
    toast(`${PER === "semana" ? "Semana fechada" : "Ciclo fechado"} ✓ Olha o quanto você avançou!`, { classe: "conquista-leve" });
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

  const sheet = ligarFolha("#pay-sheet", () => { ctx.pagarItem = null; ctx.pagarFora = false; ctx.pagarModo = null; ctx.rerender(); });
  if (sheet) {
    const item = porId.get(ctx.pagarItem);
    const fechar = () => { ctx.pagarItem = null; ctx.pagarFora = false; ctx.pagarModo = null; ctx.rerender(); };
    const corrigindo = ctx.pagarModo === "corrigir" && pagos[item.id];
    const bancoPadrao = (corrigindo && pagos[item.id].banco) || bancoDoItem(state, item.id);
    // Corrigir: o impacto no banco é calculado sem o registro antigo (não conta duas vezes)
    const semAntigo = () => { if (!corrigindo) return state; const resto = { ...(state.pagos[iso] || {}) }; delete resto[item.id]; return { ...state, pagos: { ...state.pagos, [iso]: resto } }; };
    ligarFolhaPagamento(sheet, {
      hoje: hojeISO, bancoPadrao, diaTexto: (d) => diaMes(fromISO(d)),
      impacto: (banco, valor) => impactoDoPagamento(semAntigo(), banco, valor, { ext: extDoBanco(ctx, banco), automaticos: autosSemana[banco] || [] }),
    });
    sheet.querySelector("#pg-cancel").onclick = fechar;
    sheet.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = lerFolha(sheet, hojeISO);
      if (!(f.valor >= 0)) return;
      let reg = registroDePagamento({ modo: f.modo, valor: f.valor, juros: f.juros, data: f.data, quitado: f.quitado, banco: f.banco || bancoPadrao || contaPrincipal(state), nome: item.nome });
      if (item.grupo === "colchao") reg.para = contaDoGuardar(state, item).id;
      if (f.orig > 0 && item.moeda) { reg.moeda = item.moeda; reg.valorMoeda = f.orig; aprender(state, item.moeda, reg.valorMoeda, f.valor); }
      const antesPg = (state.pagos[iso] || {})[item.id];
      state.pagos[iso] = { ...(state.pagos[iso] || {}), [item.id]: reg };
      if (item.cartao) { removeMov(state, `pg:${iso}:${item.id}`); addMov(state, { id: `pg:${iso}:${item.id}`, cartao: item.cartao, tipo: "pagamento", valor: f.valor, semana: iso, desc: item.nome, data: reg.data }); }
      ctx.pagarItem = null; ctx.pagarFora = false; ctx.pagarModo = null;
      ctx.recemPago = { id: item.id, ts: Date.now() };
      persist();
      // Desfazer: volta exatamente ao que era (sem pagamento, ou o registro antes da correção)
      const desfazerPg = () => {
        const pg = { ...(state.pagos[iso] || {}) };
        if (antesPg) pg[item.id] = antesPg; else delete pg[item.id];
        state.pagos[iso] = pg; removeMov(state, `pg:${iso}:${item.id}`);
        if (antesPg && item.cartao) addMov(state, { id: `pg:${iso}:${item.id}`, cartao: item.cartao, tipo: "pagamento", valor: antesPg.valor, semana: iso, desc: item.nome, data: antesPg.data });
        ctx.recemPago = null; persist(); toast(antesPg ? "Correção desfeita" : "Pagamento desfeito"); ctx.rerender();
      };
      // FC-001 (F4): depois de registrar, o risco do banco aparece na hora (antes, a folha já avisava)
      const faltaDepois = f.modo === "anterior" ? null : (disponivelParaUsar(state, { week, extDe: (id) => extDoBanco(ctx, id) }).faltas || []).find((x) => x.id === reg.banco);
      const msg = faltaDepois ? `Registrado · faltam ${money(faltaDepois.falta, true)} no ${faltaDepois.nome}`
        : corrigindo ? "Pagamento corrigido"
        : f.modo === "processando" ? "Registrado · confirmo quando sair do banco"
        : f.modo === "anterior" ? "Quitada · não saiu deste ciclo"
        : reg.agendado ? `Agendado para ${diaMes(fromISO(reg.data))} · confirmo quando sair`
        : celebracao();
      toast(msg, { acao: "Desfazer", aoTocar: desfazerPg, classe: f.modo === "agora" && !corrigindo && !reg.agendado && !faltaDepois ? "conquista-leve" : "" });
      ctx.rerender();
    });
    sheet.querySelector("#pg-valor").focus();
  }
}
