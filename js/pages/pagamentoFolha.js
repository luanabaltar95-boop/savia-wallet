// =========================================================
// FOLHA DE PAGAMENTO (PE-004.2) — três jeitos de registrar, com o impacto antes de confirmar.
//   Paguei agora            sai da conta escolhida (data futura = agendado)
//   Já tinha pago           quita o compromisso sem usar o dinheiro deste ciclo (core/estadoPagamento.registroDePagamento)
//   Ainda vai sair do banco fica protegido até o banco confirmar
// "Depois deste pagamento, você terá US$ X disponíveis no <banco>." Sem saldo: avisa, não bloqueia.
// Saldo desconhecido ou desatualizado: diz que não dá para garantir (sem falsa segurança).
// =========================================================
import { field, select, esc } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { money, simbolo } from "../core/format.js";

const MODOS = [
  { id: "agora", label: "Paguei agora", desc: "Saiu ou sai hoje", icon: ICO.pagar },
  { id: "anterior", label: "Já tinha pago", desc: "Em outro dia · não sai de novo", icon: ICO.estrela },
  { id: "processando", label: "Ainda vai sair do banco", desc: "Protejo até confirmar", icon: ICO.alerta },
];

// PE-004.4: modoInicial/dataInicial (swipe "Já paguei" abre em "Já tinha pago" sem data: a pessoa
// informa o dia real); titulo "Corrigir pagamento" reabre um registro com os valores dele.
export function folhaPagamentoHtml({ item, sugerido, moedaItem, valorMoeda, contas, bancoPadrao, hoje, semParcial, fmtOrig = "", modoInicial = "agora", dataInicial, titulo = "" }) {
  const dataV = dataInicial === undefined ? hoje : dataInicial;
  return `<div class="sheet-backdrop">
    <form class="sheet pg-folha" id="pay-sheet" role="dialog" aria-modal="true" aria-labelledby="pg-title" novalidate>
      <div class="sheet-grip"></div>
      <h2 id="pg-title">${titulo ? `${esc(titulo)} · ` : ""}${esc(item.nome)}</h2>
      <p class="hint">previsto ${money(item.valor, true)}${fmtOrig ? ` (${fmtOrig})` : ""}</p>
      <fieldset class="pg-modos"><legend class="sr-only">Como foi o pagamento</legend>
        ${MODOS.map((m) => `<label class="pg-modo"><input type="radio" name="pg-modo" value="${m.id}" ${m.id === modoInicial ? "checked" : ""}>
          <span class="pg-modo-ic" aria-hidden="true">${m.icon}</span><span><b>${m.label}</b><small>${m.desc}</small></span></label>`).join("")}
      </fieldset>
      <div class="fields">
        ${moedaItem ? field({ id: "pg-orig", label: `Paguei em ${moedaItem}`, value: Math.round(valorMoeda) }) : ""}
        ${field({ id: "pg-valor", label: moedaItem ? "Saiu da conta" : "Valor", value: sugerido, prefix: simbolo() })}
        ${field({ id: "pg-data", label: "Data", type: "date", value: dataV, note: '<span id="pg-agendado"></span>' })}
        ${contas.length > 1 ? select({ id: "pg-banco", label: "Conta", options: contas, value: bancoPadrao }) : ""}
      </div>
      <p class="pg-impacto" id="pg-impacto" role="status" aria-live="polite"></p>
      <details class="pg-mais"><summary>Mais detalhes</summary>
        <div class="fields">${field({ id: "pg-juros", label: "Juros / multa", value: "", prefix: simbolo(), placeholder: "0,00" })}</div>
        ${semParcial ? `<p class="hint">Essa conta só aceita o valor inteiro.</p>` : `<label class="pg-parte"><input type="checkbox" id="pg-parte"> Paguei só uma parte</label>`}
      </details>
      <div class="folha-acoes"><button class="btn" type="button" id="pg-cancel">Cancelar</button><button class="btn primary" type="submit" id="pg-ok">Registrar</button></div>
    </form>
  </div>`;
}

