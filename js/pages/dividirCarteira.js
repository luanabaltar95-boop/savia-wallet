// =========================================================
// DIVIDIR › PESSOA (DIV-002.1) — saldo direto com um contato.
//   /dividir/p-<id> (contato da agenda) ou /dividir/u-<userId> (vinculado)
//   Ordem: saldo em destaque com Acertar · grupos em comum (os saldos de grupo
//   ficam em cada grupo; somar por pessoa é a DIV-002.2) · histórico por data
//   (tocar abre detalhes; deslizar mostra Editar e Excluir) · contas que se
//   repetem com a pessoa · um "Adicionar despesa". Contato e vínculo: ⚙.
// =========================================================
import { extrato, contasDivididas, ocorrencias } from "../core/divisao.js";
import { resumoDespesa } from "../core/despesas.js";
import { grupos, membros, despesasDo } from "../core/grupos.js";
import { money } from "../core/format.js";
import { esc, select } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { porData, iconeDoGrupo, linkGrupo, icoDespesa, inicial, ICO_MAIS } from "./dividirGrupo.js";

// chave do cartão (p:<id> | u:<userId>) ↔ pedaço do endereço (p-<id> | u-<userId>)
export const subDaCarteira = (chave) => chave.replace(/^([pu]):/, "$1-");
export const chaveDaSub = (sub) => (/^[pu]-./.test(sub || "") ? sub.replace(/^([pu])-/, "$1:") : null);
export const linkCarteira = (chave) => `/dividir/${subDaCarteira(chave)}`;

