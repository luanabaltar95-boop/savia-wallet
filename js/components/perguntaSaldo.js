// =========================================================
// PERGUNTA DO SALDO (FC-001, F2/F3) — "Esse pagamento/entrada já aparece no saldo que você informou?"
// Aparece quando confirmo algo DEPOIS de ter atualizado o saldo daquela conta. A resposta decide
// quando o dinheiro conta; sem resposta nada muda (a pessoa pode fechar e resolver depois).
//   ctx.perguntaSaldo = { tipo: "pagamento" | "entrada", iso, id, nome, valor, banco, conferencia: { ts, valor } }
// A página inclui folhaPerguntaHtml(ctx) e chama ligarPergunta(root, ctx, { responder }).
// =========================================================
import { esc } from "./ui.js";
import { money } from "../core/format.js";

const OPCOES = {
  pagamento: { titulo: "Esse pagamento já aparece no saldo que você informou?", sim: "Sim, já aparece", nao: "Não, ainda vai sair", incerto: "Não tenho certeza" },
  entrada: { titulo: "Essa entrada já aparece no saldo que você informou?", sim: "Sim, já aparece", nao: "Não, entrou depois", incerto: "Não tenho certeza" },
};
const quandoTxt = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
};

export function folhaPerguntaHtml(ctx) {
  const p = ctx.perguntaSaldo;
  if (!p) return "";
  const o = OPCOES[p.tipo] || OPCOES.pagamento;
  const cf = p.conferencia || {};
  return `<div class="sheet-backdrop"><div class="sheet pergunta-saldo" id="pergunta-saldo" role="dialog" aria-modal="true" aria-labelledby="ps-tit">
    <div class="sheet-grip" aria-hidden="true"></div>
    <h2 id="ps-tit">${o.titulo}</h2>
    <p class="hint">${esc(p.nome || "")}${p.valor != null ? ` · <span class="num">${money(p.valor, true)}</span>` : ""}</p>
    ${cf.ts ? `<p class="ps-conf">Atualizei o saldo ${p.bancoNome ? `do ${esc(p.bancoNome)} ` : ""}em ${quandoTxt(cf.ts)}${cf.valor != null ? `: <b class="num">${money(cf.valor, true)}</b>` : ""}.</p>` : ""}
    <div class="ps-opcoes">
      <button type="button" class="btn primary block" data-ps="sim">${o.sim}</button>
      <button type="button" class="btn sec block" data-ps="nao">${o.nao}</button>
      <button type="button" class="btn alt block" data-ps="incerto">${o.incerto}</button>
    </div>
    <p class="hint ps-nota">Assim a Savia não conta o mesmo dinheiro duas vezes. Dá para resolver depois: fechar não muda nada.</p>
  </div></div>`;
}

export function ligarPergunta(root, ctx, { responder }) {
  const f = root.querySelector("#pergunta-saldo");
  if (!f) return;
  const fechar = () => { ctx.perguntaSaldo = null; ctx.rerender(); };
  f.closest(".sheet-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("sheet-backdrop")) fechar(); });
  f.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
  f.querySelectorAll("[data-ps]").forEach((b) => b.addEventListener("click", () => {
    const p = ctx.perguntaSaldo;
    ctx.perguntaSaldo = null;
    responder(p, b.dataset.ps);
  }));
  f.querySelector("[data-ps=sim]")?.focus();
}

// Textos do resultado (toast), iguais em todas as páginas
export const RESULTADO = {
  pagamento: { sim: "Saiu da conta ✓ · já estava no saldo informado", nao: "Continua processando · o dinheiro fica protegido", incerto: "Marquei para conferir · continua protegido" },
  entrada: { sim: "Recebido ✓ · já estava no saldo informado", nao: "Recebido ✓", incerto: "Recebido · confiro antes de somar no saldo" },
};
