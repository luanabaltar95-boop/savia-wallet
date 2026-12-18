// Savia Bank Connect — pacote da função banco-webhook, gerado por scripts/empacotar_funcoes.sh a partir de supabase/functions/banco-webhook. Não editar à mão.

// supabase/functions/_bank/cripto.ts
var b64 = (u) => btoa(String.fromCharCode(...u));
var deB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
var te = new TextEncoder();
async function abrirCofre(chavesTexto, atualTexto) {
  const chaves = /* @__PURE__ */ new Map();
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
var contexto = (c) => te.encode(`savia-bank|v1|${c.ambiente}|${c.provedor}|${c.item}|${c.user}`);
async function cifrar(cofre, texto2, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, cofre.chaves.get(cofre.atual), te.encode(texto2)));
  return { token: b64(ct), iv: b64(iv), versao: cofre.atual };
}
async function decifrar(cofre, c, aad) {
  const k = cofre.chaves.get(Number(c.versao));
  if (!k) throw new Error("CHAVE_VERSAO_DESCONHECIDA");
  const iv = deB64(c.iv);
  if (iv.length !== 12) throw new Error("IV_INVALIDO");
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, k, deB64(c.token));
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error("TOKEN_INTEGRIDADE");
  }
}
var precisaRecifrar = (cofre, c) => Number(c.versao) !== cofre.atual;
async function sha256Hex(dados) {
  const b = typeof dados === "string" ? te.encode(dados) : dados;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function iguaisTempoConstante(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// supabase/functions/_bank/plaid.ts
var URL_AMBIENTE = { sandbox: "https://sandbox.plaid.com", production: "https://production.plaid.com" };
var PAR = { sandbox: "teste", production: "producao" };
var PERMITIDOS = /* @__PURE__ */ new Set([
  "/link/token/create",
  "/link/token/get",
  "/item/public_token/exchange",
  "/item/get",
  "/item/remove",
  "/item/webhook/update",
  "/accounts/get",
  "/accounts/balance/get",
  "/transactions/sync",
  "/liabilities/get",
  "/webhook_verification_key/get",
  "/institutions/get_by_id",
  "/institutions/search"
]);
var SO_SANDBOX = (caminho) => caminho.startsWith("/sandbox/") || caminho === "/transactions/refresh";
var PRODUTOS = Object.freeze({ obrigatorios: ["transactions"], opcionais: ["liabilities"] });
var ErroPlaid = class extends Error {
  constructor(codigo, tipo, status, requestId) {
    super(codigo);
    this.codigo = codigo;
    this.tipo = tipo;
    this.status = status;
    this.requestId = requestId;
  }
};
var ErroConfig = class extends Error {
};
function configPlaid(env2) {
  const ambiente = env2("PLAID_ENV");
  if (ambiente !== "sandbox" && ambiente !== "production") throw new ErroConfig("AMBIENTE_INVALIDO");
  if (env2("SAVIA_BANK_PROJETO") !== PAR[ambiente]) throw new ErroConfig(ambiente === "production" ? "PRODUCAO_BLOQUEADA" : "AMBIENTE_INVALIDO");
  const clientId = env2("PLAID_CLIENT_ID"), secret = env2("PLAID_SECRET");
  if (!/^[a-f0-9]{24}$/i.test(clientId) || secret.length < 20) throw new ErroConfig("CREDENCIAIS_AUSENTES");
  const teste = env2("SAVIA_PLAID_URL_TESTE");
  const url = ambiente === "sandbox" && teste && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(teste) ? teste : URL_AMBIENTE[ambiente];
  return { ambiente, url, clientId, secret };
}
function conferirAmbiente(ambiente, env2, pacoteDeTeste) {
  if (pacoteDeTeste && ambiente !== "sandbox") throw new ErroConfig("PACOTE_DE_TESTE_FORA_DO_SANDBOX");
  if (ambiente !== "production") return;
  const origens = env2("SAVIA_BANK_ORIGENS").split(",").map((x) => x.trim()).filter(Boolean);
  if (!origens.length || origens.some((o) => !/^https:\/\/[a-z0-9.-]+$/i.test(o) || /vercel\.app$|localhost|127\.0\.0\.1/i.test(o))) throw new ErroConfig("ORIGENS_DE_PRODUCAO");
  if (!/^https:\/\/[a-z0-9.-]+\/contas\/bancos$/i.test(env2("SAVIA_BANK_REDIRECT_URI"))) throw new ErroConfig("REDIRECT_DE_PRODUCAO");
}
var tokenDoAmbiente = (token, ambiente) => typeof token === "string" && token.startsWith(`access-${ambiente}-`);
function clientePlaid(cfg, buscar = fetch, extras = []) {
  const extra = new Set(cfg.ambiente === "sandbox" ? extras.filter(SO_SANDBOX) : []);
  return async (caminho, corpo, tempoMs = 2e4) => {
    if (!PERMITIDOS.has(caminho) && !extra.has(caminho)) throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
    if (SO_SANDBOX(caminho) && cfg.ambiente !== "sandbox") throw new ErroConfig("ENDPOINT_NAO_PERMITIDO");
    let r;
    try {
      r = await buscar(cfg.url + caminho, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PLAID-CLIENT-ID": cfg.clientId, "PLAID-SECRET": cfg.secret, "Plaid-Version": "2020-09-14" },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(tempoMs)
      });
    } catch {
      throw new ErroPlaid("SEM_RESPOSTA", "REDE", 0, null);
    }
    let dados = null;
    try {
      dados = await r.json();
    } catch {
    }
    if (!r.ok) throw new ErroPlaid(String(dados?.error_code || "ERRO_DESCONHECIDO").slice(0, 60), String(dados?.error_type || "API_ERROR").slice(0, 40), r.status, dados?.request_id || null);
    return dados;
  };
}

// js/integracao/modelo.js
var TIPOS_CONTA = ["corrente", "poupanca", "cartao", "emprestimo", "investimento", "outro"];
var r2 = (v) => Math.round(v * 100) / 100;
function numeroOuNulo(v) {
  if (v === null || v === void 0 || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? r2(n) : null;
}
function moedaOuNula(m) {
  const s = String(m || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(s) ? s : null;
}
function dataOuNula(d) {
  const s = String(d || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
var texto = (t, max = 140) => {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};
function chave(provedor, conexao, idExterno) {
  if (!provedor || !conexao || !idExterno) throw new Error("chave externa incompleta");
  return `${provedor}:${conexao}:${idExterno}`;
}
function exigir(cond, msg) {
  if (!cond) throw new Error(msg);
}
function contaExterna(c) {
  exigir(c && c.provedor && c.conexao && c.idExterno, "conta externa sem identifica\xE7\xE3o");
  const tipo = TIPOS_CONTA.includes(c.tipo) ? c.tipo : "outro";
  const divida = tipo === "cartao" || tipo === "emprestimo";
  return Object.freeze({
    provedor: c.provedor,
    conexao: c.conexao,
    idExterno: String(c.idExterno),
    chave: chave(c.provedor, c.conexao, c.idExterno),
    tipo,
    subtipo: texto(c.subtipo, 40),
    nome: texto(c.nome, 80),
    final: c.final ? String(c.final).replace(/\D/g, "").slice(-4) || null : null,
    moeda: moedaOuNula(c.moeda),
    // dinheiro (só corrente/poupança/outro)
    saldoAtual: divida ? null : numeroOuNulo(c.saldoAtual),
    saldoDisponivel: divida ? null : numeroOuNulo(c.saldoDisponivel),
    // dívida (cartão/empréstimo): valor devido, positivo
    divida: divida ? numeroOuNulo(c.divida) : null,
    limite: numeroOuNulo(c.limite),
    creditoDisponivel: tipo === "cartao" ? numeroOuNulo(c.creditoDisponivel) : null,
    saldoEm: c.saldoEm || null
  });
}
function transacao(t) {
  exigir(t && t.provedor && t.conexao && t.idExterno && t.conta, "transa\xE7\xE3o sem identifica\xE7\xE3o");
  const valor = numeroOuNulo(t.valor);
  exigir(valor !== null, "transa\xE7\xE3o sem valor");
  return Object.freeze({
    provedor: t.provedor,
    conexao: t.conexao,
    idExterno: String(t.idExterno),
    chave: chave(t.provedor, t.conexao, t.idExterno),
    conta: String(t.conta),
    // id externo da conta
    data: dataOuNula(t.data),
    dataAutorizada: dataOuNula(t.dataAutorizada),
    valor,
    // + entrou · − saiu
    moeda: moedaOuNula(t.moeda),
    descricao: texto(t.descricao),
    estabelecimento: texto(t.estabelecimento, 80),
    categoriaProvedor: texto(t.categoriaProvedor, 60),
    pendente: !!t.pendente,
    // id externo da pendente que esta transação confirmou (pendente → confirmada)
    idPendenteOrigem: t.idPendenteOrigem ? String(t.idPendenteOrigem) : null
  });
}
function passivoCartao(p) {
  exigir(p && p.provedor && p.conexao && p.conta, "passivo sem identifica\xE7\xE3o");
  return Object.freeze({
    provedor: p.provedor,
    conexao: p.conexao,
    conta: String(p.conta),
    saldoUltimaFatura: numeroOuNulo(p.saldoUltimaFatura),
    dataUltimaFatura: dataOuNula(p.dataUltimaFatura),
    minimo: numeroOuNulo(p.minimo),
    vencimento: dataOuNula(p.vencimento),
    aprs: Array.isArray(p.aprs) ? p.aprs.map((a) => Object.freeze({ tipo: texto(a.tipo, 40), percentual: numeroOuNulo(a.percentual) })) : [],
    ultimoPagamento: p.ultimoPagamento && (p.ultimoPagamento.valor != null || p.ultimoPagamento.data) ? Object.freeze({ valor: numeroOuNulo(p.ultimoPagamento.valor), data: dataOuNula(p.ultimoPagamento.data) }) : null,
    emAtraso: p.emAtraso === true ? true : p.emAtraso === false ? false : null,
    atualizadoEm: p.atualizadoEm || null
  });
}
function loteSync(l) {
  return Object.freeze({
    conexao: l.conexao,
    cursorAnterior: l.cursorAnterior ?? null,
    proximoCursor: l.proximoCursor ?? null,
    adicionadas: Object.freeze([...l.adicionadas || []]),
    modificadas: Object.freeze([...l.modificadas || []]),
    removidas: Object.freeze([...l.removidas || []].map(String))
    // ids externos
  });
}

// js/integracao/provedores/plaid.js
var NOME = "plaid";
var RESTRITOS = Object.freeze(["hsa", "fsa", "health reimbursement arrangement"]);
var TIPO = {
  depository: (s) => RESTRITOS.includes(String(s || "").toLowerCase()) ? "outro" : s === "savings" || s === "money market" || s === "cd" ? "poupanca" : "corrente",
  credit: () => "cartao",
  loan: () => "emprestimo",
  investment: () => "investimento"
};
function conta(conexao, a) {
  const tipo = (TIPO[a.type] || (() => "outro"))(a.subtype);
  const b = a.balances || {};
  const base = {
    provedor: NOME,
    conexao,
    idExterno: a.account_id,
    tipo,
    subtipo: a.subtype,
    nome: a.official_name || a.name,
    final: a.mask,
    moeda: b.iso_currency_code,
    limite: b.limit,
    saldoEm: b.last_updated_datetime || null
  };
  if (tipo === "cartao" || tipo === "emprestimo") return contaExterna({ ...base, divida: b.current, creditoDisponivel: b.available });
  return contaExterna({ ...base, saldoAtual: b.current, saldoDisponivel: b.available });
}
function transacaoPlaid(conexao, t) {
  const amount = t.amount === null || t.amount === void 0 ? null : Number(t.amount);
  return transacao({
    provedor: NOME,
    conexao,
    idExterno: t.transaction_id,
    conta: t.account_id,
    data: t.date,
    dataAutorizada: t.authorized_date,
    valor: amount === null ? null : -amount,
    // Plaid: + saiu → Savia: − saiu
    moeda: t.iso_currency_code,
    descricao: t.name || t.original_description,
    estabelecimento: t.merchant_name,
    categoriaProvedor: t.personal_finance_category && t.personal_finance_category.primary || null,
    pendente: t.pending,
    idPendenteOrigem: t.pending_transaction_id
  });
}
function lote(conexao, cursorAnterior, r) {
  return loteSync({
    conexao,
    cursorAnterior,
    proximoCursor: r.next_cursor,
    adicionadas: (r.added || []).map((t) => transacaoPlaid(conexao, t)),
    modificadas: (r.modified || []).map((t) => transacaoPlaid(conexao, t)),
    removidas: (r.removed || []).map((x) => x.transaction_id)
  });
}
function passivos(conexao, r, agora = null) {
  const l = r.liabilities || {};
  const credit = l.credit || [];
  const emprestimo = (x, juros) => passivoCartao({
    provedor: NOME,
    conexao,
    conta: x.account_id,
    saldoUltimaFatura: null,
    dataUltimaFatura: null,
    minimo: x.minimum_payment_amount ?? x.next_monthly_payment ?? null,
    vencimento: x.next_payment_due_date ?? null,
    aprs: juros != null ? [{ tipo: x.interest_rate && x.interest_rate.type ? `juros_${x.interest_rate.type}` : "juros", percentual: juros }] : [],
    ultimoPagamento: { valor: x.last_payment_amount ?? null, data: x.last_payment_date ?? null },
    emAtraso: x.is_overdue ?? (x.past_due_amount != null ? Number(x.past_due_amount) > 0 : null),
    atualizadoEm: agora
  });
  const estudantil = (l.student || []).map((x) => emprestimo(x, x.interest_rate_percentage ?? null));
  const imobiliario = (l.mortgage || []).map((x) => emprestimo(x, x.interest_rate ? x.interest_rate.percentage ?? null : null));
  return [...credit.map((c) => passivoCartao({
    provedor: NOME,
    conexao,
    conta: c.account_id,
    saldoUltimaFatura: c.last_statement_balance,
    dataUltimaFatura: c.last_statement_issue_date,
    minimo: c.minimum_payment_amount,
    vencimento: c.next_payment_due_date,
    aprs: (c.aprs || []).map((a) => ({ tipo: a.apr_type, percentual: a.apr_percentage })),
    ultimoPagamento: { valor: c.last_payment_amount, data: c.last_payment_date },
    emAtraso: c.is_overdue,
    atualizadoEm: agora
  })), ...estudantil, ...imobiliario];
}

// supabase/functions/_bank/webhook.ts
var deB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
var json = (s) => JSON.parse(new TextDecoder().decode(deB64url(s)));
var IDADE_MAXIMA_S = 5 * 60;
async function verificarWebhook(jwt, corpoBruto, buscarChave, agoraS) {
  if (!jwt || jwt.length > 4096) return { ok: false, motivo: "SEM_ASSINATURA" };
  const partes = jwt.split(".");
  if (partes.length !== 3) return { ok: false, motivo: "FORMATO" };
  let cab, carga;
  try {
    cab = json(partes[0]);
    carga = json(partes[1]);
  } catch {
    return { ok: false, motivo: "FORMATO" };
  }
  if (cab.alg !== "ES256") return { ok: false, motivo: "ALG" };
  if (typeof cab.kid !== "string" || !cab.kid) return { ok: false, motivo: "KID" };
  const chave3 = await buscarChave(cab.kid);
  if (!chave3 || chave3.kty !== "EC" || chave3.crv !== "P-256") return { ok: false, motivo: "CHAVE" };
  if (chave3.expired_at && chave3.expired_at <= agoraS) return { ok: false, motivo: "CHAVE_EXPIRADA" };
  let valida = false;
  try {
    const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: chave3.x, y: chave3.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    valida = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, deB64url(partes[2]), new TextEncoder().encode(`${partes[0]}.${partes[1]}`));
  } catch {
    valida = false;
  }
  if (!valida) return { ok: false, motivo: "ASSINATURA" };
  if (typeof carga.iat !== "number" || agoraS - carga.iat > IDADE_MAXIMA_S || carga.iat - agoraS > 60) return { ok: false, motivo: "IDADE" };
  const sha = await sha256Hex(corpoBruto);
  if (typeof carga.request_body_sha256 !== "string" || !iguaisTempoConstante(carga.request_body_sha256, sha)) return { ok: false, motivo: "CORPO" };
  return { ok: true, sha };
}
function cacheDeChaves(buscar) {
  const mem = /* @__PURE__ */ new Map();
  return async (kid) => {
    const c = mem.get(kid);
    if (c && !c.expired_at) return c;
    const nova = await buscar(kid);
    if (nova) mem.set(kid, nova);
    return nova;
  };
}

// supabase/functions/_bank/logica.ts
var ErroBanco = class extends Error {
  constructor(codigo) {
    super(codigo);
    this.codigo = codigo;
  }
};
var MSG = {
  sessao: "Entre de novo para continuar.",
  naoEncontrada: "Conex\xE3o n\xE3o encontrada.",
  limite: "Muitas tentativas. Tente de novo daqui a pouco.",
  dados: "Confira os dados e tente de novo.",
  indisponivel: "O banco n\xE3o respondeu agora. Tente de novo mais tarde.",
  reconectar: "Este banco precisa ser reconectado.",
  jaConectado: "Este banco j\xE1 est\xE1 conectado.",
  ocupado: "J\xE1 estou atualizando este banco. Tente de novo em instantes.",
  falha: "N\xE3o consegui concluir agora. Tente de novo.",
  naoLiberado: "A conex\xE3o com bancos ainda n\xE3o est\xE1 dispon\xEDvel para esta conta.",
  semVagas: "N\xE3o h\xE1 vaga para uma nova conex\xE3o agora. Os bancos j\xE1 conectados continuam funcionando.",
  emAndamento: "J\xE1 existe uma conex\xE3o em andamento. Termine ou feche a anterior antes de abrir outra."
};
var LIMITE_WEBHOOK_ITEM_HORA = 30;
var ESCOPOS = ["transactions", "liabilities", "balance"];
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var PEDE_RECONEXAO = /* @__PURE__ */ new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "ACCESS_NOT_GRANTED", "INVALID_UPDATED_USERNAME", "ITEM_LOCKED", "USER_SETUP_REQUIRED"]);
var INDISPONIVEL = /* @__PURE__ */ new Set(["INSTITUTION_DOWN", "INSTITUTION_NOT_RESPONDING", "INSTITUTION_NOT_AVAILABLE", "INSTITUTION_NO_LONGER_SUPPORTED", "SEM_RESPOSTA"]);
var SEM_PASSIVOS = /* @__PURE__ */ new Set(["PRODUCTS_NOT_SUPPORTED", "NO_LIABILITY_ACCOUNTS", "PRODUCT_NOT_ENABLED", "NO_ACCOUNTS"]);
var ITEM_SUMIU = /* @__PURE__ */ new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);
var ok = (body = {}, status = 200) => ({ status, body: { ok: true, ...body } });
var erro = (status, mensagem, codigo) => ({ status, body: { ok: false, erro: mensagem, ...codigo ? { codigo } : {} } });
var linhaConta = (c) => ({
  id_externo: c.idExterno,
  tipo: c.tipo,
  subtipo: c.subtipo,
  nome: c.nome,
  final: c.final,
  moeda: c.moeda,
  saldo_atual: c.saldoAtual,
  saldo_disponivel: c.saldoDisponivel,
  divida: c.divida,
  limite: c.limite,
  credito_disponivel: c.creditoDisponivel,
  saldo_em: c.saldoEm
});
var linhaTransacao = (t) => ({
  id_externo: t.idExterno,
  conta: t.conta,
  data: t.data,
  data_autorizada: t.dataAutorizada,
  valor: t.valor,
  moeda: t.moeda,
  descricao: t.descricao,
  estabelecimento: t.estabelecimento,
  categoria_provedor: t.categoriaProvedor,
  pendente: t.pendente,
  id_pendente_origem: t.idPendenteOrigem
});
var linhaPassivo = (p) => ({
  conta: p.conta,
  saldo_ultima_fatura: p.saldoUltimaFatura,
  data_ultima_fatura: p.dataUltimaFatura,
  minimo: p.minimo,
  vencimento: p.vencimento,
  aprs: p.aprs,
  ultimo_pagamento_valor: p.ultimoPagamento?.valor ?? null,
  ultimo_pagamento_data: p.ultimoPagamento?.data ?? null,
  em_atraso: p.emAtraso
});
function codigoDe(e) {
  if (e instanceof ErroPlaid) return `PLAID_${e.codigo}`;
  if (e instanceof ErroBanco) return `DB_${e.codigo}`;
  if (e instanceof ErroConfig) return `CONFIG_${e.message}`;
  if (e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message)) return e.message;
  return "INESPERADO";
}
async function registrarFalha(cx, e, d) {
  if (!(e instanceof ErroPlaid)) return;
  const status = PEDE_RECONEXAO.has(e.codigo) ? "reconectar" : INDISPONIVEL.has(e.codigo) ? "indisponivel" : null;
  if (status) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: status, p_erro: e.codigo }).catch(() => {
  });
}
function recusaVaga(motivo) {
  return motivo === "EM_ANDAMENTO" ? erro(409, MSG.emAndamento, "EM_ANDAMENTO") : erro(409, MSG.semVagas, "SEM_VAGAS");
}
async function trocar(user, corpo, d) {
  const pub = corpo.public_token;
  if (typeof pub !== "string" || !pub.startsWith(`public-${d.ambiente}-`) || pub.length > 200) return erro(400, MSG.dados);
  const nome = typeof corpo.instituicao_nome === "string" ? corpo.instituicao_nome.slice(0, 80) : null;
  if (corpo.vaga !== void 0 && (typeof corpo.vaga !== "string" || !UUID.test(corpo.vaga))) return erro(400, MSG.dados);
  const cv = await d.rpc("bank_srv_vaga_consumir", { p_vaga: corpo.vaga ?? null, p_user: user, p_ambiente: d.ambiente });
  if (!cv?.ok) return recusaVaga(cv?.motivo);
  const vaga = cv.vaga;
  const resultado = (ok_, codigo) => d.rpc("bank_srv_vaga_resultado", { p_vaga: vaga, p_user: user, p_ambiente: d.ambiente, p_ok: ok_, p_codigo: codigo }).catch(() => {
  });
  try {
    const r = await trocarComVaga(user, pub, nome, corpo, d);
    await resultado(r.status < 400, r.status < 400 ? null : String(r.body?.codigo || r.status));
    return r;
  } catch (e) {
    await resultado(false, codigoDe(e));
    throw e;
  }
}
async function trocarComVaga(user, pub, nome, corpo, d) {
  if (typeof corpo.instituicao_id === "string" && await d.rpc("bank_srv_conexao_viva", { p_user: user, p_instituicao: corpo.instituicao_id })) {
    return erro(409, MSG.jaConectado, "JA_CONECTADO");
  }
  const tr = await d.plaid("/item/public_token/exchange", { public_token: pub });
  const token = tr.access_token, item = tr.item_id;
  if (!tokenDoAmbiente(token, d.ambiente) || typeof item !== "string") throw new Error("AMBIENTE_TOKEN");
  let cxId = null;
  try {
    const info = await d.plaid("/item/get", { access_token: token });
    const instituicao = info?.item?.institution_id || "desconhecida";
    if (await d.rpc("bank_srv_conexao_viva", { p_user: user, p_instituicao: instituicao })) {
      await d.plaid("/item/remove", { access_token: token }).catch(() => {
      });
      return erro(409, MSG.jaConectado, "JA_CONECTADO");
    }
    const c = await cifrar(d.cofre, token, contexto({ ambiente: d.ambiente, provedor: "plaid", item, user }));
    cxId = await d.rpc("bank_srv_registrar_conexao", {
      p_user: user,
      p_ambiente: d.ambiente,
      p_item: item,
      p_instituicao: instituicao,
      p_instituicao_nome: nome,
      p_escopos: ESCOPOS,
      p_token: c.token,
      p_iv: c.iv,
      p_chave_versao: c.versao
    });
  } catch (e) {
    if (!cxId) await d.plaid("/item/remove", { access_token: token }).catch(() => {
    });
    throw e;
  }
  const cx = { id: cxId, item, user_id: user };
  const contas = await salvarContas(cx, token, d);
  const extras = {};
  try {
    extras.transacoes = await sincronizarComTrava({ ...cx, cursor: null }, token, d) ?? { emAndamento: true };
  } catch (e) {
    extras.transacoes = { adiado: codigoDe(e) };
  }
  try {
    extras.passivos = await salvarPassivos(cx, token, d);
  } catch (e) {
    extras.passivos = { adiado: codigoDe(e) };
  }
  return ok({ conexao: cxId, contas, ...extras }, 201);
}
async function abrirToken(cx, user, d) {
  const cif = { token: cx.token, iv: cx.iv, versao: cx.chave_versao };
  const aad = contexto({ ambiente: cx.ambiente, provedor: cx.provedor, item: cx.item, user });
  const token = await decifrar(d.cofre, cif, aad);
  if (!tokenDoAmbiente(token, d.ambiente)) throw new Error("AMBIENTE_TOKEN");
  if (precisaRecifrar(d.cofre, cif)) {
    const novo = await cifrar(d.cofre, token, aad);
    await d.rpc("bank_srv_trocar_segredo", { p_conexao: cx.id, p_versao_antiga: cif.versao, p_token: novo.token, p_iv: novo.iv, p_chave_versao: novo.versao }).catch(() => {
    });
  }
  return token;
}
async function salvarContas(cx, token, d, agora = false) {
  const r = agora ? await d.plaid("/accounts/balance/get", { access_token: token }, 45e3) : await d.plaid("/accounts/get", { access_token: token });
  const linhas = (r.accounts || []).map((a) => linhaConta(conta(cx.id, a)));
  const desde = new Date(d.agora() - 5e3).toISOString();
  const n = await d.rpc("bank_srv_salvar_contas", { p_conexao: cx.id, p_contas: linhas });
  await marcarSaldo(cx.id, agora ? "tempo_real" : "sincronizacao", desde, d);
  return n;
}
async function marcarSaldo(conexao, fonte, desde, d) {
  await d.rpc("bank_srv_marcar_saldo", { p_conexao: conexao, p_fonte: fonte, p_desde: desde }).catch(() => {
  });
}
async function salvarPassivos(cx, token, d) {
  try {
    const r = await d.plaid("/liabilities/get", { access_token: token });
    const linhas = passivos(cx.id, r, new Date(d.agora()).toISOString()).map(linhaPassivo);
    return linhas.length ? await d.rpc("bank_srv_salvar_passivos", { p_conexao: cx.id, p_passivos: linhas }) : 0;
  } catch (e) {
    if (e instanceof ErroPlaid && SEM_PASSIVOS.has(e.codigo)) return 0;
    throw e;
  }
}
var PAGINAS_MAX = 50;
var TRAVA_SEGUNDOS = 120;
var ORCAMENTO_MS = 9e4;
var TravaPerdida = class extends Error {
  constructor() {
    super("TRAVA_PERDIDA");
  }
};
async function sincronizar(cx, token, d, trava) {
  const inicial = cx.cursor || null;
  const inicio = d.agora();
  const renovar = async () => {
    if (d.agora() - inicio > ORCAMENTO_MS * (trava.segundos / TRAVA_SEGUNDOS)) throw new TravaPerdida();
    if (!await d.rpc("bank_srv_renovar", { p_chave: trava.chave, p_dono: trava.dono, p_segundos: trava.segundos })) throw new TravaPerdida();
  };
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    let cursor = inicial, contas = null;
    const r = { added: [], modified: [], removed: [] };
    try {
      for (let p = 0; ; p++) {
        if (p >= PAGINAS_MAX) throw new Error("PAGINAS_DEMAIS");
        await renovar();
        const pg = await d.plaid("/transactions/sync", { access_token: token, count: 500, ...cursor ? { cursor } : {} });
        r.added.push(...pg.added || []);
        r.modified.push(...pg.modified || []);
        r.removed.push(...pg.removed || []);
        if (Array.isArray(pg.accounts)) contas = pg.accounts;
        cursor = pg.next_cursor || cursor;
        if (!pg.has_more) break;
      }
    } catch (e) {
      if (e instanceof ErroPlaid && e.codigo === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION") continue;
      throw e;
    }
    const semMudanca = cursor === inicial && !r.added.length && !r.modified.length && !r.removed.length;
    if (!contas && !semMudanca) {
      await renovar();
      contas = (await d.plaid("/accounts/get", { access_token: token })).accounts || [];
    }
    const lote2 = lote(cx.id, inicial, { ...r, next_cursor: cursor });
    await renovar();
    const res = await d.rpc("bank_srv_gravar_sync", {
      p_chave: trava.chave,
      p_dono: trava.dono,
      p_inicio: new Date(inicio).toISOString(),
      p_conexao: cx.id,
      p_contas: (contas || []).map((a) => linhaConta(conta(cx.id, a))),
      p_cursor_anterior: inicial,
      p_proximo_cursor: semMudanca ? inicial : lote2.proximoCursor,
      p_adicionadas: lote2.adicionadas.map(linhaTransacao),
      p_modificadas: lote2.modificadas.map(linhaTransacao),
      p_removidas: lote2.removidas
    });
    if ((contas || []).length) await marcarSaldo(cx.id, "sincronizacao", new Date(inicio - 5e3).toISOString(), d);
    if (res?.semMudanca) return { novas: 0, alteradas: 0, removidas: 0, semMudanca: true };
    return { novas: res?.novas ?? 0, alteradas: res?.alteradas ?? 0, removidas: res?.removidas ?? 0, revisar: res?.revisar ?? 0, reenvio: res?.aplicado === false };
  }
  throw new ErroPlaid("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", "TRANSACTIONS_ERROR", 400, null);
}
var VOLTAS_MAX = 5;
async function sincronizarComTrava(cx, token, d, motivo = "AVISO") {
  const segundos = d.travaSegundos ?? TRAVA_SEGUNDOS;
  const chave3 = `sync:${cx.id}`;
  const dono = await d.rpc("bank_srv_trava", { p_chave: chave3, p_segundos: segundos });
  if (!dono) {
    await d.rpc("bank_srv_sync_pedir", { p_conexao: cx.id, p_motivo: motivo }).catch(() => {
    });
    return null;
  }
  const trava = { chave: chave3, dono, segundos };
  const soltar = () => d.rpc("bank_srv_soltar", { p_chave: chave3, p_dono: trava.dono, p_segundos: segundos });
  const soltarTudo = async () => {
    for (let i = 0; i < 3 && await soltar(); i++) ;
  };
  try {
    let total = { novas: 0, alteradas: 0, removidas: 0, revisar: 0 };
    for (let volta = 0; volta < VOLTAS_MAX; volta++) {
      await d.rpc("bank_srv_sync_consumir", { p_conexao: cx.id });
      const atual = await d.rpc("bank_srv_conexao", { p_conexao: cx.id });
      if (!atual || !["ativa", "atualizando", "reconectar", "indisponivel"].includes(atual.status)) break;
      const r = await sincronizar({ ...cx, cursor: atual.cursor }, token, d, trava);
      for (const k of ["novas", "alteradas", "removidas", "revisar"]) total[k] += Number(r[k] || 0);
      total = { ...r, ...Object.fromEntries(["novas", "alteradas", "removidas", "revisar"].map((k) => [k, total[k]])), voltas: volta + 1 };
      const outraVolta = await soltar();
      const pedido = !!await d.rpc("bank_srv_sync_pendentes", { p_user: cx.user_id }).then((l) => (l || []).includes(cx.id)).catch(() => false);
      if (!outraVolta && !pedido) return total;
      if (!outraVolta) {
        const novo = await d.rpc("bank_srv_trava", { p_chave: chave3, p_segundos: segundos });
        if (!novo) return total;
        trava.dono = novo;
      }
    }
    await d.rpc("bank_srv_sync_pedir", { p_conexao: cx.id, p_motivo: "MUITAS_VOLTAS" }).catch(() => {
    });
    await soltarTudo();
    return { ...total, pendente: true };
  } catch (e) {
    await d.rpc("bank_srv_sync_falhou", { p_conexao: cx.id, p_motivo: codigoDe(e).slice(0, 60).replace(/[^A-Z_]/g, "_") || "FALHA" }).catch(() => {
    });
    await soltarTudo().catch(() => {
    });
    throw e;
  }
}
async function revogarNaPlaid(token, d) {
  try {
    await d.plaid("/item/remove", { access_token: token });
  } catch (e) {
    if (!(e instanceof ErroPlaid && ITEM_SUMIU.has(e.codigo))) return false;
  }
  try {
    await d.plaid("/item/get", { access_token: token });
    return false;
  } catch (e) {
    return e instanceof ErroPlaid && ITEM_SUMIU.has(e.codigo);
  }
}
async function tratarWebhook(assinatura, bruto, d) {
  const t0 = d.agora();
  const log = (evento, extra = {}) => d.log({ fn: "banco-webhook", evento, ms: d.agora() - t0, ...extra });
  if (bruto.length > 64 * 1024) {
    log("grande");
    return erro(413, MSG.dados);
  }
  const v = await verificarWebhook(assinatura, bruto, d.chave, Math.floor(d.agora() / 1e3));
  if (!v.ok) {
    log("recusado", { motivo: v.motivo });
    return erro(401, "Assinatura inv\xE1lida.");
  }
  let w;
  try {
    w = JSON.parse(new TextDecoder().decode(bruto));
  } catch {
    log("corpo");
    return erro(400, MSG.dados);
  }
  const tipo = String(w.webhook_type || "").slice(0, 40), codigo = String(w.webhook_code || "").slice(0, 60);
  if (w.environment && w.environment !== d.ambiente) {
    log("outro_ambiente", { tipo, codigo });
    return ok({ ignorado: true });
  }
  const item = typeof w.item_id === "string" ? w.item_id : null;
  if (!await d.rpc("bank_srv_registrar_webhook", { p_sha: v.sha, p_item: item, p_tipo: tipo, p_codigo: codigo })) {
    log("repetido", { tipo, codigo });
    return ok({ repetido: true });
  }
  const resultado = (r) => d.rpc("bank_srv_webhook_resultado", { p_sha: v.sha, p_resultado: r }).catch(() => {
  });
  if (tipo === "LINK") {
    const r = await webhookDoLink(codigo, w, d).catch((e) => `FALHOU_${codigoDe(e)}`.slice(0, 60));
    await resultado(r);
    log("link", { codigo, resultado: r });
    return ok({ recebido: true });
  }
  const cx = item ? await d.rpc("bank_srv_conexao", { p_item: item }) : null;
  if (!cx || cx.ambiente !== d.ambiente || ["desconectada", "desconectando"].includes(cx.status)) {
    await resultado("IGNORADO");
    log("ignorado", { tipo, codigo });
    return ok({ ignorado: true });
  }
  if (!await d.rpc("bank_srv_limite", { p_chave: `i:${cx.id}`, p_janela_seg: 3600, p_max: LIMITE_WEBHOOK_ITEM_HORA })) {
    await resultado("LIMITE");
    log("limite", { tipo, codigo });
    return ok({ adiado: true });
  }
  const depois = async () => {
    try {
      const r = await processarWebhook(cx, tipo, codigo, w, d);
      await resultado(r);
      log("processado", { tipo, codigo, resultado: r });
    } catch (e) {
      await registrarFalha(cx, e, d);
      await resultado(`FALHOU_${codigoDe(e)}`.slice(0, 60));
      log("falhou", { tipo, codigo, erro: codigoDe(e) });
    }
  };
  return { ...ok({ recebido: true }), depois };
}
async function webhookDoLink(codigo, w, d) {
  if (!["ITEM_ADD_RESULT", "SESSION_FINISHED"].includes(codigo) || typeof w.link_token !== "string") return "SEM_ACAO";
  const v = await d.rpc("bank_srv_vaga_por_link", { p_link_hash: await sha256Hex(w.link_token), p_ambiente: d.ambiente });
  if (!v?.vaga || !v.user_id) return "VAGA_DESCONHECIDA";
  const publicos = [w.public_token, ...Array.isArray(w.public_tokens) ? w.public_tokens : []].filter((x) => typeof x === "string");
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
async function processarWebhook(cx, tipo, codigo, w, d) {
  const status = (s, e = null) => d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: s, p_erro: e });
  if (tipo === "ITEM") {
    if (codigo === "ERROR") {
      const c = String(w.error?.error_code || "ITEM_ERROR");
      await status(PEDE_RECONEXAO.has(c) ? "reconectar" : "indisponivel", /^[A-Z_]{3,60}$/.test(c) ? c : "ITEM_ERROR");
      return "STATUS";
    }
    if (codigo === "PENDING_EXPIRATION" || codigo === "PENDING_DISCONNECT") {
      await status("reconectar", codigo);
      return "STATUS";
    }
    if (codigo === "USER_PERMISSION_REVOKED" || codigo === "USER_ACCOUNT_REVOKED") {
      let removido = false;
      if (cx.token) {
        try {
          removido = await revogarNaPlaid(await abrirToken(cx, cx.user_id, d), d);
        } catch {
          removido = false;
        }
      }
      await status("revogada", codigo);
      return removido ? "REVOGADA_E_REMOVIDA" : "REVOGADA";
    }
    if (codigo === "LOGIN_REPAIRED") {
      await status("ativa");
      return "STATUS";
    }
  }
  if (!cx.token) return "SEM_TOKEN";
  const token = await abrirToken(cx, cx.user_id, d);
  if (tipo === "TRANSACTIONS" && ["SYNC_UPDATES_AVAILABLE", "INITIAL_UPDATE", "HISTORICAL_UPDATE", "DEFAULT_UPDATE"].includes(codigo)) {
    if (cx.status === "revogada") return "IGNORADO";
    return await sincronizarComTrava(cx, token, d, codigo.replace(/[^A-Z_]/g, "_") || "AVISO") ? "SINCRONIZADO" : "PEDIDO_GUARDADO";
  }
  if (tipo === "LIABILITIES" && codigo === "DEFAULT_UPDATE") {
    await salvarPassivos(cx, token, d);
    return "PASSIVOS";
  }
  if (tipo === "ITEM" && codigo === "NEW_ACCOUNTS_AVAILABLE") {
    await salvarContas(cx, token, d);
    return "CONTAS";
  }
  return "SEM_ACAO";
}

