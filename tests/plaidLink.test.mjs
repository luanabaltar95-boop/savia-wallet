// 0017 / OAuth: o pedido de Link pendente sobrevive a uma ABA NOVA (celular/Safari) e leva a vaga reservada.
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
globalThis.location = { href: "https://gosavia.com/contas/bancos" };
const { linkPendente } = await import("../js/integracao/plaidLink.js");
let ok = 0, falhas = 0;
const sim = (c, n) => { if (c) { ok++; console.log("OK   ", n); } else { falhas++; console.log("FALHA", n); } };
const VOLTA = "https://gosavia.com/contas/bancos?oauth_state_id=abc-123";
const CHAVE = "savia-bank-link";

sim(linkPendente(VOLTA) === null, "sem Link pendente: nada a retomar");
// Aba original guardou o pedido; o banco devolve numa aba nova (sessionStorage vazio)
localStorage.setItem(CHAVE, JSON.stringify({ token: "link-production-x", modo: "novo", conexao: null, vaga: "11111111-2222-4333-8444-555555555555", em: Date.now() - 60e3 }));
const p = linkPendente(VOLTA);
sim(p && p.token === "link-production-x", "aba nova retoma o mesmo link_token");
sim(p && p.vaga === "11111111-2222-4333-8444-555555555555", "a vaga reservada acompanha a retomada");
sim(p && p.receivedRedirectUri === VOLTA, "URL de retorno do OAuth repassada ao Link");
sim(p && Date.now() - p.em >= 60e3, "a hora de início não se renova");
sim(linkPendente("https://gosavia.com/contas/bancos") === null, "sem oauth_state_id não retoma");
// Pedido vencido (mais de 30 min): não retoma e é apagado
localStorage.setItem(CHAVE, JSON.stringify({ token: "link-velho", modo: "novo", em: Date.now() - 31 * 60e3 }));
sim(linkPendente(VOLTA) === null, "pedido com mais de 30 minutos não retoma");
sim(localStorage.getItem(CHAVE) === null, "pedido vencido apagado");
console.log(`${ok} ok, ${falhas} falharam`);
if (falhas) process.exit(1);
