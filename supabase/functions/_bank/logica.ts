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
import { type Cofre, cifrar, decifrar, contexto, precisaRecifrar, sha256Hex } from "./cripto.ts";
import { type Plaid, type Ambiente, ErroPlaid, ErroConfig, PRODUTOS, tokenDoAmbiente } from "./plaid.ts";
import { verificarWebhook, type BuscarChave } from "./webhook.ts";

export type Deps = {
  ambiente: Ambiente;
  plaid: Plaid;
  cofre: Cofre;
  rpc: (nome: string, args: Record<string, unknown>) => Promise<any>; // service_role
  usuario: (authorization: string | null) => Promise<string | null>; // Supabase Auth
  webhookUrl: string;
  redirectUri: string | null;
  log: (e: Record<string, unknown>) => void;
  agora: () => number; // ms
  travaSegundos?: number; // só testes reduzem
  sandbox?: FerramentasSandbox; // só no pacote de teste; e mesmo assim só com ambiente "sandbox"
};
export type FerramentasSandbox = {
  limites: Record<string, { max: number; por: "pessoa" | "conexao" }>;
  simular: (user: string, corpo: Record<string, unknown>, d: Deps, trocar: (user: string, corpo: Record<string, unknown>, d: Deps) => Promise<Resposta>) => Promise<Resposta>;
  comToken: (acao: string, cx: Conexao, token: string, corpo: Record<string, unknown>, d: Deps) => Promise<Resposta | null>;
};
// Ação de teste só existe com as ferramentas injetadas E ambiente sandbox (duas condições, no servidor)
const limiteDe = (acao: string, d: Deps) => LIMITES[acao] || (d.sandbox && d.ambiente === "sandbox" && acao.startsWith("sandbox_") ? d.sandbox.limites[acao] : undefined);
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
  naoLiberado: "A conexão com bancos ainda não está disponível para esta conta.",
  semVagas: "Não há vaga para uma nova conexão agora. Os bancos já conectados continuam funcionando.",
  emAndamento: "Já existe uma conexão em andamento. Termine ou feche a anterior antes de abrir outra.",
} as const;

// Limites por hora
export const LIMITES: Record<string, { max: number; por: "pessoa" | "conexao" }> = {
  criar_link: { max: 10, por: "pessoa" }, reconectar: { max: 10, por: "conexao" }, reconectado: { max: 10, por: "conexao" },
  trocar: { max: 5, por: "pessoa" }, contas: { max: 12, por: "conexao" }, sincronizar: { max: 12, por: "conexao" },
  saldos: { max: 6, por: "conexao" }, passivos: { max: 12, por: "conexao" }, revogar: { max: 10, por: "conexao" },
  desconectar: { max: 10, por: "conexao" }, instituicoes: { max: 5, por: "pessoa" }, link_saiu: { max: 20, por: "pessoa" }, conferir_vagas: { max: 20, por: "pessoa" }, retomar: { max: 20, por: "pessoa" },
};
export const LIMITE_PESSOA_HORA = 60;
export const LIMITE_WEBHOOK_ITEM_HORA = 30;
export const ESCOPOS = ["transactions", "liabilities", "balance"];
export const PRIORIDADE = ["Citi", "Chase"];
// B6.2: as ferramentas de teste do Sandbox ficam em `sandbox.ts` e só entram no pacote de TESTE
// (supabase/functions/banco-teste → pacotes/banco-teste.js). O pacote de produção não tem o código.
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

export type Conexao = { id: string; user_id: string; status: string; ambiente: string; provedor: string; item: string; instituicao: string;
  token: string | null; iv: string | null; chave_versao: number | null; cursor: string | null };

