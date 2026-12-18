// Savia Bank Connect — pacote da função banco-teste, gerado por scripts/empacotar_funcoes.sh a partir de supabase/functions/banco-teste. Não editar à mão.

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
var IDADE_MAXIMA_S = 5 * 60;

// supabase/functions/_bank/logica.ts
var limiteDe = (acao, d) => LIMITES[acao] || (d.sandbox && d.ambiente === "sandbox" && acao.startsWith("sandbox_") ? d.sandbox.limites[acao] : void 0);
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
var LIMITES = {
  criar_link: { max: 10, por: "pessoa" },
  reconectar: { max: 10, por: "conexao" },
  reconectado: { max: 10, por: "conexao" },
  trocar: { max: 5, por: "pessoa" },
  contas: { max: 12, por: "conexao" },
  sincronizar: { max: 12, por: "conexao" },
  saldos: { max: 6, por: "conexao" },
  passivos: { max: 12, por: "conexao" },
  revogar: { max: 10, por: "conexao" },
  desconectar: { max: 10, por: "conexao" },
  instituicoes: { max: 5, por: "pessoa" },
  link_saiu: { max: 20, por: "pessoa" },
  conferir_vagas: { max: 20, por: "pessoa" },
  retomar: { max: 20, por: "pessoa" }
};
var LIMITE_PESSOA_HORA = 60;
var ESCOPOS = ["transactions", "liabilities", "balance"];
var PRIORIDADE = ["Citi", "Chase"];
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
async function tratarPedido(authorization, corpo, d) {
  const t0 = d.agora();
  const acao = typeof corpo.acao === "string" ? corpo.acao : "";
  const user = await d.usuario(authorization).catch(() => null);
  if (!user) return erro(401, MSG.sessao);
  const lim = limiteDe(acao, d);
  if (!lim) return erro(400, MSG.dados);
  if (!await d.rpc("bank_srv_liberado", { p_user: user }).catch(() => false)) return erro(403, MSG.naoLiberado, "NAO_LIBERADO");
  const conexaoId = corpo.conexao;
  if (lim.por === "conexao" && (typeof conexaoId !== "string" || !UUID.test(conexaoId))) return erro(400, MSG.dados);
  try {
    if (!await d.rpc("bank_srv_limite", { p_chave: `u:${user}`, p_janela_seg: 3600, p_max: LIMITE_PESSOA_HORA })) return fim(erro(429, MSG.limite), "limite");
    const alvo = lim.por === "conexao" ? `c:${conexaoId}:${acao}` : `u:${user}:${acao}`;
    if (!await d.rpc("bank_srv_limite", { p_chave: alvo, p_janela_seg: 3600, p_max: lim.max })) return fim(erro(429, MSG.limite), "limite");
    const r = await executar(acao, user, corpo, d);
    return fim(r, r.status < 400 ? "ok" : "recusado");
  } catch (e) {
    return fim(traduzir(e), "erro", e);
  }
  function fim(r, evento, e) {
    d.log({ fn: "banco", acao, evento, status: r.status, ...e ? { codigo: codigoDe(e) } : {}, ms: d.agora() - t0 });
    return r;
  }
}
function codigoDe(e) {
  if (e instanceof ErroPlaid) return `PLAID_${e.codigo}`;
  if (e instanceof ErroBanco) return `DB_${e.codigo}`;
  if (e instanceof ErroConfig) return `CONFIG_${e.message}`;
  if (e instanceof Error && /^[A-Z_]{3,40}$/.test(e.message)) return e.message;
  return "INESPERADO";
}
function traduzir(e) {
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
async function executar(acao, user, corpo, d) {
  if (d.sandbox && d.ambiente === "sandbox" && d.sandbox.limites[acao]?.por === "pessoa") return d.sandbox.simular(user, corpo, d, trocar);
  switch (acao) {
    case "criar_link":
      return criarLink(user, null, d);
    case "trocar":
      return trocar(user, corpo, d);
    case "link_saiu": {
      if (typeof corpo.vaga !== "string" || !UUID.test(corpo.vaga)) return erro(400, MSG.dados);
      return ok(await conferirVaga(user, corpo.vaga, "link_saiu", d));
    }
    case "retomar": {
      const ids = await d.rpc("bank_srv_sync_pendentes", { p_user: user }) || [];
      const feitas = [];
      for (const id of ids.slice(0, 3)) {
        const cx2 = await d.rpc("bank_srv_conexao", { p_conexao: id });
        if (!cx2 || cx2.user_id !== user || !cx2.token) continue;
        try {
          const r = await sincronizarComTrava(cx2, await abrirToken(cx2, user, d), d, "RETOMADA");
          feitas.push({ conexao: id, ok: !!r });
        } catch (e) {
          await registrarFalha(cx2, e, d);
          feitas.push({ conexao: id, ok: false });
        }
      }
      return ok({ retomadas: feitas });
    }
    case "conferir_vagas": {
      const pend = await d.rpc("bank_srv_vagas_pendentes", { p_user: user, p_ambiente: d.ambiente }) || [];
      const res = [];
      for (const v of pend.slice(0, 3)) res.push({ vaga: v.vaga, ...await conferirVaga(user, v.vaga, "conferir", d, v) });
      return ok({ vagas: res });
    }
    case "instituicoes": {
      const lista = [];
      for (const busca of PRIORIDADE) {
        const r = await d.plaid("/institutions/search", { query: busca, products: ["transactions"], country_codes: ["US"], options: { include_optional_metadata: false } });
        for (const i of (r.institutions || []).slice(0, 3)) {
          const produtos = Array.isArray(i.products) ? i.products : [];
          lista.push({ busca, id: i.institution_id, nome: i.name, oauth: !!i.oauth, transacoes: produtos.includes("transactions"), cartoes: produtos.includes("liabilities") });
        }
      }
      return ok({ instituicoes: lista });
    }
  }
  const cx = await d.rpc("bank_srv_conexao", { p_conexao: corpo.conexao, p_user: user });
  if (!cx || cx.status === "desconectada") return erro(404, MSG.naoEncontrada);
  if (cx.ambiente !== d.ambiente) return erro(409, MSG.falha, "AMBIENTE");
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
async function acaoComToken(acao, cx, token, corpo, d) {
  switch (acao) {
    case "reconectar":
      return criarLink(cx.user_id, token, d);
    case "reconectado": {
      const item = await d.plaid("/item/get", { access_token: token });
      if (item?.item?.error) return erro(409, MSG.reconectar, "RECONECTAR");
      await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: "ativa", p_erro: null });
      return ok();
    }
    case "contas":
      return ok({ contas: await salvarContas(cx, token, d) });
    case "saldos":
      return ok({ contas: await salvarContas(cx, token, d, true) });
    case "passivos":
      return ok({ passivos: await salvarPassivos(cx, token, d) });
    case "sincronizar": {
      const r = await sincronizarComTrava(cx, token, d);
      return r ? ok(r) : ok({ emAndamento: true }, 202);
    }
  }
  if (d.sandbox && d.ambiente === "sandbox" && acao.startsWith("sandbox_")) {
    const r = await d.sandbox.comToken(acao, cx, token, corpo, d);
    if (r) return r;
  }
  return erro(400, MSG.dados);
}
async function registrarFalha(cx, e, d) {
  if (!(e instanceof ErroPlaid)) return;
  const status = PEDE_RECONEXAO.has(e.codigo) ? "reconectar" : INDISPONIVEL.has(e.codigo) ? "indisponivel" : null;
  if (status) await d.rpc("bank_srv_marcar_status", { p_conexao: cx.id, p_status: status, p_erro: e.codigo }).catch(() => {
  });
}
function lerSessaoDoLink(r) {
  const sessoes = Array.isArray(r?.link_sessions) ? r.link_sessions : [];
  const publicos = [];
  let terminou = false;
  for (const s of sessoes) {
    const itens = Array.isArray(s?.results?.item_add_results) ? s.results.item_add_results : [];
    for (const it of itens) if (typeof it?.public_token === "string") publicos.push({ token: it.public_token, instituicao_id: it.institution?.institution_id ?? null, instituicao_nome: it.institution?.name ?? null });
    const ps = s?.on_success?.public_token;
    if (typeof ps === "string" && !publicos.some((p) => p.token === ps)) publicos.push({ token: ps, instituicao_id: s.on_success?.metadata?.institution?.institution_id ?? null, instituicao_nome: s.on_success?.metadata?.institution?.name ?? null });
    if (s?.finished_at || s?.on_exit || s?.exit) terminou = true;
  }
  return { publicos, terminouSemConexao: terminou && publicos.length === 0, semDados: sessoes.length === 0 };
}
async function conferirVaga(user, vaga, motivo, d, linha) {
  if (!linha) {
    const pend = await d.rpc("bank_srv_vagas_pendentes", { p_user: user, p_ambiente: d.ambiente }) || [];
    linha = pend.find((v) => v.vaga === vaga);
  }
  if (!linha) return { cancelada: false, situacao: "resolvida" };
  if (!linha.link_cifrado) {
    const antiga = Date.parse(linha.criada_em) < d.agora() - 10 * 60 * 1e3;
    if (motivo === "link_saiu" || antiga) {
      const c = await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: "sem_link" });
      return { cancelada: !!c, situacao: "sem_link" };
    }
    return { cancelada: false, situacao: "aguardando" };
  }
  let sessao;
  try {
    const link = await decifrar(d.cofre, JSON.parse(linha.link_cifrado), contexto({ ambiente: d.ambiente, provedor: "plaid-link", item: vaga, user }));
    sessao = lerSessaoDoLink(await d.plaid("/link/token/get", { link_token: link }));
  } catch (e) {
    d.log({ fn: "banco", evento: "vaga_sem_confirmacao", erro: codigoDe(e) });
    return { cancelada: false, situacao: "sem_confirmacao" };
  }
  if (sessao.publicos.length) {
    const p = sessao.publicos[0];
    const r = await trocar(user, { public_token: p.token, vaga, instituicao_id: p.instituicao_id, instituicao_nome: p.instituicao_nome }, d);
    return { cancelada: false, situacao: "concluida_pelo_servidor", status: r.status };
  }
  if (sessao.terminouSemConexao) {
    const c = await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: motivo === "link_saiu" ? "link_saiu" : "plaid_sem_conexao" });
    return { cancelada: !!c, situacao: "plaid_confirmou_sem_conexao" };
  }
  return { cancelada: false, situacao: "sem_confirmacao" };
}
function recusaVaga(motivo) {
  return motivo === "EM_ANDAMENTO" ? erro(409, MSG.emAndamento, "EM_ANDAMENTO") : erro(409, MSG.semVagas, "SEM_VAGAS");
}
async function criarLink(user, tokenUpdate, d) {
  let vaga = null;
  if (!tokenUpdate) {
    const v = await d.rpc("bank_srv_vaga_reservar", { p_user: user, p_ambiente: d.ambiente });
    if (!v?.ok || typeof v.vaga !== "string") return recusaVaga(v?.motivo);
    vaga = v.vaga;
  }
  const base = {
    client_name: "Savia",
    language: "en",
    country_codes: ["US"],
    user: { client_user_id: user },
    webhook: d.webhookUrl,
    ...d.redirectUri ? { redirect_uri: d.redirectUri } : {}
  };
  const pedido = tokenUpdate ? { ...base, access_token: tokenUpdate } : { ...base, products: PRODUTOS.obrigatorios, optional_products: PRODUTOS.opcionais, transactions: { days_requested: 90 } };
  let r;
  try {
    r = await d.plaid("/link/token/create", pedido);
  } catch (e) {
    if (vaga) await d.rpc("bank_srv_vaga_cancelar", { p_vaga: vaga, p_user: user, p_motivo: "link_falhou" }).catch(() => {
    });
    throw e;
  }
  if (vaga) {
    const cif = JSON.stringify(await cifrar(d.cofre, r.link_token, contexto({ ambiente: d.ambiente, provedor: "plaid-link", item: vaga, user })));
    await d.rpc("bank_srv_vaga_link", { p_vaga: vaga, p_user: user, p_expira: r.expiration || null, p_link_cifrado: cif, p_link_hash: await sha256Hex(r.link_token) }).catch(() => {
    });
  }
  return ok({ link_token: r.link_token, expira: r.expiration, modo: tokenUpdate ? "reconectar" : "novo", ...vaga ? { vaga } : {} });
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
  const chave2 = `sync:${cx.id}`;
  const dono = await d.rpc("bank_srv_trava", { p_chave: chave2, p_segundos: segundos });
  if (!dono) {
    await d.rpc("bank_srv_sync_pedir", { p_conexao: cx.id, p_motivo: motivo }).catch(() => {
    });
    return null;
  }
  const trava = { chave: chave2, dono, segundos };
  const soltar = () => d.rpc("bank_srv_soltar", { p_chave: chave2, p_dono: trava.dono, p_segundos: segundos });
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
        const novo = await d.rpc("bank_srv_trava", { p_chave: chave2, p_segundos: segundos });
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
async function desconectar(cx, user, apagar, d) {
  const antes = await d.rpc("bank_srv_desconectar", { p_conexao: cx.id, p_user: user, p_apagar: apagar });
  if (antes === "revogada" || !cx.token) {
    await d.rpc("bank_srv_finalizar_desconexao", { p_conexao: cx.id });
    return ok({ desconectada: true, dadosApagados: apagar });
  }
  const token = await abrirToken(cx, user, d);
  if (!await revogarNaPlaid(token, d)) return erro(502, MSG.falha, "REVOGACAO_PENDENTE");
  await d.rpc("bank_srv_finalizar_desconexao", { p_conexao: cx.id });
  return ok({ desconectada: true, dadosApagados: apagar, revogadaNaPlaid: true });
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

// supabase/functions/_bank/servir_banco.ts
var ORIGENS = (env("SAVIA_BANK_ORIGENS") || env("SAVIA_ORIGENS")).split(",").map((s) => s.trim()).filter(Boolean);
var cors = (o) => ({
  "Access-Control-Allow-Origin": o && ORIGENS.includes(o) ? o : ORIGENS[0] || "null",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
});
function servirBanco(sandbox) {
  Deno.serve(async (req) => {
    const origem = req.headers.get("origin");
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origem) });
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors(origem), "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (req.method !== "POST") return json(405, { ok: false, erro: "M\xE9todo n\xE3o permitido." });
    if (!ORIGENS.length || origem && !ORIGENS.includes(origem)) return json(403, { ok: false, erro: "Origem n\xE3o autorizada." });
    let d;
    try {
      d = await dependencias("banco", sandbox);
    } catch (e) {
      console.log(JSON.stringify({ fn: "banco", evento: "configuracao", codigo: e instanceof Error ? e.message.slice(0, 40) : "?" }));
      return json(503, { ok: false, erro: "Conex\xE3o com bancos indispon\xEDvel agora." });
    }
    const texto2 = await req.text();
    if (texto2.length > 16 * 1024) return json(413, { ok: false, erro: "Confira os dados e tente de novo." });
    let corpo;
    try {
      corpo = JSON.parse(texto2);
      if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) throw 0;
    } catch {
      return json(400, { ok: false, erro: "Confira os dados e tente de novo." });
    }
    const r = await tratarPedido(req.headers.get("authorization"), corpo, d);
    return json(r.status, r.body);
  });
}

