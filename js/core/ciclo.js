// =========================================================
// CICLO — o que o dinheiro deste pagamento resolve.
// Separa os compromissos do ciclo em três grupos, sem mexer em nenhum dado:
//   noPlano     recebem dinheiro deste pagamento (a lista principal da Hoje)
//   atencao     vencem antes do próximo pagamento e não estão cobertos
//               (contas do ciclo, mínimos de cartão, contas que não podem atrasar,
//               compromissos que precisam ser pagos por inteiro). Vale mesmo que a ordem manual
//               tenha deixado a conta para depois: a Savia avisa, não reordena. Passar
//               para depois NÃO tira daqui (adiadoPorMim); urgente = vence em até 2 dias.
//   proximos    fora do plano atual: datas depois do próximo pagamento, contas que
//               passei para a próxima e pedidos opcionais. Datas originais intactas.
//   anteriores  pendências de ciclos anteriores (atrasadas), com o estado real.
// Também devolve a distribuição do dinheiro previsto: já pago, planejado e livre.
// =========================================================
import { buildWeek, allocate, rendaEfetiva, restante, pagamento, priorityOrder } from "./plan.js";
import { toISO, fromISO, pagamentoSeguinte } from "./calendar.js";
import { compromissosDaSemana } from "./compromissos.js";
import { contasAtrasadas } from "./atrasos.js";

const r2 = (v) => Math.round(v * 100) / 100;
const GRUPOS_CONTA = ["contas", "minimos", "pedidos"];

export function classificarCiclo(seed, state, payday, hojeISO = toISO(new Date())) {
  const week = buildWeek(seed, state, payday);
  const iso = week.iso;
  const renda = rendaEfetiva(seed, state, iso).valor;
  const { cover } = allocate(week, renda);
  // Cobertura pela ordem sugerida (sem a minha ordem): mostra quando a ordem manual tirou dinheiro de um risco
  const sugerida = allocate({ ...week, ordem: priorityOrder(week.items) }, renda).cover;
  const manual = !!((state.ordem || {})[iso] || []).length;
  const prox = pagamentoSeguinte(payday);
  const porId = new Map(week.items.map((i) => [i.id, i]));
  const falta = (i) => restante(state, iso, i, cover[i.id]);
  const pago = (i) => !!pagamento(state, iso, i.id);

  const comps = compromissosDaSemana(seed, state, week, cover, hojeISO)
    .map((c) => ({ ...c, integral: c.partes.some((p) => (porId.get(p.id) || {}).naoAtrasa) }));
  const compDe = new Map();
  comps.filter((c) => c.futura).forEach((c) => c.ids.forEach((id) => compDe.set(id, c)));

  const atencao = [];
  const proximos = [];
  const vistos = new Set();
  // Compromisso que precisa ser pago por inteiro antes do próximo dinheiro
  // (Passar para depois não apaga o risco: a conta continua aqui, marcada como "passei para depois")
  comps.filter((c) => c.futura && c.integral && c.vence && c.vence < prox && c.falta > 0.005)
    .forEach((c) => {
      vistos.add(c.id);
      atencao.push({ tipo: "compromisso", id: c.id, nome: c.nome, vence: c.vence, total: c.total, noPlano: r2(c.pago + c.agendado + c.reservado + c.noPlano), falta: c.falta,
        ids: c.partes.filter((p) => !p.travado).map((p) => p.id), comp: c, adiadoPorMim: c.partes.every((p) => p.adiado),
        ordemManual: manual && c.partes.some((p) => (sugerida[p.id] || 0) > (cover[p.id] || 0) + 0.005) });
    });

  week.ordem.forEach((i) => {
    if (i.travado || pago(i) || i.atrasado) return; // pago, agendado e débito saem; atrasada vai para "anteriores"
    if (i.antecipadoDe) return; // trouxe de um ciclo futuro: está no plano (a lista mostra se não cabe)
    // Gastos do dia a dia (mercado, transporte) ficam na lista do plano; aqui só contas e compromissos
    if (!GRUPOS_CONTA.includes(i.grupo) && !i.adiado) return;
    const f = r2(falta(i));
    if (f <= 0.005) return;
    const c = compDe.get(i.id);
    if (c) {
      if (vistos.has(c.id)) return;
      vistos.add(c.id);
      const valor = r2(c.partes.reduce((a, p) => a + (porId.get(p.id) ? falta(porId.get(p.id)) : 0), 0));
      if (valor > 0.005) proximos.push({ tipo: "compromisso", id: c.id, nome: c.nome, vence: c.vence, valor, comp: c });
      return;
    }
    // Passei para a próxima ou pedido opcional: fora do plano atual
    // Sem data: conta lançada para este ciclo (ex.: despesa única) vence nele
    const antesDoProximo = i.vence ? i.vence < prox : !i.veioDe && i.acao === "pagar";
    if (antesDoProximo && i.grupo !== "pedidos") {
      atencao.push({ tipo: i.cartao || i.grupo === "minimos" ? "cartao" : i.naoAtrasa ? "essencial" : "conta", id: i.id, nome: i.nome, vence: i.vence || null,
        total: r2(i.valor), noPlano: r2(cover[i.id] || 0), falta: f, ids: [i.id], item: i, adiadoPorMim: !!i.adiado,
        ordemManual: manual && (sugerida[i.id] || 0) > (cover[i.id] || 0) + 0.005 });
      return;
    }
    proximos.push({ tipo: "conta", id: i.id, nome: i.nome, vence: i.vence || null, valor: f, item: i });
  });
  atencao.sort((a, b) => (a.vence ? a.vence.getTime() : 0) - (b.vence ? b.vence.getTime() : 0));
  // Urgente: vence em até 2 dias (ou já venceu) — continua visível com a seção recolhida
  const limite = toISO(new Date(fromISO(hojeISO).getTime() + 2 * 86400000));
  atencao.forEach((x) => { x.urgente = !!x.vence && toISO(x.vence) <= limite; });

  const anteriores = contasAtrasadas(seed, state, payday).itens;
  return {
    iso, week, cover, comps,
    atencao, proximos, anteriores,
    totalAtencao: r2(atencao.reduce((a, x) => a + x.falta, 0)),
    urgentes: atencao.filter((x) => x.urgente).length,
    totalProximos: r2(proximos.reduce((a, x) => a + x.valor, 0)),
    totalAnteriores: r2(anteriores.reduce((a, x) => a + (Number(x.valor) || 0), 0)),
  };
}

// Distribuição do dinheiro previsto do ciclo: já pago (inclui agendado e reservado),
// planejado (contas do plano ainda abertas) e livre. Dinheiro previsto não é saldo do banco.
export function distribuicao(previsto, jaPago, planejado) {
  const p = Math.max(0, previsto);
  const livre = r2(Math.max(0, p - jaPago - planejado));
  const passa = r2(Math.max(0, jaPago + planejado - p));
  return { previsto: r2(p), jaPago: r2(jaPago), planejado: r2(planejado), livre, passa };
}
