// =========================================================
// BANK CONNECT — acesso aos dados (B4).
//  · Ler: tabelas bank_* do Supabase com a sessão da pessoa (RLS: só as próprias linhas).
//    Abrir a página NUNCA chama a Plaid (custo e privacidade): só lê o que já foi sincronizado.
//  · Agir: função `banco` (servidor), que confere a sessão, o dono e o ambiente.
//  · DEMONSTRAÇÃO: sempre (dados fictícios). Banco de verdade (preview de teste ou produção): só para
//    quem o SERVIDOR liberou (bank_liberado(), migração 0016). Sem a 0016 ou sem liberação → escondido.
//    A função `banco` confere a mesma liberação antes de qualquer ação (não depende desta tela).
// =========================================================
import { AMBIENTE } from "../config/ambiente.js";
import { clienteSupabase, backend } from "../core/backend.js";

export const demonstracao = () => AMBIENTE.nome === "demo";
// B6.4: liberação por pessoa, decidida no servidor. null = ainda não perguntei.
let liberadoServidor = null;
export const podeTerBancos = () => AMBIENTE.nome === "demo" || AMBIENTE.nome === "preview" || AMBIENTE.nome === "production";
export const disponivel = () => demonstracao() || (podeTerBancos() && liberadoServidor === true);
export async function verificarLiberacao(forcar = false) {
  if (demonstracao()) return true;
  if (!podeTerBancos()) return false;
  if (liberadoServidor !== null && !forcar) return liberadoServidor;
  try {
    const c = await clienteSupabase();
    const { data, error } = await c.rpc("bank_liberado");
    liberadoServidor = !error && data === true;
  } catch { liberadoServidor = false; }
  return liberadoServidor;
}
export const esquecerLiberacao = () => { liberadoServidor = null; };

const MSG_FALHA = "Não consegui concluir agora. Tente de novo.";
const COLUNAS_TX = "id,conta_id,conexao_id,id_externo,id_pendente_origem,data,valor,moeda,descricao,estabelecimento,categoria_provedor,pendente,removida_em,motivo_remocao,revisar";
const COLUNAS_REGRA = "id,conta_id,tipo,alvo_id,valor,tolerancia,moeda,janela_antes,janela_depois,descricao_contem,ativa,versao,autorizada_em,desativada_em,criada_em";
const COLUNAS_CONTA = "id,conexao_id,id_externo,tipo,subtipo,nome,final,moeda,saldo_atual,saldo_disponivel,divida,limite,credito_disponivel,saldo_em,saldo_obtido_em,saldo_fonte,vinculo_tipo,vinculo_id,encerrada_em";

