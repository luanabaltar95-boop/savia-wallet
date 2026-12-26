// =========================================================
// CONTAS A PAGAR — uma visão única das despesas futuras ou recorrentes,
// sem mudar onde elas moram no state:
//   config.semanais  (toda semana)   config.mensais (mês, 2, 3, 6 ou 12 meses)
//   config.pontuais  (uma vez só; atrasada quando a data já passou)
// O formulário trabalha com { nome, valor, moeda, vence, repete, freq,
// categoria, ate, divida, semParcial, investimento, compartilhado } e
// esta camada traduz para o registro certo. Nada é gravado aqui: quem
// chama decide quando (só no Salvar).
// =========================================================
import { parte, salvarParte } from "./config.js";
import { moedaBase, converter } from "./cambio.js";
import { toISO, fromISO, pagamentoAte, semanaAberta } from "./calendar.js";

export const FREQ_PAGAR = [
  { id: "semanal", label: "Toda semana" },
  { id: "mensal", label: "Todo mês" },
  { id: "bimestral", label: "A cada 2 meses" },
  { id: "trimestral", label: "A cada 3 meses" },
  { id: "semestral", label: "A cada 6 meses" },
  { id: "anual", label: "Uma vez por ano" },
];

const r2 = (n) => Math.round(n * 100) / 100;
const novoId = () => "u-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// Próxima data de vencimento de uma conta mensal (dia do mês), a partir de hoje
export function proximoVencimento(dia, hoje = new Date()) {
  const d = Math.max(1, Math.min(31, Number(dia) || 1));
  const ult = (a, m) => new Date(a, m + 1, 0).getDate();
  let a = hoje.getFullYear(), m = hoje.getMonth();
  if (Math.min(d, ult(a, m)) < hoje.getDate()) { m += 1; if (m > 11) { m = 0; a += 1; } }
  return new Date(a, m, Math.min(d, ult(a, m)), 12);
}

// Lista unificada (para a tela): de onde veio, o registro e o que mostrar
export function listarContasPagar(state) {
  const cats = parte(state, "categorias");
  const ids = new Set(cats.map((c) => c.id));
  const cat = (r) => (ids.has(r.categoria) ? r.categoria : "outras");
  const sem = parte(state, "semanais").map((r, i) => ({ src: "semanais", i, r, freq: "semanal", repete: true, categoria: cat(r) }));
  const mes = parte(state, "mensais").map((r, i) => ({ src: "mensais", i, r, freq: r.freq || "mensal", repete: true, categoria: cat(r), proxima: proximoVencimento(r.dia) }));
  const uma = parte(state, "pontuais").map((r, i) => ({ src: "pontuais", i, r, freq: null, repete: false, categoria: cat(r), proxima: r.venceEm ? fromISO(r.venceEm) : r.semana ? fromISO(r.semana) : null }));
  return [...sem, ...mes, ...uma];
}

// Registro → valores do formulário
export function formDe(state, src, r) {
  const outra = r.moeda && r.moeda !== moedaBase(state) && Number(r.valorMoeda) > 0;
  const base = {
    nome: r.nome || "", valor: outra ? r.valorMoeda : (r.valor || ""), moeda: outra ? r.moeda : moedaBase(state),
    categoria: r.categoria || "outras", ate: r.ate || "", divida: r.divida || "",
    semParcial: !!r.semParcial, investimento: r.grupo === "investimento", compartilhado: !!r.compartilhado,
    debito: r.debito || "", naoAtrasa: !!r.naoAtrasa, cobraEm: r.cobraEm || "", categoriaGasto: r.categoriaGasto || "",
  };
  if (src === "semanais") return { ...base, repete: true, freq: "semanal", vence: r.desde || "" };
  if (src === "mensais") return { ...base, repete: true, freq: r.freq || "mensal", vence: r.diaConfirmar ? "" : toISO(proximoVencimento(r.dia)), desde: r.desde || "" };
  return { ...base, repete: false, freq: "mensal", vence: r.venceEm || r.semana || "" };
}

// Erros por campo (vazio = pode salvar)
export function conferir(f) {
  const e = {};
  if (!String(f.nome || "").trim()) e.nome = "Escreva o nome da conta.";
  const v = Number(String(f.valor ?? "").replace(",", "."));
  if (!(v > 0)) e.valor = "Coloque um valor maior que zero.";
  if (!(f.repete && f.freq === "semanal") && !f.vence) e.vence = "Escolha a data do vencimento.";
  if (f.ate && f.vence && f.ate < f.vence) e.ate = "O fim precisa ser depois do vencimento.";
  return e;
}

