// =========================================================
// PLANO DA SEMANA — monta as missões, distribui o dinheiro
// e passa o que não coube para a semana seguinte.
// Ordem: estratégia (goals/estrategia.js) — comprometidos (pago, agendado,
// débito automático) → vida → cartões → atrasados → contas…; a pessoa pode
// mudar a ordem da semana (state.ordem) e passar contas para a próxima
// (state.adiados). Cartão nunca some: mínimo sem pagamento marcado passa adiante.
// =========================================================
import { toISO, fromISO, addDays, dueInWeek, fator, pagamentoAnterior, pagamentoSeguinte, proximoPagamento } from "./calendar.js";
import { turnosDaSemana, liquido, gasDaSemana, custoGas } from "./lyft.js";
import { simplesDaSemana, simplesLiquido } from "./extra.js";
import { ajudaDa } from "./juntas.js";
import { recebidoValor } from "./receber.js";
import { parte } from "./config.js";
import { usaEntradas, entradasDaSemana, totalEntradas, calcsUsadas, lista as listaEntradas, totalAvulsas } from "./entradas.js";
import { liquidoFonte } from "./extra.js";
import { guardarPorSemana } from "../goals/modelo.js";
import { camada, camadaDe } from "../goals/estrategia.js";
import { itensDevolvidos, devolvidoAoCaixa, taxasDevolucao } from "./devolucoes.js";

// O plano começa em seed.inicio (primeiro pagamento depois de montar a carteira)

export const GROUPS = [
  { id: "vida", label: "Vida da semana", hint: "" },
  { id: "contas", label: "Contas do mês", hint: "" },
  { id: "investimento", label: "Investimentos", hint: "" },
  { id: "minimos", label: "Mínimos das dívidas", hint: "" },
  { id: "pedidos", label: "Pedidos e ocasiões", hint: "" },
  { id: "colchao", label: "Poupança", hint: "" },
];

// Grupos cujo valor que faltou passa para a próxima semana
const CARRY_GROUPS = ["contas", "investimento", "minimos", "pedidos"];

// Extra Money da semana (todas as calculadoras): turnos − gasolina do cashout + entradas simples.
// Sem registros, o valor digitado à mão.
export function lyftDa(state, iso) {
  const turnos = turnosDaSemana(state, iso);
  const gas = custoGas(gasDaSemana(state, iso));
  const simples = simplesDaSemana(state, iso);
  if (turnos.length || gas || simples.length) {
    const valor = turnos.reduce((a, t) => a + liquido(t), 0) - gas + simples.reduce((a, e) => a + simplesLiquido(e), 0);
    return { valor, turnos: turnos.length + simples.length, gas };
  }
  return { valor: Number((state.renda[iso] || {}).lyft) || 0, turnos: 0, gas: 0 };
}

// Conta compartilhada na semana: "dividido" (padrão) ou "sozinha"
export const divisao = (state, iso, id) => ((state.compart || {})[iso] || {})[id] || "dividido";

// Extra Money que não está ligado a nenhuma entrada cadastrada
function extraSolto(state, iso) {
  const ligadas = calcsUsadas(state);
  const fontes = parte(state, "fontes");
  const ligado = fontes.filter((f) => ligadas.includes(f.id)).reduce((a, f) => a + liquidoFonte(state, f, iso), 0);
  return lyftDa(state, iso).valor - ligado;
}

export function rendaDa(state, iso) {
  const r = state.renda[iso] || {};
  if (usaEntradas(state, iso)) {
    const ent = totalEntradas(entradasDaSemana({ fontes: parte(state, "fontes") }, state, iso));
    return ent + extraSolto(state, iso) + (Number(r.extras) || 0) + totalAvulsas(state, iso) + ajudaDa(state, iso) + recebidoValor(state, iso);
  }
  return (Number(r.salario) || 0) + (Number(r.extras) || 0) + totalAvulsas(state, iso) + lyftDa(state, iso).valor + ajudaDa(state, iso) + recebidoValor(state, iso);
}

