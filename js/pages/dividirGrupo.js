// =========================================================
// DIVIDIR › CARTEIRAS EM GRUPO (ex.: "Viagem Orlando")
//   Lista em Acertos ("Minhas carteiras"), página em /dividir/g-<id>.
//   Na página: participantes (+ Participante a qualquer hora), resumo
//   (total, minha parte, meu saldo), quem paga quem (com Acertar),
//   + Despesa (quem pagou, com quem dividir, igual ou valores) e a lista.
//   Regras em js/core/grupos.js. Fica só na minha carteira por enquanto.
// =========================================================
import { EU, grupos, grupoPorId, membros, criarGrupo, renomearGrupo, adicionarParticipante, removerParticipante,
  despesasDo, acertosDo, partesDa, novaDespesaGrupo, resumoDoGrupo } from "../core/grupos.js";
import { criarContato } from "../core/contatos.js";
import { pessoas } from "../core/divisao.js";
import { fromISO, toISO } from "../core/calendar.js";
import { money, shortDate, simbolo } from "../core/format.js";
import { field, select, escolhas, esc, toast } from "../components/ui.js";
import { ICO } from "../components/icones.js";
import { ir } from "../core/rotas.js";

const fmt = (v) => money(v, true);
export const grupoDaSub = (sub) => (/^g-./.test(sub || "") ? sub.slice(2) : null);
export const linkGrupo = (id) => `/dividir/g-${id}`;
const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nomes = (state) => { const m = { [EU]: "Eu" }; pessoas(state).forEach((p) => (m[p.id] = p.nome)); return (id) => m[id] || "alguém"; };
const chk = (name, id, label, on) => `<label class="cg-chip"><input type="checkbox" name="${name}" value="${esc(id)}" ${on ? "checked" : ""}><span>${esc(label)}</span></label>`;

// ---- Lista em Acertos ----
export function gruposListaHtml(state) {
  const gs = grupos(state);
  const linhas = gs.map((g) => {
    const r = resumoDoGrupo(state, g.id), s = r.meuSaldo;
    const txt = s > 0.004 ? `Você recebe ${fmt(s)}` : s < -0.004 ? `Você deve ${fmt(-s)}` : "Tudo certo";
    return `<li><a class="cg-item" href="${linkGrupo(g.id)}"><span class="cg-ic" aria-hidden="true">${esc(g.nome.slice(0, 1).toUpperCase())}</span>
      <span class="bk-txt"><b>${esc(g.nome)}</b><small class="${s < -0.004 ? "deve" : s > 0.004 ? "recebe" : ""}">${membros(g).length} pessoas · ${txt}</small></span></a></li>`;
  }).join("");
  return `<section class="card cg-lista" aria-label="Minhas carteiras">
      <h2 class="dv-g-tit">Minhas carteiras <span>· viagens, casa, grupos</span></h2>
      ${linhas ? `<ul class="cg-itens">${linhas}</ul>` : `<p class="hint">Crie uma carteira (ex.: “Viagem Orlando”), coloque quem participa e vá lançando as despesas.</p>`}
      <button class="btn" type="button" id="cg-nova">${ICO.mais} Nova carteira</button>
    </section>`;
}