const fmt = (v) => money(v, true);
const FREQ_TXT = { semanal: "por semana", mensal: "por mês", trimestral: "a cada 3 meses" };
const ICO_ACERTO = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>`;

// Grupos em que a pessoa participa (só contatos da agenda entram em grupos)
export const gruposDaPessoa = (state, pessoaId) => (pessoaId ? grupos(state).filter((g) => !g.arquivado && membros(g).includes(pessoaId)) : []);

export function carteiraHtml(ctx, card, v) {
  const { state } = ctx;
  const { mov, saldo } = extrato(ctx, card);
  const k = card.chave, nome = card.nome;
  const frase = saldo > 0.004 ? `${esc(nome)} te deve` : saldo < -0.004 ? `Você deve a ${esc(nome)}` : "Vocês estão em dia";
  const gs = gruposDaPessoa(state, card.pessoa && card.pessoa.id);

  // Histórico: despesas e acertos; as ocorrências de contas que se repetem ficam na seção delas
  const linhas = mov.filter((m) => m.valor !== 0 && (m.tipo === "divida" || m.tipo === "pagamento")).map((m, i) => {
    const cls = m.valor > 0 ? "recebe" : "deve";
    if (m.tipo === "pagamento") {
      const rot = m.valor > 0 ? "você pagou" : "você recebeu";
      return { data: m.data, ord: i, html: `<li class="dz-linha dv-mov acerto ${m.meu ? "um" : ""}" ${m.meu ? "data-dz" : ""}>
        <div class="dz-frente"><span class="dz-ic" aria-hidden="true">${ICO_ACERTO}</span>
          <span class="dz-txt"><b>Acerto</b><small>${esc(m.desc)}</small></span>
          <span class="dv-mov-val"><b class="num">${fmt(Math.abs(m.valor))}</b><small>${rot}</small></span></div>
        ${m.meu ? `<div class="dz-acoes" aria-label="Ações do acerto"><button type="button" class="dz-excluir" data-dv-rmpg='${esc(JSON.stringify(m.ref))}'>Excluir</button></div>` : ""}
      </li>` };
    }
    const local = !!(m.ref && m.ref.local);
    const sub = m.info ? `<span class="num">${fmt(m.info.total)}</span> · ${esc(m.info.pagou === "outra" ? `${nome} pagou` : "Você pagou")}` : esc(m.valor > 0 ? `${nome} me deve` : "eu devo");
    const ico = icoDespesa({ nome: m.desc, cat: m.cat });
    const frente = `<span class="dz-ic" aria-hidden="true">${ico}</span>
      ${local ? `<button type="button" class="dv-mov-abrir" data-det="p|${esc(m.ref.local)}|${esc(k)}" aria-haspopup="dialog"><span class="dz-txt"><b>${esc(m.desc)}</b><small>${sub}</small></span></button>`
        : `<span class="dz-txt"><b>${esc(m.desc)}</b><small>${sub}</small></span>`}
      <span class="dv-mov-val ${cls}"><b class="num">${fmt(Math.abs(m.valor))}</b><small>${m.valor > 0 ? "te devem" : "você deve"}</small></span>`;
    const acoes = local ? `<button type="button" data-mov-editar="p|${esc(m.ref.local)}|${esc(k)}">Editar</button><button type="button" class="dz-excluir" data-mov-excluir="p|${esc(m.ref.local)}|${esc(k)}">Excluir</button>`
      : m.meu ? `<button type="button" class="dz-excluir" data-dv-rmdiv='${esc(JSON.stringify(m.ref))}'>Excluir</button>` : "";
    return { data: m.data, ord: i, html: `<li class="dz-linha dv-mov ${local ? "" : "um"}" ${acoes ? "data-dz" : ""}><div class="dz-frente">${frente}</div>${acoes ? `<div class="dz-acoes" aria-label="Ações de ${esc(m.desc)}">${acoes}</div>` : ""}</li>` };
  });

  // Contas que se repetem com esta pessoa (as minhas)
  const contas = card.pessoa ? contasDivididas(ctx).filter((c) => c.pessoa === card.pessoa.id) : [];
  const contasHtml = contas.length ? `<section class="card" aria-labelledby="pc-rep-tit"><h2 id="pc-rep-tit" class="dv-g-tit">Contas que se repetem</h2>
      <ul class="lf-lista">${contas.map((c) => {
        const ult = ocorrencias(state, c).slice(-1)[0];
        return `<li class="lf"><span class="fin-ico" aria-hidden="true">${ICO.pagar}</span>
          <div class="lf-txt"><button type="button" class="lf-nome dv-lk" data-dv-abrir="conta|${esc(c.id)}">${esc(c.nome)}</button><span class="lf-sub">${esc(FREQ_TXT[c.freq] || "")} · ${ult && ult.sozinha ? "última: paguei sozinha" : "dividida 50/50"}</span></div>
          <b class="lf-val num">${fmt(Number(c.valor))}</b></li>`;
      }).join("")}</ul>
      <p class="hint">Cada vez que a conta acontece, metade fica a receber (ajuste em <a href="/dividir/contas">Contas que se repetem</a>).</p></section>` : "";

  return `
    <section class="card cg-topo" aria-label="Saldo com ${esc(nome)}">
      <div class="cg-ident"><span class="cg-ic tom-neutro g" aria-hidden="true">${esc(inicial(nome))}</span><span class="cg-n">${card.userId ? "Conta no Savia vinculada" : "Só na minha agenda"}</span></div>
      <p class="cg-frase">${frase}</p>
      <div class="cg-valor-linha">
        <b class="num cg-valor ${saldo < -0.004 ? "deve" : saldo > 0.004 ? "recebe" : ""}">${fmt(Math.abs(saldo))}</b>
        ${Math.abs(saldo) > 0.004 ? `<button type="button" class="btn" data-dv-abrir="pagar|${esc(k)}|${saldo < 0 ? "paguei" : "recebi"}">Acertar</button>` : ""}
      </div>
      <p class="hint pc-escopo">Saldo direto com ${esc(nome)}${gs.length ? `. Despesas em grupo ficam em cada grupo:` : "."}</p>
      ${gs.length ? `<ul class="pc-grupos">${gs.map((g) => `<li><a class="pc-grupo" href="${linkGrupo(g.id)}">${iconeDoGrupo(g)}<span>${esc(g.nome)}</span></a></li>`).join("")}</ul>` : ""}
    </section>
    ${linhas.length ? `<section class="card dv-hist" aria-label="Histórico">${porData(linhas)}</section>`
      : `<section class="card vazio"><p>Nada ainda com ${esc(nome)}. Toque em “Adicionar despesa”.</p></section>`}
    ${contasHtml}
    <div class="dv-fab"><button type="button" class="btn primary" data-dv-add="${esc(k)}">${ICO_MAIS} Adicionar despesa</button></div>`;
}

// Ajustes do contato (⚙): dados do contato, vínculo e remover
export function pessoaAjustesHtml(card, { livres = [], contatoHtml = () => "", btnRemover = () => "" }) {
  const k = card.chave, nome = card.nome;
  const vincular = card.pessoa && !card.userId ? (livres.length ? `<form class="dv-link" data-dv-vincular="${esc(card.pessoa.id)}">
        ${select({ id: `dvl-${k}`, label: "Vincular a um @ (aparece para a pessoa)", options: livres.map((c) => ({ id: c.outro, label: `@${c.usuario}` })), value: livres[0].outro })}
        <button class="btn" type="submit">Vincular</button></form>`
    : `<p class="hint">Quando ${esc(nome)} tiver conta no Savia e vocês se conectarem, dá para vincular aqui.</p>`) : "";
  return `${card.pessoa ? contatoHtml(card) : `<p class="hint">Conta no Savia vinculada.</p>`}${vincular}
    ${card.pessoa ? `<div class="cg-perigo">${btnRemover("data-dv-rmpessoa", card.pessoa.id, `Remover ${esc(nome)}`)}</div>` : ""}`;
}