// Renda usada no plano: a digitada; se ainda não tem, a meta semanal (previsão)
export function rendaEfetiva(seed, state, iso) {
  if (usaEntradas(state, iso)) {
    // Entradas cadastradas: o fixo já é certo; variáveis entram com o previsto
    const temFixo = listaEntradas(state).some((e) => e.tipo === "fixo");
    const base = rendaDa(state, iso) + (temFixo ? 0 : seed.metas.piso) + devolvidoAoCaixa(state, iso) - taxasDevolucao(state, iso);
    return { valor: Math.max(0, base - jurosDa(state, iso)), previsao: !temFixo };
  }
  const salario = Number((state.renda[iso] || {}).salario) || 0;
  const extras = rendaDa(state, iso) - salario; // Lyft, ajudas, recebimentos
  // Sem salário digitado: usa a meta como previsão do salário e soma os extras já registrados
  // Pagamento devolvido com evidência de que o dinheiro não saiu (ou voltou) volta a ficar disponível; taxa informada sai
  const base = (salario > 0 ? salario + extras : seed.metas.piso + extras) + devolvidoAoCaixa(state, iso) - taxasDevolucao(state, iso);
  // Juros e multas pagos na semana saem do dinheiro disponível
  return { valor: Math.max(0, base - jurosDa(state, iso)), previsao: !(salario > 0) };
}

// Pagamento registrado: true (antigo) ou { valor, juros, data }
export function pagamento(state, iso, id) {
  const p = (state.pagos[iso] || {})[id];
  return p ? (typeof p === "object" ? p : { valor: null, juros: 0 }) : null;
}

export function jurosDa(state, iso) {
  return Object.values(state.pagos[iso] || {}).reduce((a, p) => a + (p && typeof p === "object" && !p.anterior ? Number(p.juros) || 0 : 0), 0);
}

// Quanto ainda falta de um item (considera pagamento parcial registrado)
export function restante(state, iso, item, coberto) {
  const p = pagamento(state, iso, item.id);
  // "Paguei tudo" (ex.: câmbio deixou o valor diferente) não deixa resto
  if (p) return p.valor == null || p.quitado ? 0 : Math.max(0, item.valor - p.valor);
  return Math.max(0, item.valor - (coberto || 0));
}

export const FREQS = [
  { id: "mensal", label: "Todo mês" }, { id: "bimestral", label: "A cada 2 meses" },
  { id: "trimestral", label: "A cada 3 meses" }, { id: "semestral", label: "A cada 6 meses" }, { id: "anual", label: "Uma vez por ano" },
];
const MESES_FREQ = { mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };

// Item vale nesta semana? (respeita desde / ate)
const ativo = (it, iso) => (!it.desde || iso >= it.desde) && (!it.ate || iso <= it.ate);

