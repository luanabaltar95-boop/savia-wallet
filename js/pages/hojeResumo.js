// =========================================================
// HOJE — topo (PE-004.2). Responde em segundos:
//   1 Disponível para usar   (core/protecao: saldo seguro − ainda vai sair − protegido)
//   2 Nos bancos · 3 Ainda vai sair · Protegido (débitos automáticos + reservas)
//   4 Ações rápidas: Entrada · Gasto · Pagamento
//   5 Para resolver agora (atrasada, vence hoje, vence amanhã) com ações ao deslizar
//   6 Próximo recebimento (previsto: nunca somado ao disponível)
// Saldo desconhecido ou desatualizado: "—" e aviso; nunca zero, nunca falsa segurança.
// =========================================================
import { money, diaMes } from "../core/format.js";
import { esc } from "../components/ui.js";
import { ICO, ICONE, icoCat } from "../components/icones.js";
import { contaLigada } from "../integracao/painel.js";
import { pagamento } from "../core/plan.js";
import { toISO, addDays } from "../core/calendar.js";

const r2 = (v) => Math.round(v * 100) / 100;
const dinheiro = (v) => (v == null ? `<span class="num">—</span>` : `<span class="num">${v < 0 ? "−" : ""}${money(Math.abs(v), true)}</span>`);

// Saldo do banco conectado ligado a este banco da carteira (se já carregou)
export function extDoBanco(ctx, bancoId) {
  const d = ctx.bank && ctx.bank.dados;
  if (!d || !d.contas) return null;
  const c = contaLigada(d.contas, "banco", bancoId);
  if (!c) return null;
  const cx = (d.conexoes || []).find((x) => x.id === c.conexao);
  return { disponivel: c.saldoDisponivel ?? null, atual: c.saldoAtual ?? null, em: c.saldoEm || c.saldoObtidoEm || (cx && cx.ultimaSync) || null, dataDoBanco: !!c.saldoEm };
}

// Contas abertas que precisam de mim agora (não pagas, não passadas para depois)
export function urgentesDaSemana(state, week, hojeISO) {
  const amanha = toISO(addDays(new Date(hojeISO + "T12:00:00"), 1));
  return week.items.filter((i) => !i.adiado && !i.debito && !pagamento(state, week.iso, i.id) && i.valor > 0.004 && (i.atrasado || (i.vence && toISO(i.vence) <= amanha)))
    .map((i) => {
      const v = i.vence ? toISO(i.vence) : null;
      const estado = i.atrasado || (v && v < hojeISO) ? "atrasada" : v === hojeISO ? "hoje" : "amanha";
      return { id: i.id, nome: i.nome, valor: r2(i.valor), vence: v, estado, categoria: i.categoria, moeda: i.moeda, valorMoeda: i.valorMoeda };
    })
    .sort((a, b) => ({ atrasada: 0, hoje: 1, amanha: 2 }[a.estado] - { atrasada: 0, hoje: 1, amanha: 2 }[b.estado]));
}

const SELO = { atrasada: ["Atrasada", "atrasada"], hoje: ["Vence hoje", "hoje"], amanha: ["Vence amanhã", "amanha"] };

function linhaUrgente(u) {
  const [txt, cls] = SELO[u.estado];
  return `<li class="dz-linha" data-dz>
    <div class="dz-frente">
      <span class="dz-ic" aria-hidden="true">${u.categoria && u.categoria !== "outras" ? icoCat(u.categoria) : ICO.pagar}</span>
      <span class="dz-txt"><b>${esc(u.nome)}</b><small><span class="selo ${cls}">${txt}</span>${u.estado === "atrasada" && u.vence ? ` venceu ${diaMes(u.vence)}` : ""}</small></span>
      <span class="dz-val num">${money(u.valor, true)}</span>
      <button class="dz-mais" type="button" data-dz-abrir aria-expanded="false" aria-label="Ações de ${esc(u.nome)}">${ICONE.pontos}</button>
    </div>
    <div class="dz-acoes" aria-label="Ações de ${esc(u.nome)}">
      <button type="button" class="p" data-urg-pagar="${esc(u.id)}">Pagar</button>
      <button type="button" data-urg-mover="${esc(u.id)}">Mover</button>
      <button type="button" data-urg-editar="${esc(u.id)}">Editar</button>
    </div></li>`;
}

