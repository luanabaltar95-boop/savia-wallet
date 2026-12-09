// =========================================================
// PROVEDORES — catálogo independente do provedor.
// Cada provedor exporta os mesmos conversores: conta(), lote(), passivos().
// Hoje: Plaid (EUA). Outro país ou provedor = outro arquivo aqui, mesmo contrato,
// mesmas tabelas e o mesmo núcleo (sincronização, saldos, conciliação, regras).
// =========================================================
import * as plaid from "./plaid.js";

const PROVEDORES = { [plaid.NOME]: plaid };
// País atendido por provedor na etapa atual (dado, não regra fixa nas telas)
export const CATALOGO = Object.freeze([
  Object.freeze({ id: "plaid", paises: ["US"], capacidades: ["contas", "saldos", "transacoes", "faturas"], acesso: "somente_leitura", status: "piloto" }),
]);

const CONTRATO = ["conta", "lote", "passivos"];

export function provedor(nome) {
  const p = PROVEDORES[nome];
  if (!p) throw new Error(`provedor desconhecido: ${nome}`);
  return p;
}

export function cumpreContrato(p) {
  return CONTRATO.every((f) => typeof p[f] === "function") && typeof p.NOME === "string";
}
