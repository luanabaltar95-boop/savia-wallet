// =========================================================
// CONTATOS DE DIVIDIR — a minha agenda de pessoas
//   Um contato pode existir só na minha carteira (nome ou @ que eu
//   escrevo, e-mail opcional) ou vinculado a uma conta do Savia
//   (userId de uma conexão aceita). O e-mail fica só na minha carteira:
//   nunca é usado para procurar contas no navegador (docs/SECURITY.md).
// =========================================================
import { pessoas } from "./divisao.js";

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizarEmail = (e) => String(e || "").trim().toLowerCase();
export const emailValido = (e) => RE_EMAIL.test(normalizarEmail(e));
const chaveNome = (n) => String(n || "").trim().replace(/^@+/, "").toLowerCase();

// Valida os dados de um contato. Devolve { erro } ou { dados } limpos.
// `ignorar` = id do próprio contato (ao editar).
export function validarContato(state, { nome, email, userId } = {}, ignorar = null) {
  const n = String(nome || "").trim().replace(/^@{2,}/, "@");
  if (!chaveNome(n)) return { erro: "Escreva o nome ou o @ da pessoa" };
  const e = normalizarEmail(email);
  if (e && !emailValido(e)) return { erro: "Esse e-mail não parece certo" };
  const outros = pessoas(state).filter((p) => p.id !== ignorar);
  if (outros.some((p) => chaveNome(p.nome) === chaveNome(n))) return { erro: "Já tenho um contato com esse nome" };
  if (e && outros.some((p) => normalizarEmail(p.email) === e)) return { erro: "Já tenho um contato com esse e-mail" };
  if (userId && outros.some((p) => p.userId === userId)) return { erro: "Essa conta já está nos meus contatos" };
  return { dados: { nome: n, ...(e ? { email: e } : {}), ...(userId ? { userId } : {}) } };
}

// Novo contato na agenda. Não mexe em contas, dívidas nem pagamentos.
export function criarContato(state, entrada, { id, hoje }) {
  const v = validarContato(state, entrada);
  if (v.erro) return v;
  if (pessoas(state).some((p) => p.id === id)) return { erro: "Não consegui criar o contato, tente de novo" };
  const pessoa = { id, ...v.dados, inicio: hoje };
  state.pessoas = [...pessoas(state), pessoa];
  return { pessoa };
}

// Muda nome e e-mail. O vínculo com uma conta (userId) não muda aqui.
export function editarContato(state, id, { nome, email }) {
  const atual = pessoas(state).find((p) => p.id === id);
  if (!atual) return { erro: "Contato não encontrado" };
  const v = validarContato(state, { nome, email }, id);
  if (v.erro) return v;
  const novo = { ...atual, nome: atual.userId ? atual.nome : v.dados.nome };
  if (v.dados.email) novo.email = v.dados.email; else delete novo.email;
  state.pessoas = pessoas(state).map((p) => (p.id === id ? novo : p));
  return { pessoa: novo };
}