const real = {
  async carregar() {
    const c = await clienteSupabase();
    const desde = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    const [cx, ct, ps, tx, rg] = await Promise.all([
      c.from("bank_conexoes").select("id,instituicao_id,instituicao_nome,status,ultima_sync,ambiente,erro_codigo,criada_em").order("criada_em"),
      c.from("bank_contas").select(COLUNAS_CONTA).order("criada_em"),
      c.from("bank_passivos").select("conta_id,saldo_ultima_fatura,minimo,vencimento,aprs,em_atraso,atualizado_em"),
      // B5: movimentos dos últimos 90 dias (só leitura, RLS); nunca chama a Plaid
      c.from("bank_transacoes").select(COLUNAS_TX).gte("data", desde).order("data", { ascending: false }).limit(500),
      // B5.1: regras que EU autorizei (só as minhas, RLS)
      c.from("bank_regras").select(COLUNAS_REGRA).order("criada_em"),
    ]);
    const erro = cx.error || ct.error || ps.error || tx.error;
    if (erro) throw new Error("LER");
    return { conexoes: cx.data || [], contas: ct.data || [], passivos: ps.data || [], transacoes: tx.data || [], regras: rg.error ? [] : rg.data || [] };
  },
  async acao(acao, dados = {}) {
    const c = await clienteSupabase();
    const { data, error } = await c.functions.invoke("banco", { body: { acao, ...dados } });
    if (!error) return { status: 200, ...(data || {}) };
    let corpo = null;
    try { corpo = await error.context?.json?.(); } catch { corpo = null; }
    return { ok: false, status: error.context?.status || 0, erro: corpo?.erro || MSG_FALHA, codigo: corpo?.codigo || null };
  },
  // B5: histórico da conciliação no servidor (auditoria). A carteira é quem aplica; isto só registra.
  async registrarConciliacao(linha, tipo, alvo, operacoes) {
    const c = await clienteSupabase();
    const { data, error } = await c.rpc("bank_conciliar", { p_transacao: linha, p_tipo: tipo, p_alvo_tipo: alvo ? alvo.tipo : null, p_alvo_id: alvo ? String(alvo.id) : null, p_periodo: alvo && alvo.periodo ? alvo.periodo : null, p_operacoes: operacoes || [] });
    if (!error) return { ok: true, id: data };
    // Já existe (nova tentativa depois de uma falha, ou outro aparelho): adota o registro existente
    if (error.code === "23505") {
      const r = await c.from("bank_conciliacoes").select("id,tipo").eq("transacao_id", linha).is("desfeita_em", null).limit(1);
      const x = r.data && r.data[0];
      if (x) return { ok: true, id: x.id, jaExistia: true, tipoExistente: x.tipo };
    }
    return { ok: false, codigo: error.code || null };
  },
  // B5.1: regra automática — só com autorização explícita (p_autorizo), sempre reversível
  async criarRegra(r) {
    const c = await clienteSupabase();
    const { data, error } = await c.rpc("bank_criar_regra", { p_conta: r.conta, p_tipo: r.tipo, p_alvo: r.alvo, p_valor: r.valor, p_tolerancia: r.tolerancia, p_moeda: r.moeda,
      p_antes: r.antes ?? 3, p_depois: r.depois ?? 3, p_descricao: r.descricao, p_autorizo: r.autorizo === true });
    return error ? { ok: false } : { ok: true, id: data };
  },
  async ativarRegra(id, ativa) {
    const c = await clienteSupabase();
    const { error } = await c.rpc("bank_ativar_regra", { p_id: id, p_ativa: !!ativa });
    return { ok: !error };
  },
  async desfazerConciliacaoServidor(id) {
    const c = await clienteSupabase();
    const { error } = await c.rpc("bank_desfazer_conciliacao", { p_id: id });
    return error ? { ok: false, codigo: error.code || null } : { ok: true };
  },
  // B6.2: decisão automática por regra — o servidor confere regra (ativa, versão, autorização) e transação
  async conciliarPorRegra(linha, regra, periodo, operacoes) {
    const c = await clienteSupabase();
    const { data, error } = await c.rpc("bank_conciliar_por_regra", { p_transacao: linha, p_regra: regra, p_periodo: periodo, p_operacoes: operacoes || [] });
    if (!error) return { ok: true, id: data };
    // Já aceita antes (o app fechou entre o servidor e a carteira): adota, se foi esta mesma regra
    if (error.code === "23505") {
      const r = await c.from("bank_conciliacoes").select("id,origem,regra_id").eq("transacao_id", linha).is("desfeita_em", null).limit(1);
      const x = r.data && r.data[0];
      if (x && x.origem === "regra" && x.regra_id === regra) return { ok: true, id: x.id, jaExistia: true };
    }
    return { ok: false, codigo: error.code || null };
  },
  async vincular(contaId, tipo, id) {
    const c = await clienteSupabase();
    const { error } = await c.rpc("bank_vincular_conta", { p_conta: contaId, p_tipo: tipo, p_id: id });
    if (error) return { ok: false, erro: error.code === "23505" ? "Esse item já está ligado a outra conta do banco." : MSG_FALHA };
    return { ok: true };
  },
};

