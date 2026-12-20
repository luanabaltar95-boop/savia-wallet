// =========================================================
// HOJE — resumo do ciclo (PE-004.3). Um cartão só:
//   · antes de cair o pagamento: o PREVISTO e a data
//   · depois: o que RESTA do que caiu (recebido − já pago − processando/agendado − reservado)
//   · linha compacta: Recebido · Já pago · Processando · Resta (cada pagamento atualiza na hora)
//   · barra: pago | em curso | resta
//   · uma linha do banco: "Livre nos bancos" (core/protecao) — outro número, nunca somado
//     ao ciclo; saldo desconhecido/desatualizado vira aviso, nunca zero
//   · risco urgente (vence até amanhã sem dinheiro no plano) fica visível
// Ao rolar, uma barra fixa mostra o que resta (#resta-fixa).
// =========================================================
import { money, numero } from "../core/format.js";
import { esc } from "../components/ui.js";
import { contaLigada } from "../integracao/painel.js";

const r2 = (v) => Math.round(v * 100) / 100;
const dinheiro = (v) => (v == null ? `<span class="num">—</span>` : `<span class="num">${v < 0 ? "−" : ""}${money(Math.abs(v), true)}</span>`);

// Saldo do banco conectado ligado a este banco da carteira (se já carregou)
export function extDoBanco(ctx, bancoId) {
  const d = ctx.bank && ctx.bank.dados;
  if (!d || !d.contas) return null;
  const c = contaLigada(d.contas, "banco", bancoId);
  if (!c) return null;
  const cx = (d.conexoes || []).find((x) => x.id === c.conexao);
  return { disponivel: c.saldoDisponivel ?? null, atual: c.saldoAtual ?? null, em: c.saldoEm || c.saldoObtidoEm || (cx && cx.ultimaSync) || null, dataDoBanco: !!c.saldoEm };
}

const pct = (v, base) => (base > 0 ? `${Math.max(0, Math.min(100, (v / base) * 100)).toFixed(1)}%` : "0%");

// Números do resumo (puros: testados em tests/resumoCiclo.test.mjs)
export function numerosDoCiclo(din) {
  const emCurso = r2(din.agendado + din.reservado);
  const antes = din.recebido <= 0.005 && din.aReceber > 0.005;
  const base = antes ? din.previsto : din.recebido;
  const resta = r2(base - din.saiu - emCurso);
  return { antes, base: r2(base), jaPago: din.saiu, emCurso, processando: din.agendado, reservado: din.reservado, resta, recebido: din.recebido, aReceber: din.aReceber, previsto: din.previsto };
}

export function resumoCicloHtml({ din, payday, aPagar = 0, rotCurso = "", ciclo = "", banco = null, urgente = null, entradas = "" }) {
  const c = numerosDoCiclo(din);
  const destaque = c.antes ? c.previsto : c.resta;
  const lbl = c.antes ? `Previsto · cai em ${esc(payday)}` : "Resta do pagamento";
  const item = (rot, v, k = "") => `<div class="${k}"><dt>${rot}</dt><dd class="num">${numero(v)}</dd></div>`;
  const faltaContas = !c.antes && aPagar > c.resta + 0.005 ? r2(aPagar - Math.max(0, c.resta)) : 0;
  const passou = c.resta < -0.005;
  // Banco: livre (seguro) e o que tirou da conta (desatualizado/desconhecido) — linha curta
  let bancoHtml = "";
  if (banco && banco.disp) {
    const d = banco.disp, avisos = d.fora.length + d.confirmar.length;
    bancoHtml = `<a class="cr-banco" href="/contas/bancos"><span>Livre nos bancos</span><b class="num hj-banco-val">${d.disponivel == null ? "—" : `${d.disponivel < 0 ? "−" : ""}${money(Math.abs(d.disponivel), true)}`}</b>${avisos ? `<span class="cr-alerta-mini">${avisos === 1 ? `${esc((d.fora[0] || d.confirmar[0]).nome)}: confira` : `${avisos} contas: confira`}</span>` : ""}${banco.nConferir ? `<span class="cr-conferir hj-conferir">${banco.nConferir} para conferir</span>` : ""}</a>`;
  }
  return `<section class="card ciclo-resumo ${c.antes ? "antes" : ""}" id="ciclo-resumo" aria-labelledby="cr-lbl">
      <p class="cr-lbl" id="cr-lbl">${lbl}</p>
      <p class="cr-val ${passou && !c.antes ? "neg" : ""}" id="cr-val"><span class="num">${destaque < 0 ? "−" : ""}${money(Math.abs(destaque), true)}</span></p>
      <div class="cr-barra" role="img" aria-label="Já pago ${numero(c.jaPago)}, em curso ${numero(c.emCurso)}, resta ${numero(Math.max(0, c.resta))}">
        <i class="pago" style="width:${pct(c.jaPago, c.base)}"></i><i class="curso" style="width:${pct(c.emCurso, c.base)}"></i></div>
      <dl class="cr-linhas">
        ${c.antes ? item("A receber", c.aReceber) : item("Recebido", c.recebido)}
        ${item("Já pago", c.jaPago, "pago")}
        ${c.processando > 0.005 ? item(rotCurso || "Processando", c.processando, "curso") : ""}
        ${c.reservado > 0.005 ? item("Reservado", c.reservado, "curso") : ""}
        ${item("Resta", c.resta, "resta")}
      </dl>
      ${!c.antes && c.aReceber > 0.005 ? `<p class="cr-nota">+ ${money(c.aReceber, true)} a receber em ${esc(payday)}</p>` : ""}
      ${passou ? `<p class="cr-risco">Passou ${money(-c.resta, true)} do ${c.antes ? "previsto" : "que caiu"}.</p>` : faltaContas ? `<p class="cr-risco">Contas abertas somam ${money(aPagar, true)}: faltam ${money(faltaContas, true)}.</p>` : ""}
      ${urgente ? `<button type="button" class="cr-urgente" id="cr-urgente"><b>${esc(urgente.nome)}</b> ${esc(urgente.quando)} · falta ${money(urgente.falta, true)}${urgente.mais ? ` · +${urgente.mais}` : ""}</button>` : ""}
      ${bancoHtml}
      ${entradas}
    </section>
    <div class="resta-fixa" id="resta-fixa" aria-hidden="true"><span>${c.antes ? "Previsto" : "Resta"}</span><b class="num">${destaque < 0 ? "−" : ""}${money(Math.abs(destaque), true)}</b><small>${esc(ciclo)}</small></div>`;
}