// supabase/functions/_bank/sandbox.ts
var ENDPOINTS_SANDBOX = Object.freeze([
  "/sandbox/public_token/create",
  "/sandbox/item/fire_webhook",
  "/sandbox/item/reset_login",
  "/sandbox/transactions/create",
  "/transactions/refresh"
]);
var INSTITUICAO = "ins_109508";
var DINAMICO = { instituicao: "ins_109511", nome: "Tartan Bank (Sandbox din\xE2mico)", usuario: "user_transactions_dynamic" };
var CENARIOS_SANDBOX = {
  compra: { descricao: "SAVIA TESTE LOJA", sinal: 1 },
  pagamento: { descricao: "SAVIA TESTE CONTA", sinal: 1 },
  devolvido: { descricao: "RETURNED PAYMENT SAVIA TESTE", sinal: -1 },
  reembolso: { descricao: "SAVIA TESTE LOJA REFUND", sinal: -1 },
  transferencia_revertida: { descricao: "TRANSFER REVERSAL SAVIA TESTE", sinal: -1 },
  juros: { descricao: "INTEREST CHARGE SAVIA TESTE", sinal: 1 }
};
var ok2 = (body = {}) => ({ status: 200, body: { ok: true, ...body } });
var recusa = () => ({ status: 400, body: { ok: false, erro: "Confira os dados e tente de novo." } });
var ferramentasSandbox = {
  limites: {
    sandbox_simular: { max: 5, por: "pessoa" },
    sandbox_testar: { max: 10, por: "conexao" },
    sandbox_transacoes: { max: 10, por: "conexao" },
    sandbox_refresh: { max: 10, por: "conexao" }
  },
  async simular(user, corpo, d, trocar2) {
    if (d.ambiente !== "sandbox") return recusa();
    const dinamico = corpo.dinamico === true;
    const pt = await d.plaid("/sandbox/public_token/create", {
      institution_id: dinamico ? DINAMICO.instituicao : INSTITUICAO,
      initial_products: [...PRODUTOS.obrigatorios, ...PRODUTOS.opcionais],
      options: dinamico ? { webhook: d.webhookUrl, override_username: DINAMICO.usuario, override_password: "pass_good" } : { webhook: d.webhookUrl }
    });
    return trocar2(user, { public_token: pt.public_token, instituicao_nome: dinamico ? DINAMICO.nome : "First Platypus Bank (Sandbox)" }, d);
  },
  async comToken(acao, _cx, token, corpo, d) {
    if (d.ambiente !== "sandbox") return recusa();
    switch (acao) {
      case "sandbox_testar":
        if (corpo.teste === "webhook") await d.plaid("/sandbox/item/fire_webhook", { access_token: token, webhook_code: "SYNC_UPDATES_AVAILABLE" });
        else if (corpo.teste === "reset_login") await d.plaid("/sandbox/item/reset_login", { access_token: token });
        else return recusa();
        return ok2();
      case "sandbox_transacoes": {
        const lista = Array.isArray(corpo.transacoes) ? corpo.transacoes.slice(0, 10) : [];
        if (!lista.length) return recusa();
        const hoje = new Date(d.agora()).toISOString().slice(0, 10);
        const transactions = [];
        for (const t of lista) {
          const c = CENARIOS_SANDBOX[String(t.cenario)];
          const valor = Number(t.valor);
          const dias = Math.max(0, Math.min(60, Math.floor(Number(t.diasAtras) || 0)));
          if (!c || !Number.isFinite(valor) || valor <= 0 || valor > 5e3) return recusa();
          const data = new Date(d.agora() - dias * 864e5).toISOString().slice(0, 10);
          const tx = { date_transacted: data, date_posted: data > hoje ? hoje : data, amount: Math.round(valor * 100) / 100 * c.sinal, description: c.descricao, iso_currency_code: "USD" };
          if (typeof t.conta === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(t.conta)) tx.account_id = t.conta;
          transactions.push(tx);
        }
        await d.plaid("/sandbox/transactions/create", { access_token: token, transactions });
        return ok2({ criadas: transactions.length });
      }
      case "sandbox_refresh":
        await d.plaid("/transactions/refresh", { access_token: token });
        return ok2();
    }
    return null;
  }
};

// supabase/functions/banco-teste/index.ts
servirBanco({ ...ferramentasSandbox, endpoints: ENDPOINTS_SANDBOX });