export function baseItems(seed, state, payday) {
  const iso = toISO(payday);
  const items = [];
  const add = (it) => items.push({ acao: "guardar", ...it });
  const f = fator(payday); // semanas no período (1 = semanal)
  const r2 = (n) => Math.round(n * 100) / 100;

  seed.semanais.filter((s) => ativo(s, iso)).forEach((s) => {
    const total = r2(s.valor * f);
    const it = { ...s, valor: total, acao: s.grupo === "vida" ? "usar" : "guardar" };
    if (s.compartilhado) {
      const sozinha = divisao(state, iso, s.id) === "sozinha";
      it.valor = sozinha ? total : r2(total / 2);
      it.detalhe = sozinha ? "paguei sozinha" : `minha parte · total ${total.toFixed(2).replace(".", ",")}`;
    }
    if (s.valorMoeda && total) it.valorMoeda = r2(s.valorMoeda * f * (it.valor / total));
    add(it);
  });

  const r = seed.reservasMensais;
  const its = (r.itens || []).filter((i) => ativo(i, iso));
  if (its.length) {
    const mensal = its.reduce((a, b) => a + b.valor, 0);
    add({ id: r.id, nome: r.nome, detalhe: its.map((i) => i.nome).join(", "), valor: r2(((mensal * 12) / 52) * f), grupo: r.grupo });
  }

  // Vale pela data de vencimento (não pela sexta), para respeitar desde/até
  // frequência: mensal, bimestral, trimestral, semestral ou anual (conta a partir de "desde")
  [...seed.mensais, ...(seed.parcelas || [])].forEach((m) => {
    // Cobrada no cartão: vai para a fatura (config.cobrancasNoCartao); o caixa paga o cartão
    if (m.cobraEm && seed.cartoes.some((c) => c.id === m.cobraEm)) return;
    const d = dueInWeek(m.dia, payday);
    if (!d || !ativo(m, toISO(d))) return;
    const n = MESES_FREQ[m.freq] || 1;
    if (n > 1) {
      const ref = fromISO(m.desde || seed.inicio);
      const dif = (d.getFullYear() - ref.getFullYear()) * 12 + d.getMonth() - ref.getMonth();
      if (((dif % n) + n) % n !== 0) return;
    }
    add({ ...m, vence: d, acao: "pagar", estimativa: m.estimativa || m.diaConfirmar });
  });

  seed.cartoes.forEach((c) => {
    const d = dueInWeek(c.dia, payday);
    if (d) add({ id: `min-${c.id}`, nome: `${c.nome} — mínimo`, valor: c.minimo, vence: d, grupo: "minimos", estimativa: !c.confirmado, acao: "pagar", cartao: c.id, ...(c.debito ? { debito: c.debito } : {}) });
  });

  // Conta em atraso herda "só valor inteiro" da conta de origem (ex.: seguro1 → seguro1-atraso)
  const inteiro = (p) => p.semParcial || [...seed.mensais, ...(seed.parcelas || [])].some((m) => m.semParcial && String(p.id).startsWith(`${m.id}-`));
  seed.pontuais.filter((p) => p.semana === iso).forEach((p) => add({ ...p, acao: "pagar", semParcial: inteiro(p) }));

  // Pagamento avulso (ex.: "Pagar cartão" sem mínimo na semana): entra na semana da data
  (state.avulsos || []).filter((a) => a.semana === iso).forEach((a) => add({ id: a.id, nome: a.nome, valor: Number(a.valor) || 0, vence: fromISO(a.data), acao: "pagar", grupo: "minimos", cartao: a.cartao, avulso: true }));

  seed.reservasPrazo.forEach((rp) => {
    if (rp.semanas.includes(iso)) add({ id: rp.id, nome: rp.nome, valor: rp.total / rp.semanas.length, grupo: rp.grupo });
  });

  seed.pedidos.forEach((p) => {
    const v = p.parcelas[iso];
    if (v) add({ id: p.id, nome: p.nome, valor: v, vence: fromISO(p.vence), grupo: "pedidos", protegido: true, naoAtrasa: !!p.naoAtrasa });
  });

  (state.pedidos || []).forEach((p) => {
    const v = p.parcelas[iso];
    if (v) add({ id: p.id, nome: p.nome, valor: v, vence: fromISO(p.data), grupo: "pedidos" });
  });

  // Quanto guardo por semana para cada objetivo em dinheiro (vai para a conta dele)
  guardarPorSemana(state).forEach((g) => add({ id: g.id, nome: g.nome, valor: r2(g.valor * f), grupo: "colchao", acao: "guardar", conta: g.conta, objetivo: g.objetivo }));
  return items;
}

// Ordem de prioridade final, em camadas:
// Ordem de distribuição: definida pela estratégia (js/goals/estrategia.js).
// Hoje: essenciais · atrasados · contas e mínimos · futuras · reservas · objetivos · pedidos.
// O que sobra no fim vai para a dívida que mais custa (ataque).
export const TIER_OBJETIVOS = camadaDe("objetivos");
export const tier = (i) => camada(i);
export function priorityOrder(items) {
  const t = (d) => (d ? d.getTime() : Infinity);
  return [...items].sort((a, b) =>
    tier(a) - tier(b) || (b.veioDe ? 1 : 0) - (a.veioDe ? 1 : 0) || t(a.vence) - t(b.vence));
}

