// =========================================================
// BANK CONNECT — regras da interface (B4). Puro: sem rede, sem DOM.
//  · estado da conexão em palavras simples + ação possível
//  · "atualizado há …" (nunca inventa data: sem data = "ainda não atualizado")
//  · conta externa → modelo da B1 (saldo desconhecido continua null)
//  · sugestão de vínculo com bancos/cartões JÁ cadastrados, sem duplicar:
//    um banco/cartão da carteira só pode estar ligado a UMA conta externa;
//    a sugestão nunca é aplicada sozinha — a pessoa confirma
//  · saldo do banco × calculado pela Savia, lado a lado (diferença não vira despesa)
// =========================================================
import { saldoDaConta, totalNosBancos } from "./saldos.js";
import { TIPOS_DINHEIRO } from "./modelo.js";

export const ESTADOS = {
  ativa: { rotulo: "Conectado", tom: "ok", acao: "atualizar" },
  atualizando: { rotulo: "Atualizando…", tom: "neutro", acao: null },
  reconectar: { rotulo: "Precisa reconectar", tom: "atencao", acao: "reconectar" },
  indisponivel: { rotulo: "Banco fora do ar agora", tom: "atencao", acao: "atualizar" },
  desconectando: { rotulo: "Desconectando…", tom: "neutro", acao: "desconectar" },
  revogada: { rotulo: "Acesso encerrado pelo banco", tom: "atencao", acao: "desconectar" },
  desconectada: { rotulo: "Desconectado · atualização manual", tom: "neutro", acao: null },
};
export const estadoDe = (status) => ESTADOS[status] || { rotulo: "Estado desconhecido", tom: "neutro", acao: null };

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export function haQuanto(iso, agoraMs = Date.now()) {
  if (!iso) return "ainda não atualizado";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "ainda não atualizado";
  const min = Math.floor((agoraMs - t) / 60000);
  if (min < 1) return "atualizado agora";
  if (min < 60) return `atualizado há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `atualizado há ${h} h`;
  if (h < 48) return "atualizado ontem";
  const d = new Date(t);
  return `atualizado em ${d.getDate()} ${MESES[d.getMonth()]}`;
}

// Linha da tabela bank_contas → modelo da B1
const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
export function contaDoBanco(l) {
  return {
    id: l.id, conexao: l.conexao_id, idExterno: l.id_externo, tipo: l.tipo, subtipo: l.subtipo || null, nome: l.nome || null, final: l.final || null,
    moeda: l.moeda || null, saldoAtual: num(l.saldo_atual), saldoDisponivel: num(l.saldo_disponivel), divida: num(l.divida),
    limite: num(l.limite), creditoDisponivel: num(l.credito_disponivel), saldoEm: l.saldo_em || null,
    // 0018: quando a Savia recebeu o saldo e de onde (sincronizacao = saldo guardado pela Plaid; tempo_real = consulta paga)
    saldoObtidoEm: l.saldo_obtido_em || null, saldoFonte: l.saldo_fonte || null,
    vinculo: l.vinculo_tipo && l.vinculo_id ? { tipo: l.vinculo_tipo, id: l.vinculo_id } : null, encerrada: !!l.encerrada_em,
  };
}
export const ehDinheiro = (c) => TIPOS_DINHEIRO.includes(c.tipo);
export const ehCartao = (c) => c.tipo === "cartao";

const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const palavras = (s) => new Set(normal(s).split(" ").filter((p) => p.length >= 3 && !["bank", "banco", "card", "cartao", "conta", "online", "the"].includes(p)));
const parecido = (a, b) => { const pa = palavras(a); for (const p of palavras(b)) if (pa.has(p)) return true; return false; };

// Alvos da carteira já ocupados por outra conta externa viva
export function ocupados(contas, exceto = null) {
  return new Set(contas.filter((c) => c.vinculo && !c.encerrada && c.id !== exceto).map((c) => `${c.vinculo.tipo}:${c.vinculo.id}`));
}

// Candidatos para ligar uma conta externa a algo que já existe na carteira.
//   bancos: state.bancos ({ id, banco, tipo: checking|savings, conta }) · cartoes: config.cartoes ({ id, nome })
// Devolve [{ tipo, id, nome, pontos, motivo }] em ordem; `recomendado` = único com boa evidência.
export function sugestoes(conta, { bancos = [], cartoes = [] }, instituicaoNome = "", contas = []) {
  const usados = ocupados(contas, conta.id);
  let lista = [];
  if (ehDinheiro(conta)) {
    const tipoCarteira = conta.tipo === "poupanca" ? "savings" : "checking";
    lista = bancos.filter((b) => !usados.has(`banco:${b.id}`)).map((b) => {
      const f4 = String(b.conta || "").slice(-4);
      const mesmoFinal = !!(conta.final && f4 && f4 === String(conta.final).slice(-4));
      const mesmoBanco = parecido(b.banco, instituicaoNome) || parecido(b.banco, conta.nome);
      const mesmoTipo = (b.tipo || "checking") === tipoCarteira;
      const pontos = (mesmoFinal ? 3 : 0) + (mesmoBanco ? 2 : 0) + (mesmoTipo ? 1 : 0);
      const motivo = [mesmoFinal && `final ${conta.final}`, mesmoBanco && "mesmo banco", mesmoTipo && "mesmo tipo"].filter(Boolean).join(" · ");
      return { tipo: "banco", id: b.id, nome: b.banco, pontos, motivo };
    });
  } else if (ehCartao(conta)) {
    lista = cartoes.filter((c) => !usados.has(`cartao:${c.id}`)).map((c) => {
      const mesmoBanco = parecido(c.nome, instituicaoNome) || parecido(c.nome, conta.nome);
      const final = !!(conta.final && String(c.nome || "").includes(String(conta.final)));
      const pontos = (final ? 3 : 0) + (mesmoBanco ? 2 : 0);
      return { tipo: "cartao", id: c.id, nome: c.nome, pontos, motivo: [final && `final ${conta.final}`, mesmoBanco && "mesmo banco"].filter(Boolean).join(" · ") };
    });
  }
  lista.sort((a, b) => b.pontos - a.pontos || String(a.nome).localeCompare(String(b.nome)));
  const top = lista[0];
  const recomendado = top && top.pontos >= 2 && !(lista[1] && lista[1].pontos === top.pontos) ? top : null;
  return lista.map((x) => ({ ...x, recomendado: x === recomendado }));
}

// Conta externa ligada a um banco/cartão da carteira (ou null)
export const contaLigada = (contas, tipo, id) => contas.find((c) => c.vinculo && c.vinculo.tipo === tipo && c.vinculo.id === id && !c.encerrada) || null;

// Saldo de um banco da carteira com as duas fontes. calculado: número | null (Savia)
export function saldoComBanco(contas, bancoId, calculado, manual = null) {
  const ext = contaLigada(contas, "banco", bancoId);
  return { ext, ...saldoDaConta(ext, calculado, manual) };
}

export const resumo = (contas) => totalNosBancos(contas.filter((c) => !c.encerrada));

// Organiza o que veio do Supabase para a tela
// Ordem estável na tela: dinheiro primeiro, depois dívidas e investimentos; dentro do tipo, pelo nome
const ORDEM_TIPO = { corrente: 0, poupanca: 1, cartao: 2, emprestimo: 3, investimento: 4 };
export const ordenarContas = (cs) => [...cs].sort((a, b) =>
  (ORDEM_TIPO[a.tipo] ?? 9) - (ORDEM_TIPO[b.tipo] ?? 9) || String(a.nome || "").localeCompare(String(b.nome || "")) || String(a.final || "").localeCompare(String(b.final || "")));

// Dinheiro restrito (HSA/FSA): nunca é dinheiro livre nem entra na soma
export const ehRestrito = (c) => ["hsa", "fsa", "health reimbursement arrangement"].includes(String(c.subtipo || "").toLowerCase());

export function montar({ conexoes = [], contas = [], passivos = [], transacoes = [], regras = [] }) {
  const cs = ordenarContas(contas.map(contaDoBanco));
  const ps = new Map(passivos.map((p) => [p.conta_id, p]));
  return {
    conexoes: conexoes.filter((c) => c.status !== "desconectada" || cs.some((x) => x.conexao === c.id)).map((c) => ({
      id: c.id, nome: c.instituicao_nome || c.instituicao_id || "Banco", status: c.status, estado: estadoDe(c.status),
      ultimaSync: c.ultima_sync || null, ambiente: c.ambiente || null, erro: c.erro_codigo || null, criadaEm: c.criada_em || null,
      contas: cs.filter((x) => x.conexao === c.id),
    })),
    contas: cs,
    linhasTx: transacoes, // B5: linhas de bank_transacoes (integracao/contexto.js normaliza)
    regrasLinhas: regras, // B5.1: bank_regras (contexto.regraDaLinha)
    passivo: (contaId) => ps.get(contaId) || null,
  };
}
