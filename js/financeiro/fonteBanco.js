// =========================================================
// FONTE DO BANCO (FC-001) — os dados que a Plaid entregou, ligados à carteira aberta.
// Puro e só leitura. O app vincula ctx.bank.dados ao estado a cada desenho (app.js); assim
// Hoje, Contas, Planejar e Evoluir leem o MESMO saldo do banco sem passar ctx adiante.
// O vínculo é por objeto de estado (WeakMap): trocar de conta troca o estado e nunca mistura dados.
// =========================================================
import { contaLigada } from "../integracao/painel.js";
import { transacaoDaLinha } from "../integracao/contexto.js";

const porEstado = new WeakMap();

export function vincularBanco(state, dados) {
  if (!state || typeof state !== "object") return;
  if (dados) porEstado.set(state, dados); else porEstado.delete(state);
}
export const dadosBanco = (state) => (state && porEstado.get(state)) || null;

// Saldo e movimentos da conta do banco ligada a um banco da carteira.
//   disponivel / atual  como a Plaid mandou (null = o banco não informou; nunca zero)
//   em                  hora do BANCO quando informada; senão quando a Savia recebeu
//   dataDoBanco         true só quando "em" é a hora do próprio banco
//   recebidoEm          quando a Savia recebeu (0018)
//   transacoes          movimentos dessa conta (formato normalizado da B1), para evidência
export function extDe(dados, bancoId) {
  if (!dados || !dados.contas) return null;
  const c = contaLigada(dados.contas, "banco", bancoId);
  if (!c) return null;
  const cx = (dados.conexoes || []).find((x) => x.id === c.conexao);
  const transacoes = (dados.linhasTx || []).filter((l) => l.conta_id === c.id).map(transacaoDaLinha);
  return {
    disponivel: c.saldoDisponivel ?? null, atual: c.saldoAtual ?? null,
    em: c.saldoEm || c.saldoObtidoEm || (cx && cx.ultimaSync) || null, dataDoBanco: !!c.saldoEm,
    recebidoEm: c.saldoObtidoEm || (cx && cx.ultimaSync) || null, fonte: c.saldoFonte || null,
    ativa: !cx || cx.status === "ativa",
    transacoes,
  };
}
export const extDaConta = (state, bancoId) => extDe(dadosBanco(state), bancoId);
