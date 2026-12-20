// =========================================================
// PROTEÇÃO — "Disponível para usar" (PE-004.2). Puro: lê o estado, não grava nada.
// Por conta corrente:
//   base      saldo mais recente entre o do banco conectado e o da Savia (último conferido
//             + movimentos registrados). Banco antigo nunca passa por cima de um informado depois.
//             Desconhecido → null. Velho → "desatualizado": não entra no Disponível.
//   − ainda vai sair   pagamentos processando/agendados desta conta (saldo.saindoDaConta)
//                      que a base ainda NÃO mostra. Se a base é o disponível do banco e o
//                      pagamento já apareceu lá como pendente (veio da integração), não sai de novo.
//   − débitos automáticos previstos no ciclo aberto que ainda não foram registrados
//   − reserva de segurança da conta (state.bancos[i].reserva): proteção do plano, não bloqueio no banco
//   = livre (pode ficar negativo: é mostrado como falta, nunca escondido)
// Fora do Disponível: poupança (tipo savings), cartão (limite não é dinheiro), conta sem saldo
// conhecido ou desatualizado. O dinheiro previsto (salário que ainda não caiu) NUNCA entra aqui.
// =========================================================
import { contasCorrentes } from "./contasCorrentes.js";
import { base as baseConferida, saldoAtual, saindoDaConta } from "./saldo.js";
import { pagamento } from "./plan.js";

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;

// Dados (ajustáveis): depois disso o saldo é tratado como desatualizado
export const HORAS_BANCO = 24;       // saldo recebido do banco
export const DIAS_CONFERIDO = 7;     // saldo da Savia: dias desde a última conferência com o banco

const tsDe = (v) => (v == null ? null : typeof v === "number" ? v : Date.parse(v) || null);

// Qual saldo vale para a conta. ext (opcional) = saldo do banco conectado:
//   { disponivel, atual, em, dataDoBanco }
export function baseDaConta(state, b, ext, agora = Date.now()) {
  const conf = baseConferida(state, b);
  const savia = conf ? { valor: saldoAtual(state, b, agora), em: tsDe(conf.em), fonte: "savia" } : null;
  const temBanco = ext && (ext.disponivel != null || ext.atual != null);
  const banco = temBanco ? {
    valor: ext.disponivel != null ? n(ext.disponivel) : n(ext.atual),
    qual: ext.disponivel != null ? "disponivel" : "atual",
    em: tsDe(ext.em), dataDoBanco: !!ext.dataDoBanco, fonte: "banco",
  } : null;
  let escolhido = null, confirmar = false;
  if (banco && savia) {
    escolhido = (savia.em || 0) > (banco.em || 0) ? savia : banco;
    // Banco sem a hora dele e conferência quase ao mesmo tempo: a ordem é incerta
    if (!banco.dataDoBanco && Math.abs((savia.em || 0) - (banco.em || 0)) < 36e5) confirmar = true;
  } else escolhido = banco || savia;
  if (!escolhido || escolhido.valor == null) return { valor: null, estado: "desconhecido", fonte: null };
  const limite = escolhido.fonte === "banco" ? HORAS_BANCO * 36e5 : DIAS_CONFERIDO * 864e5;
  const idade = escolhido.em ? agora - escolhido.em : Infinity;
  return { ...escolhido, idade, estado: idade > limite ? "desatualizado" : "ok", confirmar };
}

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

export function protecaoDaConta(state, b, { ext = null, automaticos = [], agora = Date.now() } = {}) {
  const base = baseDaConta(state, b, ext, agora);
  const saindo = saindoDaConta(state, b.id);
  // Já aparece no disponível do banco: pendente que veio do próprio banco (integração)
  const jaNoBanco = (x) => base.fonte === "banco" && base.qual === "disponivel" && x.integracao;
  const marcados = saindo.map((x) => {
    const p = ((state.pagos || {})[x.iso] || {})[x.item] || {};
    return { ...x, integracao: !!(p.origem && p.origem.fonte === "integracao") };
  });
  const processando = marcados.filter((x) => !jaNoBanco(x));
  const refletidos = marcados.filter(jaNoBanco);
  const vaiSair = r2(processando.reduce((a, x) => a + x.valor, 0));
  const auto = r2(automaticos.reduce((a, x) => a + x.valor, 0));
  const reserva = r2(Math.max(0, n(b.reserva)));
  const corrente = b.tipo !== "savings";
  const seguro = base.valor != null && base.estado === "ok";
  return {
    id: b.id, nome: b.banco || "Conta", corrente, base,
    processando, refletidos, vaiSair, automaticos, auto, reserva,
    protegido: r2(vaiSair + auto + reserva),
    livre: seguro ? r2(base.valor - vaiSair - auto - reserva) : null,
    entra: seguro && corrente,
  };
}

// Visão do Hoje: soma só o que é seguro; o resto aparece com o motivo
export function disponivelParaUsar(state, { week = null, extDe = () => null, agora = Date.now() } = {}) {
  const autos = automaticosDaSemana(state, week);
  const contas = contasCorrentes(state).map((b) => protecaoDaConta(state, b, { ext: extDe(b.id), automaticos: autos[b.id] || [], agora }));
  const usadas = contas.filter((c) => c.entra);
  const soma = (f) => r2(usadas.reduce((a, c) => a + f(c), 0));
  const correntes = contas.filter((c) => c.corrente);
  return {
    contas,
    disponivel: usadas.length ? soma((c) => c.livre) : null,
    nosBancos: usadas.length ? soma((c) => c.base.valor) : null,
    vaiSair: soma((c) => c.vaiSair),
    automaticos: soma((c) => c.auto),
    reservas: soma((c) => c.reserva),
    protegido: soma((c) => c.protegido),
    fora: correntes.filter((c) => !c.entra), // desconhecido ou desatualizado: avisar
    guardado: contas.filter((c) => !c.corrente && c.base.valor != null),
    confirmar: contas.filter((c) => c.base.confirmar),
  };
}

// "Depois deste pagamento, você terá US$ X disponíveis" — na conta escolhida
export function impactoDoPagamento(state, bancoId, valor, opts = {}) {
  const b = contasCorrentes(state).find((x) => x.id === bancoId);
  if (!b) return { conhecido: false };
  const p = protecaoDaConta(state, b, opts);
  if (p.livre == null) return { conhecido: false, motivo: p.base.estado, conta: p.nome };
  const depois = r2(p.livre - n(valor));
  return { conhecido: true, conta: p.nome, antes: p.livre, depois, semSaldo: depois < -0.004 };
}
