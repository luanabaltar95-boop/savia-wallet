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
import { ICO_SEC } from "../components/icones.js";
import { gatinho } from "../components/mascote.js";
import { esc } from "../components/ui.js";
import { extDe } from "../financeiro/fonteBanco.js";

const r2 = (v) => Math.round(v * 100) / 100;
const dinheiro = (v) => (v == null ? `<span class="num">—</span>` : `<span class="num">${v < 0 ? "−" : ""}${money(Math.abs(v), true)}</span>`);

// Saldo do banco conectado ligado a este banco da carteira (se já carregou). FC-001: mesma fonte
// das outras páginas (financeiro/fonteBanco.extDe), com os movimentos da conta para evidência.
export const extDoBanco = (ctx, bancoId) => extDe(ctx.bank && ctx.bank.dados, bancoId);

// FC-001 (F4, F1) — avisos por banco, logo abaixo da linha do banco:
//   · falta num banco: "Faltam US$ 300 no Citibank para os pagamentos previstos." Se outra conta minha
//     tem dinheiro livre, sugere transferir — sem executar e sem contar o dinheiro antes de chegar.
//   · incerto: o saldo do banco caiu e nada prova qual pagamento saiu. Continua protegido; eu respondo.
export function bancoAvisosHtml({ disp }) {
  if (!disp) return "";
  const faltas = disp.faltas || [];
  const incertos = disp.incertos || [];
  if (!faltas.length && !incertos.length) return "";
  const livreFora = (id) => disp.contas.filter((c) => c.entra && c.id !== id && c.livre > 0.004);
  const lf = faltas.map((f) => {
    const outras = livreFora(f.id);
    const tot = r2(outras.reduce((a, c) => a + c.livre, 0));
    return `<li class="at-bloco ba-falta" data-falta="${esc(f.id)}">
      <div class="atb-top"><span class="atb-nome">Faltam <span class="num">${money(f.falta, true)}</span> no ${esc(f.nome)}</span></div>
      <p class="atb-sub">para os pagamentos previstos dessa conta.</p>
      ${outras.length ? `<p class="atb-falta">Há <b class="num">${money(tot, true)}</b> livres em ${esc(outras.map((c) => c.nome).join(" e "))}. Uma transferência antes do pagamento resolve — só conto o dinheiro quando ela chegar.</p>` : ""}
    </li>`;
  });
  const li = incertos.map((i) => `<li class="at-bloco ba-incerto" data-incerto="${esc(i.iso)}|${esc(i.id)}">
      <div class="atb-top"><span class="atb-nome">${esc(i.pergunta)}</span><b class="num atb-val">${numero(i.valor)}</b></div>
      <p class="atb-sub">${esc(i.contaNome || "")} · continua protegido até eu responder</p>
      <div class="atb-acoes duas"><button type="button" class="btn mini alt" data-inc-saiu="${esc(i.iso)}|${esc(i.id)}">${ICO_SEC.check}Já saiu</button><button type="button" class="btn mini sec" data-inc-nao="${esc(i.iso)}|${esc(i.id)}|${esc(i.conta)}">Ainda não</button></div>
    </li>`);
  return `<section class="banco-avisos" aria-label="Avisos dos bancos"><ul class="at-itens">${lf.join("")}${li.join("")}</ul></section>`;
}

// Valores do último resumo mostrado: a barra e o número animam a partir deles (só visual)
let ultimo = null;
const pct = (v, base) => (base > 0 ? `${Math.max(0, Math.min(100, (v / base) * 100)).toFixed(1)}%` : "0%");

// Números do resumo (puros: testados em tests/resumoCiclo.test.mjs)
export function numerosDoCiclo(din) {
  const emCurso = r2(din.agendado + din.reservado);
  const antes = din.recebido <= 0.005 && din.aReceber > 0.005;
  const base = antes ? din.previsto : din.recebido;
  const resta = r2(base - din.saiu - emCurso - (Number(din.gastos) || 0)); // FC-001 (F5): gastos do ciclo no débito
  return { antes, base: r2(base), jaPago: din.saiu, emCurso, processando: din.agendado, reservado: din.reservado, gastos: r2(Number(din.gastos) || 0), resta, recebido: din.recebido, aReceber: din.aReceber, previsto: din.previsto };
}

