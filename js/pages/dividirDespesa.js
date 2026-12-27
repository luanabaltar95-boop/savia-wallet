// =========================================================
// DIVIDIR › DESPESA (DIV-002.1) — cadastro rápido, detalhes, edição e exclusão
// com desfazer, para grupo e para pessoa. Um só formulário (components/formDespesa).
//   Contexto: "g:<id do grupo>" ou a chave do cartão da pessoa ("p:<id>" | "u:<userId>").
//   Grupo → state.despesasGrupo (core/grupos). Pessoa sem vínculo → state.dividasP
//   (core/despesas: despesaDoFormulario). Pessoa vinculada → wallet_compartilhados.
//   Editar preserva o id; os saldos são recalculados porque derivam das despesas.
//   Nada aqui mexe em banco, orçamento ou Hoje (Financial Core: DIV-002.3).
// =========================================================
import { backend } from "../core/backend.js";
import { carregarRede } from "../core/rede.js";
import { EU, grupos, grupoPorId, membros, novaDespesaGrupo, editarDespesaGrupo, detalheDespesa } from "../core/grupos.js";
import { despesaDoFormulario, formularioDaDespesa } from "../core/despesas.js";
import { pessoas } from "../core/divisao.js";
import { moedaBase } from "../core/cambio.js";
import { fromISO, toISO } from "../core/calendar.js";
import { money, shortDate } from "../core/format.js";
import { nomeCat } from "../core/gastos.js";
import { formDespesaHtml, bindFormDespesa } from "../components/formDespesa.js";
import { esc, toast } from "../components/ui.js";
import { iconeDoGrupo, icoDespesa, inicial } from "./dividirGrupo.js";

const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fmt = (v) => money(v, true);

// Nome de um participante do grupo
export const nomesDoGrupo = (state) => { const m = { [EU]: "Eu" }; pessoas(state).forEach((p) => (m[p.id] = p.nome)); return (id) => m[id] || "alguém"; };

// Contextos para o seletor do formulário: grupos e pessoas
export function contextosDe(state, cartoes) {
  return [
    ...grupos(state).filter((g) => !g.arquivado).map((g) => ({ id: `g:${g.id}`, rotulo: g.nome, icone: iconeDoGrupo(g) })),
    ...cartoes.map((c) => ({ id: c.chave, rotulo: c.nome, icone: `<span class="fd-ava">${esc(inicial(c.nome))}</span>` })),
  ];
}

const contasDaCarteira = (state) => [
  ...(state.bancos || []).map((b) => ({ id: `b:${b.id}`, label: b.banco || b.nome || "Conta" })),
  ...((state.config || {}).cartoes || []).map((c) => ({ id: `c:${c.id}`, label: c.nome || "Cartão" })),
];

// ---- Folha do formulário (nova ou editar) ----
// v.form = { contexto, editar?: { tipo: "g"|"p", id } }
export function folhaFormHtml(ctx, v, casca, cartoes) {
  const { state } = ctx;
  const ctxs = contextosDe(state, cartoes);
  let contexto = v.form.contexto || (ctxs[0] || {}).id;
  if (!ctxs.some((c) => c.id === contexto)) contexto = (ctxs[0] || {}).id;
  if (!contexto) return casca("dv-sh-form", "Nova despesa", `<p class="hint">Crie um grupo ou adicione um contato para lançar uma despesa.</p>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Fechar</button></div>`);
  const hoje = toISO(new Date());
  const ed = v.form.editar;
  let participantes, valores = { data: hoje };
  if (contexto.startsWith("g:")) {
    const g = grupoPorId(state, contexto.slice(2)), nm = nomesDoGrupo(state);
    participantes = membros(g).map((p) => ({ id: p, nome: nm(p) }));
    if (ed) {
      const d = (state.despesasGrupo || []).find((x) => x.id === ed.id);
      if (d) valores = { total: d.total, nome: d.nome, pagou: d.pagou, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {}, data: d.data, cat: d.cat, conta: d.conta, nota: d.nota };
    }
  } else {
    const card = cartoes.find((c) => c.chave === contexto);
    participantes = [{ id: "eu", nome: "Eu" }, { id: "outra", nome: card ? card.nome : "Outra pessoa" }];
    if (ed) {
      const d = (state.dividasP || []).find((x) => x.id === ed.id);
      if (d) valores = { ...formularioDaDespesa(d), nome: d.nome, data: d.data, cat: d.cat, conta: d.conta, nota: d.nota };
    }
  }
  return casca("dv-sh-form", ed ? "Editar despesa" : "Nova despesa", formDespesaHtml({
    id: "dv-fd", contextos: ed ? ctxs.filter((c) => c.id === contexto) : ctxs, contexto, participantes, valores,
    moeda: moedaBase(state), contas: contasDaCarteira(state), salvarRotulo: ed ? "Salvar" : "Adicionar",
  }));
}

