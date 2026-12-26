// =========================================================
// DIVIDIR › CARTEIRA NOSSA (uma por contato, estilo Splitwise)
//   /dividir/p-<id> (contato da agenda) ou /dividir/u-<userId> (vinculado)
//   Topo: quem deve quanto. Ações: + Despesa e Acertar. Lista: despesas
//   (total, quem pagou, minha parte), contas divididas e acertos.
//   O contato pode ficar só na minha agenda ou ser vinculado a um @ depois.
// =========================================================
import { extrato } from "../core/divisao.js";
import { resumoDespesa } from "../core/despesas.js";
import { fromISO } from "../core/calendar.js";
import { money, shortDate, simbolo } from "../core/format.js";
import { field, select, escolhas, esc } from "../components/ui.js";
import { ICO } from "../components/icones.js";

// chave do cartão (p:<id> | u:<userId>) ↔ pedaço do endereço (p-<id> | u-<userId>)
export const subDaCarteira = (chave) => chave.replace(/^([pu]):/, "$1-");
export const chaveDaSub = (sub) => (/^[pu]-./.test(sub || "") ? sub.replace(/^([pu])-/, "$1:") : null);
export const linkCarteira = (chave) => `/dividir/${subDaCarteira(chave)}`;

const fmt = (v) => money(v, true);

export function carteiraHtml(ctx, card, { livres = [], contatoHtml = () => "", btnRemover = () => "" } = {}) {
  const { mov, saldo } = extrato(ctx, card);
  const k = card.chave, nome = card.nome;
  const frase = saldo > 0.004 ? `${esc(nome)} te deve` : saldo < -0.004 ? `Você deve para ${esc(nome)}` : "Vocês estão em dia";
  const linhas = mov.filter((m) => m.valor !== 0).map((m) => {
    const det = m.info ? resumoDespesa(m.info, nome, fmt)
      : m.tipo === "divida" ? (m.valor > 0 ? `${nome} me deve` : "eu devo")
      : m.tipo === "pagamento" ? "acerto"
      : m.total ? `conta dividida · total ${fmt(m.total)}` : "";
    const sinal = m.valor > 0 ? "recebe" : "deve";
    const apagar = m.tipo === "pagamento" && m.meu ? `<button class="link danger" data-dv-rmpg='${esc(JSON.stringify(m.ref))}'>apagar</button>`
      : m.tipo === "divida" && (m.ref.local || m.meu) ? `<button class="link danger" data-dv-rmdiv='${esc(JSON.stringify(m.ref))}'>apagar</button>` : "";
    return `<li class="cn-mov ${m.tipo === "pagamento" ? "acerto" : ""}">
        <span class="cn-dia">${m.data ? esc(shortDate(fromISO(m.data))) : ""}</span>
        <span class="cn-txt"><b>${esc(m.desc)}</b>${det ? `<small>${esc(det)}</small>` : ""}</span>
        <span class="cn-val"><b class="num ${sinal}">${m.valor > 0 ? "+" : "−"}${fmt(Math.abs(m.valor))}</b>${apagar}</span>
      </li>`;
  }).join("");
  const vincular = card.pessoa && !card.userId ? (livres.length ? `<form class="dv-link" data-dv-vincular="${esc(card.pessoa.id)}">
        ${select({ id: `dvl-${k}`, label: "Vincular a um @ (aparece para a pessoa)", options: livres.map((c) => ({ id: c.outro, label: `@${c.usuario}` })), value: livres[0].outro })}
        <button class="btn" type="submit">Vincular</button></form>`
    : `<p class="hint">Quando ${esc(nome)} tiver conta no Savia e vocês se conectarem, dá para vincular aqui e ela passa a ver esta carteira.</p>`) : "";
  return `
    <a class="link cn-voltar" href="/dividir/">← Dividir</a>
    <section class="card cn-topo" aria-label="Saldo com ${esc(nome)}">
      <h2 class="cn-nome">${esc(nome)} <small>${card.userId ? "vinculada" : "só na minha agenda"}</small></h2>
      <p class="cn-saldo"><span>${frase}</span>${Math.abs(saldo) > 0.004 ? `<b class="num ${saldo < 0 ? "deve" : "recebe"}">${fmt(Math.abs(saldo))}</b>` : ""}</p>
      <div class="cn-acoes">
        <button type="button" class="btn primary" id="cn-despesa" data-dv-abrir="despesa|${esc(k)}">${ICO.mais} Despesa</button>
        ${Math.abs(saldo) > 0.004 ? `<button type="button" class="btn" data-dv-abrir="pagar|${esc(k)}|${saldo < 0 ? "paguei" : "recebi"}">Acertar</button>` : ""}
      </div>
    </section>
    <section class="card" aria-label="Despesas e acertos">
      <h2 class="dv-g-tit">Despesas e acertos</h2>
      ${linhas ? `<ul class="cn-movs">${linhas}</ul>` : `<p class="hint">Nada ainda. Toque em “+ Despesa” para lançar a primeira.</p>`}
    </section>
    ${card.pessoa ? `<section class="card" aria-label="Contato">${contatoHtml(card)}${vincular}
      <p class="dv-perigo">${btnRemover("data-dv-rmpessoa", card.pessoa.id, `Remover ${esc(nome)}`)}</p></section>` : ""}`;
}

const PAGOU = (nome) => [{ id: "eu", label: "Eu paguei" }, { id: "outra", label: `${nome} pagou` }];
const COMO = [{ id: "meio", label: "Meio a meio" }, { id: "tudo", label: "Um deve tudo" }, { id: "exato", label: "Valores" }];

// Folha "+ Despesa" (substitui a antiga "Nova dívida": "Um deve tudo" faz o mesmo papel)
export function despesaFormHtml(card, hoje) {
  const k = card.chave;
  return `<form class="dv-form" id="cn-form" data-dv-despesa="${esc(k)}" novalidate>
      <div class="fields stack">
        ${field({ id: "cnf-nome", name: "nome", label: "O que foi", type: "text", placeholder: "Ex.: Uber, mercado, passagem" })}
        ${field({ id: "cnf-total", name: "total", label: "Valor total", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
        ${escolhas({ name: "pagou", label: "Quem pagou", value: "eu", cls: "seg2", options: PAGOU(card.nome) })}
        ${escolhas({ name: "divisao", label: "Como dividir", value: "meio", cls: "seg3", options: COMO })}
        <div id="cnf-exato" hidden>${field({ id: "cnf-minha", name: "minha", label: "Minha parte", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}</div>
        ${field({ id: "cnf-data", name: "data", label: "Quando", type: "date", value: hoje })}
      </div>
      <p class="dv-div-saldo" id="cnf-saldo" aria-live="polite"></p>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
    </form>`;
}
