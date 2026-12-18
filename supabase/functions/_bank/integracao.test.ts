// =========================================================
// Bank Connect B3 — teste ponta a ponta SEM rede externa:
// funções reais (logica.ts) + banco real (Postgres local com 0001–0014, via PostgREST, como no Supabase)
// + Plaid simulada local. Duas pessoas fictícias (X e Y). Rodar: bash tests/bank/funcoes.sh
// =========================================================
import { tratarPedido, tratarWebhook, LIMITES, type Deps } from "./logica.ts";
import { abrirCofre } from "./cripto.ts";
import { clientePlaid, configPlaid } from "./plaid.ts";
import { rpcServico } from "./servidor.ts";
import { PlaidSimulada, tx } from "./plaid_simulada.ts";
import { ferramentasSandbox, ENDPOINTS_SANDBOX } from "./sandbox.ts";
import { igual, verdade, chaveAleatoria, parDeChaves, assinar, b64url } from "./teste_util.ts";

const API = Deno.env.get("API") || "http://127.0.0.1:3999";
const SEGREDO = Deno.env.get("SEGREDO") || "segredo-de-teste-local-com-32-caracteres!!";
const X = "c0c0c0c0-0000-4000-8000-00000000000a", Y = "c1c1c1c1-0000-4000-8000-00000000000b";
const SESSOES: Record<string, string> = { "Bearer sessao-x": X, "Bearer sessao-y": Y };

async function q(sql: string): Promise<string> {
  const r = await new Deno.Command("psql", { args: ["-qtA", "-d", "savia_rls", "-U", "postgres", "-c", sql], stdout: "piped", stderr: "piped" }).output();
  if (!r.success) throw new Error(new TextDecoder().decode(r.stderr));
  return new TextDecoder().decode(r.stdout).trim();
}
async function jwtServico() {
  const te = new TextEncoder();
  const h = b64url(te.encode(JSON.stringify({ alg: "HS256", typ: "JWT" }))), p = b64url(te.encode(JSON.stringify({ role: "service_role" })));
  const k = await crypto.subtle.importKey("raw", te.encode(SEGREDO), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${h}.${p}.${b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode(`${h}.${p}`))))}`;
}

const plaid = new PlaidSimulada();
plaid.iniciar();
const logs: string[] = [];
const K1 = chaveAleatoria(), K2 = chaveAleatoria();
const servico = await jwtServico();
// Pacote de TESTE (banco-teste): com as ferramentas do Sandbox. `producao: true` = pacote de produção (sem elas).
async function deps(chaves = `1:${K1}`, atual = "1", producao = false): Promise<Deps> {
  const cfg = configPlaid((k) => ({ PLAID_ENV: "sandbox", SAVIA_BANK_PROJETO: "teste", PLAID_CLIENT_ID: plaid.credenciais.id, PLAID_SECRET: plaid.credenciais.secret, SAVIA_PLAID_URL_TESTE: plaid.url } as Record<string, string>)[k] || "");
  return {
    ambiente: "sandbox", plaid: clientePlaid(cfg, fetch, producao ? [] : ENDPOINTS_SANDBOX), cofre: await abrirCofre(chaves, atual), rpc: rpcServico(API, servico),
    ...(producao ? {} : { sandbox: ferramentasSandbox }),
    usuario: async (a) => (a ? SESSOES[a] || null : null), webhookUrl: "https://teste.local/functions/v1/banco-webhook", redirectUri: null,
    log: (e) => logs.push(JSON.stringify(e)), agora: () => Date.now(),
  };
}
let d = await deps();
const pedir = (quem: string | null, corpo: Record<string, unknown>) => tratarPedido(quem ? `Bearer sessao-${quem}` : null, corpo, d);
const limpar = async () => { await q("truncate bank_privado.limites"); };

await q(`insert into auth.users (id, email) values ('${X}', 'func-x@teste.local'), ('${Y}', 'func-y@teste.local') on conflict do nothing;
  delete from bank_conexoes where user_id in ('${X}', '${Y}'); truncate bank_privado.limites, bank_privado.webhooks;
  insert into bank_privado.liberacoes (user_id) values ('${X}'), ('${Y}') on conflict do nothing;`);
let cxX = "", cxY = "", cxN = "";
const itemN = async () => plaid.itens.get(await q(`select id_externo from bank_conexoes where id = '${cxN}'`))!;

Deno.test({ name: "1. sem sessão ou sessão inválida → 401, sem tocar na Plaid", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const antes = plaid.chamadas.length;
  igual((await pedir(null, { acao: "criar_link" })).status, 401, "sem sessão");
  igual((await tratarPedido("Bearer sessao-falsa", { acao: "sincronizar", conexao: crypto.randomUUID() }, d)).status, 401, "sessão inválida");
  igual((await pedir("x", { acao: "transferir" })).status, 400, "ação inexistente");
  igual(plaid.chamadas.length, antes, "nenhuma chamada à Plaid");
} });

Deno.test({ name: "2. criar link: só leitura (transactions + liabilities), webhook, sem produtos de pagamento", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const r = await pedir("x", { acao: "criar_link" });
  igual(r.status, 200, "status");
  verdade(String(r.body.link_token).startsWith("link-sandbox-"), "link token");
  const c = plaid.chamadasDe("/link/token/create").at(-1)!.corpo;
  igual(c.products, ["transactions"], "produtos"); igual(c.optional_products, ["liabilities"], "opcionais");
  igual(c.user.client_user_id, X, "usuário da sessão"); igual(c.country_codes, ["US"], "EUA");
  verdade(!JSON.stringify(c).match(/auth|transfer|payment|signal|identity/), "nenhum produto além de leitura");
} });

Deno.test({ name: "3. conectar (Sandbox): conexão, contas, transações e cartão gravados; token só cifrado", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const r = await pedir("x", { acao: "sandbox_simular" });
  igual(r.status, 201, "status"); cxX = String(r.body.conexao);
  verdade(!JSON.stringify(r.body).includes("access-sandbox"), "resposta sem token");
  igual(await q(`select ambiente || '|' || status || '|' || instituicao_id from bank_conexoes where id = '${cxX}'`), "sandbox|ativa|ins_109508", "conexão");
  igual(await q(`select count(*) from bank_contas where conexao_id = '${cxX}'`), "3", "3 contas");
  igual(await q(`select count(*) from bank_transacoes where conexao_id = '${cxX}'`), "3", "3 transações (2 páginas)");
  igual(await q(`select valor from bank_transacoes where id_externo = 't1-1'`), "1100.00", "sinal da Savia: + entrou");
  igual(await q(`select divida || '|' || coalesce(saldo_atual::text, 'null') from bank_contas where id_externo = 'cc-1'`), "410.00|null", "cartão = dívida");
  igual(await q(`select coalesce(saldo_atual::text, 'null') from bank_contas where id_externo = 'sav-1'`), "null", "saldo desconhecido continua null");
  igual(await q(`select minimo || '|' || vencimento from bank_passivos p join bank_contas c on c.id = p.conta_id where c.id_externo = 'cc-1'`), "25.00|2026-12-23", "passivos");
  igual(await q(`select position(convert_to('access-sandbox', 'UTF8') in token_cifrado) from bank_privado.segredos where conexao_id = '${cxX}'`), "0", "token cifrado no banco");
  igual(await q(`select count(*) from information_schema.columns where table_name = 'bank_transacoes' and column_name in ('location', 'payment_meta', 'endereco')`), "0", "sem dados desnecessários");
  const rY = await pedir("y", { acao: "sandbox_simular" }); cxY = String(rY.body.conexao);
  igual(rY.status, 201, "Y conecta o próprio banco");
} });

Deno.test({ name: "4. public_token de outro ambiente é recusado antes da Plaid; conexão duplicada não fica", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const antes = plaid.chamadasDe("/item/public_token/exchange").length;
  igual((await pedir("x", { acao: "trocar", public_token: "public-production-abc" })).status, 400, "production recusado");
  igual(plaid.chamadasDe("/item/public_token/exchange").length, antes, "sem troca");
  igual((await pedir("x", { acao: "trocar", public_token: plaid.novoItem(), instituicao_id: "ins_109508" })).body.codigo, "JA_CONECTADO", "pré-checagem");
  const pub = plaid.novoItem(); // Link não informou a instituição: checagem do servidor
  const r = await pedir("x", { acao: "trocar", public_token: pub });
  igual(r.body.codigo, "JA_CONECTADO", "duplicada");
  verdade([...plaid.itens.values()].filter((i) => i.removido).length === 1, "acesso duplicado revogado na Plaid (não fica órfão)");
  igual(await q(`select count(*) from bank_conexoes where user_id = '${X}'`), "1", "uma conexão só");
} });

Deno.test({ name: "5. Y não alcança a conexão de X (nenhuma ação, nenhuma chamada à Plaid)", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const antes = plaid.chamadas.length;
  for (const acao of ["sincronizar", "saldos", "contas", "passivos", "reconectar", "reconectado", "revogar", "desconectar", "sandbox_testar"]) {
    const r = await pedir("y", { acao, conexao: cxX, apagar: true, teste: "webhook" });
    igual(r.status, 404, `Y ${acao}`); igual(r.body.erro, "Conexão não encontrada.", "mesma mensagem de inexistente");
  }
  igual((await pedir("y", { acao: "sincronizar", conexao: crypto.randomUUID() })).body.erro, "Conexão não encontrada.", "id inexistente: mesma resposta");
  igual(plaid.chamadas.length, antes, "nenhuma chamada à Plaid");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "ativa", "conexão de X intacta");
} });

Deno.test({ name: "6. sincronização incremental pelo cursor; repetir não duplica; pendente → confirmada", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).body.semMudanca, true, "nada novo");
  const it = plaid.itens.get("item-sim-1")!;
  it.paginas.push({ added: [tx("t3b-1", "cc-1", 20, "2026-12-16", "MERCADO", false, "t3-1")], modified: [tx("t2-1", "chk-1", 60, "2026-12-14", "PROVEDOR INTERNET")], removed: [] });
  const r = await pedir("x", { acao: "sincronizar", conexao: cxX });
  igual([r.body.novas, r.body.alteradas], [1, 1], "uma nova, uma alterada");
  igual(await q(`select motivo_remocao from bank_transacoes where id_externo = 't3-1'`), "confirmada", "pendente saiu como confirmada");
  igual(await q(`select count(*) from bank_transacoes where conexao_id = '${cxX}' and removida_em is null`), "3", "sem duplicar");
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).body.semMudanca, true, "repetir = nada muda");
  igual(await q(`select cursor from bank_privado.segredos where conexao_id = '${cxX}'`), "cur-3", "cursor guardado");
} });

Deno.test({ name: "7. mudança durante a paginação: recomeça do cursor original, sem pela metade", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = plaid.itens.get("item-sim-1")!;
  it.paginas.push({ added: [tx("t4-1", "chk-1", 10, "2026-12-17", "CAFE")], modified: [], removed: [] }, { added: [tx("t5-1", "chk-1", 12, "2026-12-17", "PADARIA")], modified: [], removed: [{ transaction_id: "t4-1", account_id: "chk-1" }] });
  plaid.mutarNaPagina = 4;
  const r = await pedir("x", { acao: "sincronizar", conexao: cxX });
  igual([r.status, r.body.novas], [200, 2], "aplicou depois de recomeçar");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 't4-1' and motivo_remocao = 'banco'`), "1", "removida pelo banco no mesmo lote");
} });

