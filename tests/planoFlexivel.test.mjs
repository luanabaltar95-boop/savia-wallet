// Product Experience 003 — plano flexível, pagamento processando e pagamento devolvido.
// Dados fictícios. Pagamento toda sexta (11/12, 18/12, 25/12, 1/1); carteira começa em 20/11/2026.
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { hash: "", search: "" };
const { getSeed } = await import("../js/core/config.js");
const { setCiclo, fromISO, toISO } = await import("../js/core/calendar.js");
const { buildWeek, allocate, rendaEfetiva, invalidate } = await import("../js/core/plan.js");
const { classificarCiclo } = await import("../js/core/ciclo.js");
const { saldoAtual, saindoDaConta, conferir } = await import("../js/core/saldo.js");
const { dinheiroDaSemana } = await import("../js/core/caixa.js");
const { saldoAtual: saldoCartao } = await import("../js/core/config.js");
const PM = await import("../js/core/planoManual.js");
const DV = await import("../js/core/devolucoes.js");
const EP = await import("../js/core/estadoPagamento.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };
setCiclo({ tipo: "semanal", diaSemana: 5 });

const DEZ4 = "2026-12-04", DEZ11 = "2026-12-11", DEZ18 = "2026-12-18", DEZ25 = "2026-12-25", JAN1 = "2027-01-01";
const HOJE = "2026-12-12";
const carteira = (renda = 500) => {
  const st = {
    renda: Object.fromEntries(["2026-11-20", "2026-11-27", DEZ4, DEZ11, DEZ18, DEZ25, JAN1].map((iso) => [iso, { salario: String(renda) }])),
    pagos: {}, bancos: [{ id: "chase", banco: "Chase", tipo: "checking", saldo: 1000, saldoEm: Date.parse("2026-12-01T12:00:00Z") }],
    config: { inicio: "2026-11-20", moeda: "USD", pedidos: [],
      cartoes: [{ id: "apple", nome: "Apple Card", saldo: 900, minimo: 35, dia: 16, confirmado: true }],
      mensais: [
        { id: "net", nome: "Internet", valor: 55, dia: 15, grupo: "contas" },
        { id: "seguro", nome: "Seguro", valor: 80, dia: 18, grupo: "contas" },
        { id: "celular", nome: "Celular", valor: 40, dia: 30, grupo: "contas" },
      ] },
  };
  return st;
};
const sd = (st) => getSeed(st);
const sem = (st, iso) => { invalidate(st); return buildWeek(sd(st), st, fromISO(iso)); };
const item = (st, iso, id) => sem(st, iso).items.find((i) => i.id === id);
const cobre = (st, iso) => { const w = sem(st, iso); return allocate(w, rendaEfetiva(sd(st), st, iso).valor).cover; };
const venceDe = (i) => (i && i.vence ? toISO(i.vence) : null);
const pagar = (st, iso, id, extra = {}) => { st.pagos[iso] = { ...(st.pagos[iso] || {}), [id]: { valor: 55, juros: 0, data: HOJE, quitado: true, banco: "chase", ts: Date.parse(`${HOJE}T15:00:00Z`), nome: id, ...extra } }; invalidate(st); };

// ---------------- Planejamento flexível ----------------
t("mover uma conta para a próxima semana: sai do plano, entra na próxima com o vencimento original", () => {
  const st = carteira();
  PM.paraProximo(sd(st), st, DEZ11, "net");
  eq(cobre(st, DEZ11).net, 0, "não recebe dinheiro neste ciclo");
  const prox = item(st, DEZ18, `net@${DEZ11}`);
  sim(prox, "aparece no ciclo de 18");
  eq(venceDe(prox), "2026-12-15", "vencimento original preservado");
  sim(prox.atrasado, "e continua sinalizada como atrasada (15 < 18)");
});

t("passar para depois não apaga o risco: continua em Precisa de atenção, marcada", () => {
  const st = carteira();
  PM.paraProximo(sd(st), st, DEZ11, "net");
  invalidate(st);
  const c = classificarCiclo(sd(st), st, fromISO(DEZ11), HOJE);
  const a = c.atencao.find((x) => x.id === "net");
  sim(a && a.adiadoPorMim, "risco visível");
  sim(a.urgente === false, "vence 15/12, hoje 12/12: ainda não é urgente (até 2 dias)");
});

t("mover para ciclos posteriores (1/1): fica fora de 11, 18 e 25 e entra em 1/1", () => {
  const st = carteira();
  PM.moverPara(sd(st), st, DEZ11, "seguro", JAN1);
  eq(cobre(st, DEZ11).seguro, 0);
  sim(item(st, DEZ18, `seguro@${DEZ11}`).adiado, "18: fora do plano");
  sim(item(st, DEZ25, `seguro@${DEZ11}`).adiado, "25: fora do plano");
  const j = item(st, JAN1, `seguro@${DEZ11}`);
  sim(j && !j.adiado && cobre(st, JAN1)[j.id] > 0, "1/1: no plano");
  eq(venceDe(j), "2026-12-18", "vencimento original");
  eq(PM.destinoDe(sd(st), st, DEZ11, "seguro"), JAN1, "destino conhecido para mostrar na tela");
});

t("trazer uma conta futura para o ciclo atual: entra aqui, some do ciclo de origem, data intacta", () => {
  const st = carteira();
  const fut = PM.futuras(sd(st), st, fromISO(DEZ11));
  const cel = fut.find((f) => f.id === "celular");
  sim(cel, "celular (30/12) aparece entre as futuras");
  const chave = PM.antecipar(st, DEZ11, "celular", cel.deIso);
  const aqui = item(st, DEZ11, chave);
  sim(aqui && cobre(st, DEZ11)[chave] === 40, "coberta neste ciclo");
  eq(venceDe(aqui), "2026-12-30", "vencimento original");
  sim(!item(st, cel.deIso, "celular"), "não aparece de novo no ciclo de origem");
  sim(!PM.futuras(sd(st), st, fromISO(DEZ11)).some((f) => f.chave === chave), "sai da lista de futuras");
});

t("substituir uma conta por outra: a que sai vai para o próximo, a que entra fica no lugar dela", () => {
  const st = carteira();
  const cel = PM.futuras(sd(st), st, fromISO(DEZ11)).find((f) => f.id === "celular");
  const novo = PM.substituir(sd(st), st, DEZ11, "seguro", { tipo: "futura", id: "celular", deIso: cel.deIso });
  eq(cobre(st, DEZ11).seguro, 0, "seguro saiu do plano");
  sim(item(st, DEZ18, `seguro@${DEZ11}`), "seguro no próximo ciclo");
  const ordem = sem(st, DEZ11).ordem.filter((i) => !i.travado).map((i) => i.id);
  sim(ordem.includes(novo), "celular no plano");
});

t("alterar prioridades manualmente: ordem salva só neste ciclo, comprometido continua no topo", () => {
  const st = carteira(100); // pouco dinheiro: a ordem decide quem recebe
  PM.primeiro(sd(st), st, DEZ11, ["seguro"]);
  const c = cobre(st, DEZ11);
  sim(c.seguro === 80, "seguro primeiro recebe tudo");
  sim(!(st.ordem || {})[DEZ18], "outros ciclos intactos");
});

t("preservar a organização depois de mudar a renda", () => {
  const st = carteira(100);
  PM.primeiro(sd(st), st, DEZ11, ["seguro"]);
  PM.paraProximo(sd(st), st, DEZ11, "net");
  st.renda[DEZ11] = { salario: "900" }; invalidate(st);
  const w = sem(st, DEZ11);
  eq(w.ordem.filter((i) => !i.travado)[0].id, "seguro", "minha ordem continua");
  sim(item(st, DEZ11, "net").adiado, "adiamento continua");
});

t("restaurar as sugestões da Savia e desfazer uma mudança", () => {
  const st = carteira();
  const antes = PM.retrato(st);
  PM.paraProximo(sd(st), st, DEZ11, "net");
  PM.restaurarRetrato(st, antes);
  sim(!item(st, DEZ11, "net").adiado, "desfazer volta exatamente ao anterior");
  PM.paraProximo(sd(st), st, DEZ11, "net");
  PM.primeiro(sd(st), st, DEZ11, ["seguro"]);
  sim(PM.temDecisoes(st, DEZ11));
  PM.restaurarSugestoes(st, DEZ11);
  sim(!PM.temDecisoes(st, DEZ11) && !item(st, DEZ11, "net").adiado, "sugestões de volta");
});

// ---------------- Pagamento processando ----------------
t("registrar pagamento processando: comprometido no plano, banco preservado, fora do dinheiro livre", () => {
  const st = carteira();
  pagar(st, DEZ11, "net", { agendado: true, processando: true });
  eq(EP.estadoPagamento(st, DEZ11, "net", HOJE).estado, "processando");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-13T00:00:00Z")), 1000, "o banco ainda mostra o dinheiro");
  eq(saindoDaConta(st, "chase").reduce((a, x) => a + x.valor, 0), 55, "mas ele está saindo");
  const din = dinheiroDaSemana(sd(st), st, DEZ11, rendaEfetiva(sd(st), st, DEZ11).valor, 0, Date.parse("2026-12-13T00:00:00Z"));
  eq(din.agendado, 55, "comprometido no ciclo (não pode ser usado de novo)");
  sim(item(st, DEZ11, "net").travado, "a conta não recebe dinheiro do plano outra vez");
});

t("confirmar depois: desconta uma vez só, mesmo com saldo atualizado no meio", () => {
  const st = carteira();
  pagar(st, DEZ11, "net", { agendado: true, processando: true });
  // Atualizo o saldo com o banco enquanto ainda processa (banco mostra 1000)
  const real = Date.now; Date.now = () => Date.parse("2026-12-13T10:00:00Z");
  conferir(st, st.bancos[0], 1000);
  Date.now = real;
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-13T11:00:00Z")), 1000, "não desconta antes de sair");
  EP.confirmarSaida(st, DEZ11, "net", Date.parse("2026-12-14T09:00:00Z"));
  eq(EP.estadoPagamento(st, DEZ11, "net", HOJE).estado, "pago");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-14T10:00:00Z")), 945, "saiu uma vez");
  eq(saindoDaConta(st, "chase").length, 0, "não está mais saindo");
  // Depois, o saldo do banco já com o débito: não desconta de novo
  const r2 = Date.now; Date.now = () => Date.parse("2026-12-15T10:00:00Z");
  conferir(st, st.bancos[0], 945);
  Date.now = r2;
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-15T11:00:00Z")), 945, "sem desconto duplo");
});

// ---------------- Pagamento devolvido ----------------
const conta = (st, iso, id) => { const i = item(st, iso, id); return { grupo: i.grupo, vence: venceDe(i), cartao: i.cartao, naoAtrasa: i.naoAtrasa, semParcial: i.semParcial }; };

t("registrar pagamento devolvido: histórico preservado, obrigação volta no próximo ciclo com o vencimento original, banco intacto", () => {
  const st = carteira();
  pagar(st, DEZ11, "net");
  const pagoAntes = JSON.stringify(st.pagos[DEZ11].net);
  const saldoAntes = saldoAtual(st, st.bancos[0], Date.parse("2026-12-20T00:00:00Z"));
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, motivo: "saldo", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") });
  sim(r.ok, r.erro);
  eq(JSON.stringify(st.pagos[DEZ11].net), pagoAntes, "o pagamento original não muda");
  eq(EP.estadoPagamento(st, DEZ11, "net", HOJE).estado, "devolvido");
  const volta = item(st, DEZ18, DV.idItemDevolvido(r.devolucao.id));
  sim(volta && volta.valor === 55, "obrigação de volta, só com o valor devolvido");
  eq(venceDe(volta), "2026-12-15", "vencimento original");
  sim(volta.atrasado, "atraso preservado");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-20T00:00:00Z")), saldoAntes, "sem evidência, o banco não sobe");
  eq(rendaEfetiva(sd(st), st, DEZ11).valor, 500, "nenhuma entrada inventada");
});

t("dinheiro que voltou para a conta (com minha confirmação) entra no banco e no ciclo", () => {
  const st = carteira();
  pagar(st, DEZ11, "net");
  // data fixa: com Date.now() o teste dependia do dia em que rodava (falhava a partir de 20/12)
  DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, motivo: "recusado", voltou: true, destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") }, Date.parse("2026-12-15T15:00:00Z"));
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-20T00:00:00Z")), 1000, "−55 do pagamento + 55 que voltou");
  eq(rendaEfetiva(sd(st), st, DEZ11).valor, 555, "volta a ficar disponível no ciclo");
});

t("devolução de pagamento que ainda processava: libera o comprometido, não mexe no banco", () => {
  const st = carteira();
  pagar(st, DEZ11, "net", { agendado: true, processando: true });
  DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, motivo: "saldo", voltou: true, destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") });
  eq(saindoDaConta(st, "chase").length, 0, "não está mais saindo");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-20T00:00:00Z")), 1000, "o banco nunca perdeu o dinheiro: nada a somar");
  eq(rendaEfetiva(sd(st), st, DEZ11).valor, 555, "o comprometido volta a ficar livre");
});

t("devolução parcial: só a parte devolvida volta; não passa do que foi pago", () => {
  const st = carteira();
  pagar(st, DEZ11, "seguro", { valor: 80 });
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "seguro", valor: 30, motivo: "nao_sei", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: conta(st, DEZ11, "seguro") });
  eq(EP.estadoPagamento(st, DEZ11, "seguro", HOJE).estado, "devolvido_parcial");
  eq(item(st, DEZ18, DV.idItemDevolvido(r.devolucao.id)).valor, 30);
  eq(DV.devolvivel(st, DEZ11, "seguro"), 50);
  eq(DV.registrarDevolucao(st, { iso: DEZ11, item: "seguro", valor: 60, destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: {} }).erro, "MAIOR_QUE_PAGO");
});