// Dívida com uma pessoa: vinculada vai para o Supabase; só na agenda fica na carteira
export async function anotarDivida(ctx, card, { tipo, nome, valor, data, info, extra = {} }) {
  const det = info ? { total: info.total, pagou: info.pagou, divisao: info.divisao, minha: info.minha } : {};
  if (card.userId) {
    await backend.compartilhar({ com: card.userId, tipo, nome, valor, freq: "unica", pagamentos: [], dados: { ...det, data, ...extra } });
    await carregarRede(ctx, true);
  } else {
    ctx.state.dividasP = [...(ctx.state.dividasP || []), { id: novoId("dv-"), pessoa: card.pessoa.id, tipo, nome, valor, data, ...det, ...extra }];
  }
}

const extraDe = (d) => { const e = {}; if (d.cat) e.cat = d.cat; if (d.conta) e.conta = d.conta; if (String(d.nota || "").trim()) e.nota = String(d.nota).trim().slice(0, 500); return e; };

export function bindForm(root, ctx, v, cartoes, { fechar, salvar }) {
  const f = root.querySelector("#dv-fd");
  if (!f) return;
  const { state } = ctx;
  const contexto = () => f.contexto ? f.contexto.value : v.form.contexto;
  bindFormDespesa(f, {
    aoMudarContexto: (c) => { v.form = { contexto: c }; ctx.rerender(); },
    resumo: (d, nomes) => {
      if (contexto().startsWith("g:")) {
        if (d.entre.length === 1 && d.entre[0] === d.pagou) return "Não divide: fica como gasto de quem pagou";
        const det = detalheDespesa({ total: d.total, entre: d.entre, pagou: d.pagou, partes: d.divisao === "valores" ? d.partes : null });
        return det.efeito > 0.004 ? `Te devem ${fmt(det.efeito)}` : det.efeito < -0.004 ? `Você deve ${fmt(-det.efeito)} para ${nomes[d.pagou]}` : det.envolve ? "Sem efeito no seu saldo" : "Não envolve você";
      }
      const r = despesaDoFormulario(d);
      return r.erro ? r.erro : r.tipo === "me_deve" ? `${nomes.outra} te deve ${fmt(r.valor)}` : `Você deve ${fmt(r.valor)} para ${nomes.outra}`;
    },
    aoSalvar: async (d) => {
      if (!d.nome) return toast("Escreva o que foi");
      const c = contexto(), ed = v.form.editar, data = d.data || toISO(new Date());
      v.ultimoContexto = c;
      if (c.startsWith("g:")) {
        const dados = { grupo: c.slice(2), ...d, data };
        const r = ed ? editarDespesaGrupo(state, ed.id, dados) : novaDespesaGrupo(state, dados, { id: novoId("dg-") });
        if (r.erro) return toast(r.erro);
        fechar(); salvar(); toast(ed ? "Despesa atualizada ✓" : "Despesa salva ✓");
        return;
      }
      const r = despesaDoFormulario(d);
      if (r.erro) return toast(r.erro);
      const card = cartoes.find((x) => x.chave === c);
      const reg = { tipo: r.tipo, valor: r.valor, nome: d.nome, data, total: r.total, pagou: r.pagou, divisao: r.divisao, minha: r.minha, ...extraDe(d) };
      if (ed) {
        state.dividasP = (state.dividasP || []).map((x) => (x.id === ed.id ? { id: x.id, pessoa: x.pessoa, ...reg, editadoEm: Date.now() } : x));
        fechar(); salvar(); toast("Despesa atualizada ✓");
        return;
      }
      try { await anotarDivida(ctx, card, { tipo: r.tipo, nome: d.nome, valor: r.valor, data, info: r, extra: extraDe(d) }); fechar(); salvar(); toast("Despesa salva ✓"); }
      catch (err) { toast(err.message || "Não consegui salvar"); }
    },
  });
}

