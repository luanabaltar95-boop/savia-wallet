// =========================================================
// FORMATAÇÃO — dinheiro e datas em português, na moeda principal.
// =========================================================
let SIMBOLO = "$";
export const setSimbolo = (s) => { SIMBOLO = s || "$"; };
export const simbolo = () => SIMBOLO;

export function money(n, cents = false) {
  const v = Math.round((n || 0) * 100) / 100;
  const s = Math.abs(v).toLocaleString("pt-BR", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  return (v < 0 ? "−" : "") + SIMBOLO + s;
}

// Só o número (2 casas), para listas em que a moeda já está no cabeçalho
export function numero(n) {
  const v = Math.round((n || 0) * 100) / 100;
  return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function dayLabel(d) {
  const wd = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  const dm = d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "");
  return `${wd}, ${dm}`;
}

export function monthYear(d) {
  return d.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "").replace(" de ", "/");
}

export function fullDate(d) {
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric" }).replace(/\./g, "");
}

// "17 dez" (datas curtas e fáceis de ler nas telas de pagamento)
const MES3 = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export function diaMes(d) {
  if (!d) return "";
  const x = typeof d === "string" ? new Date(d + "T12:00:00") : d;
  return `${x.getDate()} ${MES3[x.getMonth()]}`;
}

// "25 – 31 dezembro" (mesmo mês) ou "29 dez – 4 jan" (seletor de ciclo, PE-004.4)
const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export function periodoCurto(a, b) {
  if (!a || !b) return "";
  return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()} – ${b.getDate()} ${MES[b.getMonth()]}` : `${diaMes(a)} – ${diaMes(b)}`;
}

export function shortDate(d) {
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