// =========================================================
// Pedidos da pessoa
// =========================================================
export async function tratarPedido(authorization: string | null, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
  const t0 = d.agora();
  const acao = typeof corpo.acao === "string" ? corpo.acao : "";
  const user = await d.usuario(authorization).catch(() => null);
  if (!user) return erro(401, MSG.sessao);
  const lim = limiteDe(acao, d);
  if (!lim) return erro(400, MSG.dados); // inclui sandbox_* no pacote de produção: a ação não existe
  // B6.4: liberação por pessoa, conferida no servidor antes de qualquer chamada à Plaid
  if (!(await d.rpc("bank_srv_liberado", { p_user: user }).catch(() => false))) return erro(403, MSG.naoLiberado, "NAO_LIBERADO");
  const conexaoId = corpo.conexao;
  if (lim.por === "conexao" && (typeof conexaoId !== "string" || !UUID.test(conexaoId))) return erro(400, MSG.dados);
  try {
    if (!(await d.rpc("bank_srv_limite", { p_chave: `u:${user}`, p_janela_seg: 3600, p_max: LIMITE_PESSOA_HORA }))) return fim(erro(429, MSG.limite), "limite");
    const alvo = lim.por === "conexao" ? `c:${conexaoId}:${acao}` : `u:${user}:${acao}`;
    if (!(await d.rpc("bank_srv_limite", { p_chave: alvo, p_janela_seg: 3600, p_max: lim.max }))) return fim(erro(429, MSG.limite), "limite");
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
  // Ferramenta de teste sem conexão (simular): só com as ferramentas injetadas + ambiente sandbox
  if (d.sandbox && d.ambiente === "sandbox" && d.sandbox.limites[acao]?.por === "pessoa") return d.sandbox.simular(user, corpo, d, trocar);
  switch (acao) {
    case "criar_link": return criarLink(user, null, d);
    case "trocar": return trocar(user, corpo, d);
    case "link_saiu": { // o navegador diz que o Link fechou sem conexão: o SERVIDOR confere com a Plaid antes de devolver a vaga
      if (typeof corpo.vaga !== "string" || !UUID.test(corpo.vaga)) return erro(400, MSG.dados);
      return ok(await conferirVaga(user, corpo.vaga, "link_saiu", d));
    }
    case "retomar": { // ao abrir a página: sincronizações pedidas que não terminaram (aviso durante outra, queda, interrupção)
      const ids: string[] = (await d.rpc("bank_srv_sync_pendentes", { p_user: user })) || [];
      const feitas = [];
      for (const id of ids.slice(0, 3)) {
        const cx: Conexao | null = await d.rpc("bank_srv_conexao", { p_conexao: id });
        if (!cx || cx.user_id !== user || !cx.token) continue;
        try { const r = await sincronizarComTrava(cx, await abrirToken(cx, user, d), d, "RETOMADA"); feitas.push({ conexao: id, ok: !!r }); }
        catch (e) { await registrarFalha(cx, e, d); feitas.push({ conexao: id, ok: false }); }
      }
      return ok({ retomadas: feitas });
    }
    case "conferir_vagas": { // ao abrir a página: resolve reservas que ficaram sem resposta (aba fechada, internet caiu, OAuth interrompido)
      const pend: any[] = (await d.rpc("bank_srv_vagas_pendentes", { p_user: user, p_ambiente: d.ambiente })) || [];
      const res = [];
      for (const v of pend.slice(0, 3)) res.push({ vaga: v.vaga, ...(await conferirVaga(user, v.vaga, "conferir", d, v)) });
      return ok({ vagas: res });
    }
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
    }
    if (d.sandbox && d.ambiente === "sandbox" && acao.startsWith("sandbox_")) {
      const r = await d.sandbox.comToken(acao, cx, token, corpo, d);
      if (r) return r;
    }
    return erro(400, MSG.dados);
}

async function registrarFalha(cx: Conexao, e: unknown, d: Deps) {
  if (!(e instanceof ErroPlaid)) return;
  const status = PEDE_RECONEXAO.has(e.codigo) ? "reconectar" : INDISPONIVEL.has(e.codigo) ? "indisponivel" : null;
  if (status) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: status, p_erro: e.codigo }).catch(() => {});
}