// supabase/functions/_bank/servidor.ts
var env = (k) => Deno.env.get(k) || "";
var auth = (k) => k.startsWith("eyJ") ? { Authorization: `Bearer ${k}` } : {};
var pronto = null;
function dependencias(fn, sandbox) {
  return pronto ??= montar(fn, sandbox);
}
async function montar(fn, sandbox) {
  if (!["teste", "producao"].includes(env("SAVIA_BANK_PROJETO"))) throw new ErroConfig("PROJETO_INDEFINIDO");
  const cfg = configPlaid(env);
  conferirAmbiente(cfg.ambiente, env, !!sandbox);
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
    ...sandbox && cfg.ambiente === "sandbox" ? { sandbox } : {},
    cofre,
    rpc: rpcServico(REST, SERVICO),
    async usuario(authorization) {
      if (!authorization || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization)) return null;
      const r = await fetch(`${AUTH}/user`, { headers: { apikey: ANON, Authorization: authorization } });
      if (!r.ok) {
        await r.body?.cancel();
        return null;
      }
      const u = await r.json();
      return typeof u?.id === "string" ? u.id : null;
    },
    webhookUrl: env("SAVIA_BANK_WEBHOOK_URL") || `${BASE}/functions/v1/banco-webhook`,
    redirectUri: /^https:\/\/[a-z0-9.-]+(\/[\w\/-]*)?$/i.test(redirect) ? redirect : null,
    log: (e) => console.log(JSON.stringify({ ...e, fn })),
    agora: () => Date.now()
  };
}
function rpcServico(rest, servico) {
  return async (nome, args) => {
    const r = await fetch(`${rest}/rpc/${nome}`, {
      method: "POST",
      headers: { apikey: servico, ...auth(servico), "Content-Type": "application/json" },
      body: JSON.stringify(args)
    });
    const t = await r.text();
    let j = null;
    try {
      j = t ? JSON.parse(t) : null;
    } catch {
    }
    if (!r.ok) throw new ErroBanco(typeof j?.code === "string" && /^[A-Z0-9]{5}$/.test(j.code) ? j.code : `HTTP${r.status}`);
    return j;
  };
}
function emSegundoPlano(p) {
  const er = globalThis.EdgeRuntime;
  if (er?.waitUntil) er.waitUntil(p);
  else p.catch(() => {
  });
}

// supabase/functions/banco-webhook/index.ts
var chave2 = null;
Deno.serve(async (req) => {
  const json2 = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json2(405, { ok: false });
  let d;
  try {
    d = await dependencias("banco-webhook");
  } catch (e) {
    console.log(JSON.stringify({ fn: "banco-webhook", evento: "configuracao", codigo: e instanceof Error ? e.message.slice(0, 40) : "?" }));
    return json2(503, { ok: false });
  }
  chave2 ??= cacheDeChaves(async (kid) => {
    try {
      return (await d.plaid("/webhook_verification_key/get", { key_id: kid }))?.key || null;
    } catch {
      return null;
    }
  });
  const bruto = new Uint8Array(await req.arrayBuffer());
  const r = await tratarWebhook(req.headers.get("plaid-verification"), bruto, { ...d, chave: chave2 });
  if (r.depois) emSegundoPlano(r.depois());
  return json2(r.status, r.body);
});
