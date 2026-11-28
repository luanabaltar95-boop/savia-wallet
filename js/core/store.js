// =========================================================
// CÓPIA LOCAL — guarda a carteira no navegador para abrir rápido
// e funcionar sem internet. A versão oficial fica no Supabase.
// =========================================================
const KEY = "savia-wallet";

export const vazioState = () => ({ renda: {}, pagos: {}, lyft: [], pedidos: [], juntas: [], config: {}, movs: [], recebimentos: [], gasolina: [], compart: {}, entradasExtra: [], gastos: [], bancos: [] });

// A cópia local é guardada pelo id da conta (não pelo @), com o dono
// carimbado: uma conta nunca abre a cópia de outra no mesmo aparelho.
// Cópias antigas (chave pelo @) NÃO são lidas: o app antigo às vezes usava
// o começo do e-mail como @, então a chave antiga não prova quem é o dono.
// Elas ficam onde estão (nada é apagado); a versão oficial vem do banco.
const chave = (id) => `${KEY}:u:${id}`;

export function load(id) {
  if (!id) return vazioState();
  let d = null;
  try { d = JSON.parse(localStorage.getItem(chave(id))); } catch { d = null; }
  if (d && d._dono !== id) d = null;
  const { _dono, ...resto } = d || {};
  return { ...vazioState(), ...resto };
}

export function save(state, id) {
  if (!id) return;
  try { localStorage.setItem(chave(id), JSON.stringify({ ...state, _dono: id })); } catch { /* sem armazenamento */ }
}
