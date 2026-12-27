// =========================================================
// CADASTRO RÁPIDO DE DESPESA (DIV-002.1) — o mesmo para grupo e para pessoa.
//   Valor em destaque e descrição; quem pagou, com quem dividir e divisão já vêm
//   preenchidos (eu paguei, todos do grupo, igualmente, hoje). Categoria, banco
//   ou cartão e observação ficam em "Mais detalhes" (só informação: não mexem
//   em saldo de banco nem orçamento nesta etapa).
//   Moeda: a da carteira (moeda por despesa chega na DIV-002.2).
// Uso: formDespesaHtml({...}) dentro de uma folha; bindFormDespesa(root, {...}).
// =========================================================
import { esc } from "./ui.js";
import { icoCat, iconeDaConta } from "./icones.js";
import { CATEGORIAS } from "../core/gastos.js";
import { partesDa } from "../core/grupos.js";
import { money, simbolo } from "../core/format.js";

const MES3 = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
// "Hoje", "Ontem" ou "26 dez" (mesmo jeito de mostrar data do resto do app)
export function rotuloData(iso, hoje = new Date()) {
  if (!iso) return "Data";
  const [a, m, d] = iso.split("-").map(Number);
  const h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()), x = new Date(a, m - 1, d);
  const dias = Math.round((h - x) / 86400000);
  return dias === 0 ? "Hoje" : dias === 1 ? "Ontem" : `${d} ${MES3[m - 1]}${a !== h.getFullYear() ? ` ${a}` : ""}`;
}
const num = (x) => Number(String(x ?? "").replace(/\s/g, "").replace(",", "."));
const vtxt = (v) => (Number(v) > 0 ? String(Number(v).toFixed(2)) : "");
const inicial = (n) => (String(n || "?").replace(/^@/, "").match(/[\p{L}\p{N}]/u) || ["?"])[0].toUpperCase();

