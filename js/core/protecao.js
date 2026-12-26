// =========================================================
// PROTEÇÃO — "Disponível para usar" (PE-004.2). Desde a FC-001 o cálculo mora na camada
// financeira central (js/financeiro/conta.js); este arquivo continua exportando os mesmos nomes
// para quem já usa (Hoje, Contas, folha de pagamento, testes).
// =========================================================
export { HORAS_BANCO, DIAS_CONFERIDO, baseDaConta, automaticosDaSemana, protecaoDaConta, disponivelParaUsar, impactoDoPagamento, saldoDeReferencia } from "../financeiro/conta.js";
