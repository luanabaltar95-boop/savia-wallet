// =========================================================
// LOGIN SEGURO — lógica pura (testável sem rede).
// Ações: entrar (@ ou e-mail + senha), recuperar (@ ou e-mail),
// disponivel (@ livre no cadastro).
// Garantias:
//  · o e-mail ligado a um @ nunca sai do servidor
//  · mesma resposta, mesma mensagem e tempo mínimo para @/e-mail
//    existente ou não (sem enumeração)
//  · limite de tentativas por @/e-mail e por IP (hash, sem dado em claro)
//  · senha só passa para o Supabase Auth; nada de senha/token em log
// =========================================================
export type Sessao = Record<string, unknown>;
export type Deps = {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<unknown>; // com service_role
  senha: (email: string, senha: string) => Promise<{ ok: boolean; sessao?: Sessao }>; // Supabase Auth (password grant)
  recuperar: (email: string, redirectTo?: string) => Promise<void>; // Supabase Auth (recover)
  hash: (texto: string) => Promise<string>;
  agora: () => number;
  esperar: (ms: number) => Promise<void>;
  log: (evento: Record<string, unknown>) => void;
};
export type Pedido = { acao?: string; login?: string; senha?: string; usuario?: string; redirectTo?: string };
export type Resposta = { status: number; body: Record<string, unknown> };

// Falhas permitidas em 15 min. Três chaves:
//   idIp  = esta conta + este IP  → para quem tenta senhas de um lugar só
//   ip    = este IP (qualquer conta) → para robôs que testam várias contas
//   id    = esta conta (qualquer IP) → teto alto contra ataque espalhado
// Assim, um terceiro que erra a minha senha do IP dele NÃO me bloqueia
// (meu IP tem a minha própria chave idIp); só um ataque com muitos IPs
// chega ao teto da conta (e mesmo assim só por 15 min).
export const LIMITES: Record<string, { idIp?: number; id?: number; ip: number }> = {
  entrar: { idIp: 5, id: 50, ip: 30 },
  recuperar: { idIp: 3, id: 10, ip: 10 },
  disponivel: { ip: 40 },
};
export const TEMPO_MINIMO_MS = 700;

export const MSG = {
  invalido: "Usuário ou senha incorretos.",
  muitas: "Muitas tentativas. Espere alguns minutos e tente de novo.",
  recuperar: "Se existir uma conta com esses dados, mandei um link para o e-mail cadastrado.",
  dados: "Confira os dados e tente de novo.",
};

const ehEmail = (t: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
const USUARIO = /^[a-z0-9._]{3,30}$/;

// Normaliza: forma Unicode padrão, sem espaços/caracteres invisíveis, minúsculas.
export function normalizar(login: string) {
  const t = String(login || "").normalize("NFKC").replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "").toLowerCase();
  if (ehEmail(t)) return { tipo: "email" as const, valor: t };
  return { tipo: "usuario" as const, valor: t.replace(/^@+/, "") };
}

export async function tratar(p: Pedido, ip: string, d: Deps): Promise<Resposta> {
  const inicio = d.agora();
  const fim = async (r: Resposta) => {
    // tempo mínimo + pequeno ruído: respostas não revelam se a conta existe
    const resta = TEMPO_MINIMO_MS + Math.floor(Math.random() * 120) - (d.agora() - inicio);
    if (resta > 0) await d.esperar(resta);
    return r;
  };
  const acao = String(p.acao || "");
  if (!LIMITES[acao]) return fim({ status: 400, body: { erro: MSG.dados } });
  const ipHash = "ip:" + (await d.hash("ip|" + (ip || "?")));

  if (acao === "disponivel") {
    const u = String(p.usuario || "").trim().toLowerCase().replace(/^@+/, "");
    if (!USUARIO.test(u)) return fim({ status: 400, body: { erro: MSG.dados } });
    if (!(await d.rpc("wallet_login_permitido", { p_chaves: [ipHash], p_acao: acao, p_limites: [LIMITES.disponivel.ip] }))) {
      return fim({ status: 429, body: { erro: MSG.muitas } });
    }
    await d.rpc("wallet_login_registrar", { p_chaves: [ipHash], p_acao: acao, p_ok: null });
    const livre = await d.rpc("wallet_usuario_livre", { p_usuario: u });
    return fim({ status: 200, body: { livre: livre === true } });
  }

  const login = String(p.login || "");
  if (login.length < 3 || login.length > 254) return fim({ status: 400, body: { erro: MSG.dados } });
  if (acao === "entrar" && (!p.senha || String(p.senha).length > 200)) return fim({ status: 400, body: { erro: MSG.dados } });

  const n = normalizar(login);
  const idHash = "id:" + (await d.hash("id|" + n.valor));
  const idIpHash = "ii:" + (await d.hash("ii|" + n.valor + "|" + (ip || "?")));
  const chaves = [idIpHash, ipHash, idHash];
  const lim = LIMITES[acao];
  if (!(await d.rpc("wallet_login_permitido", { p_chaves: chaves, p_acao: acao, p_limites: [lim.idIp, lim.ip, lim.id] }))) {
    d.log({ evento: "limite", acao, chave: idHash.slice(3, 11) });
    return fim({ status: 429, body: { erro: acao === "recuperar" ? MSG.muitas : MSG.muitas } });
  }

  let email: string | null = n.tipo === "email" ? n.valor : null;
  if (!email && USUARIO.test(n.valor)) email = ((await d.rpc("wallet_email_para_login", { p_usuario: n.valor })) as string) || null;

  if (acao === "recuperar") {
    if (email) { try { await d.recuperar(email, p.redirectTo); } catch { /* mesma resposta */ } }
    await d.rpc("wallet_login_registrar", { p_chaves: chaves, p_acao: acao, p_ok: null });
    d.log({ evento: "recuperar", chave: idHash.slice(3, 11) });
    return fim({ status: 200, body: { ok: true, mensagem: MSG.recuperar } });
  }

  // entrar: sempre consulta o Auth (com um e-mail que não existe quando o @ não existe)
  const alvo = email || `nao-existe-${idHash.slice(3, 19)}@login.invalid`;
  let r: { ok: boolean; sessao?: Sessao } = { ok: false };
  try { r = await d.senha(alvo, String(p.senha)); } catch { r = { ok: false }; }
  const ok = !!(email && r.ok && r.sessao);
  await d.rpc("wallet_login_registrar", { p_chaves: chaves, p_acao: acao, p_ok: ok });
  d.log({ evento: ok ? "entrou" : "falhou", chave: idHash.slice(3, 11) });
  return fim(ok ? { status: 200, body: { sessao: r.sessao } } : { status: 401, body: { erro: MSG.invalido } });
}
