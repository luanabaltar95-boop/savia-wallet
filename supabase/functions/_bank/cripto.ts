// =========================================================
// Cifragem autenticada dos tokens (AES-256-GCM, WebCrypto).
// · As chaves vivem SÓ nos secrets da função (SAVIA_BANK_CHAVES), nunca no banco.
//   Formato: "1:<base64 de 32 bytes>,2:<base64 de 32 bytes>"; SAVIA_BANK_CHAVE_ATUAL = versão usada para cifrar.
// · Cada token é amarrado ao seu contexto (AAD = ambiente|provedor|item|pessoa):
//   um token copiado para outra linha/pessoa não decifra.
// · IV aleatório de 12 bytes por cifragem; tag de 128 bits (alteração = erro).
// · Rotação: cifrar sempre com a atual; decifrar com a versão gravada; quem lê
//   um token de versão antiga recifra com a atual (precisaRecifrar).
// =========================================================
export type Cofre = { atual: number; chaves: Map<number, CryptoKey> };
export type Cifrado = { token: string; iv: string; versao: number }; // base64

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const deB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const te = new TextEncoder();

export async function abrirCofre(chavesTexto: string, atualTexto: string): Promise<Cofre> {
  const chaves = new Map<number, CryptoKey>();
  for (const parte of (chavesTexto || "").split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d{1,4}):([A-Za-z0-9+/=]+)$/.exec(parte);
    if (!m) throw new Error("CHAVE_FORMATO");
    const bytes = deB64(m[2]);
    if (bytes.length !== 32) throw new Error("CHAVE_TAMANHO");
    const v = Number(m[1]);
    if (v < 1 || chaves.has(v)) throw new Error("CHAVE_VERSAO");
    chaves.set(v, await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]));
    bytes.fill(0);
  }
  const atual = Number(atualTexto);
  if (!chaves.has(atual)) throw new Error("CHAVE_ATUAL_AUSENTE");
  return { atual, chaves };
}

export const contexto = (c: { ambiente: string; provedor: string; item: string; user: string }) =>
  te.encode(`savia-bank|v1|${c.ambiente}|${c.provedor}|${c.item}|${c.user}`);

export async function cifrar(cofre: Cofre, texto: string, aad: Uint8Array): Promise<Cifrado> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, cofre.chaves.get(cofre.atual)!, te.encode(texto)));
  return { token: b64(ct), iv: b64(iv), versao: cofre.atual };
}

export async function decifrar(cofre: Cofre, c: Cifrado, aad: Uint8Array): Promise<string> {
  const k = cofre.chaves.get(Number(c.versao));
  if (!k) throw new Error("CHAVE_VERSAO_DESCONHECIDA");
  const iv = deB64(c.iv);
  if (iv.length !== 12) throw new Error("IV_INVALIDO");
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, k, deB64(c.token));
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error("TOKEN_INTEGRIDADE"); // chave errada, contexto errado ou bytes alterados
  }
}

export const precisaRecifrar = (cofre: Cofre, c: Cifrado) => Number(c.versao) !== cofre.atual;

export async function sha256Hex(dados: Uint8Array | string): Promise<string> {
  const b = typeof dados === "string" ? te.encode(dados) : dados;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Comparação em tempo constante (hashes em hex)
export function iguaisTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
