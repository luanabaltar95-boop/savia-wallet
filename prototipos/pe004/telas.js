// =========================================================
// PE-004 — protótipo navegável (dados fictícios). Não é o app: é a proposta
// visual e funcional para aprovação. Usa os ícones, o mascote e os tokens reais.
// ?tela=hoje|planejar|contas|evoluir|fechada|pagar|pagar-falta|ja-paguei|recorrente|banco|gestos
// =========================================================
import { ICO, ICONE, ICO_CAT } from "../../js/components/icones.js";
import { scene } from "../../js/components/scene.js";
import { AGORA, PESSOA, CONTAS, PROXIMO, COMPROMISSOS, CICLOS, SEMANA_FECHADA, EVOLUIR } from "./dados.js";
import { disponivelParaUsar, impactoDoPagamento, protecaoDaConta } from "./modelo.js";

// Formato conforme idioma e moeda (pt-BR + USD → "US$ 1.550,00"); desconhecido = "—", nunca 0
const fmt = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = (v, { sinal = false } = {}) => v == null ? `<span class="x-num">—</span>` : `<span class="x-num">${sinal && v > 0 ? "+" : ""}${v < 0 ? "−" : ""}US$&nbsp;${fmt.format(Math.abs(v))}</span>`;
const svg = (d) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const NAV = [
  { id: "hoje", label: "Hoje", icon: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>') },
  { id: "planejar", label: "Planejar", icon: svg('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>') },
  { id: "contas", label: "Contas", icon: svg('<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>') },
  { id: "evoluir", label: "Evoluir", icon: svg('<path d="M12 21v-9"/><path d="M12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/><path d="M12 15c0-3-2.5-5.5-6-5.5 0 3.5 2.5 5.5 6 5.5z"/>') },
];
const SELO = { atrasada: "Atrasada", hoje: "Vence hoje", amanha: "Vence amanhã", antes: "Antes do próximo recebimento", planejada: "Planejada", adiada: "Adiada", pago: "Pago", proc: "Processando", devolvido: "Devolvido" };
const selo = (e, txt) => `<span class="x-selo ${e}">${txt || SELO[e]}</span>`;
const ic = (cat) => `<span class="x-ic">${ICO_CAT[cat] || ICO[cat] || ICO_CAT.outras}</span>`;
const dia = (iso) => { const [, m, d] = iso.split("-"); return `${Number(d)} ${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][m - 1]}`; };
const haQuanto = (iso) => { const m = Math.round((AGORA - Date.parse(iso)) / 6e4); return m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dias`; };
const idade = (iso) => haQuanto(iso).replace(/^há /, "") + " atrás";

function topo(titulo, sub) {
  return `<header class="x-topo"><div><h1>${titulo}</h1>${sub ? `<small>${sub}</small>` : ""}</div><button class="x-perfil" aria-label="Perfil e ajustes">${PESSOA.inicial}</button></header>`;
}
function nav(atual) {
  return `<nav class="x-nav" aria-label="Principal"><ul>${NAV.map((t) => `<li><a href="?tela=${t.id}" ${t.id === atual ? 'aria-current="page"' : ""}>${t.icon}<span>${t.label}</span></a></li>`).join("")}</ul></nav>`;
}

// ---------- HOJE ----------
function hoje({ gesto = false } = {}) {
  const d = disponivelParaUsar(CONTAS, AGORA);
  const tot = d.nosBancos || 1;
  const pc = (v) => `${Math.max(0, (v / tot) * 100).toFixed(1)}%`;
  const urgentes = COMPROMISSOS.filter((c) => ["atrasada", "hoje", "amanha"].includes(c.estado));
  const velhos = d.foraDaConta.filter((x) => x.tipo === "corrente");
  const linha = (c, aberta) => `<li class="x-linha x-desliza ${aberta ? "aberta" : ""}" tabindex="0" aria-label="${c.nome}, ${SELO[c.estado]}">
      <div class="x-frente" style="grid-template-columns:36px minmax(0,1fr) auto">${ic(c.cat)}<div><span class="x-nome">${c.nome}</span><span class="x-sub">${selo(c.estado)}${["hoje", "amanha"].includes(c.estado) ? "" : ` · ${c.estado === "atrasada" ? "venceu" : "vence"} ${dia(c.vence)}`}</span></div><div class="x-val">${$(c.valor)}</div></div>
      <div class="x-acoes-linha" ${aberta ? "" : 'aria-hidden="true"'}><button class="p">Pagar</button><button class="s">Mover</button><button class="s">Editar</button></div></li>`;
  return `${topo("Hoje", "terça, 22 de dezembro")}
  <div class="x-duas"><div>
  <section class="x-hero" aria-label="Disponível para usar">
    <p class="x-hero-lbl">Disponível para usar</p>
    <p class="x-hero-val">${$(d.disponivel)}</p>
    <div class="x-barra" role="img" aria-label="Do saldo nos bancos: livre ${fmt.format(d.disponivel)}, processando ${fmt.format(d.processando)}, protegido ${fmt.format(d.automaticos + d.reservas)}">
      <i class="livre" style="width:${pc(d.disponivel)}"></i><i class="proc" style="width:${pc(d.processando)}"></i><i class="prot" style="width:${pc(d.automaticos + d.reservas)}"></i></div>
    <ul class="x-legenda"><li class="livre">Livre</li><li class="proc">Ainda vai sair ${$(d.processando)}</li><li class="prot">Protegido ${$(d.automaticos + d.reservas)}</li></ul>
    <div style="margin-top:var(--s3)">
      <div class="x-conta"><span>Nos bancos (disponível)</span><b>${$(d.nosBancos)}</b></div>
      <div class="x-conta"><span>Dinheiro protegido</span><b class="menos">${$(-d.protegido)}</b></div>
    </div>
    ${velhos.map((v) => `<p class="x-nota">${v.nome}: saldo de ${idade(v.base.em)}, fora da conta até atualizar · <a class="x-link" href="?tela=banco" style="padding:0">Atualizar</a></p>`).join("")}
  </section>
  <div class="x-acoes" role="group" aria-label="Ações rápidas">
    <button class="x-acao"><span class="ic">${ICONE.salario}</span>Entrada</button>
    <button class="x-acao gasto"><span class="ic">${ICO.gasto}</span>Gasto</button>
    <button class="x-acao pag"><span class="ic">${ICO.pagar}</span>Pagamento</button>
  </div>
  </div><div>
  <section class="x-sec" aria-label="Urgentes"><div class="x-sec-tit">Para resolver agora <span class="x-cont">${urgentes.length}</span></div>
    <ul class="x-lista">${urgentes.map((c, i) => linha(c, gesto && i === 1)).join("")}</ul></section>
  <details class="x-sec"><summary>Precisa de atenção <span class="x-cont">2</span></summary>
    <ul class="x-lista">${COMPROMISSOS.filter((c) => c.estado === "antes").map((c) => linha(c)).join("")}
      <li class="x-linha">${ic("outras")}<div><span class="x-nome">Pagamento do cartão</span><span class="x-sub">${selo("proc")} · o banco ainda não confirmou</span></div><div class="x-val">${$(60)}</div></li></ul></details>
  <div class="x-receber">${ICONE.salario}<span>Próximo recebimento<small class="x-sub">${PROXIMO.dia} · previsto</small></span><b>${$(PROXIMO.valor)}</b></div>
  <a class="x-link" href="?tela=planejar">Ver meu planejamento ${ICO.seta}</a>
  </div></div>${nav("hoje")}`;
}

// ---------- PLANEJAR ----------
function planejar() {
  const porId = Object.fromEntries(COMPROMISSOS.map((c) => [c.id, c]));
  return `${topo("Planejar", "recebo toda sexta")}
  <div style="display:flex;gap:var(--s2);margin:0 0 var(--s2)"><button class="x-btn sec" style="width:auto">Organizar</button><button class="x-btn sec" style="width:auto">Planejar uma compra</button></div>
  ${CICLOS.map((c, i) => {
    const livre = Math.round((c.previsto - c.restante - c.pago) * 100) / 100;
    return `<details class="x-ciclo ${c.atual ? "atual" : ""}" ${i === 0 ? "open" : ""}><summary>
      <span class="x-ciclo-tit">${c.periodo}<span class="x-sub">${c.estado}</span></span>
      <span class="x-ciclo-res ${livre >= 0 ? "sobra" : "falta"}">${livre >= 0 ? "Sobra" : "Falta"} ${$(Math.abs(livre))}</span>
      <span class="x-ciclo-mini"><span>Previsto ${$(c.previsto)}</span><span>Recebido ${c.recebido == null ? "—" : $(c.recebido)}</span><span>Pago ${$(c.pago)}</span><span>Falta pagar ${$(c.restante)}</span></span></summary>
      <div class="x-ciclo-corpo"><ul class="x-lista">${c.itens.map((id) => porId[id]).map((x) => `<li class="x-linha">${ic(x.cat)}<div><span class="x-nome">${x.nome}</span><span class="x-sub">${selo(x.estado)} · vence ${dia(x.vence)}${x.adiadaPara ? ` · no plano em ${x.adiadaPara}` : ""}</span></div><div class="x-val">${$(x.valor)}</div></li>`).join("") || `<li class="x-nota">Nada ainda neste ciclo.</li>`}</ul>
      ${c.atual ? `<p class="x-nota">Ao mover uma conta, o vencimento original continua o mesmo e os dois ciclos recalculam na hora.</p>` : ""}</div></details>`;
  }).join("")}${nav("planejar")}`;
}

// ---------- CONTAS ----------
function contas() {
  const d = disponivelParaUsar(CONTAS, AGORA);
  const cards = [
    ["banco", "Bancos", `${CONTAS.length} contas · US$ ${fmt.format(d.disponivel)} livre`],
    ["cartao", "Cartões", "3 cartões · fatura 21 dez"],
    ["pagar", "Contas a pagar", "24 · US$ 3.120/mês"],
    ["salario", "Meus ganhos", "toda sexta · US$ 1.550"],
    ["transferir", "Empréstimos", "2 ativos"],
    ["pessoa", "Dividir", "1 acerto pendente"],
    ["gasto", "Movimentações", "12 este mês"],
  ];
  return `${topo("Contas")}
  <div class="x-grade">${cards.map(([i, t, s]) => `<a class="x-card" href="?tela=${i === "banco" ? "banco" : "contas"}"><span class="x-ic">${ICO[i] || ICONE[i]}</span><b>${t}</b><small>${s}</small></a>`).join("")}</div>
  <section class="x-sec"><div class="x-sec-tit">Contas a pagar <span class="x-sec-sub" style="margin-left:auto">por mês</span></div>
    <div class="x-conta"><span>Fixas</span><b>${$(2680)}</b></div><div class="x-conta"><span>Variáveis (estimativa)</span><b>${$(440)}</b></div>
    <div class="x-conta"><span>Minha parte em contas divididas</span><b>${$(1050)}</b></div>
    <div class="x-conta"><span>Terminam em breve</span><b>3</b></div></section>${nav("contas")}`;
}

// ---------- BANCO (página única) ----------
function banco() {
  const c = CONTAS[0], p = protecaoDaConta(c, AGORA);
  return `${topo("Banco Azul", "corrente ••4821 · conectado")}
  <section class="x-hero"><p class="x-hero-lbl">Disponível para usar nesta conta</p><p class="x-hero-val">${$(p.livre)}</p>
    <div class="x-conta"><span>Disponível no banco</span><b>${$(c.banco.disponivel)}</b></div>
    <div class="x-conta"><span>Saldo atual no banco</span><b>${$(c.banco.atual)}</b></div>
    <div class="x-conta"><span>Ainda vai sair (aluguel)</span><b class="menos">${$(-p.processando)}</b></div>
    <div class="x-conta"><span>Cartão: o banco já descontou</span><b class="menos">${$(p.jaNoBanco)}</b></div>
    <div class="x-conta"><span>Reserva de segurança</span><b class="menos">${$(-p.reserva)}</b></div>
    <p class="x-nota">O pagamento do cartão já está no disponível do banco: não sai de novo. Recebido ${haQuanto(c.banco.recebidoEm)} · o banco não informou a hora do saldo.</p>
    <div style="display:grid;gap:var(--s2);margin-top:var(--s3)"><button class="x-btn pri">Atualizar saldo</button><button class="x-btn sec">Informar saldo à mão</button></div></section>
  <section class="x-sec"><div class="x-sec-tit">Reserva de segurança</div><div class="x-conta"><span>Deixar sempre nesta conta</span><b>${$(50)}</b></div><p class="x-nota">É uma proteção do seu plano. O dinheiro continua no banco.</p></section>
  <details class="x-sec"><summary>Movimentos do banco <span class="x-sec-sub" style="margin-left:auto">314</span></summary><p class="x-nota">Histórico e conferência ficam aqui, recolhidos.</p></details>${nav("contas")}`;
}

// ---------- EVOLUIR ----------
function evoluir() {
  const e = EVOLUIR;
  return `${topo("Evoluir", "Sua vida, florescendo.")}
  <div class="x-cena" role="img" aria-label="Paisagem da Savia: ${Math.round(e.fase * 100)}% do caminho">${scene(e.fase)}</div>
  <section class="x-sec"><div class="x-sec-tit">${e.titulo}</div>
    ${e.objetivos.map((o) => `<div style="padding:var(--s2) 0"><div class="x-conta" style="border:0;padding:0"><span>${o.nome}</span><b>${$(o.feito)} de ${$(o.meta)}</b></div><div class="x-prog"><i style="width:${(o.feito / o.meta) * 100}%"></i></div></div>`).join("")}</section>
  <section class="x-sec"><div class="x-sec-tit">Plano de quitação</div>
    <div class="x-conta"><span>Dívidas quitadas</span><b>${e.dividas.quitadas} de ${e.dividas.total}</b></div>
    <div class="x-conta"><span>Falta</span><b>${$(e.dividas.falta)}</b></div>
    <div class="x-conta"><span>Próxima a quitar</span><b>${e.dividas.proxima}</b></div>
    <p class="x-nota">${e.dividas.ritmo}. Cada pagamento conta.</p></section>
  <section class="x-sec"><div class="x-sec-tit">Conquistas</div><ul class="x-lista">${e.marcos.map((m) => `<li class="x-linha"><span class="x-ic" style="background:var(--brand-vanilla)">${ICO.estrela}</span><span class="x-nome">${m}</span><span></span></li>`).join("")}</ul></section>
  <section class="x-sec" aria-disabled="true"><div class="x-sec-tit">Liberdade financeira <span class="x-sec-sub" style="margin-left:auto">em breve</span></div><p class="x-nota">Quanto falta para suas contas fixas serem pagas pelo que você construiu.</p></section>${nav("evoluir")}`;
}

// ---------- SEMANA FECHADA ----------
function fechada() {
  const s = SEMANA_FECHADA;
  return `${topo(`Semana ${s.periodo}`, `fechada em ${s.fechada}`)}
  <div class="x-resumo"><div><span>Recebi</span><b>${$(s.recebido)}</b></div><div><span>Paguei</span><b>${$(s.pago)}</b></div><div><span>Resultado</span><b style="color:var(--green-ink)">${$(s.recebido - s.pago, { sinal: true })}</b></div></div>
  <p class="x-nota">Resultado do plano da semana. Não é saldo no banco.</p>
  <section class="x-sec"><div class="x-sec-tit">Pagamentos <span class="x-sec-sub" style="margin-left:auto">${s.pagamentos.length}</span></div>
    <ul class="x-lista">${s.pagamentos.map((p) => `<li class="x-linha">${ic(p.cat)}<div><span class="x-nome">${p.nome}</span><span class="x-sub">${p.data}${p.estado !== "pago" ? ` · ${selo(p.estado)}` : ""}</span></div><div class="x-val">${p.estado === "devolvido" ? `<s>${$(p.valor)}</s><small>voltou ${$(p.devolvido)}</small>` : $(p.valor)}</div></li>`).join("")}</ul></section>
  <details class="x-sec"><summary>Passaram para outro ciclo <span class="x-sec-sub" style="margin-left:auto">${s.transferidos.length}</span></summary><ul class="x-lista">${s.transferidos.map((t) => `<li class="x-linha">${ic("outras")}<div><span class="x-nome">${t.nome}</span><span class="x-sub">foi para ${t.para}</span></div><div class="x-val">${$(t.valor)}</div></li>`).join("")}</ul></details>
  <details class="x-sec"><summary>Mais ações</summary><button class="x-link">Corrigir um lançamento (fica registrado)</button><br><button class="x-link">Reabrir semana</button></details>${nav("planejar")}`;
}

// ---------- FLUXO DE PAGAMENTO ----------
function pagar({ modo = "agora", valor = 67.38, conta = "azul" } = {}) {
  const c = CONTAS.find((x) => x.id === conta);
  const imp = impactoDoPagamento(c, valor, AGORA);
  const opc = (id, icn, t, s) => `<button class="x-opcao" aria-pressed="${modo === id}"><span class="x-ic">${icn}</span><span><b>${t}</b><small>${s}</small></span></button>`;
  const corpo = modo === "ja"
    ? `<div class="x-conta"><span>Paguei em</span><b>2 dez</b></div><div class="x-conta"><span>Ciclo</span><b>27 nov–3 dez</b></div>
       <div class="x-impacto">Achei no Banco Azul: <b>Celular ${$(-valor)} em 2 dez</b>. É este? Ligo os dois e nada sai do dinheiro desta semana.</div>
       <button class="x-btn pri">Sim, é este</button><button class="x-link" style="width:100%;justify-content:center">Não encontrei no banco</button>`
    : modo === "processa"
    ? `<div class="x-impacto">${$(valor)} ficam protegidos no ${c.nome} até o banco confirmar. Disponível passa a ${$(imp.depois)}.</div><button class="x-btn pri">Registrar como processando</button>`
    : `<div class="x-conta"><span>Sai de</span><b>${c.nome} ••${c.final}</b></div>
       <div class="x-impacto ${imp.semSaldo ? "alerta" : ""}">${imp.semSaldo ? `Esse pagamento pode deixar sua conta sem saldo. Faltariam ${$(Math.abs(imp.depois))}.` : `Depois deste pagamento, você terá ${$(imp.depois)} disponíveis.`}</div>
       <button class="x-btn pri">${imp.semSaldo ? "Registrar mesmo assim" : "Registrar pagamento"}</button>
       ${imp.semSaldo ? `<button class="x-link" style="width:100%;justify-content:center">Escolher outra conta</button>` : ""}`;
  return `<div style="opacity:.35;pointer-events:none">${hoje()}</div>
  <div style="position:fixed;inset:auto 0 0 0;z-index:20;max-width:var(--app-w);margin:0 auto" role="dialog" aria-label="Registrar pagamento">
  <div class="x-folha"><h2>${valor === 67.38 ? "Celular" : "Condomínio de dezembro"} · ${$(valor)}</h2><p class="x-nota">vence ${valor === 67.38 ? "hoje" : "10 dez · atrasada"}</p>
  <div class="x-opcoes">${opc("agora", ICO.pagar, "Paguei agora", "Já saiu ou vai sair hoje")}${opc("ja", ICO.estrela, "Já tinha pago", "Em outro dia; não sai de novo")}${opc("processa", ICO.alerta, "Ainda vai sair do banco", "Protejo o dinheiro até confirmar")}</div>
  ${corpo}</div></div>`;
}

// ---------- CONTA RECORRENTE ----------
function recorrente() {
  const opc = ["Somente esta ocorrência", "Esta e as próximas", "A partir de uma data", "Definir último pagamento", "Encerrar recorrência", "Pular um período"];
  return `<div style="opacity:.35;pointer-events:none">${contas()}</div>
  <div style="position:fixed;inset:auto 0 0 0;z-index:20;max-width:var(--app-w);margin:0 auto" role="dialog" aria-label="Editar conta que se repete">
  <div class="x-folha"><h2>Aluguel do apartamento</h2><p class="x-nota">todo mês · dia 10 · total ${$(2100)} · minha parte ${$(1050)} (dividido com 1 pessoa)</p>
    <div class="x-impacto">Mudar o quê? O que já foi pago não muda.</div>
    <div class="x-opcoes">${opc.map((o, i) => `<button class="x-opcao" aria-pressed="${i === 0}"><span class="x-ic">${[ICO.pagar, ICO.seta, ICO.pagar, ICO.estrela, ICO.sair, ICO.transferir][i]}</span><span><b>${o}</b>${i === 0 ? "<small>Janeiro: minha parte $1.050; fevereiro em diante volta ao normal</small>" : ""}</span></button>`).join("")}</div>
    <button class="x-btn pri">Continuar</button></div></div>`;
}

const TELAS = {
  hoje: () => hoje(), gestos: () => hoje({ gesto: true }), planejar, contas, banco, evoluir, fechada,
  pagar: () => pagar(), "pagar-falta": () => pagar({ valor: 789.37, conta: "norte" }), "ja-paguei": () => pagar({ modo: "ja" }), processando: () => pagar({ modo: "processa", valor: 789.37 }),
  recorrente,
};
const q = new URLSearchParams(location.search);
const tela = TELAS[q.get("tela")] ? q.get("tela") : "hoje";
document.getElementById("app").innerHTML = TELAS[tela]();
if (q.has("captura")) document.body.classList.add("captura");
else {
  const sw = document.createElement("nav");
  sw.className = "x-trocar"; sw.setAttribute("aria-label", "Telas do protótipo");
  sw.innerHTML = Object.keys(TELAS).map((t) => `<a href="?tela=${t}" ${t === tela ? 'aria-current="page"' : ""}>${t}</a>`).join("");
  document.body.prepend(sw);
}
// Deslizar: revela; tocar confirma. Teclado: Enter abre/fecha as ações.
document.querySelectorAll(".x-desliza").forEach((li) => {
  let x0 = null, y0 = null;
  li.addEventListener("pointerdown", (e) => { x0 = e.clientX; y0 = e.clientY; });
  li.addEventListener("pointerup", (e) => {
    if (x0 == null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) li.classList.toggle("aberta", dx < 0); // só horizontal claro: rolagem vertical não abre
  });
  li.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === li) li.classList.toggle("aberta"); });
});
