// =========================================================
// FINANCIAL CORE (FC-001) — a fonte única das informações financeiras da Savia.
// Hoje, Contas, Planejar e Evoluir leem daqui. Os números continuam diferentes onde os conceitos
// são diferentes, mas vêm dos mesmos registros e dos mesmos critérios (docs/FINANCIAL_CORE_001.md):
//   saldo bancário       referenciaDaConta (banco × conferido, com confiança)
//   disponível por banco disponivelParaUsar / protecaoDaConta (comprometido, reserva, falta)
//   ciclo                core/caixa.dinheiroDaSemana (previsto, recebido, saiu, processando, resta)
// =========================================================
export { vincularBanco, dadosBanco, extDe, extDaConta } from "./fonteBanco.js";
export { referenciaDaConta, diferencaRelevante } from "./referencia.js";
export { debitoQueMostra, igualValor, tolerancia } from "./evidencia.js";
export { protecaoDaConta, disponivelParaUsar, impactoDoPagamento, automaticosDaSemana, saldoDeReferencia, baseDaConta } from "./conta.js";