t("devolução em semana fechada: a semana não é reaberta nem muda; o ajuste nasce no ciclo atual", () => {
  const st = carteira();
  st.config.mensais.push({ id: "luz", nome: "Luz", valor: 70, dia: 8, grupo: "contas" });
  invalidate(st);
  pagar(st, DEZ4, "luz", { valor: 70, data: "2026-12-06", ts: Date.parse("2026-12-06T12:00:00Z") });
  st.fechadas = { [DEZ4]: 1 };
  const antes = JSON.stringify({ din: dinheiroDaSemana(sd(st), st, DEZ4, rendaEfetiva(sd(st), st, DEZ4).valor), pagos: st.pagos[DEZ4] });
  const r = DV.registrarDevolucao(st, { iso: DEZ4, item: "luz", valor: 70, motivo: "cancelado", destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: conta(st, DEZ4, "luz") });
  invalidate(st);
  eq(JSON.stringify({ din: dinheiroDaSemana(sd(st), st, DEZ4, rendaEfetiva(sd(st), st, DEZ4).valor), pagos: st.pagos[DEZ4] }), antes, "semana fechada igual");
  sim(st.fechadas[DEZ4], "continua fechada");
  const aqui = item(st, DEZ11, DV.idItemDevolvido(r.devolucao.id));
  sim(aqui && aqui.incluido && aqui.atrasado, "tentar neste ciclo: incluída, atrasada (venceu 8/12)");
});

