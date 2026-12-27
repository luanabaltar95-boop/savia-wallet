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

// ---- DIV-002.1: o mesmo formulário de grupo usado com uma pessoa ----
// Participantes do formulário: "eu" e "outra". Converte para calcularDespesa:
//   eu e a outra → meio a meio (igual) ou valores (minha parte digitada)
//   só a outra   → ela fica com tudo (só faz sentido se eu paguei)
//   só eu        → eu fico com tudo (só faz sentido se ela pagou)
export function despesaDoFormulario({ total, pagou, entre = [], divisao = "igual", partes = {} }) {
  const tem = (p) => entre.includes(p);
  if (!entre.length) return { erro: "Escolha com quem dividir" };
  if (tem("eu") && tem("outra")) {
    return divisao === "valores"
      ? calcularDespesa({ total, pagou, divisao: "exato", minha: partes.eu })
      : calcularDespesa({ total, pagou, divisao: "meio" });
  }
  if (tem("outra") && pagou !== "eu") return { erro: "Assim ninguém deve nada — confira quem pagou e com quem dividir" };
  if (tem("eu") && pagou !== "outra") return { erro: "Assim ninguém deve nada — é um gasto só seu" };
  return calcularDespesa({ total, pagou, divisao: "tudo" });
}

// Volta do registro salvo para o formulário (editar)
export function formularioDaDespesa(d) {
  const total = Number(d.total) > 0 ? Number(d.total) : Number(d.valor);
  const pagou = d.pagou || (d.tipo === "me_deve" ? "eu" : "outra");
  if (d.divisao === "tudo" || (!d.divisao && !(Number(d.total) > 0))) return { total, pagou, entre: [pagou === "eu" ? "outra" : "eu"], divisao: "igual", partes: {} };
  if (d.divisao === "exato") return { total, pagou, entre: ["eu", "outra"], divisao: "valores", partes: { eu: Number(d.minha), outra: Math.round((total - Number(d.minha)) * 100) / 100 } };
  return { total, pagou, entre: ["eu", "outra"], divisao: "igual", partes: {} };
}