// ---- Detalhes de uma despesa ----
// v.det = { tipo: "g", id } (grupo) | { tipo: "p", id, chave } (pessoa sem vínculo)
export function folhaDetalheHtml(ctx, v, casca, cartoes) {
  const { state } = ctx;
  const linha = (rot, val) => (val ? `<div><dt>${rot}</dt><dd>${val}</dd></div>` : "");
  const acoes = `<div class="folha-acoes"><button class="btn" type="button" data-det-editar>Editar</button><button class="btn danger" type="button" data-det-excluir>Excluir</button></div>`;
  const banco = (id) => (contasDaCarteira(state).find((c) => c.id === id) || {}).label;
  if (v.det.tipo === "g") {
    const d = (state.despesasGrupo || []).find((x) => x.id === v.det.id);
    if (!d) return "";
    const g = grupoPorId(state, d.grupo), nm = nomesDoGrupo(state), det = detalheDespesa(d);
    const efeito = det.naoDivide ? `<p class="det-efeito">Não dividida: gasto de ${esc(nm(d.pagou))}</p>`
      : det.efeito > 0.004 ? `<p class="det-efeito recebe">Te devem ${fmt(det.efeito)}</p>`
      : det.efeito < -0.004 ? `<p class="det-efeito deve">Você deve ${fmt(-det.efeito)} para ${esc(nm(d.pagou))}</p>`
      : `<p class="det-efeito">${det.envolve ? "Sem efeito no seu saldo" : "Não envolve você"}</p>`;
    return casca("dv-sh-det", esc(d.nome), `
      <div class="det-topo"><span class="det-ico" aria-hidden="true">${icoDespesa(d)}</span>
        <b class="num det-total">${fmt(d.total)}</b><small>${esc(d.pagou === EU ? "Você pagou" : `${nm(d.pagou)} pagou`)} · ${esc(shortDate(fromISO(d.data)))}</small></div>
      ${efeito}
      <ul class="det-partes" aria-label="Partes">${d.entre.map((p) => [p, det.partes[p] || 0]).map(([p, val]) => `<li><span class="fd-ava" aria-hidden="true">${esc(inicial(nm(p)))}</span><span>${esc(nm(p))}</span><b class="num">${fmt(val)}</b></li>`).join("")}</ul>
      <dl class="calc det-info">
        ${linha("Grupo", esc(g ? g.nome : ""))}
        ${linha("Divisão", d.partes ? "Valores" : `Igualmente entre ${d.entre.length}`)}
        ${linha("Categoria", d.cat ? esc(nomeCat(d.cat)) : "")}
        ${linha("Banco ou cartão", esc(banco(d.conta) || ""))}
        ${linha("Observação", esc(d.nota || ""))}
        ${linha("Editada", d.editadoEm ? esc(shortDate(new Date(d.editadoEm))) : "")}
      </dl>${acoes}`);
  }
  const d = (state.dividasP || []).find((x) => x.id === v.det.id);
  if (!d) return "";
  const card = cartoes.find((c) => c.chave === v.det.chave);
  const nome = card ? card.nome : "a pessoa";
  const f = formularioDaDespesa(d), total = f.total, minha = Number(d.minha) >= 0 && Number(d.total) > 0 ? Number(d.minha) : (d.tipo === "me_deve" ? 0 : total);
  return casca("dv-sh-det", esc(d.nome), `
    <div class="det-topo"><span class="det-ico" aria-hidden="true">${icoDespesa(d)}</span>
      <b class="num det-total">${fmt(total)}</b><small>${esc(f.pagou === "eu" ? "Você pagou" : `${nome} pagou`)} · ${esc(shortDate(fromISO(d.data)))}</small></div>
    <p class="det-efeito ${d.tipo === "me_deve" ? "recebe" : "deve"}">${d.tipo === "me_deve" ? `${esc(nome)} te deve ${fmt(d.valor)}` : `Você deve ${fmt(d.valor)} para ${esc(nome)}`}</p>
    <ul class="det-partes" aria-label="Partes"><li><span class="fd-ava" aria-hidden="true">E</span><span>Eu</span><b class="num">${fmt(minha)}</b></li>
      <li><span class="fd-ava" aria-hidden="true">${esc(inicial(nome))}</span><span>${esc(nome)}</span><b class="num">${fmt(Math.round((total - minha) * 100) / 100)}</b></li></ul>
    <dl class="calc det-info">
      ${linha("Categoria", d.cat ? esc(nomeCat(d.cat)) : "")}
      ${linha("Banco ou cartão", esc(banco(d.conta) || ""))}
      ${linha("Observação", esc(d.nota || ""))}
      ${linha("Editada", d.editadoEm ? esc(shortDate(new Date(d.editadoEm))) : "")}
    </dl>${acoes}`);
}

// Excluir com desfazer (volta no mesmo lugar da lista, com o mesmo id)
export function excluirComDesfazer(ctx, tipo, id, { salvar }) {
  const chave = tipo === "g" ? "despesasGrupo" : "dividasP";
  const listaAtual = ctx.state[chave] || [];
  const i = listaAtual.findIndex((x) => x.id === id);
  if (i < 0) return;
  const item = listaAtual[i];
  ctx.state[chave] = listaAtual.filter((x) => x.id !== id);
  salvar();
  toast("Despesa excluída", { acao: "Desfazer", aoTocar: () => {
    const agora = ctx.state[chave] || [];
    if (agora.some((x) => x.id === id)) return;
    ctx.state[chave] = [...agora.slice(0, i), item, ...agora.slice(i)];
    salvar();
  } });
}

export function bindDetalhe(root, ctx, v, { fechar, salvar }) {
  const sh = root.querySelector("#dv-sh-det");
  if (!sh) return;
  const { tipo, id, chave } = v.det;
  sh.querySelector("[data-det-editar]")?.addEventListener("click", () => {
    const contexto = tipo === "g" ? `g:${((ctx.state.despesasGrupo || []).find((x) => x.id === id) || {}).grupo}` : chave;
    fechar(); v.form = { contexto, editar: { tipo, id } }; ctx.rerender();
  });
  const bx = sh.querySelector("[data-det-excluir]");
  bx?.addEventListener("click", () => {
    if (!bx.dataset.confirma) { bx.dataset.confirma = "1"; bx.textContent = "Toque de novo para excluir"; return; }
    fechar(); excluirComDesfazer(ctx, tipo, id, { salvar });
  });
}
