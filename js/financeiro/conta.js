// =========================================================
// DINHEIRO POR CONTA (FC-001; antes core/protecao.js, PE-004.2). Puro: lê o estado, não grava.
// Por conta corrente:
//   referência   saldo que vale (financeiro/referencia.js: banco × conferido, com confiança)
//   − comprometido  pagamentos processando/agendados desta conta que a referência ainda NÃO mostra
//                   (F1: mostrado = evidência do banco na janela da conciliação, ou pendente vinda
//                   da integração sobre o saldo disponível). Sem evidência, continua comprometido.
//   − automáticos   débitos automáticos do ciclo aberto ainda não registrados
//   − reserva       reserva de segurança da conta (bancos[i].reserva)
//   = disponível    pode ficar negativo: é a FALTA daquele banco, nunca escondida por outro
// incertos: o saldo do banco caiu e nada prova qual pagamento saiu → a Savia protege o dinheiro
//           (continua comprometido) e pergunta; nunca muda registro sozinha.
// Fora do disponível: poupança, cartão, conta sem saldo conhecido ou desatualizada.
// O dinheiro previsto (entrada que ainda não caiu) NUNCA entra aqui.
// =========================================================
import { contasCorrentes } from "../core/contasCorrentes.js";
import { saldoAtual, saindoDaConta } from "../core/saldo.js";
import { pagamento } from "../core/plan.js";
import { ligacoes } from "../core/conciliar.js";
import { referenciaDaConta } from "./referencia.js";
import { debitoQueMostra, tolerancia } from "./evidencia.js";
import { extDaConta } from "./fonteBanco.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
export { HORAS_BANCO, DIAS_CONFERIDO } from "./referencia.js";

// Compatível com protecao.baseDaConta (mesmo formato, mais confiança e motivos)
export const baseDaConta = (state, b, ext, agora = Date.now()) => referenciaDaConta(state, b, ext, agora);

// Débitos automáticos do ciclo aberto que ainda não foram registrados, por conta
export function automaticosDaSemana(state, week) {
  const out = {};
  if (!week) return out;
  week.items.forEach((i) => {
    if (!i.debito || pagamento(state, week.iso, i.id)) return;
    (out[i.debito] ||= []).push({ id: i.id, nome: i.nome, valor: r2(n(i.valor)), vence: i.vence || null });
  });
  return out;
}

const pergunta = (x) => `O pagamento de ${x.nome} já saiu do banco?`;

export function protecaoDaConta(state, b, { ext = null, automaticos = [], agora = Date.now(), transacoes = null } = {}) {
  const base = baseDaConta(state, b, ext, agora);
  const txs = transacoes || (ext && ext.transacoes) || [];
  const lig = ligacoes(state);
  const usadas = new Set();
  const marcados = saindoDaConta(state, b.id).map((x) => {
    const p = ((state.pagos || {})[x.iso] || {})[x.item] || {};
    return { ...x, integracao: !!(p.origem && p.origem.fonte === "integracao"), registro: p };
  });
  // Já mostrado pela referência? Só com evidência (nunca pela simples mudança do saldo)
  const mostrado = (x) => {
    if (base.fonte !== "banco") return null;
    if (base.qual === "disponivel" && x.integracao) return { por: "integracao" };
    const outras = new Set([...lig.entries()].filter(([, a]) => !(a.iso === x.iso && a.id === x.item)).map(([k]) => k));
    const t = debitoQueMostra(txs, { ...x.registro, valor: x.valor, data: x.registro.data || x.data }, { usadas: new Set([...usadas, ...outras]), tipoSaldo: base.qual });
    if (!t) return null;
    usadas.add(t.chave);
    return { por: "banco", transacao: t.chave, pendente: !!t.pendente };
  };
  const avaliados = marcados.map((x) => ({ ...x, mostrado: mostrado(x) }));
  const refletidos = avaliados.filter((x) => x.mostrado);
  const processando = avaliados.filter((x) => !x.mostrado);
  const vaiSair = r2(processando.reduce((a, x) => a + x.valor, 0));
  // Incertos: o banco mostra menos que o calculado e a diferença não é explicada por nada provado
  const incertos = [];
  if (base.fonte === "banco" && base.alternativa && base.alternativa.fonte === "savia") {
    const explicado = refletidos.reduce((a, x) => a + x.valor, 0);
    const residual = r2(n(base.alternativa.valor) - base.valor - explicado);
    if (residual >= tolerancia(residual)) {
      processando.filter((x) => x.valor <= residual + tolerancia(x.valor) && (x.registro.refletido || {})[`banco:${base.em}`] !== "nao").forEach((x) => incertos.push({ tipo: "pagamento", iso: x.iso, id: x.item, item: x.item, nome: x.nome, valor: x.valor, motivo: "o saldo do banco caiu, mas nenhum movimento prova este pagamento", pergunta: pergunta(x) }));
    }
  }
  // Marcados para conferir pela pessoa ("Não tenho certeza")
  marcados.filter((x) => x.registro.conferir === true && !incertos.some((i) => i.iso === x.iso && i.id === x.item))
    .forEach((x) => incertos.push({ tipo: "pagamento", iso: x.iso, id: x.item, item: x.item, nome: x.nome, valor: x.valor, motivo: "marquei para conferir", pergunta: pergunta(x) }));
  const auto = r2(automaticos.reduce((a, x) => a + x.valor, 0));
  const reserva = r2(Math.max(0, n(b.reserva)));
  const corrente = b.tipo !== "savings";
  const seguro = base.valor != null && base.estado === "ok";
  const livre = seguro ? r2(base.valor - vaiSair - auto - reserva) : null;
  const qualidade = base.valor == null ? "desconhecido" : base.estado === "desatualizado" ? "desatualizado" : incertos.length || base.confirmar ? "estimado" : "ok";
  const limpa = ({ registro, ...x }) => x;
  return {
    id: b.id, nome: b.banco || "Conta", corrente, base,
    processando: processando.map(limpa), refletidos: refletidos.map(limpa), incertos, vaiSair, automaticos, auto, reserva,
    protegido: r2(vaiSair + auto + reserva),
    livre, falta: livre != null && livre < -0.004 ? r2(-livre) : 0,
    qualidade,
    entra: seguro && corrente,
  };
}

