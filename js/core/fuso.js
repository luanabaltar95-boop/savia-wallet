// =========================================================
// FUSO FINANCEIRO — em que fuso horário a pessoa vive o "dia" do dinheiro.
//  · Dado, não código: state.config.fuso (IANA, ex.: "America/New_York", "America/Sao_Paulo").
//  · Sem escolha: o fuso do aparelho. Sem nenhum: UTC (e a tela avisa).
//  · Usado para "que dia é hoje", o dia de início de uma conexão bancária e o dia em que
//    algo foi importado. A data ORIGINAL do banco (dia da transação) nunca é convertida:
//    é um dia de calendário que o banco já informa no fuso dele.
//  · Trocar o fuso não reescreve nada guardado: semanas fechadas ficam como estão.
// =========================================================

let atual = null; // fuso em uso no app (definirFuso ao carregar a carteira)

export function fusoValido(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export function fusoDoAparelho() {
  try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return fusoValido(tz) ? tz : null; } catch { return null; }
}

// Fuso financeiro da pessoa: o escolhido; senão o do aparelho; senão UTC
export function fusoDe(state) {
  const escolhido = state && state.config && state.config.fuso;
  if (fusoValido(escolhido)) return escolhido;
  return fusoDoAparelho() || "UTC";
}
export const fusoEscolhido = (state) => (fusoValido(state && state.config && state.config.fuso) ? state.config.fuso : null);

export function definirFuso(tz) { atual = fusoValido(tz) ? tz : null; }
export const fusoAtual = () => atual || fusoDoAparelho() || "UTC";

// Dia (AAAA-MM-DD) de um instante no fuso. Aceita ms, Date ou texto ISO com hora.
// Texto que já é só um dia (AAAA-MM-DD) volta igual: é data de calendário, não instante.
export function diaNoFuso(valor, tz = fusoAtual()) {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const d = valor instanceof Date ? valor : new Date(valor);
  if (!Number.isFinite(d.getTime())) return null;
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: fusoValido(tz) ? tz : "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const v = (t) => p.find((x) => x.type === t).value;
  return `${v("year")}-${v("month")}-${v("day")}`;
}
export const hojeNoFuso = (agora = Date.now(), tz = fusoAtual()) => diaNoFuso(agora, tz);

// Opções para a tela (as mais comuns nos mercados iniciais + o do aparelho). Qualquer IANA válido é aceito.
export const FUSOS_COMUNS = Object.freeze([
  { value: "America/New_York", label: "Nova York (EUA, Leste)" },
  { value: "America/Chicago", label: "Chicago (EUA, Central)" },
  { value: "America/Denver", label: "Denver (EUA, Montanha)" },
  { value: "America/Los_Angeles", label: "Los Angeles (EUA, Pacífico)" },
  { value: "America/Sao_Paulo", label: "São Paulo (Brasil)" },
  { value: "America/Manaus", label: "Manaus (Brasil)" },
  { value: "Europe/Lisbon", label: "Lisboa (Portugal)" },
  { value: "UTC", label: "UTC" },
]);
