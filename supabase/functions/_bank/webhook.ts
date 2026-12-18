// =========================================================
// Verificação do webhook da Plaid (cabeçalho Plaid-Verification).
// Regras da Plaid: JWT com alg ES256 (qualquer outro = recusa), chave pública
// obtida por kid em /webhook_verification_key/get, iat de no máximo 5 minutos,
// e request_body_sha256 do token igual ao SHA-256 do corpo BRUTO recebido.
// Nada aqui registra o corpo, o token ou a chave.
// =========================================================
import { sha256Hex, iguaisTempoConstante } from "./cripto.ts";

export type ChaveJwk = { kid: string; kty: string; crv: string; x: string; y: string; alg?: string; expired_at?: number | null };
export type BuscarChave = (kid: string) => Promise<ChaveJwk | null>;
export type Veredito = { ok: true; sha: string } | { ok: false; motivo: string };

const deB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(deB64url(s)));
export const IDADE_MAXIMA_S = 5 * 60;

export async function verificarWebhook(jwt: string | null, corpoBruto: Uint8Array, buscarChave: BuscarChave, agoraS: number): Promise<Veredito> {
  if (!jwt || jwt.length > 4096) return { ok: false, motivo: "SEM_ASSINATURA" };
  const partes = jwt.split(".");
  if (partes.length !== 3) return { ok: false, motivo: "FORMATO" };
  let cab: any, carga: any;
  try { cab = json(partes[0]); carga = json(partes[1]); } catch { return { ok: false, motivo: "FORMATO" }; }
  if (cab.alg !== "ES256") return { ok: false, motivo: "ALG" };
  if (typeof cab.kid !== "string" || !cab.kid) return { ok: false, motivo: "KID" };
  const chave = await buscarChave(cab.kid);
  if (!chave || chave.kty !== "EC" || chave.crv !== "P-256") return { ok: false, motivo: "CHAVE" };
  if (chave.expired_at && chave.expired_at <= agoraS) return { ok: false, motivo: "CHAVE_EXPIRADA" };
  let valida = false;
  try {
    const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: chave.x, y: chave.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    valida = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, deB64url(partes[2]), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  } catch { valida = false; }
  if (!valida) return { ok: false, motivo: "ASSINATURA" };
  if (typeof carga.iat !== "number" || agoraS - carga.iat > IDADE_MAXIMA_S || carga.iat - agoraS > 60) return { ok: false, motivo: "IDADE" };
  const sha = await sha256Hex(corpoBruto);
  if (typeof carga.request_body_sha256 !== "string" || !iguaisTempoConstante(carga.request_body_sha256, sha)) return { ok: false, motivo: "CORPO" };
  return { ok: true, sha };
}

// Cache de chaves por kid (memória da instância). Chave expirada é buscada de novo.
export function cacheDeChaves(buscar: (kid: string) => Promise<ChaveJwk | null>): BuscarChave {
  const mem = new Map<string, ChaveJwk>();
  return async (kid) => {
    const c = mem.get(kid);
    if (c && !c.expired_at) return c;
    const nova = await buscar(kid);
    if (nova) mem.set(kid, nova);
    return nova;
  };
}