// ---- Página da carteira ----
export function grupoHtml(state, id, v) {
  const g = grupoPorId(state, id);
  if (!g) return `<a class="link cn-voltar" href="/dividir/">← Dividir</a><p class="hint">Não encontrei essa carteira.</p>`;
  const nm = nomes(state), r = resumoDoGrupo(state, id), s = r.meuSaldo;
  const frase = s > 0.004 ? "Você recebe" : s < -0.004 ? "Você deve" : "Você está em dia";
  const chips = membros(g).map((p) => `<li class="cg-membro">${esc(nm(p))}${p !== EU && !despesasDo(state, id).some((d) => d.pagou === p || d.entre.includes(p)) && !acertosDo(state, id).some((a) => a.de === p || a.para === p)
    ? ` <button class="link danger" type="button" data-cg-rmpart="${esc(p)}" aria-label="Tirar ${esc(nm(p))} da carteira">×</button>` : ""}</li>`).join("");
  const transf = r.transferencias.map((t) => `<li class="cg-tr"><span><b>${esc(nm(t.de))}</b> → <b>${esc(nm(t.para))}</b></span>
      <b class="num ${t.de === EU ? "deve" : t.para === EU ? "recebe" : ""}">${fmt(t.valor)}</b>
      <button class="btn mini" type="button" data-cg-acertar='${esc(JSON.stringify(t))}'>Acertar</button></li>`).join("");
  const movs = [
    ...despesasDo(state, id).map((d) => {
      const { partes } = partesDa({ total: d.total, entre: d.entre, divisao: d.partes ? "valores" : "igual", partes: d.partes || {} });
      const minha = ((partes || {})[EU] || 0) / 100, efeito = (d.pagou === EU ? d.total : 0) - minha;
      const com = d.entre.length === 1 && d.entre[0] === d.pagou ? "não dividido" : d.entre.length === membros(g).length ? `dividido entre todos (${d.entre.length})` : `dividido com ${d.entre.map(nm).join(", ")}`;
      return { data: d.data, html: `<span class="cn-txt"><b>${esc(d.nome)}</b><small>${esc(`${fmt(d.total)} · ${d.pagou === EU ? "eu paguei" : `${nm(d.pagou)} pagou`} · ${com} · minha parte ${fmt(minha)}`)}</small></span>
        <span class="cn-val">${Math.abs(efeito) > 0.004 ? `<b class="num ${efeito > 0 ? "recebe" : "deve"}">${efeito > 0 ? "+" : "−"}${fmt(Math.abs(efeito))}</b>` : `<b class="num">—</b>`}<button class="link danger" type="button" data-cg-rmdesp="${esc(d.id)}">apagar</button></span>` };
    }),
    ...acertosDo(state, id).map((a) => ({ data: a.data, acerto: true, html: `<span class="cn-txt"><b>Acerto</b><small>${esc(`${nm(a.de)} pagou ${nm(a.para)}`)}</small></span>
        <span class="cn-val"><b class="num">${fmt(a.valor)}</b><button class="link danger" type="button" data-cg-rmac="${esc(a.id)}">apagar</button></span>` })),
  ].sort((a, b) => (b.data || "").localeCompare(a.data || ""));
  const lista = movs.map((m) => `<li class="cn-mov ${m.acerto ? "acerto" : ""}"><span class="cn-dia">${m.data ? esc(shortDate(fromISO(m.data))) : ""}</span>${m.html}</li>`).join("");
  return `
    <a class="link cn-voltar" href="/dividir/">← Dividir</a>
    <section class="card cn-topo" aria-label="${esc(g.nome)}">
      ${v.cgRenomear ? `<form class="dv-link" id="cg-renomear">${field({ id: "cg-nome-ed", name: "nome", label: "Nome da carteira", type: "text", value: g.nome })}<button class="btn" type="submit">Salvar</button></form>`
        : `<h2 class="cn-nome">${esc(g.nome)} <button class="link" type="button" id="cg-ren">renomear</button></h2>`}
      <ul class="cg-membros" aria-label="Participantes">${chips}<li><button class="link" type="button" id="cg-addpart">${ICO.mais} Participante</button></li></ul>
      <dl class="cg-res">
        <div><dt>Total da carteira</dt><dd class="num">${fmt(r.total)}</dd></div>
        <div><dt>Minha parte</dt><dd class="num">${fmt(r.minha)}</dd></div>
        <div><dt>${frase}</dt><dd class="num ${s < -0.004 ? "deve" : s > 0.004 ? "recebe" : ""}">${Math.abs(s) > 0.004 ? fmt(Math.abs(s)) : "—"}</dd></div>
      </dl>
      <div class="cn-acoes"><button type="button" class="btn primary" id="cg-despesa">${ICO.mais} Despesa</button></div>
    </section>
    ${transf ? `<section class="card" aria-label="Quem paga quem"><h2 class="dv-g-tit">Quem paga quem</h2><ul class="cg-trs">${transf}</ul></section>` : ""}
    <section class="card" aria-label="Despesas"><h2 class="dv-g-tit">Despesas e acertos</h2>
      ${lista ? `<ul class="cn-movs">${lista}</ul>` : `<p class="hint">Nada ainda. Toque em “+ Despesa”.</p>`}</section>
    <p class="dv-perigo"><button class="link danger" type="button" data-cg-rmgrupo="${esc(g.id)}">Apagar esta carteira</button></p>`;
}

