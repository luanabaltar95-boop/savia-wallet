// deno test supabase/functions/_bank/unidade.test.ts
import { abrirCofre, cifrar, decifrar, contexto, precisaRecifrar } from "./cripto.ts";
import { verificarWebhook } from "./webhook.ts";
import { configPlaid, clientePlaid, tokenDoAmbiente, ErroConfig } from "./plaid.ts";
import { chaveAleatoria, igual, verdade, parDeChaves, assinar } from "./teste_util.ts";

const ctxA = contexto({ ambiente: "sandbox", provedor: "plaid", item: "item-1", user: "pessoa-a" });
const TOKEN = "access-sandbox-00000000-0000-0000-0000-000000000000";
async function recusa(p: Promise<unknown>, codigo: string, m: string) {
  try { await p; } catch (e) { igual((e as Error).message, codigo, m); return; }
  throw new Error(`${m}: deveria recusar`);
}

Deno.test("cripto: cifra e decifra; texto cifrado não contém o token", async () => {
  const cofre = await abrirCofre(`1:${chaveAleatoria()}`, "1");
  const c = await cifrar(cofre, TOKEN, ctxA);
  verdade(!atob(c.token).includes("access-sandbox"), "token aparece no cifrado");
  igual(await decifrar(cofre, c, ctxA), TOKEN, "volta igual");
  const c2 = await cifrar(cofre, TOKEN, ctxA);
  verdade(c.iv !== c2.iv && c.token !== c2.token, "IV novo a cada cifragem");
});
Deno.test("cripto: alteração de 1 byte, IV ou contexto → recusa (autenticada)", async () => {
  const cofre = await abrirCofre(`1:${chaveAleatoria()}`, "1");
  const c = await cifrar(cofre, TOKEN, ctxA);
  const bytes = Uint8Array.from(atob(c.token), (x) => x.charCodeAt(0)); bytes[3] ^= 1;
  await recusa(decifrar(cofre, { ...c, token: btoa(String.fromCharCode(...bytes)) }, ctxA), "TOKEN_INTEGRIDADE", "byte alterado");
  await recusa(decifrar(cofre, { ...c, iv: btoa("123456789012") }, ctxA), "TOKEN_INTEGRIDADE", "IV trocado");
  await recusa(decifrar(cofre, c, contexto({ ambiente: "sandbox", provedor: "plaid", item: "item-1", user: "pessoa-b" })), "TOKEN_INTEGRIDADE", "token copiado para outra pessoa");
  await recusa(decifrar(cofre, c, contexto({ ambiente: "production", provedor: "plaid", item: "item-1", user: "pessoa-a" })), "TOKEN_INTEGRIDADE", "outro ambiente");
});
Deno.test("cripto: chave errada não decifra; chaves mal formadas recusadas", async () => {
  const c = await cifrar(await abrirCofre(`1:${chaveAleatoria()}`, "1"), TOKEN, ctxA);
  await recusa(decifrar(await abrirCofre(`1:${chaveAleatoria()}`, "1"), c, ctxA), "TOKEN_INTEGRIDADE", "outra chave");
  await recusa(abrirCofre("1:" + btoa("curta"), "1"), "CHAVE_TAMANHO", "chave curta");
  await recusa(abrirCofre(`1:${chaveAleatoria()}`, "2"), "CHAVE_ATUAL_AUSENTE", "atual inexistente");
  await recusa(abrirCofre("", "1"), "CHAVE_ATUAL_AUSENTE", "sem chave");
  await recusa(abrirCofre(`1:${chaveAleatoria()},1:${chaveAleatoria()}`, "1"), "CHAVE_VERSAO", "versão repetida");
});
Deno.test("cripto: rotação — versão antiga decifra e é marcada para recifrar", async () => {
  const k1 = chaveAleatoria(), k2 = chaveAleatoria();
  const velho = await abrirCofre(`1:${k1}`, "1"), novo = await abrirCofre(`1:${k1},2:${k2}`, "2");
  const c = await cifrar(velho, TOKEN, ctxA);
  igual(await decifrar(novo, c, ctxA), TOKEN, "decifra com a versão gravada");
  verdade(precisaRecifrar(novo, c), "precisa recifrar");
  const c2 = await cifrar(novo, TOKEN, ctxA);
  igual(c2.versao, 2, "cifra com a atual");
  await recusa(decifrar(velho, c2, ctxA), "CHAVE_VERSAO_DESCONHECIDA", "cofre antigo não conhece a versão 2");
});

