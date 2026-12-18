// =========================================================
// BACKEND — login e dados no Supabase.
// Tabelas: wallet_perfis (@usuario) e wallet_carteiras (dados da carteira),
// protegidas por RLS: cada pessoa só lê e grava a própria linha.
// Em demonstração (preview sem banco de teste, computador local ou ?mock)
// usa um backend falso no navegador, com perfis fictícios.
// =========================================================
import { AMBIENTE, ehDemo } from "../config/ambiente.js";
import { LOGIN_TRANSICAO } from "../config/backend.js";
import { perfisDemo, SENHA_DEMO } from "../demo/perfis.js";

const ehEmail = (t) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
// @ guardado na conta (cadastro ou convite já configurado). Nunca o começo
// do e-mail: duas pessoas poderiam ter o mesmo e a cópia local se misturar.
const usuarioDe = (user) => (user && user.user_metadata && user.user_metadata.usuario) || null;
const contaDe = (user) => (user ? { id: user.id, usuario: usuarioDe(user), email: user.email || "" } : null);
// Erro do Supabase Auth → erro com código (a tela escolhe a mensagem)
const comCodigo = (error, padrao = "erro") => { const e = new Error(padrao); e.code = (error && error.code) || padrao; e.reasons = error && error.reasons; e.status = error && error.status; return e; };
// Link vencido ou já usado: o Supabase responde igual para os dois
// ?code= aberto em outro navegador (sem o verificador PKCE): o e-mail já foi
// confirmado pelo Supabase antes do redirecionamento; falta só entrar.
const PKCE = ["pkce_code_verifier_not_found", "flow_state_not_found", "bad_code_verifier", "flow_state_expired"];
export const motivoLink = (error) => (error && (PKCE.includes(error.code) || error.name === "AuthPKCECodeVerifierMissingError") ? "outro_navegador"
  // O Supabase responde 403 otp_expired ("Email link is invalid or has expired") para link vencido, já usado ou
  // inexistente (conferido no Supabase real em 17/12). Versões locais podem responder 401/404/422: mesma mensagem.
  : error && (error.code === "otp_expired" || [401, 403, 404, 410, 422].includes(error.status) || /expired|invalid|not found|already/i.test(error.message || "")) ? "expirado" : "invalido");
// Links de e-mail voltam para a raiz do site (como antes das URLs limpas), que é o endereço
// permitido no Supabase (Redirect URLs) e na função entrar. Trocar para /auth/callback só depois
// de incluir esse caminho nas URLs permitidas (docs/DOMAIN_MIGRATION.md).
const voltarPara = () => location.origin + "/";

