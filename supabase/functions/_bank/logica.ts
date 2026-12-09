// =========================================================
// Bank Connect — lógica das funções `banco` (pedidos da pessoa) e
// `banco-webhook` (avisos da Plaid). Sem Deno.serve aqui: tudo entra por
// dependências, para testar sem rede.
// Garantias:
//  · toda ação da pessoa exige sessão válida; o dono vem da sessão, nunca do corpo
//  · toda conexão é buscada já filtrada pelo dono; outra pessoa = "não encontrada"
//  · token decifrado só na memória, conferido contra o ambiente, nunca devolvido
//  · conexão de outro ambiente nunca é usada (sem troca automática)
//  · limites de uso por pessoa/conexão/item; respostas de erro genéricas
//  · logs: só ação, evento, código e duração — nada de token, valor, nome ou id de pessoa
// Reaproveita a B1 (normalização Plaid) e a B2/0014 (gravação idempotente no banco).
// =========================================================
import * as normal from "../../../js/integracao/provedores/plaid.js";
import { type Cofre, cifrar, decifrar, contexto, precisaRecifrar } from "./cripto.ts";
import { type Plaid, ErroPlaid, ErroConfig, PRODUTOS, tokenDoAmbiente } from "./plaid.ts";
import { verificarWebhook, type BuscarChave } from "./webhook.ts";

export type Deps = {
  ambiente: "sandbox";
  plaid: Plaid;
  cofre: Cofre;
  rpc: (nome: string, args: Record<string, unknown>) => Promise<any>; // service_role
  usuario: (authorization: string | null) => Promise<string | null>; // Supabase Auth
  webhookUrl: string;
  redirectUri: string | null;
  log: (e: Record<string, unknown>) => void;
  agora: () => number; // ms
  travaSegundos?: number; // só testes reduzem
};
export type Resposta = { status: number; body: Record<string, unknown>; depois?: () => Promise<void> };

export class ErroBanco extends Error { constructor(public codigo: string) { super(codigo); } }

export const MSG = {
  sessao: "Entre de novo para continuar.",
  naoEncontrada: "Conexão não encontrada.",
  limite: "Muitas tentativas. Tente de novo daqui a pouco.",
  dados: "Confira os dados e tente de novo.",
  indisponivel: "O banco não respondeu agora. Tente de novo mais tarde.",
  reconectar: "Este banco precisa ser reconectado.",
  jaConectado: "Este banco já está conectado.",
  ocupado: "Já estou atualizando este banco. Tente de novo em instantes.",
  falha: "Não consegui concluir agora. Tente de novo.",
} as const;

// Limites por hora
export const LIMITES: Record<string, { max: number; por: "pessoa" | "conexao" }> = {
  criar_link: { max: 10, por: "pessoa" }, reconectar: { max: 10, por: "conexao" }, reconectado: { max: 10, por: "conexao" },
  trocar: { max: 5, por: "pessoa" }, contas: { max: 12, por: "conexao" }, sincronizar: { max: 12, por: "conexao" },
  saldos: { max: 6, por: "conexao" }, passivos: { max: 12, por: "conexao" }, revogar: { max: 10, por: "conexao" },
  desconectar: { max: 10, por: "conexao" }, sandbox_simular: { max: 5, por: "pessoa" }, sandbox_transacoes: { max: 10, por: "conexao" }, sandbox_refresh: { max: 10, por: "conexao" }, instituicoes: { max: 5, por: "pessoa" }, sandbox_testar: { max: 10, por: "conexao" },
};
export const LIMITE_PESSOA_HORA = 60;
export const LIMITE_WEBHOOK_ITEM_HORA = 30;
export const ESCOPOS = ["transactions", "liabilities", "balance"];
export const PRIORIDADE = ["Citi", "Chase"];
const SANDBOX_INSTITUICAO = "ins_109508"; // "First Platypus Bank", instituição de teste da Plaid
// B5.1: usuário dinâmico da Plaid (pendentes que viram confirmadas com /transactions/refresh) em outra
// instituição de teste, para não colidir com a conexão First Platypus que já existe
const SANDBOX_DINAMICO = { instituicao: "ins_109511", nome: "Tartan Bank (Sandbox dinâmico)", usuario: "user_transactions_dynamic" };
// Cenários fixos para /sandbox/transactions/create (nada de texto livre vindo do navegador).
// amount na convenção da Plaid: + saiu da conta, − entrou.
export const CENARIOS_SANDBOX: Record<string, { descricao: string; sinal: 1 | -1 }> = {
  compra: { descricao: "SAVIA TESTE LOJA", sinal: 1 },
  pagamento: { descricao: "SAVIA TESTE CONTA", sinal: 1 },
  devolvido: { descricao: "RETURNED PAYMENT SAVIA TESTE", sinal: -1 },
  reembolso: { descricao: "SAVIA TESTE LOJA REFUND", sinal: -1 },
  transferencia_revertida: { descricao: "TRANSFER REVERSAL SAVIA TESTE", sinal: -1 },
  juros: { descricao: "INTEREST CHARGE SAVIA TESTE", sinal: 1 },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Erros da Plaid que mudam o estado da conexão
const PEDE_RECONEXAO = new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "ACCESS_NOT_GRANTED", "INVALID_UPDATED_USERNAME", "ITEM_LOCKED", "USER_SETUP_REQUIRED"]);
const INDISPONIVEL = new Set(["INSTITUTION_DOWN", "INSTITUTION_NOT_RESPONDING", "INSTITUTION_NOT_AVAILABLE", "INSTITUTION_NO_LONGER_SUPPORTED", "SEM_RESPOSTA"]);
const SEM_PASSIVOS = new Set(["PRODUCTS_NOT_SUPPORTED", "NO_LIABILITY_ACCOUNTS", "PRODUCT_NOT_ENABLED", "NO_ACCOUNTS"]);
const ITEM_SUMIU = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

