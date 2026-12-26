// Despesas da carteira compartilhada (dados fictícios)
import { calcularDespesa, resumoDespesa } from "../js/core/despesas.js";
let ok = 0, falhou = 0;
const t = (n, f) => { try { f(); ok++; console.log("OK   ", n); } catch (e) { falhou++; console.log("FALHA", n, "—", e.message); } };
const igual = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || ""} ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };
const c = (o) => { const r = calcularDespesa(o); return r.erro ? r.erro : [r.tipo, r.valor, r.minha, r.outra]; };

t("meio a meio, eu paguei 40,21 → ela me deve 20,11", () => igual(c({ total: 40.21, pagou: "eu", divisao: "meio" }), ["me_deve", 20.11, 20.1, 20.11]));
t("meio a meio, ela pagou 40,21 → eu devo 20,10", () => igual(c({ total: 40.21, pagou: "outra", divisao: "meio" }), ["eu_devo", 20.1, 20.1, 20.11]));
t("ela pagou e eu devo tudo (passagem) → eu devo 249", () => igual(c({ total: 249, pagou: "outra", divisao: "tudo" }), ["eu_devo", 249, 249, 0]));
t("eu paguei e ela deve tudo → ela me deve 80", () => igual(c({ total: 80, pagou: "eu", divisao: "tudo" }), ["me_deve", 80, 0, 80]));
t("valores exatos: total 40, minha 30, eu paguei → ela me deve 10", () => igual(c({ total: 40, pagou: "eu", divisao: "exato", minha: 30 }), ["me_deve", 10, 30, 10]));
t("valores exatos: ela pagou, minha 12,34 → eu devo 12,34", () => igual(c({ total: 50, pagou: "outra", divisao: "exato", minha: 12.34 }), ["eu_devo", 12.34, 12.34, 37.66]));
t("partes sempre somam o total (centavos)", () => { for (const v of [0.01, 0.03, 1.99, 40.21, 999.99]) { const r = calcularDespesa({ total: v }); if (Math.round((r.minha + r.outra) * 100) !== Math.round(v * 100)) throw new Error(String(v)); } });
t("sem total, minha parte maior que o total, ninguém deve → erro", () => { for (const o of [{ total: 0 }, { total: 10, divisao: "exato", minha: 11 }, { total: 10, pagou: "eu", divisao: "exato", minha: 10 }]) if (!calcularDespesa(o).erro) throw new Error(JSON.stringify(o)); });
t("resumo para a lista", () => igual(resumoDespesa({ total: 40.21, pagou: "outra", minha: 20.1 }, "Ana", (v) => `$${v}`), "Total $40.21 · Ana pagou · minha parte $20.1"));
console.log(`\n${ok} ok, ${falhou} falharam`); if (falhou) process.exit(1);
