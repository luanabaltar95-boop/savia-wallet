// =========================================================
// AMBIENTE — onde o app está rodando e qual banco usar.
//   production → Supabase com os dados reais
//   preview    → Supabase de teste (só se a Vercel tiver as variáveis de Preview)
//   demo       → sem banco: dados fictícios no navegador (SÓ fora do domínio oficial)
//   indisponivel → domínio oficial com configuração errada: tela de
//                  indisponibilidade, nada de dados fictícios nem operações
// A resposta vem de /api/config (variáveis de ambiente da Vercel).
// Regras de segurança:
//   · Preview nunca usa o banco de produção (nem se copiarem a variável).
//   · Banco real SÓ no domínio oficial (PRODUCAO_HOSTS) — com a Vercel
//     dizendo "production", ou sem resposta da Vercel (função fora do ar).
//   · "production" num endereço que não está na lista → demo (estado seguro).
//   · No domínio oficial NUNCA há demo: configuração errada → indisponível.
//     Sem resposta da Vercel, usa as chaves públicas do código (configuração
//     conhecida); se nem elas existirem → indisponível.
//   · Em produção, ?mock é ignorado: o modo demo não existe lá.
// =========================================================
import { SUPABASE_URL, SUPABASE_ANON_KEY, PRODUCAO_HOSTS } from "./backend.js";

const PROD = { nome: "production", url: SUPABASE_URL, key: SUPABASE_ANON_KEY };
const DEMO = { nome: "demo" };
const INDISP = { nome: "indisponivel" };
const ehHostProducao = () => PRODUCAO_HOSTS.includes(location.hostname);

export async function detectar(buscar = fetch) {
  let j = null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await buscar("/api/config", { cache: "no-store", signal: ctrl.signal });
    clearTimeout(t);
    if (r.ok) j = await r.json();
  } catch { j = null; }
  if (ehHostProducao()) {
    // Domínio oficial: banco real ou indisponível. Nunca demo.
    if (j && j.ambiente !== "production") return { ...INDISP, motivo: "ambiente" };
    const url = (j && j.supabaseUrl) || SUPABASE_URL, key = (j && j.supabaseKey) || SUPABASE_ANON_KEY;
    return url && key ? { ...PROD, url, key } : { ...INDISP, motivo: "chaves" };
  }
  // Fora do domínio oficial: nunca o banco real
  if (j && j.ambiente === "production") return { ...DEMO, semHostOficial: true };
  if (j && j.supabaseUrl && j.supabaseKey && j.supabaseUrl !== SUPABASE_URL) return { nome: "preview", url: j.supabaseUrl, key: j.supabaseKey };
  return { ...DEMO, semApi: !j };
}

export const AMBIENTE = await detectar();
export const ehDemo = () => AMBIENTE.nome === "demo";
export const indisponivel = () => AMBIENTE.nome === "indisponivel";
