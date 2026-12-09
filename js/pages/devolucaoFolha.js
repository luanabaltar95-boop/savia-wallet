// =========================================================
// FOLHA "PAGAMENTO DEVOLVIDO" — compacta, a mesma na Hoje e na semana fechada.
//   ctx.devolver = { iso, id }   (pagamento state.pagos[iso][id])
// Pergunta o motivo, quanto voltou (total ou parte), se o dinheiro já voltou para a conta
// (só com evidência), taxa (só se houve) e para onde a conta vai: tentar neste ciclo,
// próximo ciclo (sugerido) ou organizar depois. Regras em core/devolucoes.js.
// =========================================================
import { buildWeek, pagamento } from "../core/plan.js";
import { toISO, fromISO, semanaAberta, pagamentoSeguinte } from "../core/calendar.js";
import { MOTIVOS, devolvivel, registrarDevolucao, desfazerDevolucao } from "../core/devolucoes.js";
import { money, diaMes, simbolo } from "../core/format.js";
import { field, segmented, esc, toast } from "../components/ui.js";

// Ciclo em que a devolução é registrada: o que estou vendo, se estiver aberto; senão o atual
export function cicloDeRegistro(state, isoVisto) {
  return (state.fechadas || {})[isoVisto] ? toISO(semanaAberta(state)) : isoVisto;
}

export function folhaDevolucaoHtml(ctx) {
  const d = ctx.devolver;
  if (!d) return "";
  const { state } = ctx;
  const p = pagamento(state, d.iso, d.id);
  const pode = devolvivel(state, d.iso, d.id);
  if (!p || !(pode > 0.005)) return "";
  const processando = p.agendado === true;
  const reg = cicloDeRegistro(state, ctx.isoVisto || d.iso);
  const prox = toISO(pagamentoSeguinte(fromISO(reg)));
  return `<div class="sheet-backdrop"><form class="sheet" id="dv-sheet" role="dialog" aria-modal="true" aria-labelledby="dv-tit" novalidate>
    <div class="sheet-grip"></div>
    <h2 id="dv-tit">Pagamento devolvido</h2>
    <p class="hint">${esc(p.nome || d.id)} · ${money(Number(p.valor) || 0, true)}${p.data ? ` em ${diaMes(p.data)}` : ""}. O pagamento original fica no histórico.</p>
    <fieldset class="dv-motivos"><legend class="lbl">Motivo</legend>
      ${MOTIVOS.map((m, k) => `<label class="dv-chip"><input type="radio" name="dv-motivo" value="${m.id}" ${k === 4 ? "checked" : ""}><span>${m.label}</span></label>`).join("")}
    </fieldset>
    <div class="fields">${field({ id: "dv-valor", label: "Quanto voltou", value: pode.toFixed(2), prefix: simbolo(), note: `Pago: ${money(pode, true)}. Menos que isso = devolução de uma parte.` })}</div>
    ${processando ? `<p class="hint dv-nota">Como ainda processava, o dinheiro não saiu da conta: ele volta a ficar livre no plano.</p>`
      : `<label class="check-field"><input class="check" type="checkbox" id="dv-voltou"><span><b>O dinheiro já voltou para a conta</b> <small>Só marque se já aparece no banco.</small></span></label>`}
    <details class="dv-taxa"><summary>Houve taxa de devolução?</summary>
      <div class="fields">${field({ id: "dv-taxa", label: "Taxa cobrada", value: "", prefix: simbolo(), placeholder: "0,00" })}</div></details>
    ${segmented({ name: "dv-destino", label: "A conta vai para", options: [{ id: "este", label: "Tentar neste ciclo" }, { id: "proximo", label: "Próximo ciclo" }, { id: "depois", label: "Organizar depois" }], value: "proximo" })}
    <p class="hint" id="dv-dica">Fica no ciclo de ${diaMes(fromISO(prox))}, com o vencimento original.</p>
    <div class="folha-acoes"><button class="btn" type="button" id="dv-cancelar">Cancelar</button><button class="btn primary" type="submit">Registrar</button></div>
  </form></div>`;
}

export function bindDevolucao(root, ctx) {
  const f = root.querySelector("#dv-sheet");
  if (!f) return;
  const { state } = ctx;
  const d = ctx.devolver;
  const fechar = () => { ctx.devolver = null; ctx.rerender(); };
  f.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
  f.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
  f.querySelector("#dv-cancelar").onclick = fechar;
  const reg = cicloDeRegistro(state, ctx.isoVisto || d.iso);
  const prox = toISO(pagamentoSeguinte(fromISO(reg)));
  const DICA = { este: "Volta para o plano deste ciclo, mesmo que falte dinheiro.", proximo: `Fica no ciclo de ${diaMes(fromISO(prox))}, com o vencimento original.`, depois: "Fica fora do plano. Se vencer antes do próximo dinheiro, aparece em Precisa de atenção." };
  f.querySelectorAll('input[name="dv-destino"]').forEach((x) => x.addEventListener("change", () => { f.querySelector("#dv-dica").textContent = DICA[x.value]; }));
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const valor = Number(String(f.querySelector("#dv-valor").value).replace(",", "."));
    const destino = f.querySelector('input[name="dv-destino"]:checked').value;
    // Dados da conta: vencimento e tipo originais (do ciclo do pagamento)
    const it = buildWeek(ctx.seed, state, fromISO(d.iso)).items.find((i) => i.id === d.id) || {};
    const r = registrarDevolucao(state, {
      iso: d.iso, item: d.id, valor, nome: (it.nome || "").replace(/ — mínimo$/, " (mínimo)") || undefined,
      motivo: f.querySelector('input[name="dv-motivo"]:checked').value,
      voltou: !!(f.querySelector("#dv-voltou") || {}).checked, taxa: f.querySelector("#dv-taxa").value,
      destino, isoDestino: destino === "proximo" ? prox : reg, isoRegistro: reg,
      conta: { grupo: it.grupo, vence: it.vence ? toISO(it.vence) : null, cartao: it.cartao, naoAtrasa: it.naoAtrasa, semParcial: it.semParcial },
    });
    if (!r.ok) {
      f.querySelector("#dv-valor").focus();
      return toast(r.erro === "MAIOR_QUE_PAGO" ? `No máximo ${money(r.maximo, true)}` : "Confira o valor");
    }
    ctx.devolver = null;
    ctx.persist();
    toast(r.devolucao.total ? "Devolução registrada" : "Devolução de uma parte registrada", { acao: "Desfazer", aoTocar: () => {
      const u = desfazerDevolucao(state, r.devolucao.id);
      if (!u.ok) return toast("Já paguei de novo: desfaça esse pagamento antes");
      ctx.persist(); ctx.rerender(); toast("Devolução desfeita");
    } });
    ctx.rerender();
  });
  f.querySelector('input[name="dv-motivo"]:checked').focus();
}