const ok = (body: Record<string, unknown> = {}, status = 200): Resposta => ({ status, body: { ok: true, ...body } });
const erro = (status: number, mensagem: string, codigo?: string): Resposta => ({ status, body: { ok: false, erro: mensagem, ...(codigo ? { codigo } : {}) } });

// ---------- Conversões B1 → linhas do banco ----------
const linhaConta = (c: any) => ({
  id_externo: c.idExterno, tipo: c.tipo, subtipo: c.subtipo, nome: c.nome, final: c.final, moeda: c.moeda,
  saldo_atual: c.saldoAtual, saldo_disponivel: c.saldoDisponivel, divida: c.divida, limite: c.limite,
  credito_disponivel: c.creditoDisponivel, saldo_em: c.saldoEm,
});
const linhaTransacao = (t: any) => ({
  id_externo: t.idExterno, conta: t.conta, data: t.data, data_autorizada: t.dataAutorizada, valor: t.valor, moeda: t.moeda,
  descricao: t.descricao, estabelecimento: t.estabelecimento, categoria_provedor: t.categoriaProvedor,
  pendente: t.pendente, id_pendente_origem: t.idPendenteOrigem,
});
const linhaPassivo = (p: any) => ({
  conta: p.conta, saldo_ultima_fatura: p.saldoUltimaFatura, data_ultima_fatura: p.dataUltimaFatura, minimo: p.minimo,
  vencimento: p.vencimento, aprs: p.aprs, ultimo_pagamento_valor: p.ultimoPagamento?.valor ?? null,
  ultimo_pagamento_data: p.ultimoPagamento?.data ?? null, em_atraso: p.emAtraso,
});

type Conexao = { id: string; user_id: string; status: string; ambiente: string; provedor: string; item: string; instituicao: string;
  token: string | null; iv: string | null; chave_versao: number | null; cursor: string | null };

// =========================================================
// Pedidos da pessoa
// =========================================================
export async function tratarPedido(authorization: string | null, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
  const t0 = d.agora();
  const acao = typeof corpo.acao === "string" ? corpo.acao : "";
  const user = await d.usuario(authorization).catch(() => null);
  if (!user) return erro(401, MSG.sessao);
  if (!(acao in LIMITES)) return erro(400, MSG.dados);
  if (acao.startsWith("sandbox_") && d.ambiente !== "sandbox") return erro(404, MSG.dados);
  const conexaoId = corpo.conexao;
  if (LIMITES[acao].por === "conexao" && (typeof conexaoId !== "string" || !UUID.test(conexaoId))) return erro(400, MSG.dados);
  try {
    if (!(await d.rpc("bank_srv_limite", { p_chave: `u:${user}`, p_janela_seg: 3600, p_max: LIMITE_PESSOA_HORA }))) return fim(erro(429, MSG.limite), "limite");
    const alvo = LIMITES[acao].por === "conexao" ? `c:${conexaoId}:${acao}` : `u:${user}:${acao}`;
    if (!(await d.rpc("bank_srv_limite", { p_chave: alvo, p_janela_seg: 3600, p_max: LIMITES[acao].max }))) return fim(erro(429, MSG.limite), "limite");
    const r = await executar(acao, user, corpo, d);
    return fim(r, r.status < 400 ? "ok" : "recusado");
  } catch (e) {
    return fim(traduzir(e), "erro", e);
  }
  function fim(r: Resposta, evento: string, e?: unknown) {
    d.log({ fn: "banco", acao, evento, status: r.status, ...(e ? { codigo: codigoDe(e) } : {}), ms: d.agora() - t0 });
    return r;
  }
}