Deno.test({ name: "8. duas sincronizações ao mesmo tempo: nenhuma duplicação", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  plaid.itens.get("item-sim-1")!.paginas.push({ added: [tx("t6-1", "chk-1", 7, "2026-12-18", "BANCA")], modified: [], removed: [] });
  const rs = await Promise.all([pedir("x", { acao: "sincronizar", conexao: cxX }), pedir("x", { acao: "sincronizar", conexao: cxX })]);
  verdade(rs.every((r) => [200, 202].includes(r.status)), `status ${rs.map((r) => r.status)}`);
  igual(await q(`select count(*) from bank_transacoes where id_externo = 't6-1'`), "1", "uma só");
} });

Deno.test({ name: "9. saldos sob demanda e cartão sem passivos", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  plaid.itens.get("item-sim-1")!.contas[0].balances.current = 222.5;
  igual((await pedir("x", { acao: "saldos", conexao: cxX })).status, 200, "saldos");
  igual(await q(`select saldo_atual from bank_contas where id_externo = 'chk-1'`), "222.50", "saldo atualizado");
  verdade(plaid.chamadasDe("/accounts/balance/get").length === 1, "balance/get só quando pedido");
  plaid.itens.get("item-sim-1")!.erroLiabilities = "NO_LIABILITY_ACCOUNTS";
  igual((await pedir("x", { acao: "passivos", conexao: cxX })).body.passivos, 0, "sem passivos: 0, não erro");
  igual(await q(`select minimo from bank_passivos p join bank_contas c on c.id = p.conta_id where c.id_externo = 'cc-1'`), "25.00", "dado anterior não vira zero");
  plaid.itens.get("item-sim-1")!.erroLiabilities = undefined;
} });

Deno.test({ name: "10. login expirado → reconectar (update mode) → ativa", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  plaid.falhar("/transactions/sync", "ITEM_LOGIN_REQUIRED");
  const r = await pedir("x", { acao: "sincronizar", conexao: cxX });
  igual([r.status, r.body.codigo], [409, "RECONECTAR"], "pede reconexão");
  igual(await q(`select status || '|' || erro_codigo from bank_conexoes where id = '${cxX}'`), "reconectar|ITEM_LOGIN_REQUIRED", "status");
  const l = await pedir("x", { acao: "reconectar", conexao: cxX });
  igual(l.body.modo, "reconectar", "link de reconexão");
  const c = plaid.chamadasDe("/link/token/create").at(-1)!.corpo;
  verdade(c.access_token && !c.products, "update mode: com access_token, sem produtos");
  verdade(!JSON.stringify(l.body).includes("access-sandbox"), "token não sai");
  igual((await pedir("x", { acao: "reconectado", conexao: cxX })).status, 200, "reconectado");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "ativa", "ativa de novo");
  igual(await q(`select count(*) from bank_conexoes where user_id = '${X}'`), "1", "reconectar não cria conexão (nem vaga do Trial)");
} });

Deno.test({ name: "11. banco fora do ar → indisponível; volta sozinho na próxima sincronização", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  plaid.falhar("/transactions/sync", "INSTITUTION_DOWN", 1, "INSTITUTION_ERROR");
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).body.codigo, "INDISPONIVEL", "indisponível");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "indisponivel", "status");
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).status, 200, "tenta de novo");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "ativa", "ativa");
} });