// B6.4/0017 — confirmação pelo servidor. O aviso do navegador sozinho nunca devolve vaga:
//  · a Plaid mostra conexão na sessão (public_token) → o servidor conclui a conexão (gasta a vaga);
//  · a Plaid mostra que a sessão terminou sem conexão → a vaga volta;
//  · a Plaid não informa (sessão sem dados, erro, rede) → a vaga continua reservada até a dona conferir o painel.
// Sem a liberação de "Link events" na Plaid, /link/token/get pode não trazer a sessão de um Link comum: cai no 3º caso.
type Sessao = { publicos: { token: string; instituicao_id: string | null; instituicao_nome: string | null }[]; terminouSemConexao: boolean; semDados: boolean };

export function lerSessaoDoLink(r: any): Sessao {
  const sessoes: any[] = Array.isArray(r?.link_sessions) ? r.link_sessions : [];
  const publicos: Sessao["publicos"] = [];
  let terminou = false;
  for (const s of sessoes) {
    const itens: any[] = Array.isArray(s?.results?.item_add_results) ? s.results.item_add_results : [];
    for (const it of itens) if (typeof it?.public_token === "string") publicos.push({ token: it.public_token, instituicao_id: it.institution?.institution_id ?? null, instituicao_nome: it.institution?.name ?? null });
    const ps = s?.on_success?.public_token;
    if (typeof ps === "string" && !publicos.some((p) => p.token === ps)) publicos.push({ token: ps, instituicao_id: s.on_success?.metadata?.institution?.institution_id ?? null, instituicao_nome: s.on_success?.metadata?.institution?.name ?? null });
    if (s?.finished_at || s?.on_exit || s?.exit) terminou = true;
  }
  return { publicos, terminouSemConexao: terminou && publicos.length === 0, semDados: sessoes.length === 0 };
}

async function conferirVaga(user: string, vaga: string, motivo: string, d: Deps, linha?: any): Promise<Record<string, unknown>> {
  if (!linha) {
    const pend: any[] = (await d.rpc("bank_srv_vagas_pendentes", { p_user: user, p_ambiente: d.ambiente })) || [];
    linha = pend.find((v) => v.vaga === vaga);
  }
  if (!linha) return { cancelada: false, situacao: "resolvida" }; // já consumida/cancelada ou de outra pessoa
  if (!linha.link_cifrado) { // link_token nem foi guardado: não houve sessão possível
    const antiga = Date.parse(linha.criada_em) < d.agora() - 10 * 60 * 1000;
    if (motivo === "link_saiu" || antiga) {
      const c = await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: "sem_link" });
      return { cancelada: !!c, situacao: "sem_link" };
    }
    return { cancelada: false, situacao: "aguardando" };
  }
  let sessao: Sessao;
  try {
    const link = await decifrar(d.cofre, JSON.parse(linha.link_cifrado), contexto({ ambiente: d.ambiente, provedor: "plaid-link", item: vaga, user }));
    sessao = lerSessaoDoLink(await d.plaid("/link/token/get", { link_token: link }));
  } catch (e) {
    d.log({ fn: "banco", evento: "vaga_sem_confirmacao", erro: codigoDe(e) });
    return { cancelada: false, situacao: "sem_confirmacao" };
  }
  if (sessao.publicos.length) {
    const p = sessao.publicos[0]; // sem Multi-Item Link: no máximo uma conexão por sessão
    const r = await trocar(user, { public_token: p.token, vaga, instituicao_id: p.instituicao_id, instituicao_nome: p.instituicao_nome }, d);
    return { cancelada: false, situacao: "concluida_pelo_servidor", status: r.status };
  }
  if (sessao.terminouSemConexao) {
    const c = await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: motivo === "link_saiu" ? "link_saiu" : "plaid_sem_conexao" });
    return { cancelada: !!c, situacao: "plaid_confirmou_sem_conexao" };
  }
  return { cancelada: false, situacao: "sem_confirmacao" }; // continua contando; a dona confere o painel
}