function codigoDe(e: unknown): string {
  if (e instanceof ErroPlaid) return `PLAID_${e.codigo}`;
  if (e instanceof ErroBanco) return `DB_${e.codigo}`;
  if (e instanceof ErroConfig) return `CONFIG_${e.message}`;
  if (e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message)) return e.message;
  return "INESPERADO";
}

function traduzir(e: unknown): Resposta {
  if (e instanceof ErroPlaid) {
    if (PEDE_RECONEXAO.has(e.codigo)) return erro(409, MSG.reconectar, "RECONECTAR");
    if (INDISPONIVEL.has(e.codigo)) return erro(503, MSG.indisponivel, "INDISPONIVEL");
    if (e.codigo === "RATE_LIMIT_EXCEEDED" || e.tipo === "RATE_LIMIT_EXCEEDED") return erro(429, MSG.limite);
    if (e.codigo === "PRODUCT_NOT_READY") return ok({ preparando: true }, 202);
    if (e.codigo === "INVALID_PUBLIC_TOKEN") return erro(400, MSG.dados);
    return erro(502, MSG.falha);
  }
  if (e instanceof ErroBanco) {
    if (e.codigo === "P0002") return erro(404, MSG.naoEncontrada);
    if (e.codigo === "40001" || e.codigo === "55P03") return erro(409, MSG.ocupado, "OCUPADO");
    if (e.codigo === "23505") return erro(409, MSG.jaConectado, "JA_CONECTADO");
  }
  if (e instanceof TravaPerdida) return erro(409, MSG.ocupado, "OCUPADO");
  if (e instanceof Error && e.message === "TOKEN_INTEGRIDADE") return erro(500, MSG.falha);
  return erro(500, MSG.falha);
}

async function executar(acao: string, user: string, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
  switch (acao) {
    case "criar_link": return criarLink(user, null, d);
    case "trocar": return trocar(user, corpo, d);
    case "instituicoes": {
      // Cobertura priorizada (Citi e Chase), direto do catálogo da Plaid. Sandbox mostra o catálogo,
      // mas não garante que cada banco real entregue todos os dados: conferir de novo ao conectar.
      const lista: Record<string, unknown>[] = [];
      for (const busca of PRIORIDADE) {
        const r = await d.plaid("/institutions/search", { query: busca, products: ["transactions"], country_codes: ["US"], options: { include_optional_metadata: false } });
        for (const i of (r.institutions || []).slice(0, 3)) {
          const produtos: string[] = Array.isArray(i.products) ? i.products : [];
          lista.push({ busca, id: i.institution_id, nome: i.name, oauth: !!i.oauth, transacoes: produtos.includes("transactions"), cartoes: produtos.includes("liabilities") });
        }
      }
      return ok({ instituicoes: lista });
    }
    case "sandbox_simular": {
      const dinamico = corpo.dinamico === true;
      const pt = await d.plaid("/sandbox/public_token/create", {
        institution_id: dinamico ? SANDBOX_DINAMICO.instituicao : SANDBOX_INSTITUICAO, initial_products: [...PRODUTOS.obrigatorios, ...PRODUTOS.opcionais],
        options: dinamico ? { webhook: d.webhookUrl, override_username: SANDBOX_DINAMICO.usuario, override_password: "pass_good" } : { webhook: d.webhookUrl },
      });
      return trocar(user, { public_token: pt.public_token, instituicao_nome: dinamico ? SANDBOX_DINAMICO.nome : "First Platypus Bank (Sandbox)" }, d);
    }
  }
  // Ações sobre uma conexão existente: sempre buscada já filtrada pelo dono
  const cx: Conexao | null = await d.rpc("bank_srv_conexao", { p_conexao: corpo.conexao, p_user: user });
  if (!cx || cx.status === "desconectada") return erro(404, MSG.naoEncontrada);
  if (cx.ambiente !== d.ambiente) return erro(409, MSG.falha, "AMBIENTE"); // nunca usa conexão de outro ambiente
  if (acao === "desconectar" || acao === "revogar") return desconectar(cx, user, acao === "desconectar" && corpo.apagar === true, d);
  if (cx.status === "desconectando" || cx.status === "revogada" || !cx.token) return erro(409, MSG.reconectar, "RECONECTAR");
  const token = await abrirToken(cx, user, d);
  const voltar = cx.status === "indisponivel" && ["contas", "saldos", "passivos", "sincronizar"].includes(acao);
  if (voltar) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: "atualizando", p_erro: null });
  try {
    const r = await acaoComToken(acao, cx, token, corpo, d);
    if (voltar && r.status < 400) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: "ativa", p_erro: null });
    return r;
  } catch (e) {
    await registrarFalha(cx, e, d);
    throw e;
  }
}