t("reagendar um pagamento devolvido para depois", () => {
  const st = carteira();
  pagar(st, DEZ11, "net");
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, motivo: "saldo", destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") });
  const id = DV.idItemDevolvido(r.devolucao.id);
  PM.incluir(st, DEZ11, id, false);
  PM.paraProximo(sd(st), st, DEZ11, id);
  sim(item(st, DEZ18, `${id}@${DEZ11}`), "foi para 18 sem duplicar");
  eq(sem(st, DEZ11).items.filter((i) => i.id.startsWith("dv:")).length, 1, "um item só em 11");
});

t("cartão: devolução sobe a dívida uma vez; pagar de novo baixa; sem duplicar", () => {
  const st = carteira();
  const ap = st.config.cartoes[0];
  ap.saldoEm = Date.parse("2026-12-01T12:00:00Z");
  const card = () => saldoCartao(st, { ...ap, saldo: 900 });
  st.movs = [{ id: `pg:${DEZ11}:min-apple`, cartao: "apple", tipo: "pagamento", valor: 35, semana: DEZ11, ts: Date.parse("2026-12-12T12:00:00Z") }];
  pagar(st, DEZ11, "min-apple", { valor: 35 });
  eq(card(), 865, "pagamento baixou a dívida");
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "min-apple", valor: 35, motivo: "saldo", destino: "proximo", isoDestino: DEZ18, isoRegistro: DEZ11, conta: { grupo: "minimos", vence: "2026-12-16", cartao: "apple" } });
  eq(card(), 900, "devolvido: a dívida volta ao que era");
  st.movs.push({ id: `pg:${DEZ18}:dv`, cartao: "apple", tipo: "pagamento", valor: 35, semana: DEZ18, ts: Date.parse("2026-12-19T12:00:00Z") });
  eq(card(), 865, "paguei de novo: baixa uma vez");
  sim(item(st, DEZ18, DV.idItemDevolvido(r.devolucao.id)).cartao === "apple", "obrigação ligada ao cartão");
});

