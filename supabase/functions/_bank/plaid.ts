// =========================================================
// Cliente Plaid — SÓ LEITURA e, nesta etapa (B3), SÓ SANDBOX.
// · Ambiente vem de PLAID_ENV: "sandbox" (projeto de teste) ou "production" (B6.4).
//   Production só com SAVIA_BANK_PROJETO=producao (e Sandbox só com "teste"): o par
//   errado é recusado (falha fechada). Nunca existe troca automática de ambiente.
// · Endpoints permitidos numa lista fechada: nada de Auth, Transfer, ACH,
//   Payment Initiation ou Signal.
// · Erros viram { codigo, tipo, status, requestId } — sem mensagem, sem corpo.
// =========================================================
export type Ambiente = "sandbox" | "production";
export const URL_AMBIENTE: Record<Ambiente, string> = { sandbox: "https://sandbox.plaid.com", production: "https://production.plaid.com" };
// Projeto do Supabase ↔ ambiente da Plaid: um par só, sem exceção
const PAR: Record<Ambiente, string> = { sandbox: "teste", production: "producao" };

const PERMITIDOS = new Set([
  "/link/token/create", "/link/token/get", "/item/public_token/exchange", "/item/get", "/item/remove", "/item/webhook/update",
  "/accounts/get", "/accounts/balance/get", "/transactions/sync", "/liabilities/get",
  "/webhook_verification_key/get", "/institutions/get_by_id", "/institutions/search",
]);
// B6.2: endpoints de teste (/sandbox/*, /transactions/refresh) NÃO estão na lista de produção.
// Só o pacote de teste os passa como `extras`, e eles só valem com ambiente "sandbox".
const SO_SANDBOX = (caminho: string) => caminho.startsWith("/sandbox/") || caminho === "/transactions/refresh";
export const PRODUTOS = Object.freeze({ obrigatorios: ["transactions"], opcionais: ["liabilities"] }); // Balance não é produto do Link

// Custo futuro (fora do Sandbox, que é sempre grátis). Conferido em plaid.com/docs/account/billing (12/2026).
// Assinatura mensal por Item enquanto houver acesso: Transactions (inclui /transactions/sync) e Liabilities.
// Por chamada: /accounts/balance/get (só quando a pessoa pede "saldo agora"). /transactions/refresh não é usado.
// Sem custo próprio: /accounts/get, /item/*, /link/token/create, /institutions/*, webhooks.
export const CUSTO: Record<string, "assinatura" | "por_chamada" | "sem_custo"> = {
  "/transactions/sync": "assinatura", "/liabilities/get": "assinatura", "/accounts/balance/get": "por_chamada",
  "/accounts/get": "sem_custo", "/link/token/create": "sem_custo", "/link/token/get": "sem_custo", "/item/public_token/exchange": "sem_custo", "/item/get": "sem_custo",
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
  const ambiente = env("PLAID_ENV") as Ambiente;
  if (ambiente !== "sandbox" && ambiente !== "production") throw new ErroConfig("AMBIENTE_INVALIDO");
  if (env("SAVIA_BANK_PROJETO") !== PAR[ambiente]) throw new ErroConfig(ambiente === "production" ? "PRODUCAO_BLOQUEADA" : "AMBIENTE_INVALIDO");
  const clientId = env("PLAID_CLIENT_ID"), secret = env("PLAID_SECRET");
  if (!/^[a-f0-9]{24}$/i.test(clientId) || secret.length < 20) throw new ErroConfig("CREDENCIAIS_AUSENTES");
  // Só os testes locais trocam a URL, e só para endereço local
  const teste = env("SAVIA_PLAID_URL_TESTE");
  const url = ambiente === "sandbox" && teste && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(teste) ? teste : URL_AMBIENTE[ambiente];
  return { ambiente, url, clientId, secret };
}

// Travas extras de ambiente (falha fechada), conferidas ao subir a função:
// · o pacote de TESTE (ferramentas do Sandbox) nunca roda fora do Sandbox;
// · em produção: origens só https e sem preview/localhost; redirect do OAuth obrigatório (…/contas/bancos).
export function conferirAmbiente(ambiente: Ambiente, env: (k: string) => string, pacoteDeTeste: boolean): void {
  if (pacoteDeTeste && ambiente !== "sandbox") throw new ErroConfig("PACOTE_DE_TESTE_FORA_DO_SANDBOX");
  if (ambiente !== "production") return;
  // Em produção as funções bancárias têm origens PRÓPRIAS (SAVIA_BANK_ORIGENS): o SAVIA_ORIGENS é do login
  // ("entrar") e ainda inclui o domínio antigo durante a transição. Sem SAVIA_BANK_ORIGENS: recusa.
  const origens = env("SAVIA_BANK_ORIGENS").split(",").map((x) => x.trim()).filter(Boolean);
  if (!origens.length || origens.some((o) => !/^https:\/\/[a-z0-9.-]+$/i.test(o) || /vercel\.app$|localhost|127\.0\.0\.1/i.test(o))) throw new ErroConfig("ORIGENS_DE_PRODUCAO");
  if (!/^https:\/\/[a-z0-9.-]+\/contas\/bancos$/i.test(env("SAVIA_BANK_REDIRECT_URI"))) throw new ErroConfig("REDIRECT_DE_PRODUCAO");
}

// O access_token da Plaid diz o ambiente no prefixo: access-sandbox-… / access-production-…
export const tokenDoAmbiente = (token: string, ambiente: string) => typeof token === "string" && token.startsWith(`access-${ambiente}-`);

export type Plaid = (caminho: string, corpo: Record<string, unknown>, tempoMs?: number) => Promise<any>;

export function clientePlaid(cfg: ConfigPlaid, buscar: typeof fetch = fetch, extras: readonly string[] = []): Plaid {
  const extra = new Set(cfg.ambiente === "sandbox" ? extras.filter(SO_SANDBOX) : []);
  return async (caminho, corpo, tempoMs = 20000) => {
    if (!PERMITIDOS.has(caminho) && !extra.has(caminho)) throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
    if (SO_SANDBOX(caminho) && cfg.ambiente !== "sandbox") throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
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