async function acaoComToken(acao: string, cx: Conexao, token: string, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
    switch (acao) {
      case "reconectar": return criarLink(cx.user_id, token, d);
      case "reconectado": {
        const item = await d.plaid("/item/get", { access_token: token });
        if (item?.item?.error) return erro(409, MSG.reconectar, "RECONECTAR");
        await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: "ativa", p_erro: null });
        return ok();
      }
      case "contas": return ok({ contas: await salvarContas(cx, token, d) });
      case "saldos": return ok({ contas: await salvarContas(cx, token, d, true) });
      case "passivos": return ok({ passivos: await salvarPassivos(cx, token, d) });
      case "sincronizar": {
        const r = await sincronizarComTrava(cx, token, d);
        return r ? ok(r) : ok({ emAndamento: true }, 202); // já há uma em curso: ela fará mais uma volta
      }
      case "sandbox_testar": {
        if (corpo.teste === "webhook") await d.plaid("/sandbox/item/fire_webhook", { access_token: token, webhook_code: "SYNC_UPDATES_AVAILABLE" });
        else if (corpo.teste === "reset_login") await d.plaid("/sandbox/item/reset_login", { access_token: token });
        else return erro(400, MSG.dados);
        return ok();
      }
      // B5.1 (só Sandbox): movimentos de teste reais da Plaid. Cenário fixo, valor limitado, conta da conexão.
      case "sandbox_transacoes": {
        const lista = Array.isArray(corpo.transacoes) ? corpo.transacoes.slice(0, 10) : [];
        if (!lista.length) return erro(400, MSG.dados);
        const hoje = new Date(d.agora()).toISOString().slice(0, 10);
        const transactions = [];
        for (const t of lista as Record<string, unknown>[]) {
          const c = CENARIOS_SANDBOX[String(t.cenario)];
          const valor = Number(t.valor);
          const dias = Math.max(0, Math.min(60, Math.floor(Number(t.diasAtras) || 0)));
          if (!c || !Number.isFinite(valor) || valor <= 0 || valor > 5000) return erro(400, MSG.dados);
          const data = new Date(d.agora() - dias * 864e5).toISOString().slice(0, 10);
          const tx: Record<string, unknown> = { date_transacted: data, date_posted: data > hoje ? hoje : data, amount: Math.round(valor * 100) / 100 * c.sinal, description: c.descricao, iso_currency_code: "USD" };
          if (typeof t.conta === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(t.conta)) tx.account_id = t.conta;
          transactions.push(tx);
        }
        await d.plaid("/sandbox/transactions/create", { access_token: token, transactions });
        return ok({ criadas: transactions.length });
      }
      case "sandbox_refresh": {
        await d.plaid("/transactions/refresh", { access_token: token });
        return ok();
      }
    }
    return erro(400, MSG.dados);
}

async function registrarFalha(cx: Conexao, e: unknown, d: Deps) {
  if (!(e instanceof ErroPlaid)) return;
  const status = PEDE_RECONEXAO.has(e.codigo) ? "reconectar" : INDISPONIVEL.has(e.codigo) ? "indisponivel" : null;
  if (status) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: status, p_erro: e.codigo }).catch(() => {});
}

async function criarLink(user: string, tokenUpdate: string | null, d: Deps): Promise<Resposta> {
  const base: Record<string, unknown> = {
    client_name: "Savia", language: "en", country_codes: ["US"], user: { client_user_id: user }, webhook: d.webhookUrl,
    ...(d.redirectUri ? { redirect_uri: d.redirectUri } : {}),
  };
  // Update mode (reconectar): sem lista de produtos, com o access_token (documentação da Plaid)
  const pedido = tokenUpdate ? { ...base, access_token: tokenUpdate }
    : { ...base, products: PRODUTOS.obrigatorios, optional_products: PRODUTOS.opcionais, transactions: { days_requested: 90 } };
  const r = await d.plaid("/link/token/create", pedido);
  return ok({ link_token: r.link_token, expira: r.expiration, modo: tokenUpdate ? "reconectar" : "novo" });
}