// Minha ordem da semana: as contas que eu ordenei vêm na minha ordem; o que está
// comprometido (pago, agendado, débito automático) fica sempre no topo
export function ordemDaSemana(state, iso, sugerida) {
  const minha = (state.ordem || {})[iso];
  if (!minha || !minha.length) return sugerida;
  const pos = new Map(minha.map((id, k) => [id, k]));
  // Parte ligada a uma conta da minha ordem (resto "~r" ou carregada "@semana") fica junto dela
  const base = (id) => String(id).split("@")[0].split("~")[0].split("^")[0];
  const p = (i) => (pos.has(i.id) ? pos.get(i.id) : pos.has(i.restoDe) ? pos.get(i.restoDe) + 0.5 : pos.has(base(i.id)) ? pos.get(base(i.id)) + 0.25 : Infinity);
  const travados = sugerida.filter((i) => i.travado);
  const resto = sugerida.filter((i) => !i.travado).map((i, k) => ({ i, k })).sort((a, b) => p(a.i) - p(b.i) || a.k - b.k).map((x) => x.i);
  return [...travados, ...resto];
}

// Semana (dia de pagamento) em que uma data cai: o último pagamento até a data
export function semanaDaData(d) {
  const p = proximoPagamento(d);
  return toISO(p) === toISO(d) ? p : pagamentoAnterior(p);
}

// Pagamento agendado: continua agendado até eu confirmar que saiu.
// Registro antigo sem a marca: agendado enquanto a data não chegou.
export const ehAgendado = (p, hoje = toISO(new Date())) => !!p && typeof p === "object" && (p.agendado === true || (p.agendado === undefined && !!p.data && p.data > hoje));

export function allocate(week, renda) {
  let rest = renda;
  const cover = {};
  // Incluí nesta semana: entra inteira depois do plano, sem tirar dinheiro de outra conta
  // (se não couber, aparece como falta — nada passa sozinho para a próxima)
  const incluidas = week.ordem.filter((i) => i.incluido);
  week.ordem.filter((i) => !i.incluido).forEach((i) => {
    // Passei para a próxima semana: não recebe nada agora (vai adiante como falta)
    if (i.adiado) { cover[i.id] = 0; return; }
    // Comprometido (pago, agendado, débito automático): sai inteiro, mesmo sem dinheiro bastante
    if (i.travado) { cover[i.id] = i.valor; rest -= i.valor; return; }
    // Só aceita o valor inteiro: ou cobre tudo, ou fica para depois (o dinheiro segue para a próxima)
    if (i.semParcial && rest < i.valor - 0.005) { cover[i.id] = 0; return; }
    const c = Math.max(0, Math.min(i.valor, rest));
    cover[i.id] = c;
    rest -= c;
  });
  incluidas.forEach((i) => { cover[i.id] = i.valor; rest -= i.valor; });
  return { cover, ataque: Math.max(0, rest), falta: rest < -0.005 ? Math.round(-rest * 100) / 100 : 0 };
}

// Contas que saíram deste ciclo porque eu antecipei (trouxe para um ciclo anterior)
export function antecipadasDe(state, iso) {
  const out = new Set();
  Object.entries(state.antecipados || {}).forEach(([para, m]) => {
    if (para >= iso) return;
    Object.values(m || {}).forEach((a) => { if (a && a.de === iso) out.add(String(a.id)); });
  });
  return out;
}

// Semana completa, já com o que veio da semana anterior
// cache por estado: evita recalcular a cadeia de semanas
const caches = new WeakMap();
export function invalidate(state) { caches.delete(state); }

export function buildWeek(seed, state, payday) {
  const iso = toISO(payday);
  let cache = caches.get(state);
  if (!cache) caches.set(state, (cache = new Map()));
  if (cache.has(iso)) return cache.get(iso);
  const w = buildWeekRaw(seed, state, payday, iso);
  cache.set(iso, w);
  return w;
}

