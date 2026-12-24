// =========================================================
// COMPONENTES — funções que devolvem HTML usando as classes de
// styles/components.css. Páginas só montam estas peças.
// =========================================================
import { GATO_MINI } from "./mascote.js";
import { ICO_SEC } from "./icones.js";
import { money, shortDate } from "../core/format.js";
import { fromISO } from "../core/calendar.js";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const chip = (text, cls = "") => `<span class="chip ${cls}">${esc(text)}</span>`;

export function card({ title, total, hint, body, cls = "" }) {
  return `<section class="card ${cls}">
    ${title ? `<div class="card-head"><h2>${esc(title)}</h2>${total != null ? `<span class="total">${esc(total)}</span>` : ""}</div>` : ""}
    ${hint ? `<p class="hint">${esc(hint)}</p>` : ""}
    ${body || ""}
  </section>`;
}

// Campo com rótulo, entrada e nota. Em .fields os três alinham entre colunas (subgrid).
// prefix/suffix: símbolo dentro do campo ($, h, mi)
const CAL = `<svg class="date-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>`;

// Data exibida em português, centralizada; o seletor nativo fica por cima (invisível)
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const dataTexto = (iso) => {
  if (!iso) return "Escolher data";
  const d = fromISO(iso);
  const ano = d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MES[d.getMonth()]}${ano}`;
};

export function field({ id, label, value, type = "number", readonly = false, note = "", attrs = "", name, prefix = "", suffix = "", placeholder = "0" }) {
  if (type === "date") {
    return `<label class="field" for="${id}">
    <span class="lbl">${esc(label)}</span>
    <span class="input-wrap date-wrap">
      <span class="date-display">${esc(dataTexto(value))}</span>${CAL}
      <input id="${id}" name="${name || id}" type="date" value="${esc(value ?? "")}" ${attrs}>
    </span>
    <span class="hint note">${note}</span>
  </label>`;
  }
  const num = type === "number" ? `inputmode="decimal" min="0" step="any" placeholder="${esc(placeholder)}"` : "";
  const cls = [prefix ? "has-prefix" : "", suffix ? "has-suffix" : ""].join(" ").trim();
  return `<label class="field" for="${id}">
    <span class="lbl">${esc(label)}</span>
    <span class="input-wrap ${cls}" ${prefix ? `style="--pre:${String(prefix).trim().length}"` : ""}>
      ${prefix ? `<span class="affix pre" aria-hidden="true">${esc(String(prefix).trim())}</span>` : ""}
      <input id="${id}" name="${name || id}" type="${type}" ${num} value="${esc(value ?? "")}" ${readonly ? "readonly" : ""} ${attrs}>
      ${suffix ? `<span class="affix suf" aria-hidden="true">${esc(suffix)}</span>` : ""}
    </span>
    <span class="hint note">${note}</span>
  </label>`;
}

// Lista de opções (select)
export function select({ id, label, options, value, note = "", attrs = "" }) {
  return `<label class="field" for="${id}">
    <span class="lbl">${esc(label)}</span>
    <select id="${id}" name="${id}" ${attrs}>${options.map((o) => `<option value="${esc(o.id)}" ${o.id === value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>
    <span class="hint note">${note}</span>
  </label>`;
}

// Escolha única em botões (ex.: quem pagou a gasolina)
export function segmented({ name, label, options, value }) {
  return `<fieldset class="seg"><legend>${esc(label)}</legend>
    <div class="seg-opts" style="--n:${options.length === 4 ? 2 : Math.min(options.length, 3)}">${options.map((o) => `<label><input type="radio" name="${name}" value="${o.id}" ${o.id === value ? "checked" : ""}><span>${esc(o.label)}</span></label>`).join("")}</div>
  </fieldset>`;
}

// Opções visuais (poucas escolhas): rádios com ícone e rótulo; setas do teclado funcionam
export function escolhas({ name, label, options, value, cls = "" }) {
  return `<fieldset class="escolhas ${cls}"><legend>${esc(label)}</legend>
    <div class="esc-opts">${options.map((o) => `<label class="esc-opt"><input type="radio" name="${esc(name)}" value="${esc(o.id)}" ${String(o.id) === String(value) ? "checked" : ""}><span>${o.icon || ""}<b>${esc(o.label)}</b></span></label>`).join("")}</div>
  </fieldset>`;
}

// Aviso de conquista: o gatinho comemora (não mexe em nenhum número)
export function conquista(msg) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = document.createElement("div");
  t.className = "toast conquista";
  t.setAttribute("role", "status");
  t.innerHTML = `<svg class="gato-mini" viewBox="0 0 40 32" width="34" height="28" aria-hidden="true"><path d="M8 13 L10 3 L16 10 L24 10 L30 3 L32 13 C34 23 28 29 20 29 C12 29 6 23 8 13Z" fill="#f2b45c"/><circle cx="15" cy="17" r="2" fill="#2a2620"/><circle cx="25" cy="17" r="2" fill="#2a2620"/><path d="M17.5 22 Q20 24.5 22.5 22" stroke="#2a2620" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="12" cy="21.5" r="1.8" fill="#f2a7b8" opacity=".8"/><circle cx="28" cy="21.5" r="1.8" fill="#f2a7b8" opacity=".8"/></svg><span></span>`;
  t.querySelector("span").textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

// Progresso até o próximo nível + os três níveis


// Linha de dívida: posição, nome, etiquetas, saldo e barra de uso
export function debtRow({ rank, nome, saldo, tags = [], uso, sub }) {
  return `<li class="debt">
    ${rank ? `<span class="rank">${rank}º</span>` : ""}
    <div class="debt-main">
      <div class="debt-top"><span class="name">${esc(nome)}</span><span class="value">${money(saldo)}</span></div>
      ${tags.length ? `<div class="meta">${tags.join("")}</div>` : ""}
      ${uso != null ? `<div class="track thin"><div class="fill ${uso > 0.9 ? "low" : ""}" style="width:${Math.min(100, uso * 100)}%"></div></div>` : ""}
      ${sub ? `<div class="hint">${sub}</div>` : ""}
    </div>
  </li>`;
}

// Pequenos blocos de número (resumo)
export function stats(items) {
  return `<div class="level-row">${items.map((s) => `<div class="level"><span>${esc(s.label)}</span><b>${esc(s.valor)}</b>${s.sub ? `<span>${esc(s.sub)}</span>` : ""}</div>`).join("")}</div>`;
}

const VERBO ={ pagar: "pagar", guardar: "guardar", usar: "para usar" };

// Linha da lista de sexta: o que fazer com cada valor
// Linha compacta do plano: nº · nome e detalhe · valor e status · marcar
// Linha do plano. agendado: data do pagamento agendado (ainda não confirmado; não conta como pago);
// debito: banco do débito automático; noPlano: atrasada incluída no plano; aviso: risco; menu: botão ⋯
export function planoRow(item, { valorAgora, pago, info, destino, n, agendado, debito, aviso, menu, noPlano, alca }) {
  const parcial = !info && valorAgora < item.valor - 0.005 && valorAgora > 0.005;
  const sub = [
    noPlano ? "Atrasada · incluída no plano" : "",
    item.detalhe,
    destino ? `→ ${destino}` : "",
    agendado ? `para ${shortDate(agendado)}` : "",
    item.vence && item.acao === "pagar" && !item.atrasado && !agendado ? `vence ${shortDate(item.vence)}` : "",
    item.veioDe && !item.atrasado ? "da semana anterior" : "",
    parcial ? `no plano ${money(valorAgora, true)} de ${money(item.valor, true)} · o resto vai para a próxima` : "",
    item.semParcial && !item.travado ? "só valor inteiro" : "",
    item.estimativa ? "≈ estimativa" : "",
    info && Number(info.juros) ? `+ ${money(Number(info.juros), true)} juros` : "",
  ].filter(Boolean).map(esc).join(" · ");
  const [st, cls] = agendado ? ["Agendada", "lilac"] : pago ? ["Paga", "ok"] : debito ? ["Débito automático", "lilac"] : item.atrasado ? ["Atrasada", "terra"] : item.acao === "guardar" ? ["Guardar", "lilac"] : item.grupo === "vida" ? ["Para usar", ""] : ["A pagar", ""];
  // Estado + ação num controle só, abaixo do valor: "✓ Paga", "○ A pagar", "◌ Agendada".
  // O rótulo inteiro é tocável; desmarcar "Paga" desfaz o pagamento.
  const nome = esc(item.nome);
  const input = agendado
    ? `<input class="check" type="checkbox" data-confirmar="${esc(item.id)}" aria-label="${nome}: agendada. Marcar para confirmar que o pagamento saiu">`
    : `<input class="check" type="checkbox" data-pago="${esc(item.id)}" ${pago ? "checked" : ""} aria-label="${pago ? `${nome}: paga. Desmarcar para desfazer` : `Marcar ${nome} como pago`}">`;
  // Alça (⠿): segurar e arrastar muda a prioridade; ↑/↓ no teclado também
  const grip = alca ? `<button class="pl-alca" type="button" data-alca="${esc(item.id)}" aria-label="Reordenar ${nome}, posição ${n || ""}. Use as setas para mover" aria-roledescription="alça de arrastar"><svg viewBox="0 0 12 20" aria-hidden="true"><circle cx="3" cy="4" r="1.6"/><circle cx="9" cy="4" r="1.6"/><circle cx="3" cy="10" r="1.6"/><circle cx="9" cy="10" r="1.6"/><circle cx="3" cy="16" r="1.6"/><circle cx="9" cy="16" r="1.6"/></svg></button>` : `<span class="pl-alca vazia" aria-hidden="true"></span>`;
  return `<li class="pl-linha ${pago ? "done" : ""} ${menu ? "" : "sem-menu"} ${aviso ? "com-aviso" : ""}" data-id="${esc(item.id)}">
    ${grip}
    <span class="pl-n num">${n || ""}</span>
    <div class="pl-txt"><span class="pl-nome">${nome}</span>${sub ? `<span class="pl-sub">${sub}</span>` : ""}${aviso ? `<span class="pl-aviso" role="note"><span aria-hidden="true">⚠</span> ${esc(aviso)}</span>` : ""}</div>
    ${menu ? `<button class="pl-menu" type="button" data-mover="${esc(item.id)}" aria-label="Ajustar o plano de ${nome}">⋯</button>` : ""}
    <div class="pl-dir"><b class="num">${money(valorAgora, true)}</b><label class="pl-ctrl ${cls}">${input}<span class="pl-st ${cls}" aria-hidden="true">${st}</span></label></div>
  </li>`;
}


// Linha de conta (Hoje, PE-004.3): ícone pequeno · nome (e um dado curto) · valor sem quebra ·
// círculo de pagar. O estado vai em texto para leitor de tela (o círculo mostra visualmente).
//   acoes: [{ rot, data, p }] → deslizar para o lado revela (components/deslizar.js); tocar na
//   linha abre os detalhes com as mesmas ações (alternativa sem gesto).
//   segurar: segurar a linha ~0,5 s e arrastar reorganiza (components/arrastar.js).
// No modo Organizar aparecem a posição e a alça.
export const GRIP = `<svg viewBox="0 0 12 20" aria-hidden="true"><circle cx="3" cy="4" r="1.6"/><circle cx="9" cy="4" r="1.6"/><circle cx="3" cy="10" r="1.6"/><circle cx="9" cy="10" r="1.6"/><circle cx="3" cy="16" r="1.6"/><circle cx="9" cy="16" r="1.6"/></svg>`;
export function linhaConta({ id, nome, sub = "", subCls = "", valor, estado, input, n, organizar, alca, done, abrir, icone = "", acoes = [], segurar = false, tipo = "" }) {
  const [st, cls] = estado;
  const nm = esc(nome);
  const desliza = !organizar && acoes.length > 0;
  return `<li class="ct-linha ${done ? "done" : ""} ${organizar ? "org" : ""} ${segurar && !organizar ? "move" : ""} ${tipo}" data-id="${esc(id)}"${desliza ? ` data-dz style="--n:${acoes.length}"` : ""}>
    <div class="ct-frente${desliza ? " dz-frente" : ""}">
    ${organizar ? (alca ? `<button class="pl-alca" type="button" data-alca="${esc(id)}" aria-label="Mover ${nm}, posição ${n}. Segure e arraste, ou use as setas" aria-roledescription="alça de arrastar">${GRIP}</button>` : `<span class="pl-alca vazia" aria-hidden="true"></span>`) : ""}
    ${organizar ? `<span class="pl-n num">${n || ""}</span>` : `<span class="fin-ico" aria-hidden="true">${icone}${segurar ? `<span class="ct-alca">${ICO_SEC.alca}</span>` : ""}</span>`}
    <button class="ct-abrir" type="button" data-abrir="${esc(abrir || id)}"${segurar && !organizar ? ` data-segurar="${esc(id)}"` : ""}><span class="ct-nome">${nm}</span>${sub ? `<span class="ct-sub ${subCls}">${sub}</span>` : ""}<span class="sr-only">, ${esc(st)}</span></button>
    <b class="ct-val num">${valor}</b>
    <div class="ct-dir">${input ? `<label class="pl-ctrl ${cls}">${input}<span class="pl-st ${cls} sr-only" aria-hidden="true">${st}</span></label>` : `<span class="pl-st ${cls} ct-selo">${st}</span>`}</div>
    </div>
    ${desliza ? `<div class="dz-acoes" aria-label="Ações de ${nm}">${acoes.map((a) => `<button type="button" class="dz-${a.k || ""} ${a.p ? "p" : ""}" ${a.data}>${a.rot}</button>`).join("")}</div>` : ""}
  </li>`;
}

// Linha financeira simples (Design System, PE-004.5): mesma anatomia do checklist, sem o círculo —
// Pendências anteriores e Próximos ciclos. [ícone] nome / situação  valor; ações compactas abaixo
// do nome; "No plano" vira um selo pequeno no lugar das ações.
export function linhaFin({ icone = "", nome, sub = "", subCls = "", valor, selo = "", acoes = "", cls = "" }) {
  return `<li class="lf ${cls}">
    <span class="fin-ico" aria-hidden="true">${icone}</span>
    <div class="lf-txt"><span class="lf-nome">${esc(nome)}</span>${sub ? `<span class="lf-sub ${subCls}">${sub}</span>` : ""}</div>
    <b class="lf-val num">${valor}</b>
    ${selo || acoes ? `<div class="lf-acoes">${selo}${acoes}</div>` : ""}
  </li>`;
}

export function mission(item, { coberto, pago, mostrarCobertura }) {
  const tags = [];
  if (item.atrasado) tags.push(chip("atrasado", "miss"));
  if (item.vence) tags.push(chip(`vence ${shortDate(item.vence)}`));
  if (item.protegido) tags.push(chip("protegido", "plan"));
  if (item.estimativa) tags.push(chip("≈ estimativa"));
  if (mostrarCobertura && !pago) {
    if (coberto >= item.valor - 0.005) tags.push(chip("coberto", "ok"));
    else if (coberto > 0) tags.push(chip(`faltam ${money(item.valor - coberto)}`, "part"));
    else tags.push(chip("sem dinheiro ainda", "miss"));
  }
  return `<li class="mission ${pago ? "done" : ""}">
    <input class="check" type="checkbox" data-pago="${esc(item.id)}" ${pago ? "checked" : ""} aria-label="Marcar ${esc(item.nome)} como pago">
    <div>
      <div class="name">${esc(item.nome)}</div>
      ${item.detalhe ? `<div class="hint">${esc(item.detalhe)}</div>` : ""}
      <div class="meta">${tags.join("")}</div>
    </div>
    <div class="value">${money(item.valor, true)}</div>
  </li>`;
}

// Aviso rápido no topo da tela (some sozinho)
// Aviso rápido. Com { acao, aoTocar }: botão (ex.: "Desfazer") e fica mais tempo na tela.
export function toast(msg, opcoes = {}) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = document.createElement("div");
  t.className = `toast${opcoes.classe ? ` ${opcoes.classe}` : ""}`;
  t.setAttribute("role", "status");
  // conquista leve (PE-004.4): o gatinho acompanha, sem interromper (some sozinho, com Desfazer)
  if (opcoes.classe === "conquista-leve") t.insertAdjacentHTML("afterbegin", GATO_MINI);
  const txt = document.createElement("span");
  txt.textContent = msg;
  t.appendChild(txt);
  if (opcoes.acao && opcoes.aoTocar) {
    t.classList.add("com-acao");
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast-acao"; b.textContent = opcoes.acao;
    b.onclick = () => { t.remove(); opcoes.aoTocar(); };
    t.appendChild(b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.remove(), opcoes.acao ? 6000 : 2200);
}

// =========================================================
// DESIGN SYSTEM — componentes compartilhados (Product Experience 002)
// =========================================================

// Alavanca (decisão sim/não). name = campo do formulário; o rótulo é clicável.
export function toggle({ name, label, checked = false, desc = "", id, attrs = "" }) {
  const i = id || `tg-${name}`;
  return `<label class="tgl" for="${i}">
    <span class="tgl-txt"><span>${esc(label)}</span>${desc ? `<small>${esc(desc)}</small>` : ""}</span>
    <input class="tgl-in" type="checkbox" role="switch" id="${i}" name="${esc(name)}" ${checked ? "checked" : ""} ${attrs}>
    <span class="tgl-ui" aria-hidden="true"></span>
  </label>`;
}

// Linha de menu: ícone · nome · resumo curto · seta. Link (href) ou botão (data-*).
export function menuLinha({ href, attrs = "", icon = "", nome, info = "" }) {
  const corpo = `<span class="ml-ico" aria-hidden="true">${icon}</span><span class="ml-nome">${esc(nome)}</span><span class="ml-info">${esc(String(info ?? ""))}</span><span class="ml-seta" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></span>`;
  return href ? `<li><a class="menu-linha" href="${esc(href)}" ${attrs}>${corpo}</a></li>` : `<li><button class="menu-linha" type="button" ${attrs}>${corpo}</button></li>`;
}

// Símbolos pequenos de características de uma conta (cada um com nome acessível)
const S = (d) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const SIMBOLOS = {
  dividida: { nome: "Dividida com alguém", svg: S('<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M3 19c.8-3 3-4.5 5-4.5s4.2 1.5 5 4.5M11 19c.8-3 3-4.5 5-4.5s4.2 1.5 5 4.5"/>') },
  automatico: { nome: "Débito automático", svg: S('<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15"/><path d="M4 20v-5h5"/>') },
  cartao: { nome: "Cobrada no cartão", svg: S('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>') },
  prioridade: { nome: "Não pode atrasar", svg: S('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/>') },
  integral: { nome: "Pagar por inteiro", svg: S('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/>') },
  contrato: { nome: "Tem data para terminar", svg: S('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>') },
  investimento: { nome: "Investimento", svg: S('<path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/>') },
  divida: { nome: "Reduz uma dívida", svg: S('<path d="M12 5v14M6 13l6 6 6-6"/>') },
};
export function simbolos(lista) {
  const its = lista.filter((k) => SIMBOLOS[k]);
  if (!its.length) return "";
  return `<span class="simbolos">${its.map((k) => `<span class="simb" title="${SIMBOLOS[k].nome}">${SIMBOLOS[k].svg}<span class="sr-only">${SIMBOLOS[k].nome}</span></span>`).join("")}</span>`;
}

// Barra de planejamento: partes (pago, reservado, no plano) + o que falta, na proporção do total.
// Cada parte tem rótulo em texto ao lado (cor nunca é a única pista).
export function barraPlano(total, partes) {
  const t = Math.max(Number(total) || 0, 0.01);
  const segs = partes.filter((p) => p.valor > 0.005).map((p) => `<span class="bp-seg ${p.cls}" style="width:${Math.min(100, (p.valor / t) * 100).toFixed(2)}%"></span>`).join("");
  return `<div class="bp" role="img" aria-label="${esc(partes.map((p) => `${p.rotulo} ${p.texto}`).join(", "))}">${segs}</div>`;
}
