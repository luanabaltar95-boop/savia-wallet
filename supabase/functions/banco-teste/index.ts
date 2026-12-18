// Entrada de TESTE da Edge Function "banco" — publicada SÓ no projeto savia-dev, com o nome "banco".
// Igual à de produção + ferramentas da Plaid Sandbox (simular conexão, criar transações, refresh).
// As ferramentas só funcionam com PLAID_ENV=sandbox (conferido no servidor em duas camadas).
// Nunca publicar este pacote em produção: lá vai supabase/pacotes/banco.js.
import { servirBanco } from "../_bank/servir_banco.ts";
import { ferramentasSandbox, ENDPOINTS_SANDBOX } from "../_bank/sandbox.ts";

servirBanco({ ...ferramentasSandbox, endpoints: ENDPOINTS_SANDBOX });
