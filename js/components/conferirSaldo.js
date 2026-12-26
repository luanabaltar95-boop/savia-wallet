// =========================================================
// CONFERIR SALDO COM PAGAMENTOS EM CURSO (FC-001, F1/F2) — ao "Atualizar saldo" (ou "Usar o saldo
// do banco") de uma conta com pagamentos processando, a Savia pergunta quais já aparecem nesse saldo.
//   Já aparece        → o pagamento conta como saído antes da conferência (nunca desconta de novo)
//   Ainda vai sair    → continua processando e protegido (a resposta fica guardada)
//   Responder depois  → nada muda (padrão); a Savia pergunta de novo quando eu confirmar a saída
// Com evidência do banco (o débito já está nos movimentos), a sugestão vem marcada em "Já aparece".
//   ctx.conferirSaldo = { banco, nome, valor, origem: "manual" | "banco", itens: [{ iso, id, nome, valor, sugerido, evidencia }] }
// =========================================================
import { esc } from "./ui.js";
import { money } from "../core/format.js";
import { saindoDaConta } from "../core/saldo.js";
import { debitoQueMostra } from "../financeiro/evidencia.js";

// Pagamentos desta conta que ainda não saíram (processando ou com data que já chegou)
export function pendentesParaConferir(state, bancoId, { ext = null, hoje } = {}) {
  const txs = (ext && ext.transacoes) || [];
  const usadas = new Set();
  return saindoDaConta(state, bancoId).filter((x) => x.processando || (hoje && x.data && x.data <= hoje)).map((x) => {
    const p = ((state.pagos || {})[x.iso] || {})[x.item] || {};
    const t = txs.length ? debitoQueMostra(txs, { ...p, valor: x.valor, data: p.data || x.data }, { usadas, tipoSaldo: ext && ext.disponivel != null ? "disponivel" : "atual" }) : null;
    if (t) usadas.add(t.chave);
    return { iso: x.iso, id: x.item, nome: x.nome, valor: x.valor, evidencia: !!t, sugerido: t ? "sim" : "depois" };
  });
}

export function folhaConferirSaldoHtml(ctx) {
  const c = ctx.conferirSaldo;
  if (!c) return "";
  const op = (i, v, txt, it) => `<label class="cs-op"><input type="radio" name="cs-${i}" value="${v}" ${it.sugerido === v ? "checked" : ""}><span>${txt}</span></label>`;
  return `<div class="sheet-backdrop"><form class="sheet conferir-saldo" id="conferir-saldo" role="dialog" aria-modal="true" aria-labelledby="cs-tit" novalidate>
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 id="cs-tit">Algum destes já aparece no saldo?</h2>
    <p class="hint">Saldo ${esc(c.origem === "banco" ? "do banco" : "que informei")} no ${esc(c.nome)}: <b class="num">${money(c.valor, true)}</b>. Os pagamentos abaixo ainda estão processando.</p>
    <ul class="cs-lista">${c.itens.map((it, i) => `<li class="at-bloco cs-item">
      <div class="atb-top"><span class="atb-nome">${esc(it.nome)}</span><b class="num atb-val">${money(it.valor, true)}</b></div>
      ${it.evidencia ? `<p class="atb-sub">O banco já mostra um débito desse valor.</p>` : ""}
      <fieldset class="cs-ops"><legend class="sr-only">${esc(it.nome)}</legend>
        ${op(i, "sim", "Já aparece", it)}${op(i, "nao", "Ainda vai sair", it)}${op(i, "depois", "Responder depois", it)}
      </fieldset>
    </li>`).join("")}</ul>
    <p class="hint">"Já aparece" evita descontar duas vezes. Na dúvida, deixe para depois: o dinheiro continua protegido.</p>
    <div class="folha-acoes"><button class="btn" type="button" id="cs-cancel">Cancelar</button><button class="btn primary" type="submit" id="cs-ok">Salvar saldo</button></div>
  </form></div>`;
}

export function ligarConferirSaldo(root, ctx, { salvar }) {
  const f = root.querySelector("#conferir-saldo");
  if (!f) return;
  const fechar = () => { ctx.conferirSaldo = null; ctx.rerender(); };
  f.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
  f.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
  f.querySelector("#cs-cancel").onclick = fechar;
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const c = ctx.conferirSaldo;
    const resp = (i) => (f.querySelector(`input[name="cs-${i}"]:checked`) || {}).value || "depois";
    const opcoes = { refletidos: [], naoRefletidos: [] };
    c.itens.forEach((it, i) => { const r = resp(i); if (r === "sim") opcoes.refletidos.push({ iso: it.iso, id: it.id }); if (r === "nao") opcoes.naoRefletidos.push({ iso: it.iso, id: it.id }); });
    ctx.conferirSaldo = null;
    salvar(c, opcoes);
  });
  f.querySelector("#cs-ok")?.focus();
}
