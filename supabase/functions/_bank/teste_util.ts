// Utilitários só de teste: chaves fictícias, assinatura de webhook no formato da Plaid.
import { sha256Hex } from "./cripto.ts";
export const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const chaveAleatoria = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
export function igual(a: unknown, b: unknown, m = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); }
export function verdade(c: unknown, m: string) { if (!c) throw new Error(m); }

export async function parDeChaves(kid = "kid-teste-1") {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", par.publicKey) as JsonWebKey;
  return { privada: par.privateKey, jwk: { kid, kty: "EC", crv: "P-256", x: jwk.x!, y: jwk.y!, alg: "ES256", expired_at: null as number | null } };
}
export async function assinar(privada: CryptoKey, kid: string, corpo: Uint8Array, iat: number, alg = "ES256", shaForcado?: string) {
  const te = new TextEncoder();
  const cab = b64url(te.encode(JSON.stringify({ alg, kid, typ: "JWT" })));
  const carga = b64url(te.encode(JSON.stringify({ iat, request_body_sha256: shaForcado ?? await sha256Hex(corpo) })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privada, te.encode(`${cab}.${carga}`)));
  return `${cab}.${carga}.${b64url(sig)}`;
}
