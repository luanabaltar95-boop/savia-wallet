// =========================================================
// JUNTAR ALTERAÇÕES (merge de 3 vias)
// base   = última versão que este aparelho sincronizou
// local  = o que está neste aparelho agora
// remoto = o que está no banco agora (outro aparelho ou outra aba gravou)
// Regras:
//  · o que só um lado mudou, vale esse lado;
//  · listas de registros com id juntam por id (novos dos dois lados ficam;
//    apagado de um lado e não mexido do outro sai; editado de um lado e
//    apagado do outro fica, como conflito);
//  · objetos juntam campo a campo;
//  · o mesmo campo mudado dos dois lados: vale este aparelho (quem está
//    gravando agora) e o caminho entra na lista de conflitos;
//  · sem base conhecida (primeira sincronização), nada é apagado: só soma.
// Função pura (testada em Node).
// =========================================================
const AUSENTE = undefined;
const ehObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const comIds = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => ehObj(x) && (typeof x.id === "string" || typeof x.id === "number"));
const listaDeIds = (...as) => as.some((a) => Array.isArray(a) && a.length) && as.every((a) => a === AUSENTE || (Array.isArray(a) && (a.length === 0 || comIds(a))));

export function igual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => igual(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && igual(a[k], b[k]));
}

function juntar(base, local, remoto, caminho, conflitos, semBase) {
  if (igual(local, remoto)) return local;
  if (!semBase && igual(base, local)) return remoto;
  if (!semBase && igual(base, remoto)) return local;

  // Um lado apagou, o outro mexeu: fica o que mexeu (conflito anotado)
  if (local === AUSENTE || remoto === AUSENTE) {
    if (semBase) return local === AUSENTE ? remoto : local;
    conflitos.push(caminho || "(raiz)");
    return local === AUSENTE ? remoto : local;
  }

  if (listaDeIds(base, local, remoto)) {
    const mapa = (a) => new Map((Array.isArray(a) ? a : []).map((x) => [String(x.id), x]));
    const mb = mapa(base), ml = mapa(local), mr = mapa(remoto);
    const ordem = [...mr.keys()];
    for (const k of ml.keys()) if (!mr.has(k)) ordem.push(k);
    const out = [];
    for (const k of ordem) {
      const v = juntar(semBase ? AUSENTE : mb.get(k), ml.get(k), mr.get(k), `${caminho}[${k}]`, conflitos, semBase);
      if (v !== AUSENTE) out.push(v);
    }
    return out;
  }

  if (ehObj(local) && ehObj(remoto) && (semBase || base === AUSENTE || ehObj(base))) {
    const b = ehObj(base) ? base : {};
    const out = {};
    const chaves = new Set([...Object.keys(remoto), ...Object.keys(local), ...(semBase ? [] : Object.keys(b))]);
    for (const k of chaves) {
      const v = juntar(semBase ? AUSENTE : b[k], local[k], remoto[k], caminho ? `${caminho}.${k}` : k, conflitos, semBase);
      if (v !== AUSENTE) out[k] = v;
    }
    return out;
  }

  // Mesmo valor simples (ou lista sem id) mudado dos dois lados: vale este aparelho
  conflitos.push(caminho || "(raiz)");
  return local;
}

// Devolve { dados, conflitos: [caminhos] }. base = null: primeira sincronização.
export function mesclar(base, local, remoto) {
  const conflitos = [];
  if (!ehObj(remoto)) return { dados: local, conflitos };
  if (!ehObj(local)) return { dados: remoto, conflitos };
  const semBase = !ehObj(base);
  const dados = juntar(semBase ? AUSENTE : base, local, remoto, "", conflitos, semBase);
  // A carteira guarda o momento da última mudança: fica o mais recente
  const t = Math.max(Number(local.updatedAt) || 0, Number(remoto.updatedAt) || 0);
  if (t) dados.updatedAt = t;
  return { dados, conflitos: conflitos.filter((c) => c !== "updatedAt") };
}