function buildWeekRaw(seed, state, payday, iso) {
  let carry = [];

  if (iso > seed.inicio) {
    const prev = buildWeek(seed, state, pagamentoAnterior(payday));
    const prevRenda = rendaEfetiva(seed, state, prev.iso).valor;
    {
      const { cover } = allocate(prev, prevRenda);
      // Cartão nunca some: o mínimo só sai da lista quando o pagamento é marcado
      // (o dinheiro "cobrir" no plano não prova que foi pago)
      // Vale também para conta marcada "não pode atrasar" (ex.: aluguel)
      // e para conta que eu incluí na semana (incluir é plano, não pagamento)
      const cob = (i) => ((i.cartao || i.naoAtrasa || i.incluido) && !i.debito && !pagamento(state, prev.iso, i.id) ? 0 : cover[i.id]);
      // Valor original da conta (o item da semana pode estar com o valor que saiu)
      const orig = (i) => { const { travado, adiado, original, ...x } = i; return { ...x, valor: original ?? i.valor }; };
      const limpa = (i) => { const { incluido, ...x } = i; return x; };
      carry = prev.items.map(orig)
        // (parte paga de conta com resto na mesma semana: quem passa adiante é o resto)
        .filter((i) => CARRY_GROUPS.includes(i.grupo) && !i.temResto && restante(state, prev.iso, i, cob(i)) > 0.005)
        .map((i) => ({
          ...limpa(i),
          id: i.veioDe ? i.id : `${i.id}@${prev.iso}`,
          valor: restante(state, prev.iso, i, cob(i)),
          veioDe: i.veioDe || prev.iso,
          atrasado: i.atrasado || (i.vence && i.vence < payday),
        }));
    }
  }

  // Já comprometido: pagamento marcado (o valor real, se foi maior) e débito automático.
  // Passar para a próxima: só o que ainda pode esperar.
  const pagos = (state.pagos || {})[iso] || {};
  const adiados = (state.adiados || {})[iso] || {};
  const incluidos = (state.incluidos || {})[iso] || {};
  const marcar = (i) => {
    const p = pagos[i.id];
    // PE-004.2 "Já tinha pago": quita o compromisso deste ciclo sem usar o dinheiro dele
    // (o dinheiro saiu antes, em p.data). Fica travado com valor 0 na distribuição; o valor pago fica em pagoAntes.
    if (p && typeof p === "object" && p.anterior) {
      return [{ ...i, travado: true, original: i.valor, valor: 0, pagoAntes: { valor: Math.round(((Number(p.valor) || 0) + (Number(p.juros) || 0)) * 100) / 100, data: p.data || null } }];
    }
    if (p && typeof p === "object") {
      const saiu = (Number(p.valor) || 0) + (Number(p.juros) || 0);
      // Paguei tudo: conta o que saiu (pode ser mais, ex.: cartão acima do mínimo). Parte: só o que saiu; o resto passa adiante
      const v = Math.round(saiu * 100) / 100;
      const t = { ...i, travado: true, original: i.valor, valor: p.quitado === false ? v : Math.max(i.valor, v) };
      // Conta que não pode atrasar paga (ou reservada) em parte: o resto continua NESTA semana,
      // ligado à mesma conta (id "<id>~r"), em vez de passar para depois do prazo
      if (p.quitado === false && i.naoAtrasa && !i.cartao) {
        const resto = Math.round((i.valor - (Number(p.valor) || 0)) * 100) / 100;
        if (resto > 0.005) return [{ ...t, temResto: true }, ...marcar({ ...i, id: `${i.id}~r`, valor: resto, restoDe: i.id })];
      }
      return [t];
    }
    if (p === true) return [{ ...i, travado: true, original: i.valor }];
    if (i.debito) return [{ ...i, travado: true }];
    if (incluidos[i.id]) return [{ ...i, incluido: true }];
    if (adiados[i.id]) return [{ ...i, adiado: true }];
    return [i];
  };
  // Antecipadas: a conta de um ciclo futuro veio para este (id "<id>^<ciclo de origem>", vencimento original);
  // no ciclo de origem ela não aparece de novo. Devolvidas: a obrigação que voltou (core/devolucoes.js).
  const sairam = antecipadasDe(state, iso);
  const daqui = baseItems(seed, state, payday).filter((i) => !sairam.has(String(i.id)));
  const vieram = Object.entries((state.antecipados || {})[iso] || {}).flatMap(([chave, a]) => {
    if (!a || !a.de || a.de <= iso) return [];
    const orig = baseItems(seed, state, fromISO(a.de)).find((i) => String(i.id) === String(a.id));
    return orig ? [{ ...orig, id: chave, antecipadoDe: a.de }] : [];
  });
  const devolvidos = itensDevolvidos(state, iso).map((d) => ({ ...d, vence: d.vence ? fromISO(d.vence) : null, atrasado: !!d.vence && fromISO(d.vence) < payday }));
  const items = [...carry, ...daqui, ...vieram, ...devolvidos].flatMap(marcar);
  const sum = (g) => items.filter((i) => g.includes(i.grupo)).reduce((a, b) => a + b.valor, 0);
  const precisa = sum(["contas", "investimento", "minimos", "vida", "pedidos"]);

  return {
    iso,
    items,
    ordem: ordemDaSemana(state, iso, priorityOrder(items)),
    precisa,
    piso: seed.metas.piso,
    meta: seed.metas.meta,
    turbo: seed.metas.turbo,
  };
}

