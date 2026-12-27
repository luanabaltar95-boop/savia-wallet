// =========================================================
// DIVIDIR › INÍCIO (DIV-002.1) — Grupos | Pessoas | Atividades
//   Resumo no topo: Você deve / Te devem somando o saldo direto com cada pessoa
//   e o meu saldo em cada grupo, item a item (sem compensar uma pessoa ou um
//   grupo com outro). Corrige o "Você deve $0" com dívida dentro de um grupo.
//   O saldo consolidado POR PESSOA (direto + grupos) é a DIV-002.2: na aba
//   Pessoas, o saldo é o direto e os grupos em comum aparecem ao lado.
//   Rotas: /dividir (Grupos), /dividir/pessoas, /dividir/atividades.
//   Antigas continuam: /dividir/contas e /dividir/receber.
// =========================================================
import { extrato } from "../core/divisao.js";
import { EU, grupos, despesasDo, acertosDo } from "../core/grupos.js";
import { money } from "../core/format.js";
import { esc } from "../components/ui.js";
import { gruposListaHtml, meuSaldoDoGrupo, linhaDespesaGrupo, linhaAcertoGrupo, porData, icoDespesa, inicial, ICO_MAIS } from "./dividirGrupo.js";
import { linkCarteira, gruposDaPessoa } from "./dividirCarteira.js";

const fmt = (v) => money(v, true);
export const ABAS_INICIO = [{ id: "grupos", label: "Grupos" }, { id: "pessoas", label: "Pessoas" }, { id: "atividades", label: "Atividades" }];
export const abaDoInicio = (sub) => (sub === "pessoas" || sub === "atividades" ? sub : sub === "" || sub === "grupos" || sub == null ? "grupos" : null);
const nomesDe = (state) => { const m = { [EU]: "Eu" }; (state.pessoas || []).forEach((p) => (m[p.id] = p.nome)); return (id) => m[id] || "alguém"; };

// Totais do topo: cada pessoa (saldo direto) e cada grupo (meu saldo) contam separados
export function totaisDoDividir(ctx, cartoes) {
  const itens = [
    ...cartoes.map((c) => ({ tipo: "pessoa", nome: c.nome, saldo: extrato(ctx, c).saldo })),
    ...grupos(ctx.state).filter((g) => !g.arquivado).map((g) => ({ tipo: "grupo", nome: g.nome, saldo: meuSaldoDoGrupo(ctx.state, g.id) })),
  ];
  const r2 = (n) => Math.round(n * 100) / 100;
  return { devo: r2(itens.filter((i) => i.saldo < -0.004).reduce((a, i) => a - i.saldo, 0)), meDevem: r2(itens.filter((i) => i.saldo > 0.004).reduce((a, i) => a + i.saldo, 0)), itens };
}

export function inicioHtml(ctx, cartoes, aba) {
  const t = totaisDoDividir(ctx, cartoes);
  const resumo = `<section class="card dv-topo2" aria-label="Resumo">
      <div class="dv-t"><small>Você deve</small><b class="num ${t.devo ? "deve" : ""}">${fmt(t.devo)}</b></div>
      <div class="dv-t"><small>Te devem</small><b class="num ${t.meDevem ? "recebe" : ""}">${fmt(t.meDevem)}</b></div>
    </section>`;
  const abas = `<nav class="segmentado dv-abas" aria-label="Partes de Dividir">${ABAS_INICIO.map((x) => `<a href="/dividir/${x.id === "grupos" ? "" : x.id}" data-substituir class="${x.id === aba ? "on" : ""}" ${x.id === aba ? 'aria-current="page"' : ""}>${x.label}</a>`).join("")}</nav>`;
  const corpo = aba === "pessoas" ? pessoasHtml(ctx, cartoes) : aba === "atividades" ? atividadesHtml(ctx, cartoes) : gruposListaHtml(ctx.state);
  const temOnde = grupos(ctx.state).length || cartoes.length;
  return `${resumo}${abas}${corpo}
    ${temOnde ? `<div class="dv-fab"><button type="button" class="btn primary" data-dv-add="">${ICO_MAIS} Adicionar despesa</button></div>` : ""}`;
}