// ---- Folhas ----
export function grupoFolhaHtml(state, v, casca, hoje) {
  const nm = nomes(state);
  if (v.cgNova) {
    const contatos = pessoas(state);
    return casca("cg-sh-nova", "Nova carteira", `<form id="cg-form-nova" class="dv-form" novalidate autocomplete="off">
        <div class="fields stack">
          ${field({ id: "cgn-nome", name: "nome", label: "Nome", type: "text", placeholder: "Ex.: Viagem Orlando" })}
          ${contatos.length ? `<fieldset class="cg-quem"><legend class="lbl">Quem participa (além de mim)</legend><div class="cg-chips">${contatos.map((p) => chk("part", p.id, p.nome, false)).join("")}</div></fieldset>` : ""}
          ${field({ id: "cgn-novos", name: "novos", label: contatos.length ? "Outras pessoas (opcional)" : "Quem participa (além de mim)", type: "text", placeholder: "Nomes ou @, separados por vírgula" })}
        </div>
        <p class="hint">Dá para colocar mais gente depois. Quem não tem conta no Savia fica só na minha agenda.</p>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Criar</button></div>
      </form>`);
  }
  const g = grupoPorId(state, v.cgPart || v.cgDespesa);
  if (!g) return "";
  if (v.cgPart) {
    const fora = pessoas(state).filter((p) => !g.participantes.includes(p.id));
    return casca("cg-sh-part", `Participante · ${esc(g.nome)}`, `<form id="cg-form-part" class="dv-form" novalidate autocomplete="off">
        <div class="fields stack">
          ${fora.length ? select({ id: "cgp-quem", label: "Dos meus contatos", options: [{ id: "", label: "Outra pessoa" }, ...fora.map((p) => ({ id: p.id, label: p.nome }))], value: fora[0].id }) : ""}
          ${field({ id: "cgp-nome", name: "nome", label: "Nome ou @ (outra pessoa)", type: "text", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false"' })}
        </div>
        <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
      </form>`);
  }
  const m = membros(g);
  return casca("cg-sh-despesa", `Despesa · ${esc(g.nome)}`, `<form id="cg-form-desp" class="dv-form" novalidate>
      <div class="fields stack">
        ${field({ id: "cgd-nome", name: "nome", label: "O que foi", type: "text", placeholder: "Ex.: Uber, hotel, mercado" })}
        ${field({ id: "cgd-total", name: "total", label: "Valor total", prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })}
        ${select({ id: "cgd-pagou", label: "Quem pagou", options: m.map((p) => ({ id: p, label: nm(p) })), value: EU })}
        <fieldset class="cg-quem"><legend class="lbl">Dividir com</legend><div class="cg-chips">${m.map((p) => chk("entre", p, nm(p), true)).join("")}</div></fieldset>
        ${escolhas({ name: "divisao", label: "Como", value: "igual", cls: "seg2", options: [{ id: "igual", label: "Partes iguais" }, { id: "valores", label: "Valores" }] })}
        <div id="cgd-valores" class="fields stack" hidden>${m.map((p) => field({ id: `cgd-v-${p}`, name: `parte-${p}`, label: nm(p), prefix: simbolo(), placeholder: "0,00", attrs: 'inputmode="decimal"' })).join("")}</div>
        ${field({ id: "cgd-data", name: "data", label: "Quando", type: "date", value: hoje })}
      </div>
      <p class="dv-div-saldo" id="cgd-prev" aria-live="polite"></p>
      <div class="folha-acoes"><button class="btn" type="button" data-dv-fechar>Cancelar</button><button class="btn primary" type="submit">Adicionar</button></div>
    </form>`);
}

