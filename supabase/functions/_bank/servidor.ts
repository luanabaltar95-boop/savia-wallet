// =========================================================
// Dependências reais das funções (rede, ambiente). Usado por banco/ e banco-webhook/.
// Variáveis (secrets das Edge Functions; NUNCA na Vercel, no navegador ou no Git):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (fornecidas pelo Supabase)
//     ou SAVIA_ANON_KEY / SAVIA_SERVICE_KEY se o projeto usar as chaves novas
//   SAVIA_BANK_PROJETO      "teste" (savia-dev) ou "producao" (savia-wallet)
//   PLAID_ENV               "sandbox" com "teste"; "production" com "producao" (qualquer outro par: recusado)
//   PLAID_CLIENT_ID, PLAID_SECRET   (do Dashboard da Plaid; o secret do ambiente certo)
//   SAVIA_BANK_CHAVES       "1:<base64 de 32 bytes aleatórios>" (mais versões separadas por vírgula ao trocar a chave)
//   SAVIA_BANK_CHAVE_ATUAL  "1"
//   SAVIA_BANK_ORIGENS      origens das funções bancárias (CORS); obrigatória em produção: "https://gosavia.com"
//   SAVIA_ORIGENS           (do login "entrar"; usada pelo banco só no projeto de teste, se não houver a de cima)
//   SAVIA_BANK_WEBHOOK_URL  (opcional) padrão: <SUPABASE_URL>/functions/v1/banco-webhook
//   SAVIA_BANK_REDIRECT_URI retorno do OAuth, igual ao cadastrado na Plaid (opcional no teste;
//                           OBRIGATÓRIO em produção: https://gosavia.com/contas/bancos)
// =========================================================
import { abrirCofre } from "./cripto.ts";
import { configPlaid, clientePlaid, conferirAmbiente, ErroConfig } from "./plaid.ts";
import { ErroBanco, type Deps, type FerramentasSandbox } from "./logica.ts";

export const env = (k: string) => Deno.env.get(k) || "";
const auth = (k: string): Record<string, string> => (k.startsWith("eyJ") ? { Authorization: `Bearer ${k}` } : {});

let pronto: Promise<Deps> | null = null;
// `sandbox`: ferramentas de teste — só o pacote de teste (banco-teste) passa; o de produção nunca.
export function dependencias(fn: string, sandbox?: FerramentasSandbox & { endpoints: readonly string[] }): Promise<Deps> {
  return (pronto ??= montar(fn, sandbox));
}

async function montar(fn: string, sandbox?: FerramentasSandbox & { endpoints: readonly string[] }): Promise<Deps> {
  if (!["teste", "producao"].includes(env("SAVIA_BANK_PROJETO"))) throw new ErroConfig("PROJETO_INDEFINIDO");
  const cfg = configPlaid(env); // par projeto ↔ ambiente conferido lá
  conferirAmbiente(cfg.ambiente, env, !!sandbox); // pacote de teste fora do Sandbox, origens e redirect de produção
  const BASE = env("SUPABASE_URL").replace(/\/$/, "");
  const REST = env("SAVIA_REST_URL") || `${BASE}/rest/v1`;
  const AUTH = env("SAVIA_AUTH_URL") || `${BASE}/auth/v1`;
  const ANON = env("SAVIA_ANON_KEY") || env("SUPABASE_ANON_KEY");
  const SERVICO = env("SAVIA_SERVICE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
  if (!BASE || !ANON || !SERVICO) throw new ErroConfig("SUPABASE_AUSENTE");
  const cofre = await abrirCofre(env("SAVIA_BANK_CHAVES"), env("SAVIA_BANK_CHAVE_ATUAL"));
  const redirect = env("SAVIA_BANK_REDIRECT_URI");
  return {
    ambiente: cfg.ambiente,
    plaid: clientePlaid(cfg, fetch, sandbox && cfg.ambiente === "sandbox" ? sandbox.endpoints : []),
    ...(sandbox && cfg.ambiente === "sandbox" ? { sandbox } : {}),
    cofre,
    rpc: rpcServico(REST, SERVICO),
    async usuario(authorization) {
      if (!authorization || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization)) return null;
      const r = await fetch(`${AUTH}/user`, { headers: { apikey: ANON, Authorization: authorization } });
      if (!r.ok) { await r.body?.cancel(); return null; }
      const u = await r.json();
      return typeof u?.id === "string" ? u.id : null;
    },
    webhookUrl: env("SAVIA_BANK_WEBHOOK_URL") || `${BASE}/functions/v1/banco-webhook`,
    redirectUri: /^https:\/\/[a-z0-9.-]+(\/[\w\/-]*)?$/i.test(redirect) ? redirect : null,
    log: (e) => console.log(JSON.stringify({ ...e, fn })),
    agora: () => Date.now(),
  };
}

// Chamada às funções bank_srv_* com a chave de serviço (só no servidor). Erro → código SQL, sem mensagem.
export function rpcServico(rest: string, servico: string): Deps["rpc"] {
  return async (nome, args) => {
    const r = await fetch(`${rest}/rpc/${nome}`, {
      method: "POST", headers: { apikey: servico, ...auth(servico), "Content-Type": "application/json" }, body: JSON.stringify(args),
    });
    const t = await r.text();
    let j: any = null; try { j = t ? JSON.parse(t) : null; } catch { /* vazio */ }
    if (!r.ok) throw new ErroBanco(typeof j?.code === "string" && /^[A-Z0-9]{5}$/.test(j.code) ? j.code : `HTTP${r.status}`);
    return j;
  };
}

// Executa o trabalho de segundo plano sem prender a resposta (Supabase Edge Runtime)
export function emSegundoPlano(p: Promise<void>) {
  const er = (globalThis as any).EdgeRuntime;
  if (er?.waitUntil) er.waitUntil(p); else p.catch(() => {});
}