async function trocar(user: string, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
  const pub = corpo.public_token;
  // O public_token também diz o ambiente: public-sandbox-…
  if (typeof pub !== "string" || !pub.startsWith(`public-${d.ambiente}-`) || pub.length > 200) return erro(400, MSG.dados);
  const nome = typeof corpo.instituicao_nome === "string" ? corpo.instituicao_nome.slice(0, 80) : null;
  // Pré-checagem com o id que o Link informou (evita trocar à toa); a checagem que vale é a do servidor, abaixo
  if (typeof corpo.instituicao_id === "string" && await d.rpc("bank_srv_conexao_viva", { p_user: user, p_instituicao: corpo.instituicao_id })) {
    return erro(409, MSG.jaConectado, "JA_CONECTADO");
  }
  const tr = await d.plaid("/item/public_token/exchange", { public_token: pub });
  const token: string = tr.access_token, item: string = tr.item_id;
  if (!tokenDoAmbiente(token, d.ambiente) || typeof item !== "string") throw new Error("AMBIENTE_TOKEN");
  let cxId: string | null = null;
  try {
    const info = await d.plaid("/item/get", { access_token: token });
    const instituicao: string = info?.item?.institution_id || "desconhecida";
    if (await d.rpc("bank_srv_conexao_viva", { p_user: user, p_instituicao: instituicao })) {
      await d.plaid("/item/remove", { access_token: token }).catch(() => {});
      return erro(409, MSG.jaConectado, "JA_CONECTADO");
    }
    const c = await cifrar(d.cofre, token, contexto({ ambiente: d.ambiente, provedor: "plaid", item, user }));
    cxId = await d.rpc("bank_srv_registrar_conexao", {
      p_user: user, p_ambiente: d.ambiente, p_item: item, p_instituicao: instituicao, p_instituicao_nome: nome,
      p_escopos: ESCOPOS, p_token: c.token, p_iv: c.iv, p_chave_versao: c.versao,
    });
  } catch (e) {
    // Sem registro no banco, o acesso na Plaid não pode ficar órfão
    if (!cxId) await d.plaid("/item/remove", { access_token: token }).catch(() => {});
    throw e;
  }
  const cx = { id: cxId!, item, user_id: user } as Conexao;
  const contas = await salvarContas(cx, token, d);
  // Primeira sincronização e dados de cartão: se ainda não estiverem prontos, o webhook da Plaid avisa depois
  const extras: Record<string, unknown> = {};
  try { extras.transacoes = (await sincronizarComTrava({ ...cx, cursor: null }, token, d)) ?? { emAndamento: true }; } catch (e) { extras.transacoes = { adiado: codigoDe(e) }; }
  try { extras.passivos = await salvarPassivos(cx, token, d); } catch (e) { extras.passivos = { adiado: codigoDe(e) }; }
  return ok({ conexao: cxId, contas, ...extras }, 201);
}

async function abrirToken(cx: Conexao, user: string, d: Deps): Promise<string> {
  const cif = { token: cx.token!, iv: cx.iv!, versao: cx.chave_versao! };
  const aad = contexto({ ambiente: cx.ambiente, provedor: cx.provedor, item: cx.item, user });
  const token = await decifrar(d.cofre, cif, aad);
  if (!tokenDoAmbiente(token, d.ambiente)) throw new Error("AMBIENTE_TOKEN");
  if (precisaRecifrar(d.cofre, cif)) { // rotação gradual da chave
    const novo = await cifrar(d.cofre, token, aad);
    await d.rpc("bank_srv_trocar_segredo", { p_conexao: cx.id, p_versao_antiga: cif.versao, p_token: novo.token, p_iv: novo.iv, p_chave_versao: novo.versao }).catch(() => {});
  }
  return token;
}

async function salvarContas(cx: Conexao, token: string, d: Deps, agora = false): Promise<number> {
  const r = agora ? await d.plaid("/accounts/balance/get", { access_token: token }, 45000) : await d.plaid("/accounts/get", { access_token: token });
  const linhas = (r.accounts || []).map((a: any) => linhaConta(normal.conta(cx.id, a)));
  return await d.rpc("bank_srv_salvar_contas", { p_conexao: cx.id, p_contas: linhas });
}