// ---- Pessoas: saldo direto + grupos em comum ----
function pessoasHtml(ctx, cartoes) {
  const linhas = cartoes.map((c) => ({ c, s: extrato(ctx, c).saldo, gs: gruposDaPessoa(ctx.state, c.pessoa && c.pessoa.id) }))
    .sort((a, b) => (Math.abs(b.s) > 0.004) - (Math.abs(a.s) > 0.004) || a.c.nome.localeCompare(b.c.nome));
  const linha = ({ c, s, gs }) => {
    const st = s < -0.004 ? `<span class="cg-st deve"><small>Você deve</small><b class="num">${fmt(-s)}</b></span>`
      : s > 0.004 ? `<span class="cg-st recebe"><small>Te deve</small><b class="num">${fmt(s)}</b></span>`
      : `<span class="cg-st ok"><small>Em dia</small></span>`;
    return `<li><a class="cg-item" href="${linkCarteira(c.chave)}"><span class="cg-ic tom-neutro pessoa" aria-hidden="true">${esc(inicial(c.nome))}</span>
      <span class="cg-txt"><b>${esc(c.nome)}</b><small>${gs.length ? `também em ${gs.length === 1 ? esc(gs[0].nome) : `${gs.length} grupos`}` : c.userId ? "conta vinculada" : "só na agenda"}</small></span>${st}
      <span class="cg-chev" aria-hidden="true">›</span></a></li>`;
  };
  return `<section class="card cg-lista" aria-labelledby="pp-tit">
      <div class="dv-sec-topo"><h2 id="pp-tit" class="dv-g-tit">Pessoas</h2>
        <button type="button" class="ph-acao" id="dvc-abrir" aria-label="Novo contato">${ICO_MAIS}</button></div>
      ${linhas.length ? `<ul class="cg-itens">${linhas.map(linha).join("")}</ul>
        <p class="hint">Saldo direto com cada pessoa. O que é de grupo fica no grupo (somar tudo por pessoa vem na próxima etapa).</p>`
      : `<p class="hint">Adicione quem divide despesas com você. Não precisa ter conta no Savia.</p>`}
    </section>
    <section class="card dv-outros" aria-label="Outros">
      <a class="dv-outro" href="/dividir/contas"><span>Contas que se repetem</span><span class="cg-chev" aria-hidden="true">›</span></a>
      <a class="dv-outro" href="/dividir/receber"><span>A receber (fora das divisões)</span><span class="cg-chev" aria-hidden="true">›</span></a>
    </section>`;
}

// ---- Atividades: despesas e acertos de grupos e pessoas, por data ----
function atividadesHtml(ctx, cartoes) {
  const { state } = ctx;
  const nm = nomesDe(state);
  const its = [];
  grupos(state).forEach((g) => {
    despesasDo(state, g.id).forEach((d, i) => its.push({ data: d.data, ord: i, html: linhaDespesaGrupo(d, nm, { contexto: g.nome }) }));
    acertosDo(state, g.id).forEach((a, i) => its.push({ data: a.data, ord: 1000 + i, html: linhaAcertoGrupo(a, nm, { contexto: g.nome }) }));
  });
  cartoes.forEach((c) => extrato(ctx, c).mov.filter((m) => (m.tipo === "divida" || m.tipo === "pagamento") && m.valor !== 0).forEach((m, i) => {
    const cls = m.valor > 0 ? "recebe" : "deve";
    const local = m.tipo === "divida" && m.ref && m.ref.local;
    const txt = m.tipo === "pagamento" ? `<span class="dz-txt"><b>Acerto</b><small>${esc(m.desc)} · ${esc(c.nome)}</small></span>`
      : `<span class="dz-txt"><b>${esc(m.desc)}</b><small>${m.info ? `<span class="num">${fmt(m.info.total)}</span> · ${esc(m.info.pagou === "outra" ? `${c.nome} pagou` : "Você pagou")}` : esc(c.nome)}</small></span>`;
    its.push({ data: m.data, ord: 2000 + i, html: `<li class="dz-linha dv-mov ${m.tipo === "pagamento" ? "acerto" : ""}"><div class="dz-frente">
        <span class="dz-ic" aria-hidden="true">${icoDespesa({ nome: m.desc })}</span>
        ${local ? `<button type="button" class="dv-mov-abrir" data-det="p|${esc(m.ref.local)}|${esc(c.chave)}" aria-haspopup="dialog">${txt}</button>` : txt}
        <span class="dv-mov-val ${m.tipo === "pagamento" ? "" : cls}"><b class="num">${fmt(Math.abs(m.valor))}</b><small>${m.tipo === "pagamento" ? (m.valor > 0 ? "você pagou" : "você recebeu") : m.valor > 0 ? "te devem" : "você deve"}</small></span>
      </div></li>` });
  }));
  return its.length ? `<section class="card dv-hist" aria-label="Atividades">${porData(its)}</section>`
    : `<section class="card vazio"><p>As despesas e os acertos de todos os grupos e pessoas aparecem aqui, do mais recente para o mais antigo.</p></section>`;
}