// Visão por banco e total. O total NUNCA compensa a falta de um banco com a sobra de outro (F4):
//   disponivel = soma do que sobra onde sobra · faltas = o que falta em cada banco
export function disponivelParaUsar(state, { week = null, extDe = (id) => extDaConta(state, id), agora = Date.now() } = {}) {
  const autos = automaticosDaSemana(state, week);
  const contas = contasCorrentes(state).map((b) => protecaoDaConta(state, b, { ext: extDe(b.id), automaticos: autos[b.id] || [], agora }));
  const usadas = contas.filter((c) => c.entra);
  const soma = (f) => r2(usadas.reduce((a, c) => a + f(c), 0));
  const correntes = contas.filter((c) => c.corrente);
  const faltas = usadas.filter((c) => c.falta > 0).map((c) => ({ id: c.id, nome: c.nome, falta: c.falta }));
  return {
    contas,
    disponivel: usadas.length ? soma((c) => Math.max(0, c.livre)) : null,
    faltas,
    totalFaltas: soma((c) => c.falta),
    nosBancos: usadas.length ? soma((c) => c.base.valor) : null,
    vaiSair: soma((c) => c.vaiSair),
    automaticos: soma((c) => c.auto),
    reservas: soma((c) => c.reserva),
    protegido: soma((c) => c.protegido),
    incertos: contas.flatMap((c) => c.incertos.map((i) => ({ ...i, conta: c.id, contaNome: c.nome }))),
    fora: correntes.filter((c) => !c.entra), // desconhecido ou desatualizado: avisar
    guardado: contas.filter((c) => !c.corrente && c.base.valor != null),
    confirmar: contas.filter((c) => c.base.confirmar),
  };
}

// "Depois deste pagamento, você terá US$ X disponíveis" — na conta escolhida
export function impactoDoPagamento(state, bancoId, valor, opts = {}) {
  const b = contasCorrentes(state).find((x) => x.id === bancoId);
  if (!b) return { conhecido: false };
  const p = protecaoDaConta(state, b, { ext: opts.ext !== undefined ? opts.ext : extDaConta(state, bancoId), ...opts });
  if (p.livre == null) return { conhecido: false, motivo: p.base.estado, conta: p.nome };
  const depois = r2(p.livre - n(valor));
  return { conhecido: true, conta: p.nome, antes: p.livre, depois, semSaldo: depois < -0.004, qualidade: p.qualidade };
}

// Saldo que as páginas mostram para uma conta (F7: Contas, Evoluir e Hoje leem o mesmo)
export function saldoDeReferencia(state, b, { ext, agora = Date.now() } = {}) {
  const r = referenciaDaConta(state, b, ext !== undefined ? ext : extDaConta(state, b.id), agora);
  return r.valor;
}
