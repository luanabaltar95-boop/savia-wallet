// Servidor HTTP da Edge Function "banco" (CORS, tamanho, JSON) — usado pelas duas entradas:
//   supabase/functions/banco/index.ts        → PRODUÇÃO (sem ferramentas de teste)
//   supabase/functions/banco-teste/index.ts  → TESTE (savia-dev): injeta as ferramentas do Sandbox
import { dependencias, env } from "./servidor.ts";
import { tratarPedido, type FerramentasSandbox } from "./logica.ts";

// Origens das funções bancárias: SAVIA_BANK_ORIGENS (obrigatória em produção, ver conferirAmbiente);
// no projeto de teste, sem ela, vale a SAVIA_ORIGENS de sempre.
const ORIGENS = (env("SAVIA_BANK_ORIGENS") || env("SAVIA_ORIGENS")).split(",").map((s) => s.trim()).filter(Boolean);
const cors = (o: string | null) => ({
  "Access-Control-Allow-Origin": o && ORIGENS.includes(o) ? o : ORIGENS[0] || "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});

export function servirBanco(sandbox?: FerramentasSandbox & { endpoints: readonly string[] }) {
Deno.serve(async (req) => {
  const origem = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origem) });
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors(origem), "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json(405, { ok: false, erro: "Método não permitido." });
  if (!ORIGENS.length || (origem && !ORIGENS.includes(origem))) return json(403, { ok: false, erro: "Origem não autorizada." });
  let d;
  try { d = await dependencias("banco", sandbox); } catch (e) {
    console.log(JSON.stringify({ fn: "banco", evento: "configuracao", codigo: e instanceof Error ? e.message.slice(0, 40) : "?" }));
    return json(503, { ok: false, erro: "Conexão com bancos indisponível agora." }); // falha fechada
  }
  const texto = await req.text();
  if (texto.length > 16 * 1024) return json(413, { ok: false, erro: "Confira os dados e tente de novo." });
  let corpo: Record<string, unknown>;
  try { corpo = JSON.parse(texto); if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) throw 0; } catch { return json(400, { ok: false, erro: "Confira os dados e tente de novo." }); }
  const r = await tratarPedido(req.headers.get("authorization"), corpo, d);
  return json(r.status, r.body);
});
}
