// Edge Function "banco-webhook": avisos da Plaid. Sem sessão do Supabase (quem chama é a Plaid);
// a segurança é a verificação da assinatura (ES256) no código.
// Publicar: supabase functions deploy banco-webhook --no-verify-jwt
import { dependencias, emSegundoPlano } from "../_bank/servidor.ts";
import { tratarWebhook } from "../_bank/logica.ts";
import { cacheDeChaves } from "../_bank/webhook.ts";

let chave: ReturnType<typeof cacheDeChaves> | null = null;

Deno.serve(async (req) => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { ok: false });
  let d;
  try { d = await dependencias("banco-webhook"); } catch (e) {
    console.log(JSON.stringify({ fn: "banco-webhook", evento: "configuracao", codigo: e instanceof Error ? e.message.slice(0, 40) : "?" }));
    return json(503, { ok: false });
  }
  chave ??= cacheDeChaves(async (kid) => {
    try { return (await d.plaid("/webhook_verification_key/get", { key_id: kid }))?.key || null; } catch { return null; }
  });
  const bruto = new Uint8Array(await req.arrayBuffer()); // corpo BRUTO: o hash é sobre os bytes recebidos
  const r = await tratarWebhook(req.headers.get("plaid-verification"), bruto, { ...d, chave });
  if (r.depois) emSegundoPlano(r.depois());
  return json(r.status, r.body);
});