// Resumo (PE-004.4): cartão verde-claro; valor principal = previsto (antes de cair) ou o que resta;
// três indicadores com ícone (A receber/Recebido · Já pago · Resta); barra do que já foi
// comprometido; "X de Y contas pagas"; o gatinho acompanha o progresso (não muda números).
// O banco sai do cartão: linha própria logo abaixo (bancoLinhaHtml).
export function resumoCicloHtml({ din, payday, aPagar = 0, rotCurso = "", ciclo = "", contas = { n: 0, feitas: 0 }, urgente = null, entradas = "" }) {
  const c = numerosDoCiclo(din);
  const destaque = c.antes ? c.previsto : c.resta;
  const lbl = c.antes ? `Previsto · cai em ${esc(payday)}` : "Resta do pagamento";
  const valor = `${destaque < 0 ? "−" : ""}${money(Math.abs(destaque), true)}`;
  const comprometido = r2(c.jaPago + c.emCurso);
  const prog = c.base > 0 ? Math.max(0, Math.min(1, comprometido / c.base)) : 0;
  const progContas = contas.n ? contas.feitas / contas.n : 0;
  const faltaContas = !c.antes && aPagar > c.resta + 0.005 ? r2(aPagar - Math.max(0, c.resta)) : 0;
  const passou = c.resta < -0.005;
  const ind = (k, ic, rot, v, extra = "") => `<div class="cr-ind ${k}" role="listitem"><span class="cr-ind-ic" aria-hidden="true">${ICO_SEC[ic]}</span><span class="cr-ind-txt"><span class="cr-ind-rot">${rot}</span><b class="num">${numero(v)}</b>${extra}</span></div>`;
  // O bloco "Recebido / A receber" também abre as entradas (confirmar o que caiu) — sem uma linha a mais
  const indEntrada = (rot, v, extra = "") => `<div class="cr-ind receber" role="listitem"><button type="button" class="cr-ind-btn" id="cr-entradas" aria-expanded="false" aria-controls="cr-entra-det"><span class="cr-ind-ic" aria-hidden="true">${ICO_SEC.entrada}</span><span class="cr-ind-txt"><span class="cr-ind-rot">${rot} ›</span><b class="num">${numero(v)}</b>${extra}</span></button></div>`;
  const de = ultimo ? ultimo.valor : destaque;
  ultimo = { pago: pct(c.jaPago, c.base), curso: pct(c.emCurso, c.base), valor: r2(destaque) };
  return `<section class="ciclo-resumo ${c.antes ? "antes" : ""}" id="ciclo-resumo" data-de="${r2(de)}" aria-labelledby="cr-lbl">
      <div class="cr-topo">
        <div><p class="cr-lbl" id="cr-lbl">${lbl}</p>
          <p class="cr-val ${passou && !c.antes ? "neg" : ""}" id="cr-val"><span class="num" data-valor="${r2(destaque)}">${valor}</span></p></div>
        ${gatinho({ progresso: progContas, cls: "cr-mascote" })}
      </div>
      <div class="cr-inds" role="list" aria-label="Resumo do ciclo">
        ${!entradas ? (c.antes ? ind("receber", "entrada", "A receber", c.aReceber) : ind("receber", "entrada", "Recebido", c.recebido)) : c.antes ? indEntrada("A receber", c.aReceber) : indEntrada("Recebido", c.recebido, c.aReceber > 0.005 ? `<small>+${numero(c.aReceber)} a receber</small>` : "")}
        ${ind("pago", "pagas", "Já pago", c.jaPago)}
        ${ind("resta", "carteira", "Resta", c.resta)}
      </div>
      <div class="cr-prog">
        <div class="cr-barra" role="progressbar" aria-label="Dinheiro já comprometido com pagamentos" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(prog * 100)}" aria-valuetext="${numero(comprometido)} de ${numero(c.base)}">
          <i class="pago" style="--w:${pct(c.jaPago, c.base)};--de:${ultimo ? ultimo.pago : pct(c.jaPago, c.base)}"></i><i class="curso" style="--w:${pct(c.emCurso, c.base)};--de:${ultimo ? ultimo.curso : pct(c.emCurso, c.base)}"></i></div>
        <p class="cr-contas"><span id="cr-contas"><b class="num">${contas.feitas}</b> de <b class="num">${contas.n}</b> ${contas.n === 1 ? "conta paga" : "contas pagas"}</span>${c.processando > 0.005 ? `<span class="cr-curso">${ICO_SEC.processando}<span class="num">${numero(c.processando)}</span> ${esc((rotCurso || "processando").toLowerCase())}</span>` : ""}${c.reservado > 0.005 ? `<span class="cr-curso">${numero(c.reservado)} reservado</span>` : ""}</p>
      </div>
      ${passou ? `<p class="cr-risco">Passou ${money(-c.resta, true)} do ${c.antes ? "previsto" : "que caiu"}.</p>` : faltaContas ? `<p class="cr-risco">Contas abertas somam ${money(aPagar, true)}: faltam ${money(faltaContas, true)}.</p>` : ""}
      ${urgente ? `<button type="button" class="cr-urgente" id="cr-urgente"><b>${esc(urgente.nome)}</b> ${esc(urgente.quando)} · falta ${money(urgente.falta, true)}${urgente.mais ? ` · +${urgente.mais}` : ""}</button>` : ""}
      ${entradas}
    </section>
    <div class="barra-fin resta-fixa" id="resta-fixa" aria-hidden="true">
      <span class="bf-esq"><span class="bf-rot">${c.antes ? "Previsto" : "Ainda resta"}</span><b class="num bf-val">${valor}</b></span>
      <span class="bf-dir"><small class="num">${contas.feitas}/${contas.n}</small><span class="bf-barra"><i style="width:${pct(contas.feitas, contas.n)}"></i></span></span>
    </div>`;
}

