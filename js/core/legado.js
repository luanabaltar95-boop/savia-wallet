// =========================================================
// CÓPIA LOCAL ANTIGA — a versão publicada até a Release 001 guardava a
// carteira em "savia-wallet:<@ ou começo do e-mail>". Se ali houver
// alterações que nunca chegaram ao banco, elas só voltam para a conta
// quando a propriedade fica PROVADA, sem depender só do nome da chave:
//   1. a chave é exatamente a que a versão antiga usaria para ESTA conta
//      (@ guardado na conta; sem @, o começo do e-mail);
//   2. a cópia antiga tem registros em comum com a carteira desta conta no
//      banco ou na cópia nova (ids gerados pelo app em listas pessoais;
//      listas divididas com outras pessoas não contam);
//   3. a cópia antiga é mais nova que a do banco (senão não há o que recuperar).
// Sem prova: nada é importado nem apagado; a cópia fica onde está.
// Ao recuperar: a versão do banco substituída fica guardada neste aparelho
// e a cópia antiga é marcada (não apagada) para não ser importada duas vezes.
// =========================================================
const KEY = "savia-wallet";
const COMPARTILHADAS = new Set(["compart", "juntas"]); // podem ter ids iguais aos da outra pessoa

// Chave que a versão antiga usaria para esta conta (mesma regra dela)
export function chaveLegada(sessao) {
  const u = (sessao && (sessao.usuario || String(sessao.email || "").split("@")[0])) || "";
  return u ? `${KEY}:${u}` : null;
}

// Ids gerados pelo app (têm letras e números, 8+ caracteres), fora das listas divididas
export function assinatura(state) {
  const ids = new Set();
  const visitar = (v, chave) => {
    if (COMPARTILHADAS.has(chave)) return;
    if (Array.isArray(v)) return v.forEach((x) => visitar(x));
    if (v && typeof v === "object") {
      if (typeof v.id === "string" && v.id.length >= 8 && /\d/.test(v.id) && /[a-z]/i.test(v.id)) ids.add(v.id);
      for (const [k, x] of Object.entries(v)) if (k !== "id") visitar(x, k);
    }
  };
  visitar(state || {});
  return ids;
}

// Decide o que fazer com a cópia antiga. Função pura (testada em Node).
// atual = carteira desta conta já conferida (banco + cópia nova pelo id).
export function decidirLegado({ legado, atual, id }) {
  if (!legado || typeof legado !== "object") return { acao: "nenhuma", motivo: "sem_copia" };
  if (legado._migradoPara) return { acao: "nenhuma", motivo: "ja_migrada" };
  if (legado._dono && legado._dono !== id) return { acao: "nenhuma", motivo: "outro_dono" };
  if ((legado.updatedAt || 0) <= ((atual && atual.updatedAt) || 0)) return { acao: "nenhuma", motivo: "sem_pendencias" };
  const minha = assinatura(atual);
  if (!minha.size) return { acao: "guardar", motivo: "sem_prova" };
  const comuns = [...assinatura(legado)].filter((x) => minha.has(x)).length;
  const exigido = Math.min(2, minha.size);
  return comuns >= exigido ? { acao: "recuperar", motivo: "comprovada", comuns } : { acao: "guardar", motivo: "sem_prova" };
}

// Lê a cópia antiga, decide e, se comprovada, devolve a carteira a usar.
export function recuperarLegado(sessao, atual, remoto) {
  const k = chaveLegada(sessao);
  if (!k || typeof localStorage === "undefined") return null;
  let legado = null;
  try { legado = JSON.parse(localStorage.getItem(k)); } catch { legado = null; }
  const d = decidirLegado({ legado, atual, id: sessao.id });
  if (d.acao !== "recuperar") return null;
  try {
    if (remoto) localStorage.setItem(`${KEY}:u:${sessao.id}:antes-de-recuperar`, JSON.stringify({ em: Date.now(), dados: remoto }));
    localStorage.setItem(k, JSON.stringify({ ...legado, _migradoPara: sessao.id, _migradoEm: Date.now() }));
  } catch { return null; } // sem como guardar o backup: não recupera
  const { _dono, _migradoPara, _migradoEm, ...dados } = legado;
  return dados;
}