async function salvarPassivos(cx: Conexao, token: string, d: Deps): Promise<number> {
  try {
    const r = await d.plaid("/liabilities/get", { access_token: token });
    const linhas = (normal.passivos as unknown as (c: string, r: unknown, a: string) => any[])(cx.id, r, new Date(d.agora()).toISOString()).map(linhaPassivo);
    return linhas.length ? await d.rpc("bank_srv_salvar_passivos", { p_conexao: cx.id, p_passivos: linhas }) : 0;
  } catch (e) {
    if (e instanceof ErroPlaid && SEM_PASSIVOS.has(e.codigo)) return 0; // instituição não informa: continua manual, nunca zero
    throw e;
  }
}

// /transactions/sync incremental pelo cursor guardado. Todas as páginas são juntadas e gravadas
// de uma vez (tudo ou nada). Mudança durante a paginação → recomeça do cursor original (regra da Plaid).
// Sempre dentro de uma trava com dono: renovada a cada página; se a trava se perder (ou o tempo
// estourar) a sincronização para SEM gravar. A gravação confere a trava na mesma transação.
export const PAGINAS_MAX = 50;
export const TRAVA_SEGUNDOS = 120;
export const ORCAMENTO_MS = 90_000; // folga antes do prazo da trava
export class TravaPerdida extends Error { constructor() { super("TRAVA_PERDIDA"); } }
type Trava = { chave: string; dono: string; segundos: number };

export async function sincronizar(cx: Conexao, token: string, d: Deps, trava: Trava): Promise<Record<string, unknown>> {
  const inicial = cx.cursor || null;
  const inicio = d.agora();
  const renovar = async () => {
    if (d.agora() - inicio > ORCAMENTO_MS * (trava.segundos / TRAVA_SEGUNDOS)) throw new TravaPerdida();
    if (!(await d.rpc("bank_srv_renovar", { p_chave: trava.chave, p_dono: trava.dono, p_segundos: trava.segundos }))) throw new TravaPerdida();
  };
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    let cursor = inicial, contas: any[] | null = null;
    const r: { added: any[]; modified: any[]; removed: any[] } = { added: [], modified: [], removed: [] };
    try {
      for (let p = 0; ; p++) {
        if (p >= PAGINAS_MAX) throw new Error("PAGINAS_DEMAIS");
        await renovar();
        const pg = await d.plaid("/transactions/sync", { access_token: token, count: 500, ...(cursor ? { cursor } : {}) });
        r.added.push(...(pg.added || [])); r.modified.push(...(pg.modified || [])); r.removed.push(...(pg.removed || []));
        if (Array.isArray(pg.accounts)) contas = pg.accounts;
        cursor = pg.next_cursor || cursor;
        if (!pg.has_more) break;
      }
    } catch (e) {
      if (e instanceof ErroPlaid && e.codigo === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION") continue;
      throw e;
    }
    const semMudanca = cursor === inicial && !r.added.length && !r.modified.length && !r.removed.length;
    if (!contas && !semMudanca) { await renovar(); contas = (await d.plaid("/accounts/get", { access_token: token })).accounts || []; }
    const lote = normal.lote(cx.id, inicial, { ...r, next_cursor: cursor });
    await renovar();
    // Contas + transações + cursor numa transação só, conferindo a trava
    const res = await d.rpc("bank_srv_gravar_sync", {
      p_chave: trava.chave, p_dono: trava.dono, p_inicio: new Date(inicio).toISOString(), p_conexao: cx.id,
      p_contas: (contas || []).map((a) => linhaConta(normal.conta(cx.id, a))),
      p_cursor_anterior: inicial, p_proximo_cursor: semMudanca ? inicial : lote.proximoCursor,
      p_adicionadas: lote.adicionadas.map(linhaTransacao), p_modificadas: lote.modificadas.map(linhaTransacao), p_removidas: lote.removidas,
    });
    if (res?.semMudanca) return { novas: 0, alteradas: 0, removidas: 0, semMudanca: true };
    return { novas: res?.novas ?? 0, alteradas: res?.alteradas ?? 0, removidas: res?.removidas ?? 0, revisar: res?.revisar ?? 0, reenvio: res?.aplicado === false };
  }
  throw new ErroPlaid("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", "TRANSACTIONS_ERROR", 400, null);
}