// participantes: [{ id, nome }] (o primeiro sou eu) · contextos: [{ id, rotulo, icone }]
export function formDespesaHtml({ id = "fd", contextos = [], contexto = "", participantes = [], valores = {}, moeda = "", contas = [], salvarRotulo = "Salvar" }) {
  const v = { pagou: participantes[0]?.id, entre: participantes.map((p) => p.id), divisao: "igual", partes: {}, ...valores };
  const ctx = contextos.find((c) => c.id === contexto);
  const ctxHtml = contextos.length > 1
    ? `<label class="fd-ctx"><span class="sr-only">Onde lançar</span><span class="fd-ctx-ico" aria-hidden="true">${ctx ? ctx.icone : ""}</span>
        <select name="contexto">${contextos.map((c) => `<option value="${esc(c.id)}" ${c.id === contexto ? "selected" : ""}>${esc(c.rotulo)}</option>`).join("")}</select></label>`
    : ctx ? `<p class="fd-ctx fixo"><span class="fd-ctx-ico" aria-hidden="true">${ctx.icone}</span><span>${esc(ctx.rotulo)}</span></p>` : "";
  const ico = v.cat ? icoCat(v.cat) : iconeDaConta({ nome: v.nome || "" });
  return `<form id="${esc(id)}" class="fd" novalidate autocomplete="off" data-participantes='${esc(JSON.stringify(participantes))}'>
      ${ctxHtml}
      <label class="fd-valor"><span class="sr-only">Valor total</span><span class="fd-moeda" aria-hidden="true">${esc(simbolo())}</span>
        <input name="total" inputmode="decimal" placeholder="0,00" value="${esc(vtxt(v.total))}" aria-label="Valor total" enterkeyhint="next"></label>
      <label class="fd-desc"><span class="fd-desc-ico" aria-hidden="true">${ico}</span><span class="sr-only">Descrição</span>
        <input name="nome" placeholder="O que foi?" value="${esc(v.nome || "")}" aria-label="Descrição" enterkeyhint="done" maxlength="80"></label>
      <div class="fd-linhas">
        <label class="fd-linha"><span>Pago por</span>
          <select name="pagou">${participantes.map((p) => `<option value="${esc(p.id)}" ${p.id === v.pagou ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select></label>
        <fieldset class="fd-linha fd-com"><legend>Dividir com</legend>
          <div class="cg-chips">${participantes.map((p) => `<label class="cg-chip"><input type="checkbox" name="entre" value="${esc(p.id)}" ${v.entre.includes(p.id) ? "checked" : ""}><span>${esc(p.nome)}</span></label>`).join("")}</div></fieldset>
        <fieldset class="fd-linha"><legend>Divisão</legend>
          <div class="segmentado fd-div" role="radiogroup">
            ${[["igual", "Igualmente"], ["valores", "Valores"]].map(([k, l]) => `<label class="fd-seg"><input type="radio" name="divisao" value="${k}" ${v.divisao === k ? "checked" : ""}><span>${l}</span></label>`).join("")}
          </div></fieldset>
      </div>
      <ul class="fd-partes" aria-label="Partes de cada um">${participantes.map((p) => `<li data-p="${esc(p.id)}">
          <span class="fd-ava" aria-hidden="true">${esc(inicial(p.nome))}</span><span class="fd-nome">${esc(p.nome)}</span>
          <b class="num fd-pt-val"></b>
          <label class="fd-pt-in"><span class="sr-only">Parte de ${esc(p.nome)}</span><input name="parte-${esc(p.id)}" inputmode="decimal" placeholder="0,00" value="${esc(vtxt(v.partes[p.id]))}"></label>
        </li>`).join("")}</ul>
      <p class="fd-aviso" aria-live="polite"></p>
      <div class="fd-meta">
        <label class="fd-chip fd-data"><span class="fd-data-txt" aria-hidden="true">${esc(rotuloData(v.data))}</span><span class="sr-only">Data</span><input type="date" name="data" value="${esc(v.data || "")}"></label>
        ${moeda ? `<span class="fd-chip" title="Moeda da carteira">${esc(moeda)}</span>` : ""}
      </div>
      <details class="fd-mais" ${v.cat || v.conta || v.nota ? "open" : ""}><summary><span aria-hidden="true">＋</span> Mais detalhes</summary>
        <fieldset class="fd-cats"><legend>Categoria</legend><div class="cg-chips">
          ${CATEGORIAS.filter((c) => c.id !== "pessoas").map((c) => `<label class="cg-chip fd-cat"><input type="radio" name="cat" value="${c.id}" ${v.cat === c.id ? "checked" : ""}><span>${icoCat(c.id)}${esc(c.label)}</span></label>`).join("")}
        </div></fieldset>
        ${contas.length ? `<label class="fd-linha fd-banco"><span>Banco ou cartão</span><select name="conta"><option value="">Não informar</option>${contas.map((c) => `<option value="${esc(c.id)}" ${c.id === v.conta ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></label>` : ""}
        <label class="fd-nota"><span class="lbl">Observação</span><textarea name="nota" rows="2" maxlength="500">${esc(v.nota || "")}</textarea></label>
      </details>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">${esc(salvarRotulo)}</button></div>
    </form>`;
}

// Lê o formulário: { total, nome, pagou, entre, divisao, partes, data, cat, conta, nota }
export function lerFormDespesa(f) {
  const entre = [...f.querySelectorAll('input[name="entre"]:checked')].map((i) => i.value);
  const divisao = f.querySelector('input[name="divisao"]:checked')?.value || "igual";
  const partes = {};
  f.querySelectorAll(".fd-partes li").forEach((li) => { partes[li.dataset.p] = num(li.querySelector("input").value) || 0; });
  return {
    total: num(f.total.value), nome: f.nome.value.trim(), pagou: f.pagou.value, entre, divisao, partes,
    data: f.data.value, cat: f.querySelector('input[name="cat"]:checked')?.value || "", conta: f.conta?.value || "", nota: f.nota.value,
  };
}

// Prévia ao vivo das partes. `resumo(dados)` devolve o texto do aviso (ex.: "Ana te deve $20,50").
export function bindFormDespesa(f, { aoSalvar, aoMudarContexto, resumo }) {
  if (!f) return;
  const nomes = Object.fromEntries(JSON.parse(f.dataset.participantes || "[]").map((p) => [p.id, p.nome]));
  const atualizar = () => {
    const d = lerFormDespesa(f);
    const r = d.total > 0 && d.entre.length ? partesDa({ total: d.total, entre: d.entre, divisao: d.divisao, partes: d.partes }) : null;
    f.classList.toggle("valores", d.divisao === "valores");
    f.querySelectorAll(".fd-partes li").forEach((li) => {
      const p = li.dataset.p, dentro = d.entre.includes(p);
      li.hidden = !dentro;
      li.querySelector(".fd-pt-val").textContent = dentro && r && r.partes ? money(r.partes[p] / 100, true) : "";
    });
    const aviso = f.querySelector(".fd-aviso");
    if (!(d.total > 0)) aviso.textContent = "";
    else if (r && r.erro) aviso.textContent = r.erro;
    else aviso.textContent = resumo ? resumo(d, nomes) : "";
    const ico = f.querySelector(".fd-desc-ico");
    ico.innerHTML = d.cat ? icoCat(d.cat) : iconeDaConta({ nome: d.nome });
    f.querySelector(".fd-data-txt").textContent = rotuloData(d.data);
    // o campo do valor cresce com o número (o símbolo fica colado)
    f.total.style.width = `${Math.max(2, (f.total.value || f.total.placeholder).length) + 0.3}ch`;
  };
  // tocar na data abre o calendário do sistema
  const dt = f.querySelector('input[name="data"]');
  dt.addEventListener("click", () => { try { dt.showPicker(); } catch { /* sem suporte */ } });
  f.addEventListener("input", atualizar);
  f.addEventListener("change", (e) => {
    if (e.target.name === "contexto" && aoMudarContexto) return aoMudarContexto(e.target.value, lerFormDespesa(f));
    atualizar();
  });
  atualizar();
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    aoSalvar(lerFormDespesa(f));
  });
  setTimeout(() => { if (!f.total.value) f.total.focus({ preventScroll: true }); }, 60);
}