Deno.test("webhook: assinatura válida passa; ES256, idade, corpo e chave são conferidos", async () => {
  const { privada, jwk } = await parDeChaves();
  const outro = await parDeChaves();
  const buscar = async (kid: string) => (kid === jwk.kid ? jwk : null);
  const corpo = new TextEncoder().encode('{"webhook_type":"TRANSACTIONS","webhook_code":"SYNC_UPDATES_AVAILABLE","item_id":"x"}');
  const agora = 1_800_000_000;
  igual((await verificarWebhook(await assinar(privada, jwk.kid, corpo, agora - 10), corpo, buscar, agora)).ok, true, "válido");
  const casos: [string, Promise<string | null>, Uint8Array][] = [
    ["ALG", assinar(privada, jwk.kid, corpo, agora, "HS256"), corpo],
    ["IDADE", assinar(privada, jwk.kid, corpo, agora - 301), corpo],
    ["CORPO", assinar(privada, jwk.kid, corpo, agora), new TextEncoder().encode('{"webhook_type":"TRANSACTIONS","webhook_code":"SYNC_UPDATES_AVAILABLE","item_id":"y"}')],
    ["ASSINATURA", assinar(outro.privada, jwk.kid, corpo, agora), corpo],
    ["CHAVE", assinar(privada, "kid-desconhecido", corpo, agora), corpo],
    ["SEM_ASSINATURA", Promise.resolve(null), corpo],
    ["FORMATO", Promise.resolve("a.b"), corpo],
  ];
  for (const [motivo, jwt, c] of casos) {
    const v = await verificarWebhook(await jwt, c, buscar, agora);
    igual(v.ok ? "ok" : (v as { motivo: string }).motivo, motivo, motivo);
  }
  const expirada = { ...jwk, expired_at: agora - 1 };
  const v = await verificarWebhook(await assinar(privada, jwk.kid, corpo, agora), corpo, async () => expirada, agora);
  igual(v.ok ? "ok" : (v as { motivo: string }).motivo, "CHAVE_EXPIRADA", "chave expirada");
});

Deno.test("plaid: só Sandbox; Production recusado; sem troca automática", () => {
  const base: Record<string, string> = { PLAID_CLIENT_ID: "0123456789abcdef01234567", PLAID_SECRET: "s".repeat(30) };
  const cfg = (e: Record<string, string>) => configPlaid((k) => ({ ...base, ...e })[k] || "");
  igual(cfg({ PLAID_ENV: "sandbox" }).url, "https://sandbox.plaid.com", "sandbox");
  for (const [env, codigo] of [["production", "PRODUCAO_BLOQUEADA"], ["development", "AMBIENTE_INVALIDO"], ["", "AMBIENTE_INVALIDO"], ["Sandbox", "AMBIENTE_INVALIDO"]]) {
    try { cfg({ PLAID_ENV: env }); throw new Error("passou"); } catch (e) { verdade(e instanceof ErroConfig && e.message === codigo, `PLAID_ENV=${env} → ${codigo}`); }
  }
  try { configPlaid((k) => (k === "PLAID_ENV" ? "sandbox" : "")); throw new Error("passou"); } catch (e) { igual((e as Error).message, "CREDENCIAIS_AUSENTES", "sem credenciais"); }
  igual(cfg({ PLAID_ENV: "sandbox", SAVIA_PLAID_URL_TESTE: "https://production.plaid.com" }).url, "https://sandbox.plaid.com", "URL de teste só local");
  verdade(tokenDoAmbiente("access-sandbox-1", "sandbox") && !tokenDoAmbiente("access-production-1", "sandbox"), "prefixo do token");
});
Deno.test("plaid: endpoints de movimentar dinheiro não existem no cliente", async () => {
  let chamadas = 0;
  const c = clientePlaid({ ambiente: "sandbox", url: "http://127.0.0.1:1", clientId: "x", secret: "y" }, (() => { chamadas++; return Promise.reject(); }) as typeof fetch);
  for (const p of ["/transfer/create", "/auth/get", "/payment_initiation/payment/create", "/processor/token/create", "/signal/evaluate", "/identity/get"]) {
    try { await c(p, {}); throw new Error("passou"); } catch (e) { verdade(e instanceof ErroConfig, `${p} recusado`); }
  }
  igual(chamadas, 0, "nenhuma chamada de rede");
});

Deno.test("B6.2: cliente de produção não alcança endpoints de teste; extras só valem no Sandbox", async () => {
  let chamadas = 0;
  const falso = (() => { chamadas++; return Promise.reject(); }) as typeof fetch;
  const prod = clientePlaid({ ambiente: "sandbox", url: "http://127.0.0.1:1", clientId: "x", secret: "y" }, falso);
  for (const p of ["/sandbox/public_token/create", "/sandbox/transactions/create", "/sandbox/item/fire_webhook", "/transactions/refresh"]) {
    try { await prod(p, {}); throw new Error("passou"); } catch (e) { verdade(e instanceof ErroConfig, `${p} recusado sem extras`); }
  }
  // extras que não são de teste são ignorados (não abrem /transfer/create)
  const teste = clientePlaid({ ambiente: "sandbox", url: "http://127.0.0.1:1", clientId: "x", secret: "y" }, falso, ["/sandbox/transactions/create", "/transfer/create"]);
  try { await teste("/transfer/create", {}); throw new Error("passou"); } catch (e) { verdade(e instanceof ErroConfig, "extra que não é de teste continua recusado"); }
  // fora do sandbox, extras não valem (cfg forçado só para o teste)
  const outro = clientePlaid({ ambiente: "production" as "sandbox", url: "http://127.0.0.1:1", clientId: "x", secret: "y" }, falso, ["/sandbox/transactions/create"]);
  try { await outro("/sandbox/transactions/create", {}); throw new Error("passou"); } catch (e) { verdade(e instanceof ErroConfig, "fora do sandbox recusado"); }
  igual(chamadas, 0, "nenhuma chamada de rede");
});