Deno.test({ name: "12. limite de uso por conexão e por pessoa", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  for (let i = 0; i < LIMITES.sincronizar.max; i++) igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).status, 200, `sync ${i}`);
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).status, 429, "passou do limite");
  igual((await pedir("y", { acao: "sincronizar", conexao: cxY })).status, 200, "limite de X não afeta Y");
  await limpar();
} });

Deno.test({ name: "13. webhook: assinado e válido sincroniza; repetido, adulterado, velho, outro ambiente ou item desconhecido não", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const { privada, jwk } = await parDeChaves("kid-sim");
  const dw = { ...d, chave: async (kid: string) => (kid === jwk.kid ? jwk : null) };
  const agora = Math.floor(Date.now() / 1000);
  const enviar = async (obj: unknown, mexer?: (b: Uint8Array) => Uint8Array, iat = agora, alg = "ES256") => {
    const b = new TextEncoder().encode(JSON.stringify(obj));
    const jwt = await assinar(privada, jwk.kid, b, iat, alg);
    const r = await tratarWebhook(jwt, mexer ? mexer(b) : b, dw);
    if (r.depois) await r.depois();
    return r;
  };
  plaid.itens.get("item-sim-1")!.paginas.push({ added: [tx("t7-1", "chk-1", 9, "2026-12-19", "LIVRARIA")], modified: [], removed: [] });
  const w = { webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: "item-sim-1", environment: "sandbox", initial_update_complete: true };
  igual((await enviar(w)).body.recebido, true, "aceito");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 't7-1'`), "1", "sincronizou pelo webhook");
  igual((await enviar(w)).body.repetido, true, "mesmo evento de novo: ignorado");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 't7-1'`), "1", "sem duplicar");
  igual((await enviar({ ...w, x: 1 }, (b) => new TextEncoder().encode(new TextDecoder().decode(b).replace("sandbox", "sandbaz")))).status, 401, "corpo adulterado");
  igual((await enviar({ ...w, x: 2 }, undefined, agora - 600)).status, 401, "assinatura velha");
  igual((await enviar({ ...w, x: 3 }, undefined, agora, "HS256")).status, 401, "algoritmo errado");
  igual((await enviar({ ...w, x: 4, environment: "production" })).body.ignorado, true, "outro ambiente: ignorado");
  igual((await enviar({ ...w, x: 5, item_id: "item-de-ninguem" })).body.ignorado, true, "item desconhecido: ignorado");
  const sem = await tratarWebhook(null, new TextEncoder().encode(JSON.stringify(w)), dw);
  igual(sem.status, 401, "sem assinatura");
} });

Deno.test({ name: "14. webhook de revogação pelo banco: token apagado na hora, conexão não sincroniza mais", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const { privada, jwk } = await parDeChaves("kid-sim-2");
  const dw = { ...d, chave: async () => jwk };
  const b = new TextEncoder().encode(JSON.stringify({ webhook_type: "ITEM", webhook_code: "USER_PERMISSION_REVOKED", item_id: "item-sim-2", environment: "sandbox" }));
  const r = await tratarWebhook(await assinar(privada, jwk.kid, b, Math.floor(Date.now() / 1000)), b, dw);
  await r.depois?.();
  igual(await q(`select status from bank_conexoes where id = '${cxY}'`), "revogada", "revogada");
  igual(await q(`select count(*) from bank_privado.segredos where conexao_id = '${cxY}'`), "0", "token apagado");
  verdade(plaid.itens.get("item-sim-2")!.removido, "acesso também removido na Plaid");
  igual((await pedir("y", { acao: "sincronizar", conexao: cxY })).body.codigo, "RECONECTAR", "não sincroniza");
  igual(await q(`select count(*) from bank_transacoes where conexao_id = '${cxY}'`), "3", "histórico mantido");
  const dz = await pedir("y", { acao: "desconectar", conexao: cxY, apagar: true });
  igual([dz.status, await q(`select status from bank_conexoes where id = '${cxY}'`)], [200, "desconectada"], "pode desconectar e apagar depois");
  igual(await q(`select count(*) from bank_transacoes where conexao_id = '${cxY}'`), "0", "dados apagados a pedido");
} });

Deno.test({ name: "15. rotação de chave: conexão antiga é recifrada com a chave nova no primeiro uso", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  d = await deps(`1:${K1},2:${K2}`, "2");
  igual((await pedir("x", { acao: "contas", conexao: cxX })).status, 200, "usa a conexão");
  igual(await q(`select chave_versao from bank_privado.segredos where conexao_id = '${cxX}'`), "2", "recifrada na versão 2");
  d = await deps(`2:${K2}`, "2"); // chave 1 retirada
  igual((await pedir("x", { acao: "contas", conexao: cxX })).status, 200, "funciona sem a chave antiga");
} });

Deno.test({ name: "16. token copiado para a conexão de outra pessoa não decifra (contexto amarrado)", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const r = await pedir("y", { acao: "sandbox_simular" }); const novaY = String(r.body.conexao);
  await q(`update bank_privado.segredos s set token_cifrado = a.token_cifrado, iv = a.iv, chave_versao = a.chave_versao from bank_privado.segredos a where a.conexao_id = '${cxX}' and s.conexao_id = '${novaY}'`);
  const antes = plaid.chamadas.length;
  const t = await pedir("y", { acao: "sincronizar", conexao: novaY });
  igual([t.status, t.body.erro], [500, "Não consegui concluir agora. Tente de novo."], "recusado com erro genérico");
  igual(plaid.chamadas.length, antes, "token de X nunca chegou à Plaid em nome de Y");
  cxY = novaY;
} });

Deno.test({ name: "17. conexão de outro ambiente nunca é usada", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  await q(`update bank_conexoes set ambiente = 'production' where id = '${cxX}'`);
  const antes = plaid.chamadas.length;
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).body.codigo, "AMBIENTE", "recusado");
  igual(plaid.chamadas.length, antes, "sem chamada à Plaid");
  await q(`update bank_conexoes set ambiente = 'sandbox' where id = '${cxX}'`);
} });

Deno.test({ name: "18. desconectar: Plaid falha → fica desconectando (sem sincronizar); nova tentativa conclui; histórico mantido", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const carteiraAntes = await q(`select count(*) from wallet_carteiras`);
  plaid.falhar("/item/remove", "INTERNAL_SERVER_ERROR", 1, "API_ERROR", 500);
  const r1 = await pedir("x", { acao: "revogar", conexao: cxX });
  igual([r1.status, r1.body.codigo], [502, "REVOGACAO_PENDENTE"], "pendente");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "desconectando", "não sincroniza mais");
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).body.codigo, "RECONECTAR", "sync recusada");
  const r2 = await pedir("x", { acao: "revogar", conexao: cxX });
  igual(r2.body.desconectada, true, "concluída");
  igual(await q(`select status from bank_conexoes where id = '${cxX}'`), "desconectada", "desconectada");
  igual(await q(`select count(*) from bank_privado.segredos where conexao_id = '${cxX}'`), "0", "token e cursor apagados");
  verdade(plaid.itens.get("item-sim-1")!.removido, "acesso revogado na Plaid");
  verdade(Number(await q(`select count(*) from bank_transacoes where conexao_id = '${cxX}'`)) > 0, "revogar mantém o histórico");
  igual(await q(`select count(*) from wallet_carteiras`), carteiraAntes, "carteiras intactas");
  igual((await pedir("x", { acao: "sincronizar", conexao: cxX })).status, 404, "conexão desconectada some para ações");
} });