// Uma sincronização por conexão de cada vez. Quem chega com a trava ocupada pede "mais uma volta";
// o dono relê o cursor e repete antes de soltar — nada se perde e nada duplica. null = outra em curso.
export async function sincronizarComTrava(cx: Conexao, token: string, d: Deps): Promise<Record<string, unknown> | null> {
  const segundos = d.travaSegundos ?? TRAVA_SEGUNDOS;
  const chave = `sync:${cx.id}`;
  const dono: string | null = await d.rpc("bank_srv_trava", { p_chave: chave, p_segundos: segundos });
  if (!dono) return null;
  const trava = { chave, dono, segundos };
  const soltar = () => d.rpc("bank_srv_soltar", { p_chave: chave, p_dono: dono, p_segundos: segundos });
  const soltarTudo = async () => { for (let i = 0; i < 3 && await soltar(); i++); };
  try {
    let total = { novas: 0, alteradas: 0, removidas: 0, revisar: 0 } as Record<string, any>;
    for (let volta = 0; volta < 3; volta++) {
      const atual: Conexao | null = await d.rpc("bank_srv_conexao", { p_conexao: cx.id }); // cursor sempre relido do banco
      if (!atual || !["ativa", "atualizando", "reconectar", "indisponivel"].includes(atual.status)) break;
      const r = await sincronizar({ ...cx, cursor: atual.cursor }, token, d, trava);
      for (const k of ["novas", "alteradas", "removidas", "revisar"]) total[k] += Number(r[k] || 0);
      total = { ...r, ...Object.fromEntries(["novas", "alteradas", "removidas", "revisar"].map((k) => [k, total[k]])), voltas: volta + 1 };
      if (!(await soltar())) return total;
    }
    await soltarTudo();
    return total;
  } catch (e) {
    await soltarTudo().catch(() => {}); // só solta se ainda for o dono (conferido no banco)
    throw e;
  }
}

// Revoga o acesso na Plaid e CONFIRMA: depois do /item/remove, o mesmo token precisa ser recusado
// (/item/get → ITEM_NOT_FOUND / INVALID_ACCESS_TOKEN). Só então o token local pode ser apagado.
export async function revogarNaPlaid(token: string, d: Deps): Promise<boolean> {
  try {
    await d.plaid("/item/remove", { access_token: token });
  } catch (e) {
    if (!(e instanceof ErroPlaid && ITEM_SUMIU.has(e.codigo))) return false;
  }
  try {
    await d.plaid("/item/get", { access_token: token });
    return false; // ainda responde: não foi revogado
  } catch (e) {
    return e instanceof ErroPlaid && ITEM_SUMIU.has(e.codigo);
  }
}

// Desconectar / revogar: 1) para a sincronização e aplica a escolha de reter ou apagar;
// 2) revoga na Plaid (/item/remove); 3) apaga token e cursor. Se a Plaid falhar, fica
// "desconectando" (sem sincronizar) e a pessoa pode tentar de novo — nunca volta a "ativa".
async function desconectar(cx: Conexao, user: string, apagar: boolean, d: Deps): Promise<Resposta> {
  const antes: string = await d.rpc("bank_srv_desconectar", { p_conexao: cx.id, p_user: user, p_apagar: apagar });
  if (antes === "revogada" || !cx.token) {
    await d.rpc("bank_srv_finalizar_desconexao", { p_conexao: cx.id });
    return ok({ desconectada: true, dadosApagados: apagar });
  }
  const token = await abrirToken(cx, user, d);
  if (!(await revogarNaPlaid(token, d))) return erro(502, MSG.falha, "REVOGACAO_PENDENTE"); // token fica: dá para tentar de novo
  await d.rpc("bank_srv_finalizar_desconexao", { p_conexao: cx.id });
  return ok({ desconectada: true, dadosApagados: apagar, revogadaNaPlaid: true });
}