// Login seguro: a Edge Function "entrar" resolve @ → e-mail no servidor e
// devolve a sessão do Supabase Auth. O e-mail do @ nunca chega ao navegador.
// Transição controlada (LOGIN_TRANSICAO): só se a função ainda NÃO existe
// (404) usa o caminho antigo. Rede fora ou erro da função → "indisponível",
// nunca o caminho antigo. Depois da 0011 a flag vai para false (etapa J).
async function funcao(corpo) {
  try {
    const r = await fetch(`${AMBIENTE.url}/functions/v1/entrar`, {
      method: "POST",
      headers: { apikey: AMBIENTE.key, Authorization: `Bearer ${AMBIENTE.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    let body = {};
    try { body = await r.json(); } catch { body = {}; }
    return { status: r.status, body };
  } catch { return { status: 0, body: {} }; }
}
const semFuncao = (r) => LOGIN_TRANSICAO && r.status === 404;
const INDISPONIVEL = "Não consegui entrar agora. Tente de novo em alguns minutos.";
async function emailDoLoginAntigo(c, login) {
  const t = String(login || "").trim();
  if (ehEmail(t)) return t.toLowerCase();
  const { data } = await c.rpc("wallet_email_do_usuario", { p_usuario: t.replace(/^@+/, "").toLowerCase() });
  return data || null;
}

let sb = null;
// Meu id pela sessão salva (não depende de rede)
async function meuId(c) {
  const { data } = await c.auth.getSession();
  return data.session?.user?.id || null;
}

async function cliente() {
  if (sb) return sb;
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  sb = createClient(AMBIENTE.url, AMBIENTE.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce", storageKey: "savia-wallet-auth" } });
  return sb;
}

const real = {
  // Sessão salva neste aparelho (sem rede). Os links de e-mail são lidos por
  // retornoLink.js e processados por core/link.js, não pelo supabase-js.
  async sessao() {
    const c = await cliente();
    const { data } = await c.auth.getSession();
    return data.session ? contaDe(data.session.user) : null;
  },
  // Meu perfil no banco: { usuario } | null (sem perfil). Erro de rede → lança.
  async meuPerfil() {
    const c = await cliente(); const id = await meuId(c);
    const { data, error } = await c.from("wallet_perfis").select("usuario").eq("user_id", id).maybeSingle();
    if (error) throw error;
    return data ? { usuario: data.usuario } : null;
  },
  // ---- Links de e-mail ----
  // Formato do Supabase (#access_token): confere no servidor de quem é o
  // link ANTES de trocar a sessão deste aparelho. Nada é salvo aqui.
  async contaDoLink(r) {
    const c = await cliente();
    const { data, error } = await c.auth.getUser(r.sessao.access_token);
    if (error || !data.user) { const e = new Error("link"); e.motivo = motivoLink(error); throw e; }
    return contaDe(data.user);
  },
  // Valida o link no Supabase e abre a sessão de quem ele pertence.
  // Devolve { conta, sessao: bool, tipo, convidada, recuperacao }.
  async validarLink(r) {
    const c = await cliente();
    let res;
    if (r.tokenHash) res = await c.auth.verifyOtp({ token_hash: r.tokenHash, type: r.tipo });
    else if (r.code) res = await c.auth.exchangeCodeForSession(r.code);
    else if (r.sessao) {
      res = await c.auth.setSession(r.sessao);
      // Os tokens vieram na URL (podem ter ficado no histórico do navegador):
      // troco por novos na hora, duas vezes. O Supabase aceita de novo um token
      // trocado só se ele for o "pai" do atual; como "avô", o da URL deixa de
      // valer (e quem tentar usá-lo derruba a sessão inteira).
      for (let i = 0; i < 2 && !res.error; i++) {
        const n = await c.auth.refreshSession();
        if (n.error || !n.data.session) break;
        res = { data: { ...res.data, session: n.data.session, user: n.data.user || res.data.user }, error: null };
      }
    }
    else { const e = new Error("link"); e.motivo = "invalido"; throw e; }
    if (res.error) { const e = new Error("link"); e.motivo = motivoLink(res.error); throw e; }
    const user = res.data.user || (res.data.session && res.data.session.user) || null;
    const tipo = r.tipo || res.data.redirectType || null;
    // O tipo do formato antigo vem da própria URL: confiro com a conta
    const convidada = tipo === "invite" && !!(user && user.invited_at);
    const recuperacao = tipo === "recovery" && !!(user && user.recovery_sent_at);
    return { conta: contaDe(user), sessao: !!res.data.session, tipo, convidada, recuperacao };
  },
  // Sai só deste aparelho (troca de conta por um link)
  async sairLocal() { const c = await cliente(); try { await c.auth.signOut({ scope: "local" }); } catch { /* sem rede: a sessão local some igual */ } },
  // Primeira senha (convite) ou nova senha (recuperação): a sessão do link basta
  async definirSenha(nova) {
    const c = await cliente();
    const { error } = await c.auth.updateUser({ password: nova });
    if (error) throw comCodigo(error);
  },
  // Guardo o @ na conta também (o perfil no banco é a fonte; isto evita
  // depender dele para abrir a sessão sem rede)
  async guardarUsuarioNaConta(usuario) {
    const c = await cliente();
    const { error } = await c.auth.updateUser({ data: { usuario } });
    if (error) throw comCodigo(error);
  },
  // Troca de senha em Ajustes: senha atual (exigida pelo Supabase) e, se ele
  // pedir reautenticação, o código mandado para o meu e-mail
  async pedirCodigo() {
    const c = await cliente();
    const { error } = await c.auth.reauthenticate();
    if (error) throw comCodigo(error);
  },
  async trocarEmail(novo) {
    const c = await cliente();
    const { error } = await c.auth.updateUser({ email: novo }, { emailRedirectTo: voltarPara() });
    if (error) throw comCodigo(error);
  },
  async entrar(login, senha) {
    const c = await cliente();
    const r = await funcao({ acao: "entrar", login, senha });
    if (r.status === 200 && r.body.sessao) {
      const { data, error } = await c.auth.setSession({ access_token: r.body.sessao.access_token, refresh_token: r.body.sessao.refresh_token });
      if (error || !data.user) throw new Error("Não consegui entrar agora. Tente de novo.");
      return { usuario: usuarioDe(data.user), id: data.user.id };
    }
    if (r.status === 401 || r.status === 429 || r.status === 400) throw new Error(r.body.erro || "Usuário ou senha incorretos.");
    if (!semFuncao(r)) throw new Error(INDISPONIVEL);
    // Caminho antigo (só enquanto a função não estiver publicada)
    const email = await emailDoLoginAntigo(c, login);
    if (!email) throw new Error("Usuário ou senha incorretos.");
    const { data, error } = await c.auth.signInWithPassword({ email, password: senha });
    if (error) throw new Error("Usuário ou senha incorretos.");
    return { usuario: usuarioDe(data.user), id: data.user.id };
  },
  async criar(usuario, email, senha) {
    const c = await cliente();
    const r = await funcao({ acao: "disponivel", usuario });
    let livre;
    if (r.status === 200) livre = r.body.livre;
    else if (r.status === 429) throw new Error(r.body.erro || "Muitas tentativas. Espere alguns minutos.");
    else if (semFuncao(r)) { const x = await c.rpc("wallet_usuario_livre", { p_usuario: usuario }); if (x.error) throw new Error("Não consegui verificar o usuário agora."); livre = x.data; }
    else throw new Error("Não consegui verificar o usuário agora. Tente de novo em alguns minutos.");
    if (!livre) throw new Error("Esse usuário já existe.");
    const { data, error } = await c.auth.signUp({ email, password: senha, options: { data: { usuario }, emailRedirectTo: voltarPara() } });
    // Mensagem única: não confirma se o e-mail já tem conta
    if (error) throw new Error("Não consegui criar com esses dados. Se eu já tenho conta, toco em Entrar ou em Esqueci a senha.");
    if (!data.user || !data.session) {
      const e = new Error("Pronto! Mandei um e-mail para confirmar. Depois é só entrar."); e.ok = true; throw e;
    }
    // O perfil nasce junto (gatilho da 0010); o insert abaixo cobre bancos sem a 0010
    try { await c.from("wallet_perfis").insert({ user_id: data.user.id, usuario }); } catch { /* já existe */ }
    return { usuario, id: data.user.id };
  },
  // Carteira importada esperando este @ (vira minha)
  async reivindicar() { const c = await cliente(); try { await c.rpc("wallet_reivindicar"); } catch { /* nada */ } },
  async esqueci(login) {
    const r = await funcao({ acao: "recuperar", login, redirectTo: voltarPara() });
    if (r.status === 429) throw new Error(r.body.erro);
    if (r.status === 200) return;
    if (!semFuncao(r)) throw new Error(INDISPONIVEL);
    const c = await cliente();
    const email = await emailDoLoginAntigo(c, login);
    if (email) await c.auth.resetPasswordForEmail(email, { redirectTo: voltarPara() });
  },
  // Cadastro incompleto (conta sem perfil): cria o perfil com o @ do cadastro.
  // Resposta do banco: ok | ja_tem | invalido | em_uso (sem 0010: "ja_tem", nada a fazer)
  async garantirPerfil(usuario) {
    const c = await cliente();
    const { data, error } = await c.rpc("wallet_completar_perfil", { p_usuario: usuario || "" });
    return error ? "ja_tem" : data;
  },
  async completarPerfil(usuario) {
    const c = await cliente();
    const { data, error } = await c.rpc("wallet_completar_perfil", { p_usuario: usuario });
    if (error) throw new Error("Não consegui salvar agora.");
    return data;
  },
  // Privacidade do @: outras pessoas podem me encontrar para conectar?
  async encontravel() {
    const c = await cliente();
    const { data, error } = await c.from("wallet_perfis").select("encontravel").maybeSingle();
    return error || !data || data.encontravel !== false;
  },
  async definirEncontravel(v) {
    const c = await cliente(); const id = await meuId(c);
    const r = await c.from("wallet_perfis").update({ encontravel: !!v }).eq("user_id", id);
    if (r.error) throw new Error("Não consegui salvar agora.");
  },
  async email() { const c = await cliente(); const { data } = await c.auth.getUser(); return data.user ? data.user.email : ""; },

  // ---- Conexões ---- (de/dono vêm do banco: default auth.uid())
  async conexoes() {
    const c = await cliente();
    const { data, error } = await c.rpc("wallet_minhas_conexoes");
    if (error) throw error;
    return data || [];
  },
  async conectar(usuario) {
    const c = await cliente();
    const { data, error } = await c.rpc("wallet_buscar_usuario", { p_usuario: usuario });
    if (error) throw new Error("Não consegui procurar agora.");
    const alvo = (data || [])[0];
    if (!alvo) throw new Error(`Não achei @${usuario}.`);
    const eu = await meuId(c);
    if (eu && alvo.user_id === eu) throw new Error("Esse é você.");
    const r = await c.from("wallet_conexoes").insert({ para: alvo.user_id });
    if (r.error) throw new Error(/duplicate/i.test(r.error.message) ? "Vocês já estão conectados ou o pedido já foi enviado." : "Não consegui enviar o pedido.");
  },
  async aceitar(id) { const c = await cliente(); const r = await c.from("wallet_conexoes").update({ status: "aceita" }).eq("id", id); if (r.error) throw r.error; },
  async desconectar(id) { const c = await cliente(); const r = await c.from("wallet_conexoes").delete().eq("id", id); if (r.error) throw r.error; },

  // ---- Compartilhados (contas divididas e dívidas entre duas pessoas) ----
  async compartilhados() {
    const c = await cliente();
    const { data, error } = await c.from("wallet_compartilhados").select("*").order("criado_em");
    if (error) throw error;
    return data || [];
  },
  async compartilhar(item) {
    const c = await cliente();
    const { data, error } = await c.from("wallet_compartilhados").insert(item).select().single();
    if (error) throw new Error("Não consegui compartilhar. A conexão foi aceita?");
    return data;
  },
  async atualizarCompartilhado(id, campos) {
    const c = await cliente();
    const r = await c.from("wallet_compartilhados").update({ ...campos, atualizado_em: new Date().toISOString() }).eq("id", id);
    if (r.error) throw r.error;
  },
  async apagarCompartilhado(id) { const c = await cliente(); const r = await c.from("wallet_compartilhados").delete().eq("id", id); if (r.error) throw r.error; },
  async sair() { const c = await cliente(); await c.auth.signOut(); },
  async trocarSenha({ nova, atual, codigo }) {
    const c = await cliente();
    const { error } = await c.auth.updateUser({ password: nova, current_password: atual || undefined, nonce: codigo || undefined });
    if (error) throw comCodigo(error);
  },
  // Carteira do banco com a versão: { dados, versao } | null
  async carregar() {
    const c = await cliente();
    let r = await c.from("wallet_carteiras").select("dados, versao").maybeSingle();
    if (r.error && semVersao(r.error)) r = await c.from("wallet_carteiras").select("dados").maybeSingle();
    if (r.error) throw r.error;
    return r.data ? { dados: r.data.dados, versao: r.data.versao ?? null } : null;
  },
  // Só a versão (para saber se outro aparelho gravou), sem baixar a carteira
  async versaoNoBanco() {
    const c = await cliente();
    const { data, error } = await c.from("wallet_carteiras").select("versao").maybeSingle();
    if (error) { if (semVersao(error)) return null; throw error; }
    return data ? data.versao : 0;
  },
  // Grava só se o banco ainda estiver na versão "base" deste aparelho.
  // { ok: true, versao } ou { ok: false, versao, dados } (conflito: juntar e tentar de novo)
  async salvar(id, dados, base) {
    const c = await cliente();
    const { data, error } = await c.rpc("wallet_salvar_carteira", { p_dados: dados, p_base: base || 0 });
    if (error && semVersao(error)) {
      // Banco ainda sem a 0012: grava como antes (vale a última gravação)
      const up = await c.from("wallet_carteiras").upsert({ user_id: id, dados, updated_at: new Date().toISOString() });
      if (up.error) throw up.error;
      return { ok: true, versao: null };
    }
    if (error) throw error;
    const r = Array.isArray(data) ? data[0] : data;
    if (!r) throw new Error("resposta vazia ao salvar");
    return r.ok ? { ok: true, versao: r.v } : { ok: false, versao: r.v, dados: r.d };
  },
};
// Banco ainda sem a migração 0012 (coluna/função de versão)
const semVersao = (e) => !!e && (e.code === "PGRST202" || e.code === "42883" || e.code === "42703" || /wallet_salvar_carteira|versao/.test(e.message || ""));

// Backend falso (localStorage) — só para testar telas sem internet
const MK = "savia-wallet-mock";
const mdb = () => {
  let d;
  try { d = JSON.parse(localStorage.getItem(MK)); } catch { d = null; }
  // Primeira vez em demonstração: cria os perfis fictícios
  if (!d || !Object.keys(d.users || {}).length) {
    const perfis = perfisDemo();
    d = { users: Object.fromEntries(Object.keys(perfis).map((u) => [u, SENHA_DEMO])), sessao: null, dados: perfis, ...(d && d.sessao ? { sessao: d.sessao } : {}) };
    try { localStorage.setItem(MK, JSON.stringify(d)); } catch { /* nada */ }
  }
  return d;
};
const mput = (d) => localStorage.setItem(MK, JSON.stringify(d));
const mock = {
  async sessao() { const d = mdb(); return d.sessao ? { usuario: d.sessao, id: d.sessao, email: "teste@exemplo.com" } : null; },
  async meuPerfil() { const d = mdb(); return d.sessao ? { usuario: d.sessao } : null; },
  // Demonstração não manda e-mails: qualquer link é inválido
  async contaDoLink() { const e = new Error("link"); e.motivo = "invalido"; throw e; },
  async validarLink() { const e = new Error("link"); e.motivo = "invalido"; throw e; },
  async sairLocal() { const d = mdb(); d.sessao = null; mput(d); },
  async definirSenha(n) { const d = mdb(); d.users[d.sessao] = n; mput(d); },
  async guardarUsuarioNaConta() {},
  async pedirCodigo() {},
  async trocarEmail() {},
  async entrar(u, s) { u = String(u).trim().replace(/^@+/, "").toLowerCase(); const d = mdb(); if (!d.users[u] || d.users[u] !== s) throw new Error("Usuário ou senha incorretos."); d.sessao = u; mput(d); return { usuario: u, id: u }; },
  async criar(u, e, s) { const d = mdb(); if (d.users[u]) throw new Error("Esse usuário já existe."); d.users[u] = s; d.sessao = u; mput(d); return { usuario: u, id: u }; },
  async reivindicar() {},
  async esqueci() {},
  async garantirPerfil() { return "ja_tem"; },
  async completarPerfil() { return "ok"; },
  async encontravel() { const d = mdb(); return !(d.privacidade || {})[d.sessao]; },
  async definirEncontravel(v) { const d = mdb(); d.privacidade = { ...(d.privacidade || {}), [d.sessao]: !v }; mput(d); },
  async email() { return "teste@exemplo.com"; },
  async conexoes() {
    const d = mdb(); const eu = d.sessao;
    return (d.conexoes || []).filter((x) => x.de === eu || x.para === eu).map((x) => ({ id: x.id, outro: x.de === eu ? x.para : x.de, usuario: x.de === eu ? x.para : x.de, status: x.status, enviada: x.de === eu }));
  },
  async conectar(u) {
    const d = mdb(); u = u.replace(/^@+/, "").toLowerCase();
    if (!d.users[u]) throw new Error(`Não achei @${u}.`);
    if (u === d.sessao) throw new Error("Esse é você.");
    d.conexoes = [...(d.conexoes || []), { id: "c" + Date.now(), de: d.sessao, para: u, status: "pendente" }]; mput(d);
  },
  async aceitar(id) { const d = mdb(); d.conexoes = d.conexoes.map((x) => (x.id === id ? { ...x, status: "aceita" } : x)); mput(d); },
  async desconectar(id) { const d = mdb(); d.conexoes = d.conexoes.filter((x) => x.id !== id); mput(d); },
  async compartilhados() { const d = mdb(); return (d.itens || []).filter((x) => x.dono === d.sessao || x.com === d.sessao); },
  async compartilhar(item) { const d = mdb(); const novo = { id: "i" + Date.now(), dono: d.sessao, pagamentos: [], freq: "unica", ...item }; d.itens = [...(d.itens || []), novo]; mput(d); return novo; },
  async atualizarCompartilhado(id, campos) { const d = mdb(); d.itens = d.itens.map((x) => (x.id === id ? { ...x, ...campos } : x)); mput(d); },
  async apagarCompartilhado(id) { const d = mdb(); d.itens = d.itens.filter((x) => x.id !== id); mput(d); },
  async sair() { const d = mdb(); d.sessao = null; mput(d); },
  async trocarSenha({ nova, atual }) {
    const d = mdb();
    if (d.users[d.sessao] !== atual) { const e = new Error("senha"); e.code = "current_password_invalid"; throw e; }
    d.users[d.sessao] = nova; mput(d);
  },
  async carregar() { const d = mdb(); const v = (d.versoes || {})[d.sessao] || (d.dados[d.sessao] ? 1 : 0); return d.dados[d.sessao] ? { dados: d.dados[d.sessao], versao: v } : null; },
  async versaoNoBanco() { const d = mdb(); return (d.versoes || {})[d.sessao] || (d.dados[d.sessao] ? 1 : 0); },
  async salvar(id, dados, base) {
    const d = mdb(); d.versoes = d.versoes || {};
    const atual = d.versoes[id] || (d.dados[id] ? 1 : 0);
    if ((base || 0) !== atual) return { ok: false, versao: atual, dados: d.dados[id] || null };
    d.dados[id] = dados; d.versoes[id] = atual + 1; mput(d);
    return { ok: true, versao: atual + 1 };
  },
};

// Demo: volta os perfis fictícios ao estado inicial (só existe fora da produção)
export function restaurarDemo() {
  if (!ehDemo()) return false;
  try {
    Object.keys(localStorage).filter((k) => k === MK || k.startsWith("savia-wallet:")).forEach((k) => localStorage.removeItem(k));
  } catch { /* nada */ }
  return true;
}
export const usandoMock = ehDemo;
// Cliente do Supabase (sessão da pessoa) para módulos que leem as próprias tabelas com RLS — ex.: Bank Connect
export const clienteSupabase = () => (ehDemo() ? null : cliente());
export const configurado = () => ehDemo() || !!AMBIENTE.key;
export const backend = ehDemo() ? mock : real;