// B6.4/0017: conexão NOVA reserva uma vaga no servidor antes do link_token (a vaga do Trial é gasta
// quando o Link termina). Reconectar (update mode) abre o mesmo Item e não usa vaga.
function recusaVaga(motivo: unknown): Resposta {
  return motivo === "EM_ANDAMENTO" ? erro(409, MSG.emAndamento, "EM_ANDAMENTO") : erro(409, MSG.semVagas, "SEM_VAGAS");
}

async function criarLink(user: string, tokenUpdate: string | null, d: Deps): Promise<Resposta> {
  let vaga: string | null = null;
  if (!tokenUpdate) {
    const v = await d.rpc("bank_srv_vaga_reservar", { p_user: user, p_ambiente: d.ambiente });
    if (!v?.ok || typeof v.vaga !== "string") return recusaVaga(v?.motivo);
    vaga = v.vaga;
  }
  const base: Record<string, unknown> = {
    client_name: "Savia", language: "en", country_codes: ["US"], user: { client_user_id: user }, webhook: d.webhookUrl,
    ...(d.redirectUri ? { redirect_uri: d.redirectUri } : {}),
  };
  // Update mode (reconectar): sem lista de produtos, com o access_token (documentação da Plaid)
  const pedido = tokenUpdate ? { ...base, access_token: tokenUpdate }
    : { ...base, products: PRODUTOS.obrigatorios, optional_products: PRODUTOS.opcionais, transactions: { days_requested: 90 } };
  let r: any;
  try { r = await d.plaid("/link/token/create", pedido); } catch (e) {
    if (vaga) await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: "link_falhou" }).catch(() => {});
    throw e;
  }
  if (vaga) {
    // Confirmação pelo servidor: guarda o link_token cifrado (para perguntar à Plaid o que aconteceu) e o hash (webhook LINK)
    const cif = JSON.stringify(await cifrar(d.cofre, r.link_token, contexto({ ambiente: d.ambiente, provedor: "plaid-link", item: vaga, user })));
    await d.rpc("bank_srv_vaga_link", { p_vaga: vaga, p_user: user, p_expira: r.expiration || null, p_link_cifrado: cif, p_link_hash: await sha256Hex(r.link_token) }).catch(() => {});
  }
  return ok({ link_token: r.link_token, expira: r.expiration, modo: tokenUpdate ? "reconectar" : "novo", ...(vaga ? { vaga } : {}) });
}

async function trocar(user: string, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
  const pub = corpo.public_token;
  // O public_token também diz o ambiente: public-sandbox-…
  if (typeof pub !== "string" || !pub.startsWith(`public-${d.ambiente}-`) || pub.length > 200) return erro(400, MSG.dados);
  const nome = typeof corpo.instituicao_nome === "string" ? corpo.instituicao_nome.slice(0, 80) : null;
  // 0017: o Link concluiu = o Item já existe na Plaid → a vaga é gasta AGORA, antes da troca (mesmo que algo falhe depois).
  // Sem vaga (ferramenta do Sandbox): o servidor reserva e gasta na hora, respeitando os limites.
  if (corpo.vaga !== undefined && (typeof corpo.vaga !== "string" || !UUID.test(corpo.vaga))) return erro(400, MSG.dados);
  const cv = await d.rpc("bank_srv_vaga_consumir", { p_vaga: corpo.vaga ?? null, p_user: user, p_ambiente: d.ambiente });
  if (!cv?.ok) return recusaVaga(cv?.motivo);
  const vaga: string = cv.vaga;
  const resultado = (ok_: boolean, codigo: string | null) => d.rpc("bank_srv_vaga_resultado", { p_vaga: vaga, p_user: user, p_ambiente: d.ambiente, p_ok: ok_, p_codigo: codigo }).catch(() => {});
  try {
    const r = await trocarComVaga(user, pub, nome, corpo, d);
    await resultado(r.status < 400, r.status < 400 ? null : String(r.body?.codigo || r.status));
    return r;
  } catch (e) {
    await resultado(false, codigoDe(e));
    throw e;
  }
}