Deno.test({ name: "20. última sincronização bem-sucedida: registrada mesmo sem novidade; falha não registra", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const r = await pedir("x", { acao: "sandbox_simular" }); cxN = String(r.body.conexao);
  igual(r.status, 201, "nova conexão de X");
  await q(`update bank_conexoes set ultima_sync = '2026-01-01' where id = '${cxN}'`);
  igual((await pedir("x", { acao: "sincronizar", conexao: cxN })).body.semMudanca, true, "sem novidade");
  igual(await q(`select ultima_sync > '2026-12-01' from bank_conexoes where id = '${cxN}'`), "t", "registrada");
  await q(`update bank_conexoes set ultima_sync = '2026-01-01' where id = '${cxN}'`);
  plaid.falhar("/transactions/sync", "INTERNAL_SERVER_ERROR", 1, "API_ERROR", 500);
  igual((await pedir("x", { acao: "sincronizar", conexao: cxN })).status, 502, "falhou");
  igual(await q(`select ultima_sync::date from bank_conexoes where id = '${cxN}'`), "2026-01-01", "falha não conta como sincronização");
} });

Deno.test({ name: "21. recuperação: falha no meio da paginação não grava nada nem avança o cursor; a próxima traz tudo", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  const cursorAntes = await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`);
  const n = it.paginas.length;
  it.paginas.push({ added: [tx(`r1-${n}`, it.contas[0].account_id, 3, "2026-12-20", "A")], modified: [], removed: [] },
    { added: [tx(`r2-${n}`, it.contas[0].account_id, 4, "2026-12-20", "B")], modified: [], removed: [] });
  plaid.falharNaPagina = n + 1;
  igual((await pedir("x", { acao: "sincronizar", conexao: cxN })).status, 502, "falhou na 2ª página");
  igual(await q(`select count(*) from bank_transacoes where id_externo in ('r1-${n}', 'r2-${n}')`), "0", "nada pela metade (nem a 1ª página)");
  igual(await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`), cursorAntes, "cursor não avançou");
  const r = await pedir("x", { acao: "sincronizar", conexao: cxN });
  igual([r.status, r.body.novas], [200, 2], "recuperou as duas páginas");
} });

Deno.test({ name: "22. recuperação: se a gravação falha, o cursor não avança; quando o dado fica válido, entra", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  const cursorAntes = await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`);
  it.paginas.push({ added: [tx("g1", "conta-nova", 5, "2026-12-21", "C"), tx("g2", it.contas[0].account_id, 6, "2026-12-21", "D")], modified: [], removed: [] });
  verdade((await pedir("x", { acao: "sincronizar", conexao: cxN })).status >= 500, "gravação recusada (conta ainda desconhecida)");
  igual(await q(`select count(*) from bank_transacoes where id_externo in ('g1', 'g2')`), "0", "nada gravado");
  igual(await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`), cursorAntes, "cursor não avançou");
  it.contas.push({ account_id: "conta-nova", name: "New Checking", mask: "4444", type: "depository", subtype: "checking", balances: { current: null, available: null, limit: null, iso_currency_code: "USD" } });
  igual((await pedir("x", { acao: "sincronizar", conexao: cxN })).body.novas, 2, "entrou depois");
} });