t("desfazer a devolução; bloqueado depois de pagar de novo", () => {
  const st = carteira();
  pagar(st, DEZ11, "net");
  const r = DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") });
  sim(DV.desfazerDevolucao(st, r.devolucao.id).ok);
  eq(EP.estadoPagamento(st, DEZ11, "net", HOJE).estado, "pago", "volta a ser pago");
  eq((st.incluidos || {})[DEZ11], undefined, "sem resto no plano");
  const r2 = DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 55, destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: conta(st, DEZ11, "net") });
  pagar(st, DEZ11, DV.idItemDevolvido(r2.devolucao.id));
  eq(DV.desfazerDevolucao(st, r2.devolucao.id).erro, "JA_REPAGA");
});

t("reserva não vira devolução", () => {
  const st = carteira();
  pagar(st, DEZ11, "net", { reserva: true });
  eq(DV.registrarDevolucao(st, { iso: DEZ11, item: "net", valor: 10, destino: "este", isoDestino: DEZ11, isoRegistro: DEZ11, conta: {} }).erro, "RESERVA");
});

// ---------------- Compatibilidade com o Bank Connect ----------------
t("Bank Connect: pendente → processando, confirmada → paga, repetida não muda nada; só pagamento devolvido CONFIRMADO vira devolução", () => {
  const st = carteira();
  const alvo = { iso: DEZ11, id: "net", nome: "Internet", banco: "chase", isoRegistro: DEZ11, isoDestino: DEZ18, conta: conta(st, DEZ11, "net") };
  const pend = { chave: "plaid:cx1:tx-p", pendente: true, valor: -55, data: "2026-12-12" };
  eq(EP.aplicarTransacao(st, alvo, pend).estado, "processando");
  sim(!EP.aplicarTransacao(st, alvo, pend).aplicado, "a mesma pendente duas vezes: nada");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-13T00:00:00Z")), 1000, "pendente não sai do banco");
  const conf = { chave: "plaid:cx1:tx-c", pendente: false, idPendenteOrigem: "tx-p", valor: -55, data: "2026-12-14" };
  eq(EP.aplicarTransacao(st, alvo, conf).estado, "pago");
  eq(Object.keys(st.pagos[DEZ11]).length, 1, "um pagamento só");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-15T00:00:00Z")), 945, "saiu uma vez");
  // Crédito qualquer (reembolso, estorno comercial…) NÃO vira devolução
  const credito = { chave: "plaid:cx1:tx-r", pendente: false, valor: 55, data: "2026-12-16" };
  eq(EP.aplicarTransacao(st, alvo, credito).erro, "NAO_E_DEVOLUCAO", "estorno não classificado não restaura a dívida");
  eq((st.devolucoes || []).length, 0);
  // Classificado como pagamento devolvido mas sem confirmação: nada
  eq(EP.aplicarTransacao(st, alvo, { ...credito, chave: "plaid:cx1:tx-e", tipo: "pagamento_cartao_devolvido" }).erro, "NAO_E_DEVOLUCAO", "sem confirmação: nada");
  const est = { chave: "plaid:cx1:tx-e", pendente: false, valor: 55, data: "2026-12-16", tipo: "pagamento_cartao_devolvido", confirmado: true };
  eq(EP.aplicarTransacao(st, alvo, est).estado, "devolvido");
  sim(!EP.aplicarTransacao(st, alvo, est).aplicado, "devolução repetida: nada");
  eq((st.devolucoes || []).length, 1, "uma devolução só");
  eq(st.devolucoes[0].chave, "plaid:cx1:tx-e>registrar_devolucao>conta:net@2026-12-11", "chave no formato das operações da B1");
  eq(saldoAtual(st, st.bancos[0], Date.parse("2026-12-17T00:00:00Z")), 1000, "o dinheiro que voltou aparece uma vez");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
