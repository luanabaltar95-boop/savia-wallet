// =========================================================
// Cliente Plaid — SÓ LEITURA e, nesta etapa (B3), SÓ SANDBOX.
// · Ambiente vem de PLAID_ENV e precisa ser exatamente "sandbox".
//   "production" é RECUSADO no código até a B6 (com aprovação); nunca existe
//   troca automática de ambiente quando o Sandbox falha.
// · Endpoints permitidos numa lista fechada: nada de Auth, Transfer, ACH,
//   Payment Initiation ou Signal.
// · Erros viram { codigo, tipo, status, requestId } — sem mensagem, sem corpo.
// =========================================================
export type Ambiente = "sandbox";
export const URL_AMBIENTE: Record<string, string> = { sandbox: "https://sandbox.plaid.com" };

const PERMITIDOS = new Set([
  "/link/token/create", "/item/public_token/exchange", "/item/get", "/item/remove", "/item/webhook/update",
  "/accounts/get", "/accounts/balance/get", "/transactions/sync", "/liabilities/get",
  "/webhook_verification_key/get", "/institutions/get_by_id", "/institutions/search",
  "/sandbox/public_token/create", "/sandbox/item/fire_webhook", "/sandbox/item/reset_login",
  "/sandbox/transactions/create", "/transactions/refresh",
]);
// B5.1: /sandbox/transactions/create e /transactions/refresh só existem para TESTE no Sandbox
// (refresh é cobrado em produção e nunca é usado lá).
const SO_SANDBOX = new Set(["/sandbox/public_token/create", "/sandbox/item/fire_webhook", "/sandbox/item/reset_login", "/sandbox/transactions/create", "/transactions/refresh"]);
export const PRODUTOS = Object.freeze({ obrigatorios: ["transactions"], opcionais: ["liabilities"] }); // Balance não é produto do Link

// Custo futuro (fora do Sandbox, que é sempre grátis). Conferido em plaid.com/docs/account/billing (12/2026).
// Assinatura mensal por Item enquanto houver acesso: Transactions (inclui /transactions/sync) e Liabilities.
// Por chamada: /accounts/balance/get (só quando a pessoa pede "saldo agora"). /transactions/refresh não é usado.
// Sem custo próprio: /accounts/get, /item/*, /link/token/create, /institutions/*, webhooks.
export const CUSTO: Record<string, "assinatura" | "por_chamada" | "sem_custo"> = {
  "/transactions/sync": "assinatura", "/liabilities/get": "assinatura", "/accounts/balance/get": "por_chamada",
  "/accounts/get": "sem_custo", "/link/token/create": "sem_custo", "/item/public_token/exchange": "sem_custo", "/item/get": "sem_custo",
  "/item/remove": "sem_custo", "/institutions/search": "sem_custo", "/institutions/get_by_id": "sem_custo", "/webhook_verification_key/get": "sem_custo",
};

export class ErroPlaid extends Error {
  constructor(public codigo: string, public tipo: string, public status: number, public requestId: string | null) {
    super(codigo);
  }
}
export class ErroConfig extends Error {}

export type ConfigPlaid = { ambiente: Ambiente; url: string; clientId: string; secret: string };

// Lê e valida a configuração. Qualquer coisa fora do esperado = erro de configuração (falha fechada).
export function configPlaid(env: (k: string) => string): ConfigPlaid {
  const ambiente = env("PLAID_ENV");
  if (ambiente === "production") throw new ErroConfig("PRODUCAO_BLOQUEADA");
  if (ambiente !== "sandbox") throw new ErroConfig("AMBIENTE_INVALIDO");
  const clientId = env("PLAID_CLIENT_ID"), secret = env("PLAID_SECRET");
  if (!/^[a-f0-9]{24}$/i.test(clientId) || secret.length < 20) throw new ErroConfig("CREDENCIAIS_AUSENTES");
  // Só os testes locais trocam a URL, e só para endereço local
  const teste = env("SAVIA_PLAID_URL_TESTE");
  const url = teste && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(teste) ? teste : URL_AMBIENTE[ambiente];
  return { ambiente, url, clientId, secret };
}

// O access_token da Plaid diz o ambiente no prefixo: access-sandbox-… / access-production-…
export const tokenDoAmbiente = (token: string, ambiente: string) => typeof token === "string" && token.startsWith(`access-${ambiente}-`);

export type Plaid = (caminho: string, corpo: Record<string, unknown>, tempoMs?: number) => Promise<any>;

export function clientePlaid(cfg: ConfigPlaid, buscar: typeof fetch = fetch): Plaid {
  return async (caminho, corpo, tempoMs = 20000) => {
    if (!PERMITIDOS.has(caminho)) throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
    if (SO_SANDBOX.has(caminho) && cfg.ambiente !== "sandbox") throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
    let r: Response;
    try {
      r = await buscar(cfg.url + caminho, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PLAID-CLIENT-ID": cfg.clientId, "PLAID-SECRET": cfg.secret, "Plaid-Version": "2020-09-14" },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(tempoMs),
      });
    } catch {
      throw new ErroPlaid("SEM_RESPOSTA", "REDE", 0, null);
    }
    let dados: any = null;
    try { dados = await r.json(); } catch { /* corpo vazio ou inválido */ }
    if (!r.ok) throw new ErroPlaid(String(dados?.error_code || "ERRO_DESCONHECIDO").slice(0, 60), String(dados?.error_type || "API_ERROR").slice(0, 40), r.status, dados?.request_id || null);
    return dados;
  };
}
