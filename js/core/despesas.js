// =========================================================
// DESPESAS DA CARTEIRA COMPARTILHADA (estilo Splitwise)
//   Uma despesa tem total, quem pagou e como dividir. O que entra no
//   saldo é só a parte de quem NÃO pagou: vira "me deve" ou "eu devo".
//   Valores em centavos inteiros: as partes sempre somam o total.
// =========================================================
export const DIVISOES = ["meio", "tudo", "exato"];
const cent = (v) => Math.round(Number(v) * 100);

// { total, pagou: "eu"|"outra", divisao: "meio"|"tudo"|"exato", minha? }
// → { erro } ou { tipo: "me_deve"|"eu_devo", valor, minha, outra, total, pagou, divisao }
export function calcularDespesa({ total, pagou = "eu", divisao = "meio", minha } = {}) {
  const t = cent(total);
  if (!(t > 0)) return { erro: "Escreva o valor total" };
  if (!["eu", "outra"].includes(pagou)) return { erro: "Escolha quem pagou" };
  if (!DIVISOES.includes(divisao)) return { erro: "Escolha como dividir" };
  let m;
  if (divisao === "meio") m = Math.floor(t / 2);
  else if (divisao === "tudo") m = pagou === "eu" ? 0 : t; // quem não pagou fica com tudo
  else {
    m = cent(minha);
    if (!Number.isFinite(m) || m < 0 || m > t) return { erro: "Minha parte precisa ficar entre 0 e o total" };
  }
  const o = t - m;
  const devida = pagou === "eu" ? o : m;
  if (!(devida > 0)) return { erro: "Assim ninguém deve nada — confira quem pagou e a divisão" };
  return { tipo: pagou === "eu" ? "me_deve" : "eu_devo", valor: devida / 100, minha: m / 100, outra: o / 100, total: t / 100, pagou, divisao };
}

// Texto curto para a lista: "Total $40,21 · eu paguei · minha parte $20,10"
export function resumoDespesa(info, nome, fmt) {
  if (!info || !(Number(info.total) > 0)) return "";
  const quem = info.pagou === "outra" ? `${nome} pagou` : "eu paguei";
  return `Total ${fmt(info.total)} · ${quem} · minha parte ${fmt(info.minha)}`;
}
