// =========================================================
// CONTAS BANCÁRIAS — dados de acesso rápido e saldos.
// state.bancos: [{ id, banco, tipo, conta, routing, taxa, saldo, saldoEm }]
// O saldo da conta principal (id "citibank", nome histórico) vem de state.saldoConta.
// Os números ficam só nos seus dados (privados), nunca no código.
// =========================================================
import { saldoAtual, conferir } from "./saldo.js";
import { saldoDeReferencia } from "../financeiro/conta.js";

export const TIPOS = [{ id: "checking", label: "Conta corrente" }, { id: "savings", label: "Poupança" }];
export const final4 = (n) => String(n || "").slice(-4);
export const mascara = (n) => (n ? `•••• ${final4(n)}` : "—");

// Saldo que a Savia mostra para a conta (FC-001, F7): o mesmo saldo de referência da Hoje e do
// Evoluir — o do banco conectado quando é o mais confiável, senão o conferido + movimentos.
export const saldoBanco = (state, b, opts = {}) => saldoDeReferencia(state, b, opts);
// Saldo calculado pela Savia (último conferido + o que entrou e saiu depois), sem o banco
export const saldoCalculado = (state, b) => saldoAtual(state, b);
// Atualizar saldo: guarda o saldo real e a data (a diferença fica só no histórico, não vira despesa).
// opcoes.refletidos: pagamentos processando que já aparecem nesse saldo (FC-001, F1).
export const salvarSaldo = (state, b, valor, opcoes) => conferir(state, b, valor, opcoes);

// Cadastro do banco: só Banco é obrigatório; o resto é conferido quando preenchido.
// Routing (EUA): 9 dígitos com o dígito verificador da ABA. Agência (Brasil): 4 dígitos (+ dígito opcional).
export function routingValido(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length !== 9) return false;
  const n = d.split("").map(Number);
  return (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 === 0;
}
export function conferirBanco(f) {
  const e = {};
  if (!String(f.banco || "").trim()) e.banco = "Escreva o nome do banco.";
  const conta = String(f.conta || "").replace(/\s/g, "");
  if (conta && !/^[0-9][0-9-]{2,18}[0-9Xx]?$/.test(conta)) e.conta = "Use só números (e hífen, se tiver dígito).";
  const rt = String(f.routing || "").replace(/\s/g, "");
  if (rt) {
    const agencia = /^\d{4}(-?\d)?$/.test(rt);
    if (!agencia && !routingValido(rt)) e.routing = /^\d{9}$/.test(rt) ? "Esse routing não confere. Confira os 9 dígitos." : "Routing tem 9 dígitos; agência, 4 (mais o dígito, se tiver).";
  }
  const tx = String(f.taxa ?? "").replace(",", ".").trim();
  if (tx && !(Number(tx) >= 0)) e.taxa = "Use um valor igual ou maior que zero.";
  return e;
}