// Linha do banco (abaixo do resumo): disponível seguro nos bancos e o que conferir (saldos
// desatualizados/desconhecidos e movimentos do banco). Nunca somado ao ciclo; desconhecido = "—".
export function bancoLinhaHtml({ disp, nConferir = 0 }) {
  if (!disp) return "";
  const conferir = disp.fora.length + disp.confirmar.length + (nConferir || 0);
  const v = disp.disponivel == null ? "—" : `${disp.disponivel < 0 ? "−" : ""}${money(Math.abs(disp.disponivel), true)}`;
  return `<a class="banco-linha" id="banco-linha" href="/contas/bancos">
      <span class="bl-ic" aria-hidden="true">${ICO_SEC.banco}</span>
      <span class="bl-txt">Disponível nos bancos${conferir ? `<small class="bl-aviso hj-conferir">${conferir} para conferir</small>` : ""}</span>
      <b class="num hj-banco-val">${v}</b><span class="bl-seta" aria-hidden="true">›</span></a>`;
}

// O número principal "conta" do valor anterior até o novo (≈ 0,5 s). Movimento reduzido: troca direto.
export function animarResumo(root) {
  const el = root.querySelector("#cr-val .num"), sec = root.querySelector("#ciclo-resumo");
  if (!el || !sec) return;
  const de = Number(sec.dataset.de), para = Number(el.dataset.valor);
  if (!(Math.abs(de - para) > 0.005)) return;
  sec.classList.add("mudou");
  const reduz = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduz) return;
  const fmt = (v) => `${v < 0 ? "−" : ""}${money(Math.abs(v), true)}`;
  const t0 = performance.now(), D = 520;
  const passo = (t) => {
    const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(de + (para - de) * e);
    if (k < 1 && el.isConnected) requestAnimationFrame(passo); else el.textContent = fmt(para);
  };
  requestAnimationFrame(passo);
}

// "Recebido / A receber" abre e fecha as entradas (a dobra fica dentro do resumo)
export function ligarEntradasResumo(root) {
  const b = root.querySelector("#cr-entradas"), d = root.querySelector('#ciclo-resumo [data-dobra="entradas"]');
  if (!b || !d) return;
  d.id = "cr-entra-det";
  const sync = () => { b.setAttribute("aria-expanded", String(d.open)); d.classList.toggle("so-aberta", true); };
  b.addEventListener("click", () => { d.open = !d.open; sync(); if (d.open) d.querySelector("summary")?.focus({ preventScroll: true }); });
  d.addEventListener("toggle", sync);
  sync();
}