async function trocarComVaga(user: string, pub: string, nome: string | null, corpo: Record<string, unknown>, d: Deps): Promise<Resposta> {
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
  const desde = new Date(d.agora() - 5000).toISOString();
  const n = await d.rpc("bank_srv_salvar_contas", { p_conexao: cx.id, p_contas: linhas });
  await marcarSaldo(cx.id, agora ? "tempo_real" : "sincronizacao", desde, d);
  return n;
}

// 0018: quando a Savia recebeu o saldo e de onde veio (a data do banco, last_updated_datetime, costuma vir vazia)
async function marcarSaldo(conexao: string, fonte: "sincronizacao" | "tempo_real", desde: string, d: Deps) {
  await d.rpc("bank_srv_marcar_saldo", { p_conexao: conexao, p_fonte: fonte, p_desde: desde }).catch(() => {});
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
    if ((contas || []).length) await marcarSaldo(cx.id, "sincronizacao", new Date(inicio - 5000).toISOString(), d);
    if (res?.semMudanca) return { novas: 0, alteradas: 0, removidas: 0, semMudanca: true };
    return { novas: res?.novas ?? 0, alteradas: res?.alteradas ?? 0, removidas: res?.removidas ?? 0, revisar: res?.revisar ?? 0, reenvio: res?.aplicado === false };
  }
  throw new ErroPlaid("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", "TRANSACTIONS_ERROR", 400, null);
}