// Simula as próximas semanas com a renda digitada (ou a meta) e responde:
// quando tudo fica em dia, quando começa o ataque à dívida e o que não fecha no prazo.
export function projetar(seed, state, from, max = 30) {
  let emDia = null, ataqueDesde = null;
  const alertas = new Map();
  let payday = from;
  for (let k = 0; k < max && !(emDia && ataqueDesde); k++, payday = pagamentoSeguinte(payday)) {
    const w = buildWeek(seed, state, payday);
    const { cover, ataque } = allocate(w, rendaEfetiva(seed, state, w.iso).valor);
    w.items.filter((i) => i.grupo === "pedidos" && i.atrasado && !alertas.has(i.nome))
      .forEach((i) => alertas.set(i.nome, i.vence));
    const pendente = w.items.some((i) => ["contas", "minimos", "pedidos"].includes(i.grupo) && i.valor - (cover[i.id] || 0) > 0.005);
    if (!emDia && !pendente) emDia = payday;
    if (!ataqueDesde && ataque > 0) ataqueDesde = payday;
  }
  return { emDia, ataqueDesde, alertas: [...alertas].map(([nome, vence]) => ({ nome, vence })) };
}

// Quanto sobra para a dívida em cada semana (para simular a quitação)
export function serieAtaque(seed, state, from, semanas = 156) {
  const out = [];
  let payday = from;
  for (let k = 0; k < semanas; k++, payday = pagamentoSeguinte(payday)) {
    const w = buildWeek(seed, state, payday);
    out.push({ payday, fator: fator(payday), valor: allocate(w, rendaEfetiva(seed, state, w.iso).valor).ataque });
  }
  return out;
}

// Quanto já paguei de uma conta (inclui as semanas em que ela foi carregada: id@semana)
export function pagoDe(state, id) {
  let total = 0, quitado = false, data = null;
  Object.values(state.pagos || {}).forEach((sem) => Object.entries(sem || {}).forEach(([k, p]) => {
    if (k !== id && k.split("@")[0].split("^")[0] !== id) return;
    if (p === true) { quitado = true; return; }
    if (!p || typeof p !== "object") return;
    total += (Number(p.valor) || 0);
    if (p.quitado) quitado = true;
    if (p.data && (!data || p.data > data)) data = p.data;
  }));
  return { total: Math.round(total * 100) / 100, quitado, data };
}