Deno.test({ name: "23. trava: sincronizações simultâneas — uma executa, a outra pede mais uma volta; nada duplica", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  it.paginas.push({ added: [tx("s1", it.contas[0].account_id, 8, "2026-12-22", "E")], modified: [], removed: [] });
  plaid.atrasoMs = 250;
  const [a, b] = await Promise.all([pedir("x", { acao: "sincronizar", conexao: cxN }), new Promise((r) => setTimeout(r, 60)).then(() => pedir("x", { acao: "sincronizar", conexao: cxN }))]);
  plaid.atrasoMs = 0;
  igual([a.status, b.status], [200, 202], "uma executa, a outra fica em andamento");
  igual(b.body.emAndamento, true, "avisada");
  igual(a.body.voltas, 2, "a primeira fez mais uma volta pelo pedido da segunda");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 's1'`), "1", "sem duplicar");
  igual(await q(`select count(*) from bank_privado.travas`), "0", "trava solta no fim");
} });

Deno.test({ name: "24. alterações do banco não apagam decisões da pessoa (conciliação fica, pede revisão; carteira intacta)", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  const carteira = await q(`select coalesce(md5(string_agg(dados::text, '|' order by user_id)), '-') from wallet_carteiras`);
  const txId = await q(`select id from bank_transacoes where id_externo = 'g2'`);
  await q(`select set_config('request.jwt.claims', '{"sub":"${X}","role":"authenticated"}', false); set role authenticated;
    select bank_conciliar('${txId}', 'gasto', null, null, null, '{}'); reset role;`);
  const ext = await q(`select id_externo from bank_transacoes where id = '${txId}'`);
  it.paginas.push({ added: [], modified: [tx(ext, it.contas[0].account_id, 33, "2026-12-20", "A")], removed: [] });
  await pedir("x", { acao: "sincronizar", conexao: cxN });
  igual(await q(`select revisar || '|' || valor from bank_transacoes where id = '${txId}'`), "true|-33.00", "valor novo + marcada para revisão");
  it.paginas.push({ added: [], modified: [], removed: [{ transaction_id: ext, account_id: it.contas[0].account_id }] });
  await pedir("x", { acao: "sincronizar", conexao: cxN });
  igual(await q(`select motivo_remocao || '|' || revisar from bank_transacoes where id = '${txId}'`), "banco|true", "removida pelo banco, pede revisão");
  igual(await q(`select count(*) from bank_conciliacoes where transacao_id = '${txId}' and desfeita_em is null`), "1", "decisão da pessoa preservada");
  igual(await q(`select coalesce(md5(string_agg(dados::text, '|' order by user_id)), '-') from wallet_carteiras`), carteira, "nenhuma carteira mudou");
} });

Deno.test({ name: "25. cobertura priorizada: Citi e Chase no catálogo, com OAuth e produtos", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const r = await pedir("x", { acao: "instituicoes" });
  igual(r.status, 200, "status");
  const l = r.body.instituicoes as any[];
  igual(l.map((i) => i.busca), ["Citi", "Chase"], "ordem de prioridade");
  verdade(l.every((i) => i.oauth && i.transacoes && typeof i.cartoes === "boolean"), "OAuth e produtos informados");
  verdade(plaid.chamadasDe("/institutions/search").every((c) => c.corpo.country_codes[0] === "US"), "só EUA");
} });

Deno.test({ name: "26. sincronização que estoura o prazo da trava não grava nada nem solta a trava de outra", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  it.paginas.push({ added: [tx("lenta-1", it.contas[0].account_id, 11, "2026-12-23", "F")], modified: [], removed: [] });
  const dCurta: Deps = { ...d, travaSegundos: 1 };
  plaid.atrasoUmaVezMs = 1600; // A pega a trava (1 s) e fica presa na Plaid
  const pA = tratarPedido("Bearer sessao-x", { acao: "sincronizar", conexao: cxN }, dCurta);
  await new Promise((r) => setTimeout(r, 1250)); // trava de A expirou
  const b = await tratarPedido("Bearer sessao-x", { acao: "sincronizar", conexao: cxN }, dCurta);
  igual([b.status, b.body.novas], [200, 1], "B pegou a trava vencida e gravou");
  const cursorB = await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`);
  const a = await pA;
  igual([a.status, a.body.codigo], [409, "OCUPADO"], "A perdeu a trava e parou");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 'lenta-1'`), "1", "sem duplicar");
  igual(await q(`select cursor from bank_privado.segredos where conexao_id = '${cxN}'`), cursorB, "cursor é o de B (A não regravou)");
  igual(await q(`select count(*) from bank_privado.travas`), "0", "travas limpas");
} });

Deno.test({ name: "27. saldo mais novo (\"saldo agora\") não é trocado pelo de uma sincronização mais velha", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  it.contas[0].balances.current = 110;
  it.paginas.push({ added: [tx("velha-1", it.contas[0].account_id, 2, "2026-12-24", "G")], modified: [], removed: [] });
  plaid.atrasoUmaVezMs = 500; // a resposta da sincronização já saiu com saldo 110
  const pS = pedir("x", { acao: "sincronizar", conexao: cxN });
  await new Promise((r) => setTimeout(r, 150));
  it.contas[0].balances.current = 999;
  igual((await pedir("x", { acao: "saldos", conexao: cxN })).status, 200, "saldo agora");
  igual((await pS).body.novas, 1, "sincronização gravou as transações");
  igual(await q(`select saldo_atual from bank_contas where id_externo = '${it.contas[0].account_id}' and conexao_id = '${cxN}'`), "999.00", "saldo novo preservado");
} });

Deno.test({ name: "28. desconexão só apaga o token quando a Plaid confirma a revogação", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const it = await itemN();
  plaid.removerSemEfeito = true;
  const r1 = await pedir("x", { acao: "revogar", conexao: cxN });
  igual([r1.status, r1.body.codigo], [502, "REVOGACAO_PENDENTE"], "Plaid respondeu mas o acesso continua: não confirma");
  igual(await q(`select count(*) from bank_privado.segredos where conexao_id = '${cxN}'`), "1", "token mantido para tentar de novo");
  igual(await q(`select status from bank_conexoes where id = '${cxN}'`), "desconectando", "sem sincronizar");
  plaid.removerSemEfeito = false;
  const r2 = await pedir("x", { acao: "revogar", conexao: cxN });
  igual([r2.status, r2.body.revogadaNaPlaid], [200, true], "confirmada");
  verdade(it.removido, "acesso removido na Plaid");
  const ultimo = plaid.chamadas.filter((c) => c.caminho === "/item/get").at(-1);
  verdade(ultimo && ultimo.corpo.access_token === it.token, "conferiu com /item/get depois de remover");
  igual(await q(`select count(*) from bank_privado.segredos where conexao_id = '${cxN}'`), "0", "token local apagado");
} });

Deno.test({ name: "29. B5.1 (só Sandbox): transações de teste por cenário fixo; texto livre e valor fora do limite recusados; Y não usa a conexão de X", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  // conexão nova com o usuário dinâmico da Plaid (outra instituição de teste)
  const n0 = plaid.chamadas.length;
  const nova = await pedir("x", { acao: "sandbox_simular", dinamico: true });
  verdade(nova.status < 300, "conectou o dinâmico");
  const pt = plaid.chamadas.slice(n0).find((x) => x.caminho === "/sandbox/public_token/create")!;
  igual([pt.corpo.institution_id, pt.corpo.options.override_username], ["ins_109511", "user_transactions_dynamic"], "usuário dinâmico");
  const cxD = String(nova.body.conexao);
  const antes = plaid.chamadas.length;
  const r = await pedir("x", { acao: "sandbox_transacoes", conexao: cxD, transacoes: [{ cenario: "devolvido", valor: 120, diasAtras: 1 }, { cenario: "reembolso", valor: 30 }] });
  igual([r.status, r.body.criadas], [200, 2], "criadas");
  const c = plaid.chamadas.slice(antes).find((x) => x.caminho === "/sandbox/transactions/create")!;
  igual(c.corpo.transactions.map((t: any) => [t.amount, t.description]), [[-120, "RETURNED PAYMENT SAVIA TESTE"], [-30, "SAVIA TESTE LOJA REFUND"]], "cenários fixos, sinal da Plaid");
  igual((await pedir("x", { acao: "sandbox_transacoes", conexao: cxD, transacoes: [{ cenario: "<script>", valor: 1 }] })).status, 400, "cenário desconhecido");
  igual((await pedir("x", { acao: "sandbox_transacoes", conexao: cxD, transacoes: [{ cenario: "compra", valor: 999999 }] })).status, 400, "valor fora do limite");
  igual((await pedir("y", { acao: "sandbox_transacoes", conexao: cxD, transacoes: [{ cenario: "compra", valor: 1 }] })).status, 404, "Y não alcança X");
  igual((await pedir("x", { acao: "sandbox_refresh", conexao: cxD })).status, 200, "refresh");
  // a sincronização traz as transações criadas (devolvido entra como crédito)
  await pedir("x", { acao: "sincronizar", conexao: cxD });
  igual(await q(`select string_agg(valor::text, ',' order by valor) from bank_transacoes where conexao_id = '${cxD}' and descricao like '%SAVIA TESTE%'`), "30.00,120.00", "chegaram pela sincronização");
} });

Deno.test({ name: "30. B6.2: pacote de produção (sem ferramentas) — nenhuma ação sandbox_* existe e nenhuma chamada de teste chega à Plaid", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const dp = await deps(`1:${K1}`, "1", true);
  const antes = plaid.chamadas.length;
  for (const corpo of [{ acao: "sandbox_simular" }, { acao: "sandbox_simular", dinamico: true }, { acao: "sandbox_testar", conexao: cxX, teste: "reset_login" },
    { acao: "sandbox_transacoes", conexao: cxX, transacoes: [{ cenario: "compra", valor: 1 }] }, { acao: "sandbox_refresh", conexao: cxX }]) {
    const r = await tratarPedido("Bearer sessao-x", corpo, dp);
    igual([r.status, r.body.ok], [400, false], `${corpo.acao} inexistente no pacote de produção`);
  }
  igual(plaid.chamadas.length, antes, "nenhuma chamada à Plaid");
  verdade(!plaid.chamadas.some((c) => c.caminho.startsWith("/sandbox/") || c.caminho === "/transactions/refresh") || antes > 0, "nada de teste");
} });

Deno.test({ name: "31. B6.4: pessoa sem liberação recebe 403 em toda ação, sem nenhuma chamada à Plaid", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  await q(`delete from bank_privado.liberacoes where user_id = '${Y}'`);
  const antes = plaid.chamadas.length;
  for (const corpo of [{ acao: "criar_link" }, { acao: "instituicoes" }, { acao: "sincronizar", conexao: cxY || crypto.randomUUID() }, { acao: "saldos", conexao: cxY || crypto.randomUUID() }]) {
    const r = await pedir("y", corpo);
    igual([r.status, r.body.codigo], [403, "NAO_LIBERADO"], `${corpo.acao} bloqueado`);
  }
  igual(plaid.chamadas.length, antes, "nenhuma chamada à Plaid");
  verdade((await pedir("x", { acao: "criar_link" })).status < 400, "X liberada continua funcionando");
  await q(`insert into bank_privado.liberacoes (user_id) values ('${Y}') on conflict do nothing`);
} });

// ---------- 0017: controle de novas conexões (vagas do Trial) ----------
const fecharReservas = () => q(`update bank_privado.vagas set estado = 'cancelada', resolvida_em = now(), motivo = 'teste' where user_id in ('${X}', '${Y}') and estado = 'reservada'`);
const vagaDe = (id: string) => q(`select estado from bank_privado.vagas where id = '${id}'`);

Deno.test({ name: "32. 0017: criar link reserva vaga; segunda aba recusada; Link sem conexão devolve; Y não cancela a de X", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const a = await pedir("x", { acao: "criar_link" });
  igual(a.status, 200, "primeiro link"); verdade(typeof a.body.vaga === "string", "resposta traz a vaga (id, sem token)");
  igual(await vagaDe(String(a.body.vaga)), "reservada", "vaga reservada");
  const antes = plaid.chamadasDe("/link/token/create").length;
  const b = await pedir("x", { acao: "criar_link" });
  igual([b.status, b.body.codigo], [409, "EM_ANDAMENTO"], "segunda aba ao mesmo tempo");
  igual(plaid.chamadasDe("/link/token/create").length, antes, "sem link_token novo na Plaid");
  igual((await pedir("y", { acao: "link_saiu", vaga: a.body.vaga })).body.cancelada, false, "Y não cancela a vaga de X");
  plaid.sessaoSemConexao(String(a.body.link_token));
  igual((await pedir("x", { acao: "link_saiu", vaga: a.body.vaga })).body.cancelada, true, "Link fechado e a Plaid confirma sem conexão: vaga volta");
  igual(await vagaDe(String(a.body.vaga)), "cancelada", "cancelada");
  igual((await pedir("x", { acao: "link_saiu", vaga: "nao-e-uuid" })).status, 400, "vaga inválida");
  const c = await pedir("x", { acao: "criar_link" });
  igual(c.status, 200, "depois de fechar, abre de novo"); await fecharReservas();
} });

Deno.test({ name: "33. 0017: sem vaga (limite global ou por pessoa) → SEM_VAGAS antes da Plaid; reconectar não usa vaga", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const usadas = Number(await q(`select count(*) from bank_privado.vagas where ambiente = 'sandbox' and estado in ('reservada', 'consumida')`));
  await q(`update bank_privado.cotas set limite_global = ${usadas} where ambiente = 'sandbox'`);
  try {
  const antes = plaid.chamadasDe("/link/token/create").length;
  const r = await pedir("x", { acao: "criar_link" });
  igual([r.status, r.body.codigo], [409, "SEM_VAGAS"], "limite global atingido");
  igual(plaid.chamadasDe("/link/token/create").length, antes, "nenhum link_token criado");
  const sim = await pedir("x", { acao: "sandbox_simular" });
  igual([sim.status, sim.body.codigo], [409, "SEM_VAGAS"], "troca sem vaga também respeita o limite");
  const viva = await q(`select id from bank_conexoes where user_id = '${X}' and status in ('ativa', 'reconectar', 'indisponivel', 'atualizando') and ambiente = 'sandbox' limit 1`);
  const l = await pedir("x", { acao: "reconectar", conexao: viva });
  igual([l.status, l.body.modo, l.body.vaga ?? null], [200, "reconectar", null], `reconectar (update mode) funciona sem vaga (${l.body.codigo || ""})`);
  await q(`update bank_privado.cotas set limite_global = 1000 where ambiente = 'sandbox'; insert into bank_privado.cotas_pessoa values ('${Y}', 'sandbox', 0) on conflict (user_id, ambiente) do update set limite = 0`);
  igual((await pedir("y", { acao: "criar_link" })).body.codigo, "SEM_VAGAS", "limite individual 0");
  igual((await pedir("x", { acao: "criar_link" })).status, 200, "X continua com vaga");
  } finally {
    await fecharReservas();
    await q(`update bank_privado.cotas set limite_global = 1000 where ambiente = 'sandbox'; delete from bank_privado.cotas_pessoa where user_id = '${Y}'`);
  }
} });

Deno.test({ name: "34. 0017: link_token falhou → vaga não conta; Link concluído → vaga gasta mesmo se a troca falhar", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  plaid.falhar("/link/token/create", "INTERNAL_SERVER_ERROR", 1, "API_ERROR", 500);
  const f = await pedir("x", { acao: "criar_link" });
  verdade(f.status >= 500, `erro da Plaid (${f.status} ${f.body.codigo || ""})`);
  igual(await q(`select estado from bank_privado.vagas where user_id = '${X}' order by criada_em desc limit 1`), "link_falhou", "vaga devolvida (link_falhou)");
  const a = await pedir("x", { acao: "criar_link" });
  plaid.falhar("/item/public_token/exchange", "INVALID_PUBLIC_TOKEN", 1, "INVALID_INPUT", 400);
  const t = await pedir("x", { acao: "trocar", public_token: plaid.novoItem("ins_teste_vaga"), vaga: a.body.vaga });
  verdade(t.status >= 400, "troca falhou");
  igual(await vagaDe(String(a.body.vaga)), "consumida", "vaga gasta: o Item já existia na Plaid");
  igual((await pedir("x", { acao: "link_saiu", vaga: a.body.vaga })).body.cancelada, false, "vaga gasta não volta");
  igual(await q(`select string_agg(evento, ',' order by id) from bank_privado.vagas_eventos where vaga_id = '${a.body.vaga}'`), "reservada,link_criado,consumida,troca_falhou", "registro da tentativa");
} });

Deno.test({ name: "35. 0017: conexão concluída com vaga → registrada; repetir a mesma vaga não gasta outra", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const a = await pedir("y", { acao: "criar_link" });
  const consumidas = await q(`select count(*) from bank_privado.vagas where estado = 'consumida'`);
  const t = await pedir("y", { acao: "trocar", public_token: plaid.novoItem("ins_teste_vaga2"), vaga: a.body.vaga });
  igual(t.status, 201, `conectado (${t.body.codigo || ""} ${t.body.erro || ""})`);
  igual(await vagaDe(String(a.body.vaga)), "consumida", "vaga gasta");
  igual(Number(await q(`select count(*) from bank_privado.vagas where estado = 'consumida'`)), Number(consumidas) + 1, "uma vaga a mais");
  const r = await pedir("y", { acao: "trocar", public_token: plaid.novoItem("ins_teste_vaga3"), vaga: a.body.vaga });
  igual(Number(await q(`select count(*) from bank_privado.vagas where estado = 'consumida'`)), Number(consumidas) + 1, "mesma vaga repetida não conta de novo (${r.status})");
  igual((await pedir("x", { acao: "trocar", public_token: plaid.novoItem("ins_x"), vaga: a.body.vaga })).body.codigo, "SEM_VAGAS", "X não usa a vaga de Y");
  igual(await q(`select string_agg(distinct evento, ',' order by evento) from bank_privado.vagas_eventos where vaga_id = '${a.body.vaga}'`), "conexao_registrada,consumida,link_criado,reservada", "registro do sucesso");
} });

Deno.test({ name: "36. 0017: o aviso do navegador sozinho não devolve vaga; a Plaid confirmando sem conexão devolve", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const a = await pedir("x", { acao: "criar_link" });
  const s1 = await pedir("x", { acao: "link_saiu", vaga: a.body.vaga });
  igual([s1.body.cancelada, s1.body.situacao], [false, "sem_confirmacao"], "Plaid sem dados da sessão: vaga continua reservada");
  igual(await vagaDe(String(a.body.vaga)), "reservada", "reservada (conta)");
  const c1 = await pedir("x", { acao: "conferir_vagas" });
  igual((c1.body.vagas as any)?.[0]?.situacao, "sem_confirmacao", "ao abrir a página: continua sem confirmação");
  plaid.falhar("/link/token/get", "INTERNAL_SERVER_ERROR", 1, "API_ERROR", 500);
  igual((await pedir("x", { acao: "link_saiu", vaga: a.body.vaga })).body.cancelada, false, "Plaid fora do ar: não devolve");
  plaid.sessaoSemConexao(String(a.body.link_token));
  const c2 = await pedir("x", { acao: "conferir_vagas" });
  igual((c2.body.vagas as any)?.[0]?.situacao, "plaid_confirmou_sem_conexao", "Plaid confirma: sessão terminou sem conexão");
  igual(await vagaDe(String(a.body.vaga)), "cancelada", "vaga devolvida");
} });

Deno.test({ name: "37. 0017: aba fechada / internet caiu depois de concluir o Link → o servidor conclui a conexão pela Plaid", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const a = await pedir("x", { acao: "criar_link" });
  plaid.sessaoConcluida(String(a.body.link_token), plaid.novoItem("ins_aba_fechada"), "ins_aba_fechada");
  const c = await pedir("x", { acao: "conferir_vagas" });
  igual([(c.body.vagas as any)?.[0]?.situacao, (c.body.vagas as any)?.[0]?.status], ["concluida_pelo_servidor", 201], "concluída pelo servidor");
  igual(await vagaDe(String(a.body.vaga)), "consumida", "vaga gasta");
  igual(await q(`select count(*) from bank_conexoes where user_id = '${X}' and instituicao_id = 'ins_aba_fechada'`), "1", "conexão registrada");
  igual(((await pedir("x", { acao: "conferir_vagas" })).body.vagas as any[]).length, 0, "nada mais pendente");
} });

Deno.test({ name: "38. 0017: navegador diz 'fechou sem conexão' mas a Plaid mostra a conexão → vaga NÃO volta; conexão concluída", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const a = await pedir("y", { acao: "criar_link" });
  plaid.sessaoConcluida(String(a.body.link_token), plaid.novoItem("ins_oauth_interrompido"), "ins_oauth_interrompido");
  const s1 = await pedir("y", { acao: "link_saiu", vaga: a.body.vaga });
  igual([s1.body.cancelada, s1.body.situacao], [false, "concluida_pelo_servidor"], "servidor não devolve: conclui");
  igual(await vagaDe(String(a.body.vaga)), "consumida", "vaga consumida continua consumida");
} });

Deno.test({ name: "39. 0017: webhook LINK assinado conclui pelo servidor; sem assinatura, link desconhecido e sessão sem sucesso", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await fecharReservas();
  const { privada, jwk } = await parDeChaves("kid-link");
  const dw = { ...d, chave: async () => jwk };
  const enviar = async (obj: unknown, assinado = true) => {
    const b = new TextEncoder().encode(JSON.stringify(obj));
    return tratarWebhook(assinado ? await assinar(privada, jwk.kid, b, Math.floor(Date.now() / 1000)) : null, b, dw);
  };
  const a = await pedir("x", { acao: "criar_link" });
  const pub = plaid.novoItem("ins_webhook_link");
  igual((await enviar({ webhook_type: "LINK", webhook_code: "ITEM_ADD_RESULT", link_token: a.body.link_token, public_token: pub, environment: "sandbox" }, false)).status, 401, "sem assinatura: recusado");
  igual(await vagaDe(String(a.body.vaga)), "reservada", "nada muda sem assinatura");
  const r = await enviar({ webhook_type: "LINK", webhook_code: "ITEM_ADD_RESULT", link_token: a.body.link_token, public_token: pub, environment: "sandbox" });
  igual(r.status, 200, "assinado: aceito");
  igual(await vagaDe(String(a.body.vaga)), "consumida", "vaga gasta pelo servidor");
  igual(await q(`select count(*) from bank_conexoes where user_id = '${X}' and instituicao_id = 'ins_webhook_link'`), "1", "conexão registrada pelo webhook");
  const t = await pedir("x", { acao: "trocar", public_token: pub, vaga: a.body.vaga });
  verdade(t.status >= 400, "navegador chegando depois: mesma conexão não duplica");
  igual(await q(`select count(*) from bank_conexoes where user_id = '${X}' and instituicao_id = 'ins_webhook_link'`), "1", "continua 1");
  igual((await enviar({ webhook_type: "LINK", webhook_code: "ITEM_ADD_RESULT", link_token: "link-sandbox-desconhecido", public_token: plaid.novoItem("ins_z"), environment: "sandbox" })).status, 200, "link desconhecido: ignorado");
  igual(await q(`select count(*) from bank_conexoes where instituicao_id = 'ins_z'`), "0", "nenhuma conexão de link desconhecido");
  const b = await pedir("y", { acao: "criar_link" });
  await enviar({ webhook_type: "LINK", webhook_code: "SESSION_FINISHED", status: "EXITED", link_token: b.body.link_token, environment: "sandbox" });
  igual(await vagaDe(String(b.body.vaga)), "cancelada", "sessão terminou sem sucesso (Plaid): vaga volta");
} });

Deno.test({ name: "40. 0017: nunca Multi-Item Link; link_token guardado só cifrado", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  verdade(plaid.chamadasDe("/link/token/create").every((c) => !c.corpo.enable_multi_item_link), "nenhum link_token com vários Items por sessão");
  verdade(!plaid.multiItem, "Plaid simulada nunca recebeu enable_multi_item_link");
  igual(await q(`select count(*) from bank_privado.vagas where link_cifrado like '%link-sandbox%'`), "0", "link_token não aparece em texto aberto");
  verdade(Number(await q(`select count(*) from bank_privado.vagas where link_cifrado is not null and link_hash ~ '^[0-9a-f]{64}$'`)) > 0, "cifrado + hash gravados");
  igual(await q(`select count(*) from bank_privado.vagas_eventos where detalhe ilike '%link-%' or detalhe ilike '%public-%'`), "0", "registro sem tokens");
} });

// ---------- Bank Connect 002 (0018): avisos que não se perdem e origem do saldo ----------
// conexão ativa de X que existe na Plaid simulada (a cxN dos testes antigos já foi desconectada)
let c2 = "";
const conexao002 = async () => {
  if (c2) return c2;
  for (const l of (await q(`select c.id || '|' || c.id_externo from bank_conexoes c join bank_privado.segredos s on s.conexao_id = c.id where c.user_id = '${X}' and c.status = 'ativa' order by c.criada_em`)).split("\n")) {
    const [id, ext] = l.split("|");
    if (plaid.itens.get(ext)) { c2 = id; break; }
  }
  if (!c2) throw new Error("sem conexão ativa de teste");
  return c2;
};
const item002 = async () => plaid.itens.get(await q(`select id_externo from bank_conexoes where id = '${await conexao002()}'`))!;
const pendentesDe = (cx: string) => q(`select coalesce((select pedidos || '|' || tentativas from bank_privado.sync_pendentes where conexao_id = '${cx}'), '-')`);

Deno.test({ name: "41. 0018: aviso durante outra sincronização vira pedido gravado; a sincronização em curso consome e repete", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await q(`truncate bank_privado.sync_pendentes`);
  const { privada, jwk } = await parDeChaves("kid-002");
  const dw = { ...d, chave: async () => jwk };
  const cxN = await conexao002(); const it = await item002();
  const idItem = await q(`select id_externo from bank_conexoes where id = '${cxN}'`);
  it.paginas.push({ added: [tx("c41-1", it.contas[0].account_id, 4, "2026-12-25", "H")], modified: [], removed: [] });
  plaid.atrasoMs = 300;
  const pA = pedir("x", { acao: "sincronizar", conexao: cxN });
  await new Promise((r) => setTimeout(r, 80));
  it.paginas.push({ added: [tx("c41-2", it.contas[0].account_id, 5, "2026-12-25", "I")], modified: [], removed: [] }); // chegou depois que A leu a 1ª página
  const b = new TextEncoder().encode(JSON.stringify({ webhook_type: "TRANSACTIONS", webhook_code: "SYNC_UPDATES_AVAILABLE", item_id: idItem, environment: "sandbox", n: 41 }));
  const w = await tratarWebhook(await assinar(privada, jwk.kid, b, Math.floor(Date.now() / 1000)), b, dw);
  await w.depois?.();
  plaid.atrasoMs = 0;
  igual(await q(`select resultado from bank_privado.webhooks order by recebido_em desc limit 1`), "PEDIDO_GUARDADO", "resultado honesto (não 'em andamento')");
  const a = await pA;
  igual(a.status, 200, "A terminou");
  verdade(Number(a.body.voltas) >= 2, "A fez outra volta pelo pedido");
  igual(await q(`select count(*) from bank_transacoes where id_externo in ('c41-1','c41-2')`), "2", "as duas chegaram");
  igual(await pendentesDe(cxN), "-", "pedido consumido");
  igual(await q(`select count(*) from bank_privado.travas`), "0", "trava solta");
} });

Deno.test({ name: "42. 0018: falha no meio guarda o pedido; retomada ao abrir a página termina sem duplicar; repetir não faz nada", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await q(`truncate bank_privado.sync_pendentes`);
  const cxN = await conexao002(); const it = await item002();
  it.paginas.push({ added: [tx("c42-1", it.contas[0].account_id, 6, "2026-12-26", "J")], modified: [], removed: [] });
  it.paginas.push({ added: [tx("c42-2", it.contas[0].account_id, 7, "2026-12-26", "K")], modified: [], removed: [] });
  plaid.falhar("/transactions/sync", "INTERNAL_SERVER_ERROR", 1, "API_ERROR", 500);
  const f = await pedir("x", { acao: "sincronizar", conexao: cxN });
  verdade(f.status >= 400, "a sincronização falhou");
  igual(await pendentesDe(cxN), "1|1", "pedido gravado com 1 tentativa");
  igual(await q(`select count(*) from bank_privado.travas`), "0", "trava solta mesmo com falha");
  await q(`update bank_conexoes set status = 'ativa', erro_codigo = null where id = '${cxN}'`);
  const r = await pedir("x", { acao: "retomar" });
  igual(r.status, 200, "retomar");
  igual((r.body.retomadas as any[]).map((x) => x.ok), [true], "retomou a conexão pendente");
  igual(await q(`select count(*) from bank_transacoes where id_externo in ('c42-1','c42-2')`), "2", "tudo chegou");
  igual(await pendentesDe(cxN), "-", "pedido consumido");
  const r2 = await pedir("x", { acao: "retomar" });
  igual((r2.body.retomadas as any[]).length, 0, "nada mais a retomar");
  igual(await q(`select count(*) from bank_transacoes where id_externo in ('c42-1','c42-2')`), "2", "sem duplicar");
  igual((await pedir("y", { acao: "retomar" })).body.retomadas, [], "outra pessoa não retoma conexões de X");
} });

Deno.test({ name: "43. 0018: interrupção (função morreu com a trava) — o pedido fica e é retomado depois que a trava vence", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar(); await q(`truncate bank_privado.sync_pendentes`);
  const cxN = await conexao002(); const it = await item002();
  it.paginas.push({ added: [tx("c43-1", it.contas[0].account_id, 8, "2026-12-27", "L")], modified: [], removed: [] });
  // simula uma função que pegou a trava e morreu: trava vencida + pedido que chegou enquanto ela existia
  await q(`insert into bank_privado.travas (chave, ate, dono) values ('sync:${cxN}', now() - interval '1 second', gen_random_uuid()) on conflict (chave) do update set ate = excluded.ate`);
  await q(`select bank_srv_sync_pedir('${cxN}', 'SYNC_UPDATES_AVAILABLE')`);
  const r = await pedir("x", { acao: "retomar" });
  igual((r.body.retomadas as any[]).map((x) => x.ok), [true], "retomado");
  igual(await q(`select count(*) from bank_transacoes where id_externo = 'c43-1'`), "1", "chegou uma vez");
  igual(await pendentesDe(cxN), "-", "sem pedido");
  igual(await q(`select count(*) from bank_privado.travas`), "0", "trava limpa");
} });

Deno.test({ name: "44. 0018: saldo guarda quando chegou e de onde veio; saldo desconhecido continua vazio (nunca zero)", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await limpar();
  const cxN = await conexao002(); const it = await item002();
  const conta = it.contas[0];
  conta.balances.current = 250; conta.balances.available = null; conta.balances.last_updated_datetime = null;
  it.paginas.push({ added: [tx("c44-1", conta.account_id, 1, "2026-12-28", "M")], modified: [], removed: [] });
  await pedir("x", { acao: "sincronizar", conexao: cxN });
  const linha = await q(`select saldo_atual || '|' || coalesce(saldo_disponivel::text, 'null') || '|' || coalesce(saldo_em::text, 'null') || '|' || saldo_fonte || '|' || (saldo_obtido_em > now() - interval '1 minute')
    from bank_contas where conexao_id = '${cxN}' and id_externo = '${conta.account_id}'`);
  igual(linha, "250.00|null|null|sincronizacao|true", "atual 250, disponível desconhecido, sem data do banco, fonte e hora da Savia");
  igual((await pedir("x", { acao: "saldos", conexao: cxN })).status, 200, "saldo agora");
  igual(await q(`select saldo_fonte from bank_contas where conexao_id = '${cxN}' and id_externo = '${conta.account_id}'`), "tempo_real", "fonte: tempo real");
  conta.balances.available = 250;
} });

Deno.test({ name: "19. logs sem tokens, credenciais, valores, nomes ou ids de pessoa", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const tudo = logs.join("\n");
  verdade(logs.length > 30, "houve logs");
  for (const proibido of ["access-sandbox", "public-sandbox", "link-sandbox", plaid.credenciais.secret, plaid.credenciais.id, X, Y, "1100", "PAYROLL", "MERCADO", "mensagem da plaid", "First Platypus"]) {
    verdade(!tudo.includes(proibido), `log contém ${proibido}`);
  }
  await plaid.parar();
} });