// Formulário → { destino, registro }. `antes` = registro existente (edição) ou null.
export function registroDe(state, f, antes = null, hoje = new Date()) {
  const digitado = r2(Number(String(f.valor).replace(",", ".")) || 0);
  const r = { ...(antes || {}), id: (antes && antes.id) || novoId(), nome: String(f.nome).trim(), categoria: f.categoria || "outras" };
  if (f.moeda && f.moeda !== moedaBase(state)) {
    r.moeda = f.moeda; r.valorMoeda = digitado;
    r.valor = converter(state, digitado, f.moeda) ?? (antes && antes.valor) ?? 0;
  } else { delete r.moeda; delete r.valorMoeda; r.valor = digitado; }
  if (!antes || digitado !== (antes.valorMoeda ?? antes.valor)) r.estimativa = false;
  if (f.ate) r.ate = f.ate; else delete r.ate;
  if (f.divida) r.divida = f.divida; else delete r.divida;

  if (f.repete && f.freq === "semanal") {
    ["freq", "dia", "diaConfirmar", "semana", "venceEm", "atrasado", "acao", "semParcial", "divida", "debito", "naoAtrasa", "cobraEm", "cobraDesde"].forEach((k) => delete r[k]);
    r.grupo = "vida";
    if (f.vence) r.desde = f.vence; else if (!antes) delete r.desde;
    if (f.compartilhado) r.compartilhado = true; else delete r.compartilhado;
    // FC-001 (F5): o orçamento da semana cobre os gastos desta categoria (ex.: Alimentação)
    if (f.categoriaGasto) r.categoriaGasto = f.categoriaGasto; else delete r.categoriaGasto;
    return { destino: "semanais", registro: r };
  }
  delete r.compartilhado;
  if (f.semParcial) r.semParcial = true; else delete r.semParcial;
  // Débito automático: o banco tira sozinho na data (o plano reserva o valor inteiro)
  if (f.debito) r.debito = f.debito; else delete r.debito;
  if (f.naoAtrasa) r.naoAtrasa = true; else delete r.naoAtrasa;
  // Cobrada no cartão (recorrente): a cobrança vai para a fatura; o caixa só sente
  // quando a fatura é paga. Não tem débito automático do banco ao mesmo tempo.
  if (f.repete && f.cobraEm) {
    if (r.cobraEm !== f.cobraEm) r.cobraDesde = toISO(hoje);
    r.cobraEm = f.cobraEm; delete r.debito;
  } else { delete r.cobraEm; delete r.cobraDesde; }
  if (f.repete) {
    ["semana", "venceEm", "atrasado", "acao"].forEach((k) => delete r[k]);
    const d = fromISO(f.vence);
    r.freq = f.freq || "mensal";
    r.dia = d.getDate();
    r.diaConfirmar = false;
    r.grupo = f.investimento ? "investimento" : "contas";
    // Nova: começa no primeiro vencimento. Edição: o começo não muda (o histórico fica igual),
    // exceto quando a frequência precisa de uma referência e ainda não tem.
    if (!antes || (r.freq !== "mensal" && !r.desde)) r.desde = f.vence;
    // "Começa em" escolhido à mão (Mais opções) vale sobre o automático
    if (f.desde) r.desde = f.desde;
    return { destino: "mensais", registro: r };
  }
  // Uma vez só: entra no pagamento cuja lista inclui a data; passou da data = atrasada
  ["freq", "dia", "diaConfirmar", "desde"].forEach((k) => delete r[k]);
  r.grupo = "contas"; r.acao = "pagar";
  r.venceEm = f.vence;
  r.atrasado = f.vence < toISO(hoje);
  // Já venceu: entra como atrasada no pagamento em aberto (senão cairia numa semana que já passou,
  // ou de antes do começo da carteira, e ficaria invisível). A data real do vencimento fica em venceEm.
  r.semana = toISO(r.atrasado ? semanaAberta(state) : pagamentoAte(fromISO(f.vence)));
  return { destino: "pontuais", registro: r };
}

// Grava (só chamado no Salvar). `onde` = { src, i } na edição.
export function salvarContaPagar(state, f, onde = null, hoje = new Date()) {
  const antes = onde ? parte(state, onde.src)[onde.i] : null;
  const { destino, registro } = registroDe(state, f, antes, hoje);
  if (onde && onde.src === destino) {
    salvarParte(state, destino, parte(state, destino).map((x, k) => (k === onde.i ? registro : x)));
  } else {
    if (onde) salvarParte(state, onde.src, parte(state, onde.src).filter((_, k) => k !== onde.i));
    salvarParte(state, destino, [...parte(state, destino), registro]);
  }
  return { destino, registro };
}

export function removerContaPagar(state, onde) {
  salvarParte(state, onde.src, parte(state, onde.src).filter((_, k) => k !== onde.i));
}