// =========================================================
// Webhooks da Plaid
// =========================================================
export async function tratarWebhook(assinatura: string | null, bruto: Uint8Array, d: Deps & { chave: BuscarChave }): Promise<Resposta> {
  const t0 = d.agora();
  const log = (evento: string, extra: Record<string, unknown> = {}) => d.log({ fn: "banco-webhook", evento, ms: d.agora() - t0, ...extra });
  if (bruto.length > 64 * 1024) { log("grande"); return erro(413, MSG.dados); }
  const v = await verificarWebhook(assinatura, bruto, d.chave, Math.floor(d.agora() / 1000));
  if (!v.ok) { log("recusado", { motivo: v.motivo }); return erro(401, "Assinatura inválida."); }
  let w: any;
  try { w = JSON.parse(new TextDecoder().decode(bruto)); } catch { log("corpo"); return erro(400, MSG.dados); }
  const tipo = String(w.webhook_type || "").slice(0, 40), codigo = String(w.webhook_code || "").slice(0, 60);
  if (w.environment && w.environment !== d.ambiente) { log("outro_ambiente", { tipo, codigo }); return ok({ ignorado: true }); }
  const item = typeof w.item_id === "string" ? w.item_id : null;
  if (!(await d.rpc("bank_srv_registrar_webhook", { p_sha: v.sha, p_item: item, p_tipo: tipo, p_codigo: codigo }))) {
    log("repetido", { tipo, codigo }); return ok({ repetido: true });
  }
  const resultado = (r: string) => d.rpc("bank_srv_webhook_resultado", { p_sha: v.sha, p_resultado: r }).catch(() => {});
  const cx: Conexao | null = item ? await d.rpc("bank_srv_conexao", { p_item: item }) : null;
  if (!cx || cx.ambiente !== d.ambiente || ["desconectada", "desconectando"].includes(cx.status)) {
    await resultado("IGNORADO"); log("ignorado", { tipo, codigo }); return ok({ ignorado: true });
  }
  if (!(await d.rpc("bank_srv_limite", { p_chave: `i:${cx.id}`, p_janela_seg: 3600, p_max: LIMITE_WEBHOOK_ITEM_HORA }))) {
    await resultado("LIMITE"); log("limite", { tipo, codigo }); return ok({ adiado: true });
  }
  // Responde já; o trabalho segue em segundo plano (a Plaid espera resposta rápida)
  const depois = async () => {
    try {
      const r = await processarWebhook(cx, tipo, codigo, w, d);
      await resultado(r); log("processado", { tipo, codigo, resultado: r });
    } catch (e) {
      // Não reprocessa por reenvio (o hash já foi registrado): a próxima sincronização pelo cursor recupera tudo
      await registrarFalha(cx, e, d);
      await resultado(`FALHOU_${codigoDe(e)}`.slice(0, 60)); log("falhou", { tipo, codigo, erro: codigoDe(e) });
    }
  };
  return { ...ok({ recebido: true }), depois };
}

async function processarWebhook(cx: Conexao, tipo: string, codigo: string, w: any, d: Deps): Promise<string> {
  const status = (s: string, e: string | null = null) => d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: s, p_erro: e });
  if (tipo === "ITEM") {
    if (codigo === "ERROR") { const c = String(w.error?.error_code || "ITEM_ERROR"); await status(PEDE_RECONEXAO.has(c) ? "reconectar" : "indisponivel", /^[A-Z_]{3,60}$/.test(c) ? c : "ITEM_ERROR"); return "STATUS"; }
    if (codigo === "PENDING_EXPIRATION" || codigo === "PENDING_DISCONNECT") { await status("reconectar", codigo); return "STATUS"; }
    if (codigo === "USER_PERMISSION_REVOKED" || codigo === "USER_ACCOUNT_REVOKED") {
      // A pessoa revogou no banco: pede a remoção também na Plaid (encerra o acesso e a cobrança) e apaga o token
      let removido = false;
      if (cx.token) { try { removido = await revogarNaPlaid(await abrirToken(cx, cx.user_id, d), d); } catch { removido = false; } }
      await status("revogada", codigo);
      return removido ? "REVOGADA_E_REMOVIDA" : "REVOGADA";
    }
    if (codigo === "LOGIN_REPAIRED") { await status("ativa"); return "STATUS"; }
  }
  if (!cx.token) return "SEM_TOKEN";
  const token = await abrirToken(cx, cx.user_id, d);
  if (tipo === "TRANSACTIONS" && ["SYNC_UPDATES_AVAILABLE", "INITIAL_UPDATE", "HISTORICAL_UPDATE", "DEFAULT_UPDATE"].includes(codigo)) {
    if (cx.status === "revogada") return "IGNORADO";
    return (await sincronizarComTrava(cx, token, d)) ? "SINCRONIZADO" : "EM_ANDAMENTO";
  }
  if (tipo === "LIABILITIES" && codigo === "DEFAULT_UPDATE") { await salvarPassivos(cx, token, d); return "PASSIVOS"; }
  if (tipo === "ITEM" && codigo === "NEW_ACCOUNTS_AVAILABLE") { await salvarContas(cx, token, d); return "CONTAS"; }
  return "SEM_ACAO";
}