export function resumoHojeHtml({ disp, urgentes, proximo, nConferir = 0 }) {
  const base = disp.nosBancos;
  const pc = (v) => (base && base > 0 ? `${Math.max(0, Math.min(100, (v / base) * 100)).toFixed(1)}%` : "0%");
  const protegido = r2(disp.automaticos + disp.reservas);
  const livreBarra = disp.disponivel != null ? Math.max(0, disp.disponivel) : 0;
  const fora = disp.fora.map((c) => `<li><a href="/contas/banco:${esc(c.id)}">${esc(c.nome)}</a>: ${c.base.estado === "desatualizado" ? "saldo desatualizado" : "sem saldo"} · fora da conta</li>`).join("");
  const confirmar = disp.confirmar.map((c) => `<li><a href="/contas/banco:${esc(c.id)}">${esc(c.nome)}</a>: confira o saldo (não sei qual é o mais recente)</li>`).join("");
  return `<section class="disp-hero card" aria-labelledby="disp-lbl">
      <p class="disp-lbl" id="disp-lbl">Disponível para usar</p>
      <p class="disp-val ${disp.disponivel != null && disp.disponivel < 0 ? "neg" : ""}" id="disp-val">${dinheiro(disp.disponivel)}</p>
      ${base != null ? `<div class="disp-barra" role="img" aria-label="Livre, ainda vai sair e protegido">
        <i class="livre" style="width:${pc(livreBarra)}"></i><i class="sai" style="width:${pc(disp.vaiSair)}"></i><i class="prot" style="width:${pc(protegido)}"></i></div>` : ""}
      <dl class="disp-linhas">
        <div class="hj-banco"><dt>Nos bancos</dt><dd>${dinheiro(base)}</dd></div>
        ${disp.vaiSair > 0.004 ? `<div class="sai"><dt>Ainda vai sair</dt><dd>${dinheiro(-disp.vaiSair)}</dd></div>` : ""}
        ${protegido > 0.004 ? `<div class="prot"><dt>Protegido${disp.reservas > 0.004 ? " · reserva" : ""}${disp.automaticos > 0.004 ? " · automáticos" : ""}</dt><dd>${dinheiro(-protegido)}</dd></div>` : ""}
      </dl>
      ${fora || confirmar ? `<ul class="disp-avisos">${fora}${confirmar}</ul>` : ""}
      ${disp.guardado.length ? `<p class="disp-nota">Guardado fora: ${disp.guardado.map((c) => `${esc(c.nome)} ${dinheiro(c.base.valor)}`).join(" · ")}</p>` : ""}
      ${nConferir ? `<p class="disp-nota"><a class="hj-conferir" href="/contas/bancos">${nConferir} ${nConferir === 1 ? "movimento do banco" : "movimentos do banco"} para conferir</a></p>` : ""}
    </section>
    <div class="acoes-rapidas" role="group" aria-label="Ações rápidas">
      <button type="button" class="acao-r" id="ar-entrada"><span class="acao-r-ic">${ICONE.salario}</span>Entrada</button>
      <button type="button" class="acao-r gasto" data-cadastro="gasto"><span class="acao-r-ic">${ICO.gasto}</span>Gasto</button>
      <button type="button" class="acao-r pag" id="ar-pagamento"><span class="acao-r-ic">${ICO.pagar}</span>Pagamento</button>
    </div>
    ${urgentes.length ? `<section class="card urg-card" aria-labelledby="urg-t"><h2 id="urg-t" class="urg-tit">Para resolver agora <span class="cont">${urgentes.length}</span></h2>
      <ul class="dz-lista">${urgentes.map(linhaUrgente).join("")}</ul></section>` : ""}
    ${proximo ? `<div class="prox-receb"><span class="prox-ic" aria-hidden="true">${ICONE.salario}</span><span><b>Próximo recebimento</b><small>${esc(proximo.dia)} · previsto</small></span><b class="num">${money(proximo.valor, true)}</b></div>` : ""}`;
}