// Lê o que está na folha
export function lerFolha(sheet, hoje) {
  const modo = (sheet.querySelector('input[name="pg-modo"]:checked') || {}).value || "agora";
  const num = (id) => Number(String((sheet.querySelector(`#${id}`) || {}).value || "").replace(",", ".")) || 0;
  const bancoEl = sheet.querySelector("#pg-banco");
  return {
    modo, valor: num("pg-valor"), juros: num("pg-juros"),
    data: (sheet.querySelector("#pg-data") || {}).value || hoje,
    banco: bancoEl ? bancoEl.value : null,
    quitado: !(sheet.querySelector("#pg-parte") || {}).checked,
    orig: num("pg-orig"),
  };
}

// Atualiza textos, data e impacto. impacto(bancoId, valor) → core/protecao.impactoDoPagamento
export function ligarFolhaPagamento(sheet, { hoje, bancoPadrao, impacto, diaTexto }) {
  const data = sheet.querySelector("#pg-data"), dataBox = data && data.closest(".field");
  const msg = sheet.querySelector("#pg-impacto"), ok = sheet.querySelector("#pg-ok"), ag = sheet.querySelector("#pg-agendado");
  const atualizar = () => {
    const f = lerFolha(sheet, hoje);
    const banco = f.banco || bancoPadrao;
    const total = f.valor + f.juros;
    // datas: "já tinha pago" pede o dia (nunca no futuro); "vai sair" é hoje
    if (dataBox) dataBox.hidden = f.modo === "processando";
    if (data) {
      data.max = f.modo === "anterior" ? hoje : "";
      if (f.modo === "anterior" && data.value > hoje) data.value = hoje;
      const lbl = dataBox && dataBox.querySelector(".lbl");
      if (lbl) lbl.textContent = f.modo === "anterior" ? "Paguei em" : "Data";
    }
    const futuro = f.modo === "agora" && f.data > hoje;
    if (ag) ag.textContent = futuro ? "Fica agendado: o valor já fica protegido." : "";
    msg.className = "pg-impacto";
    if (f.modo === "anterior") {
      // a data real é obrigatória: é ela que diz de qual ciclo o dinheiro saiu
      const semData = !data || !data.value;
      msg.textContent = semData ? "Em que dia você pagou? A data evita descontar do ciclo errado." : `Quita esta conta sem tirar do dinheiro deste ciclo · paguei em ${diaTexto(data.value)}.`;
      if (semData) msg.classList.add("alerta");
      ok.textContent = "Registrar"; ok.disabled = semData;
      return;
    }
    ok.disabled = false;
    const i = impacto(banco, total);
    if (!i.conhecido) {
      msg.classList.add("alerta");
      msg.textContent = i.motivo === "desatualizado" ? `O saldo do ${i.conta || "banco"} está desatualizado: não dá para garantir quanto sobra.` : "Sem saldo conhecido nesta conta: não dá para garantir quanto sobra.";
      ok.textContent = "Registrar";
      return;
    }
    if (i.semSaldo) {
      msg.classList.add("alerta");
      msg.innerHTML = `Risco de devolução: o ${esc(i.conta)} ficaria sem saldo. Faltariam <b class="num">${money(Math.abs(i.depois), true)}</b>.`;
      ok.textContent = "Registrar mesmo assim";
    } else {
      msg.innerHTML = `${f.modo === "processando" ? `Fica protegido no ${esc(i.conta)} até o banco confirmar. ` : ""}Depois deste pagamento, você terá <b class="num">${money(i.depois, true)}</b> disponíveis no ${esc(i.conta)}.`;
      ok.textContent = "Registrar";
    }
  };
  // trocar para "Já tinha pago" com a data de hoje que veio pronta: pede o dia real
  if (data) data.addEventListener("input", () => { data.dataset.mexeu = "1"; });
  sheet.querySelectorAll('input[name="pg-modo"]').forEach((r) => r.addEventListener("change", () => {
    if (r.checked && r.value === "anterior" && data && data.value === hoje && !data.dataset.mexeu) data.value = "";
    if (r.checked && r.value !== "anterior" && data && !data.value) data.value = hoje;
  }));
  sheet.addEventListener("input", atualizar);
  sheet.addEventListener("change", atualizar);
  atualizar();
}