// Uma sincronização por conexão de cada vez. Quem chega com a trava ocupada deixa um PEDIDO GRAVADO
// (0018, bank_privado.sync_pendentes); o dono consome o pedido antes de cada volta e repete enquanto
// houver pedido. Se cair no meio, o pedido continua gravado e é retomado depois (próximo aviso, ao abrir
// a página, ao pedir para atualizar). Nada se perde e nada duplica (o cursor é relido a cada volta).
// null = outra em curso (o pedido ficou gravado).
export const VOLTAS_MAX = 5;
export async function sincronizarComTrava(cx: Conexao, token: string, d: Deps, motivo = "AVISO"): Promise<Record<string, unknown> | null> {
  const segundos = d.travaSegundos ?? TRAVA_SEGUNDOS;
  const chave = `sync:${cx.id}`;
  const dono: string | null = await d.rpc("bank_srv_trava", { p_chave: chave, p_segundos: segundos });
  if (!dono) { await d.rpc("bank_srv_sync_pedir", { p_conexao: cx.id, p_motivo: motivo }).catch(() => {}); return null; }
  const trava = { chave, dono, segundos };
  const soltar = () => d.rpc("bank_srv_soltar", { p_chave: chave, p_dono: trava.dono, p_segundos: segundos });
  const soltarTudo = async () => { for (let i = 0; i < 3 && await soltar(); i++); };
  try {
    let total = { novas: 0, alteradas: 0, removidas: 0, revisar: 0 } as Record<string, any>;
    for (let volta = 0; volta < VOLTAS_MAX; volta++) {
      await d.rpc("bank_srv_sync_consumir", { p_conexao: cx.id }); // o que chegar daqui em diante vira novo pedido
      const atual: Conexao | null = await d.rpc("bank_srv_conexao", { p_conexao: cx.id }); // cursor sempre relido do banco
      if (!atual || !["ativa", "atualizando", "reconectar", "indisponivel"].includes(atual.status)) break;
      const r = await sincronizar({ ...cx, cursor: atual.cursor }, token, d, trava);
      for (const k of ["novas", "alteradas", "removidas", "revisar"]) total[k] += Number(r[k] || 0);
      total = { ...r, ...Object.fromEntries(["novas", "alteradas", "removidas", "revisar"].map((k) => [k, total[k]])), voltas: volta + 1 };
      const outraVolta = await soltar(); // pedido antigo (0014, na trava) …
      const pedido: boolean = !!(await d.rpc("bank_srv_sync_pendentes", { p_user: cx.user_id }).then((l: string[]) => (l || []).includes(cx.id)).catch(() => false)); // … ou gravado (0018)
      if (!outraVolta && !pedido) return total;
      if (!outraVolta) { // a trava já foi solta: pega de novo para a próxima volta
        const novo: string | null = await d.rpc("bank_srv_trava", { p_chave: chave, p_segundos: segundos });
        if (!novo) return total; // outra pegou a trava: ela consome o pedido
        trava.dono = novo;
      }
    }
    // Muitas voltas: o pedido continua gravado (não se perde) e é retomado depois
    await d.rpc("bank_srv_sync_pedir", { p_conexao: cx.id, p_motivo: "MUITAS_VOLTAS" }).catch(() => {});
    await soltarTudo();
    return { ...total, pendente: true };
  } catch (e) {
    await d.rpc("bank_srv_sync_falhou", { p_conexao: cx.id, p_motivo: codigoDe(e).slice(0, 60).replace(/[^A-Z_]/g, "_") || "FALHA" }).catch(() => {});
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
  if (tipo === "LINK") { // ITEM_ADD_RESULT / SESSION_FINISHED: confirmação da Plaid pelo servidor, sem depender do navegador
    const r = await webhookDoLink(codigo, w, d).catch((e) => `FALHOU_${codigoDe(e)}`.slice(0, 60));
    await resultado(r); log("link", { codigo, resultado: r }); return ok({ recebido: true });
  }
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

async function webhookDoLink(codigo: string, w: any, d: Deps): Promise<string> {
  if (!["ITEM_ADD_RESULT", "SESSION_FINISHED"].includes(codigo) || typeof w.link_token !== "string") return "SEM_ACAO";
  const v = await d.rpc("bank_srv_vaga_por_link", { p_link_hash: await sha256Hex(w.link_token), p_ambiente: d.ambiente });
  if (!v?.vaga || !v.user_id) return "VAGA_DESCONHECIDA";
  const publicos: string[] = [w.public_token, ...(Array.isArray(w.public_tokens) ? w.public_tokens : [])].filter((x) => typeof x === "string");
  if (!publicos.length) {
    if (codigo === "SESSION_FINISHED" && v.estado === "reservada" && String(w.status || "").toUpperCase() !== "SUCCESS") {
      await d.rpc("bank_srv_vaga_cancelar", { p_vaga: v.vaga, p_user: v.user_id, p_motivo: "plaid_sem_conexao" });
      return "VAGA_DEVOLVIDA";
    }
    return "SEM_CONEXAO";
  }
  const r = await trocar(v.user_id, { public_token: publicos[0], vaga: v.vaga }, d);
  return r.status < 400 ? "CONEXAO_PELO_SERVIDOR" : `TROCA_${r.body?.codigo || r.status}`.slice(0, 60);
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
    return (await sincronizarComTrava(cx, token, d, codigo.replace(/[^A-Z_]/g, "_") || "AVISO")) ? "SINCRONIZADO" : "PEDIDO_GUARDADO";
  }
  if (tipo === "LIABILITIES" && codigo === "DEFAULT_UPDATE") { await salvarPassivos(cx, token, d); return "PASSIVOS"; }
  if (tipo === "ITEM" && codigo === "NEW_ACCOUNTS_AVAILABLE") { await salvarContas(cx, token, d); return "CONTAS"; }
  return "SEM_ACAO";
}