// ---- Ações ----
export function bindGrupos(root, ctx, { salvar, fechar, grupoAtual }) {
  const { state } = ctx;
  const v = (ctx.dv ||= {});
  const abrir = (k, val) => () => { fechar(); v[k] = val; ctx.rerender(); };
  const num = (x) => Number(String(x || "").replace(",", "."));
  const confirma = (b, txt = "Toque de novo para confirmar") => { if (b.dataset.confirma) return true; b.dataset.confirma = "1"; b.textContent = txt; return false; };
  // contato a partir de um nome: reaproveita o que já existe (sem @, sem maiúsculas)
  const contatoDoNome = (nome) => {
    const k = (n) => String(n || "").trim().replace(/^@+/, "").toLowerCase();
    const ja = pessoas(state).find((p) => k(p.nome) === k(nome));
    if (ja) return { pessoa: ja };
    return criarContato(state, { nome }, { id: novoId("pe-"), hoje: toISO(new Date()) });
  };

  root.querySelector("#cg-nova")?.addEventListener("click", abrir("cgNova", true));
  root.querySelector("#cg-despesa")?.addEventListener("click", abrir("cgDespesa", grupoAtual));
  root.querySelector("#cg-addpart")?.addEventListener("click", abrir("cgPart", grupoAtual));
  root.querySelector("#cg-ren")?.addEventListener("click", () => { v.cgRenomear = true; ctx.rerender(); });

  const fr = root.querySelector("#cg-renomear");
  if (fr) fr.addEventListener("submit", (e) => { e.preventDefault(); const r = renomearGrupo(state, grupoAtual, fr.nome.value); if (r.erro) return toast(r.erro); v.cgRenomear = false; salvar(); });

  const fn = root.querySelector("#cg-form-nova");
  if (fn) fn.addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = fn.nome.value.trim();
    if (!nome) return toast("Dê um nome para a carteira");
    if (grupos(state).some((g) => g.nome.trim().toLowerCase() === nome.toLowerCase())) return toast("Já tenho uma carteira com esse nome");
    const ids = [...fn.querySelectorAll('input[name="part"]:checked')].map((i) => i.value);
    for (const n of fn.novos.value.split(",").map((x) => x.trim()).filter(Boolean)) {
      const r = contatoDoNome(n); if (r.erro) return toast(`${n}: ${r.erro}`); ids.push(r.pessoa.id);
    }
    const r = criarGrupo(state, { nome, participantes: ids }, { id: novoId("g"), hoje: toISO(new Date()) });
    if (r.erro) return toast(r.erro);
    fechar(); ctx.persist(); toast("Carteira criada ✓"); ir(`dividir/g-${r.grupo.id}`);
  });

  const fp = root.querySelector("#cg-form-part");
  if (fp) fp.addEventListener("submit", (e) => {
    e.preventDefault();
    const sel = fp.querySelector("#cgp-quem")?.value || "", nome = fp.nome.value.trim();
    let id = sel;
    if (!id) { if (!nome) return toast("Escreva o nome da pessoa"); const r = contatoDoNome(nome); if (r.erro) return toast(r.erro); id = r.pessoa.id; }
    const r = adicionarParticipante(state, v.cgPart, id);
    if (r.erro) return toast(r.erro);
    fechar(); salvar(); toast("Participante adicionado ✓");
  });

  const fd = root.querySelector("#cg-form-desp");
  if (fd) {
    const ler = () => {
      const entre = [...fd.querySelectorAll('input[name="entre"]:checked')].map((i) => i.value);
      const divisao = fd.querySelector('input[name="divisao"]:checked')?.value || "igual";
      const partes = Object.fromEntries(entre.map((p) => [p, num(fd.querySelector(`#cgd-v-${CSS.escape(p)}`)?.value)]));
      return { total: num(fd.total.value), pagou: fd.querySelector("#cgd-pagou").value, entre, divisao, partes };
    };
    const atualizar = () => {
      const e = ler();
      fd.querySelector("#cgd-valores").hidden = e.divisao !== "valores";
      fd.querySelectorAll("#cgd-valores .field").forEach((f) => { const inp = f.querySelector("input"); f.hidden = !e.entre.includes(inp.id.slice(6)); });
      const prev = fd.querySelector("#cgd-prev");
      if (!(e.total > 0) || !e.entre.length) { prev.textContent = ""; return; }
      if (e.entre.length === 1 && e.entre[0] === e.pagou) { prev.textContent = "Não divide: fica só como gasto de quem pagou"; return; }
      const r = partesDa(e);
      prev.textContent = r.erro ? r.erro : e.divisao === "igual" ? `${e.entre.length > 1 ? "Cada um" : "Fica com"}: ${fmt(Math.max(...Object.values(r.partes)) / 100)}${new Set(Object.values(r.partes)).size > 1 ? " (ou 1 centavo a menos)" : ""}` : "As partes fecham o total ✓";
    };
    fd.addEventListener("input", atualizar); fd.addEventListener("change", atualizar); atualizar();
    fd.addEventListener("submit", (e) => {
      e.preventDefault();
      const r = novaDespesaGrupo(state, { grupo: v.cgDespesa, nome: fd.nome.value, data: fd.data.value || toISO(new Date()), ...ler() }, { id: novoId("dg-") });
      if (r.erro) return toast(r.erro);
      fechar(); salvar(); toast("Despesa salva ✓");
    });
  }

  root.querySelectorAll("[data-cg-acertar]").forEach((b) => (b.onclick = () => {
    const t = JSON.parse(b.dataset.cgAcertar);
    if (!confirma(b, `Confirmar ${fmt(t.valor)}`)) return;
    state.acertosGrupo = [...(state.acertosGrupo || []), { id: novoId("ag-"), grupo: grupoAtual, de: t.de, para: t.para, valor: t.valor, data: toISO(new Date()) }];
    salvar(); toast("Acerto salvo ✓");
  }));
  root.querySelectorAll("[data-cg-rmdesp]").forEach((b) => (b.onclick = () => { if (!confirma(b)) return; state.despesasGrupo = (state.despesasGrupo || []).filter((d) => d.id !== b.dataset.cgRmdesp); salvar(); }));
  root.querySelectorAll("[data-cg-rmac]").forEach((b) => (b.onclick = () => { if (!confirma(b)) return; state.acertosGrupo = (state.acertosGrupo || []).filter((a) => a.id !== b.dataset.cgRmac); salvar(); }));
  root.querySelectorAll("[data-cg-rmpart]").forEach((b) => (b.onclick = () => { const r = removerParticipante(state, grupoAtual, b.dataset.cgRmpart); if (r.erro) return toast(r.erro); salvar(); }));
  root.querySelectorAll("[data-cg-rmgrupo]").forEach((b) => (b.onclick = () => {
    if (!confirma(b, "Apagar a carteira e as despesas dela? Toque de novo")) return;
    const id = b.dataset.cgRmgrupo;
    state.grupos = grupos(state).filter((g) => g.id !== id);
    state.despesasGrupo = (state.despesasGrupo || []).filter((d) => d.grupo !== id);
    state.acertosGrupo = (state.acertosGrupo || []).filter((a) => a.grupo !== id);
    ctx.persist(); ir("dividir/");
  }));
}