// ---------- Demonstração: tudo fictício, só neste navegador ----------
const chaveDemo = async () => `savia-wallet:bank-demo:${(await backend.sessao())?.usuario || "anon"}`;
const VAZIO = () => ({ conexoes: [], contas: [], passivos: [], transacoes: [], regras: [] });
const lerDemo = async () => { try { return { ...VAZIO(), ...(JSON.parse(localStorage.getItem(await chaveDemo()) || "null") || {}) }; } catch { return VAZIO(); } };
const gravarDemo = async (d) => { try { localStorage.setItem(await chaveDemo(), JSON.stringify(d)); } catch { /* nada */ } };
const agora = () => new Date().toISOString();
const id = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

const demo = {
  async carregar() { return lerDemo(); },
  async acao(acao, dados = {}) {
    const d = await lerDemo();
    const cx = d.conexoes.find((c) => c.id === dados.conexao);
    const pronto = async (extra = {}) => { await gravarDemo(d); return { ok: true, status: 200, ...extra }; };
    switch (acao) {
      case "criar_link": case "reconectar": return { ok: true, status: 200, demonstracao: true };
      case "link_saiu": return { ok: true, status: 200, cancelada: true };
      case "conferir_vagas": return { ok: true, status: 200, vagas: [] };
      case "retomar": return { ok: true, status: 200, retomadas: [] };
      case "sandbox_simular": case "trocar": {
        if (d.conexoes.some((c) => c.instituicao_id === "ins_demo" && !["desconectada", "revogada"].includes(c.status))) return { ok: false, status: 409, erro: "Este banco já está conectado.", codigo: "JA_CONECTADO" };
        const c = { id: id(), instituicao_id: "ins_demo", instituicao_nome: "Banco de Teste (demonstração)", status: "ativa", ultima_sync: agora(), ambiente: "sandbox", erro_codigo: null, criada_em: new Date(Date.now() - 30 * 864e5).toISOString() };
        d.conexoes.push(c);
        const conta = (x) => ({ id: id(), conexao_id: c.id, vinculo_tipo: null, vinculo_id: null, encerrada_em: null, saldo_em: agora(), saldo_obtido_em: agora(), saldo_fonte: "sincronizacao", moeda: "USD",
          saldo_atual: null, saldo_disponivel: null, divida: null, limite: null, credito_disponivel: null, ...x });
        const cc = conta({ id_externo: "demo-cc", tipo: "cartao", nome: "Cartão de Teste", final: "3333", divida: 410, limite: 2000, credito_disponivel: 1590 });
        d.contas.push(conta({ id_externo: "demo-chk", tipo: "corrente", nome: "Conta Corrente de Teste", final: "0000", saldo_atual: 1250.4, saldo_disponivel: 1200.4 }),
          conta({ id_externo: "demo-sav", tipo: "poupanca", nome: "Poupança de Teste", final: "1111" }), cc);
        d.passivos.push({ conta_id: cc.id, saldo_ultima_fatura: 410, minimo: 25, vencimento: new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10), aprs: [], em_atraso: false });
        // Movimentos fictícios para "Conferir movimentos" (B5): compra, reembolso, pendente, pagamento devolvido
        const chk = d.contas.find((x) => x.conexao_id === c.id && x.tipo === "corrente");
        const dia = (k) => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10);
        const tx = (conta, valor, k, extra = {}) => ({ id: id(), conta_id: conta.id, conexao_id: c.id, id_externo: `demo-${Math.random().toString(36).slice(2, 8)}`, id_pendente_origem: null, data: dia(k), valor, moeda: "USD", descricao: "MOV", estabelecimento: null, categoria_provedor: null, pendente: false, removida_em: null, motivo_remocao: null, revisar: false, ...extra });
        d.transacoes.push(
          tx(cc, -42.3, 6, { descricao: "MERCADO TESTE", estabelecimento: "Mercado Teste" }),
          tx(cc, -80, 9, { descricao: "LOJA TESTE", estabelecimento: "Loja Teste" }),
          tx(cc, 80, 2, { descricao: "LOJA TESTE REFUND", estabelecimento: "Loja Teste" }),
          tx(chk, -18.5, 0, { descricao: "PADARIA TESTE", estabelecimento: "Padaria Teste", pendente: true }),
          tx(chk, -12.99, 4, { descricao: "STREAMING TESTE", estabelecimento: "Streaming Teste" }));
        return pronto({ conexao: c.id, contas: 3 });
      }
      case "reconectado": if (!cx) break; cx.status = "ativa"; cx.erro_codigo = null; return pronto();
      case "sincronizar": case "saldos": case "contas": case "passivos":
        if (!cx) break;
        if (cx.status === "reconectar") return { ok: false, status: 409, erro: "Este banco precisa ser reconectado.", codigo: "RECONECTAR" };
        cx.ultima_sync = agora(); cx.status = "ativa"; return pronto({ semMudanca: true });
      case "sandbox_testar": if (!cx) break; cx.status = "reconectar"; cx.erro_codigo = "ITEM_LOGIN_REQUIRED"; return pronto();
      case "revogar": case "desconectar":
        if (!cx) break;
        cx.status = "desconectada";
        if (dados.apagar) { const ids = d.contas.filter((x) => x.conexao_id === cx.id).map((x) => x.id); d.contas = d.contas.filter((x) => x.conexao_id !== cx.id); d.passivos = d.passivos.filter((p) => !ids.includes(p.conta_id)); d.transacoes = d.transacoes.filter((t) => t.conexao_id !== cx.id); }
        return pronto({ desconectada: true, revogadaNaPlaid: true });
      case "instituicoes": return { ok: true, status: 200, instituicoes: [] };
    }
    return { ok: false, status: 404, erro: "Conexão não encontrada." };
  },
  async registrarConciliacao() { return { ok: true, id: null, demonstracao: true }; },
  async criarRegra(r) {
    if (r.autorizo !== true) return { ok: false };
    const d = await lerDemo();
    const nova = { id: id(), conta_id: r.conta, tipo: r.tipo, alvo_id: r.alvo, valor: r.valor, tolerancia: r.tolerancia, moeda: r.moeda, janela_antes: r.antes ?? 3, janela_depois: r.depois ?? 3,
      descricao_contem: r.descricao ? String(r.descricao).toLowerCase() : null, ativa: true, versao: 1, autorizada_em: agora(), desativada_em: null, criada_em: agora() };
    d.regras = [...(d.regras || []), nova]; await gravarDemo(d);
    return { ok: true, id: nova.id };
  },
  async ativarRegra(rid, ativa) {
    const d = await lerDemo();
    d.regras = (d.regras || []).map((x) => (x.id === rid ? { ...x, ativa: !!ativa, versao: x.versao + 1, desativada_em: ativa ? null : agora() } : x));
    await gravarDemo(d);
    return { ok: true };
  },
  async desfazerConciliacaoServidor() { return { ok: true }; },
  async conciliarPorRegra(linha, regra) {
    const d = await lerDemo();
    const r = (d.regras || []).find((x) => x.id === regra);
    return r && r.ativa ? { ok: true, id: "demo-" + id() } : { ok: false, codigo: "22023" };
  },
  async vincular(contaId, tipo, alvo) {
    const d = await lerDemo();
    if (tipo && d.contas.some((x) => x.id !== contaId && x.vinculo_tipo === tipo && x.vinculo_id === alvo && !x.encerrada_em)) return { ok: false, erro: "Esse item já está ligado a outra conta do banco." };
    d.contas = d.contas.map((x) => (x.id === contaId ? { ...x, vinculo_tipo: tipo, vinculo_id: tipo ? alvo : null } : x));
    await gravarDemo(d);
    return { ok: true };
  },
};

export const servico = () => (demonstracao() ? demo : real);
