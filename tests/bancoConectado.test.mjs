// Bank Connect 001 — etapa B4: regras da interface (js/integracao/painel.js). Dados fictícios.
const P = await import("../js/integracao/painel.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const sim = (v, m) => { if (!v) throw new Error(m || "falso"); };

const linha = (x) => ({ id: x.id, conexao_id: "cx1", id_externo: x.id, tipo: x.tipo, nome: x.nome, final: x.final ?? null, moeda: "USD",
  saldo_atual: x.saldo ?? null, saldo_disponivel: null, divida: x.divida ?? null, limite: null, credito_disponivel: x.credito ?? null,
  saldo_em: "2026-12-08T12:00:00Z", vinculo_tipo: x.vt ?? null, vinculo_id: x.vi ?? null, encerrada_em: null });
const AGORA = Date.parse("2026-12-08T12:30:00Z");

t("estado da conexão em palavras simples, com ação", () => {
  eq([P.estadoDe("ativa").rotulo, P.estadoDe("ativa").acao], ["Conectado", "atualizar"]);
  eq(P.estadoDe("reconectar").acao, "reconectar");
  eq(P.estadoDe("revogada").tom, "atencao");
  eq(P.estadoDe("xyz").rotulo, "Estado desconhecido");
});
t("última atualização: relativa e honesta (sem data = não inventa)", () => {
  eq(P.haQuanto(null, AGORA), "ainda não atualizado");
  eq(P.haQuanto("lixo", AGORA), "ainda não atualizado");
  eq(P.haQuanto("2026-12-08T12:29:40Z", AGORA), "atualizado agora");
  eq(P.haQuanto("2026-12-08T12:25:00Z", AGORA), "atualizado há 5 min");
  eq(P.haQuanto("2026-12-08T09:30:00Z", AGORA), "atualizado há 3 h");
  eq(P.haQuanto("2026-12-07T10:00:00Z", AGORA), "atualizado ontem");
  eq(P.haQuanto("2026-12-01T10:00:00Z", AGORA), "atualizado em 1 dez");
});
t("conta do Supabase → modelo: desconhecido continua null (nunca zero)", () => {
  const c = P.contaDoBanco(linha({ id: "a", tipo: "poupanca", nome: "Savings" }));
  eq([c.saldoAtual, c.divida], [null, null]);
  eq(P.contaDoBanco(linha({ id: "b", tipo: "corrente", saldo: "0" })).saldoAtual, 0, "zero informado é zero");
});
const bancos = [{ id: "b1", banco: "Citibank", tipo: "checking", conta: "123450000" }, { id: "b2", banco: "Chase", tipo: "checking", conta: "999" }, { id: "b3", banco: "Citi Savings", tipo: "savings" }];
const cartoes = [{ id: "c1", nome: "Citi Double Cash" }, { id: "c2", nome: "Chase Freedom" }];
t("sugestão: mesmo final + mesmo banco + mesmo tipo vem primeiro e é recomendada", () => {
  const c = P.contaDoBanco(linha({ id: "x", tipo: "corrente", nome: "Citi Checking", final: "0000", saldo: 10 }));
  const s = P.sugestoes(c, { bancos, cartoes }, "Citibank Online", []);
  eq(s[0].id, "b1"); sim(s[0].recomendado, "recomendado"); eq(s[0].motivo, "final 0000 · mesmo banco · mesmo tipo");
  eq(s.filter((x) => x.recomendado).length, 1, "só um recomendado");
});
t("sugestão: empate não recomenda (a pessoa escolhe)", () => {
  const c = P.contaDoBanco(linha({ id: "x", tipo: "corrente", nome: "Checking" }));
  const s = P.sugestoes(c, { bancos: [{ id: "a", banco: "Banco Um", tipo: "checking" }, { id: "b", banco: "Banco Dois", tipo: "checking" }] }, "Outro", []);
  eq(s.filter((x) => x.recomendado).length, 0);
});
t("sugestão: cartão só sugere cartões; banco só sugere bancos", () => {
  const cc = P.contaDoBanco(linha({ id: "y", tipo: "cartao", nome: "Chase Freedom Unlimited", divida: 50 }));
  const s = P.sugestoes(cc, { bancos, cartoes }, "Chase", []);
  sim(s.every((x) => x.tipo === "cartao")); eq(s[0].id, "c2"); sim(s[0].recomendado);
});
t("sem duplicar: item já ligado a outra conta externa não é oferecido", () => {
  const ligada = P.contaDoBanco(linha({ id: "z", tipo: "corrente", vt: "banco", vi: "b1" }));
  const nova = P.contaDoBanco(linha({ id: "x", tipo: "corrente", nome: "Citi Checking", final: "0000" }));
  const s = P.sugestoes(nova, { bancos, cartoes }, "Citibank", [ligada, nova]);
  sim(!s.some((x) => x.id === "b1"), "b1 já está ocupado");
  const s2 = P.sugestoes(ligada, { bancos, cartoes }, "Citibank", [ligada, nova]);
  sim(s2.some((x) => x.id === "b1"), "a própria ligação continua disponível para ela");
});
t("saldo do banco × calculado: diferença mostrada, nada vira despesa", () => {
  const contas = [P.contaDoBanco(linha({ id: "x", tipo: "corrente", saldo: 1250.4, vt: "banco", vi: "b1" }))];
  const s = P.saldoComBanco(contas, "b1", 1200);
  eq([s.banco.valor, s.calculado.valor, s.diferenca, s.estado], [1250.4, 1200, 50.4, "diferente"]);
  eq(P.saldoComBanco(contas, "b2", 30).ext, null, "banco não ligado continua manual");
});
t("cartão: dívida e limite livre nunca entram em 'nos bancos'", () => {
  const contas = [P.contaDoBanco(linha({ id: "x", tipo: "corrente", saldo: 100 })), P.contaDoBanco(linha({ id: "y", tipo: "cartao", divida: 400, credito: 1600 })),
    P.contaDoBanco(linha({ id: "z", tipo: "poupanca" }))];
  const r = P.resumo(contas);
  eq([r.total, r.completo], [100, false], "só o dinheiro; poupança desconhecida fica fora e avisa");
});
t("montar: conexões com suas contas; desconectada sem dados some da lista", () => {
  const d = P.montar({ conexoes: [{ id: "cx1", instituicao_nome: "Citi", status: "ativa", ultima_sync: null }, { id: "cx2", instituicao_nome: "Velho", status: "desconectada" }],
    contas: [linha({ id: "x", tipo: "corrente", saldo: 1 })], passivos: [] });
  eq(d.conexoes.map((c) => c.id), ["cx1"]); eq(d.conexoes[0].contas.length, 1); eq(d.conexoes[0].estado.rotulo, "Conectado");
});

t("montar: ordem estável — dinheiro, cartão, empréstimo, investimento; nome dentro do tipo", () => {
  const d = P.montar({ conexoes: [{ id: "cx1", instituicao_nome: "Citi", status: "ativa" }], passivos: [],
    contas: [linha({ id: "a", tipo: "emprestimo", nome: "Auto" }), linha({ id: "b", tipo: "poupanca", nome: "Silver" }), linha({ id: "c", tipo: "investimento", nome: "IRA" }),
      linha({ id: "d", tipo: "corrente", nome: "Gold" }), linha({ id: "e", tipo: "cartao", nome: "Diamond" }), linha({ id: "f", tipo: "poupanca", nome: "Bronze" })] });
  eq(d.conexoes[0].contas.map((c) => c.id), ["d", "f", "b", "e", "a", "c"]);
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
