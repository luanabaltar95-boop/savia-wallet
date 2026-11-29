// deno test supabase/functions/entrar/logica.test.ts
import { tratar, MSG, TEMPO_MINIMO_MS, type Deps } from "./logica.ts";
const igual = (a: unknown, b: unknown, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };

function fake() {
  const usuarios: Record<string, { email: string; senha: string }> = { ana: { email: "ana@teste.local", senha: "certa123" } };
  const tent: { chave: string; acao: string; ok: boolean | null }[] = [];
  const logs: string[] = [];
  let relogio = 0; const esperas: number[] = []; const recuperados: string[] = []; const consultas: string[] = [];
  const d: Deps = {
    async rpc(nome, a: any) {
      if (nome === "wallet_email_para_login") return usuarios[a.p_usuario]?.email || null;
      if (nome === "wallet_usuario_livre") return !usuarios[a.p_usuario];
      if (nome === "wallet_login_tentar") {
        const pode = a.p_chaves.every((c: string, i: number) => a.p_limites[i] == null || tent.filter((t) => t.chave === c && t.acao === a.p_acao && t.ok !== true).length < a.p_limites[i]);
        if (!pode) return null;
        return a.p_chaves.map((c: string) => tent.push({ chave: c, acao: a.p_acao, ok: null }) - 1);
      }
      if (nome === "wallet_login_concluir") { a.p_ids.forEach((i: number) => { if (tent[i].ok === null) tent[i].ok = !!a.p_ok; }); return null; }
      throw new Error(nome);
    },
    async senha(email, s) { consultas.push(email); const u = Object.values(usuarios).find((x) => x.email === email); return u && u.senha === s ? { ok: true, sessao: { access_token: "t", refresh_token: "r" } } : { ok: false }; },
    async recuperar(email) { recuperados.push(email); },
    async hmac(t) { return Array.from("segredo|" + t).reduce((h, c) => ((h * 31 + c.charCodeAt(0)) >>> 0), 7).toString(16).padStart(16, "0"); },
    agora: () => relogio,
    async esperar(ms) { esperas.push(ms); relogio += ms; },
    log: (e) => logs.push(JSON.stringify(e)),
  };
  return { d, tent, logs, esperas, recuperados, consultas };
}

Deno.test("entra por @ e por e-mail com a sessão do Auth", async () => {
  const f = fake();
  igual((await tratar({ acao: "entrar", login: "@Ana", senha: "certa123" }, "1.1.1.1", f.d)).status, 200);
  igual((await tratar({ acao: "entrar", login: "ANA@teste.local", senha: "certa123" }, "1.1.1.1", f.d)).status, 200);
});

Deno.test("@ inexistente, e-mail inexistente e senha errada: mesma resposta", async () => {
  const f = fake();
  const a = await tratar({ acao: "entrar", login: "@ninguem", senha: "x" }, "1.1.1.1", f.d);
  const b = await tratar({ acao: "entrar", login: "ninguem@teste.local", senha: "x" }, "1.1.1.1", f.d);
  const c = await tratar({ acao: "entrar", login: "@ana", senha: "errada" }, "1.1.1.1", f.d);
  igual([a, b, c].map((r) => [r.status, r.body.erro]), [[401, MSG.invalido], [401, MSG.invalido], [401, MSG.invalido]]);
  igual(f.consultas.length, 3, "o Auth é consultado nos três casos (mesmo caminho)");
});

Deno.test("resposta nunca contém o e-mail do @", async () => {
  const f = fake();
  for (const p of [{ acao: "entrar", login: "@ana", senha: "errada" }, { acao: "recuperar", login: "@ana" }, { acao: "entrar", login: "@ana", senha: "certa123" }]) {
    const r = await tratar(p, "1.1.1.1", f.d);
    if (JSON.stringify(r.body).includes("ana@teste.local")) throw new Error("vazou e-mail");
  }
});

Deno.test("tempo mínimo igual em sucesso e falha", async () => {
  const f = fake();
  await tratar({ acao: "entrar", login: "@ninguem", senha: "x" }, "2.2.2.2", f.d);
  await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "2.2.2.2", f.d);
  if (!f.esperas.every((ms) => ms >= TEMPO_MINIMO_MS)) throw new Error("esperas " + f.esperas);
});

Deno.test("limite: 5 falhas no mesmo @ e IP bloqueiam esse IP, inclusive com a senha certa; @ inexistente igual", async () => {
  const f = fake();
  for (let i = 0; i < 5; i++) await tratar({ acao: "entrar", login: "@ana", senha: "errada" }, "3.3.3.3", f.d);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "3.3.3.3", f.d)).status, 429);
  for (let i = 0; i < 5; i++) await tratar({ acao: "entrar", login: "@ninguem", senha: "errada" }, "4.4.4.4", f.d);
  igual((await tratar({ acao: "entrar", login: "@ninguem", senha: "x" }, "4.4.4.4", f.d)).status, 429, "mesmo comportamento");
});

Deno.test("bloqueio malicioso: um terceiro errando a minha senha não me impede de entrar do meu IP", async () => {
  const f = fake();
  for (let i = 0; i < 20; i++) await tratar({ acao: "entrar", login: "@ana", senha: "chute" + i }, "6.6.6.6", f.d);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "6.6.6.6", f.d)).status, 429, "o atacante fica bloqueado");
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "1.2.3.4", f.d)).status, 200, "eu entro do meu IP");
});

Deno.test("ataque espalhado (muitos IPs) chega ao teto da conta: 50 falhas em 15 min", async () => {
  const f = fake();
  for (let i = 0; i < 50; i++) await tratar({ acao: "entrar", login: "@ana", senha: "x" }, "10.0." + Math.floor(i / 4) + "." + i, f.d);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "1.2.3.4", f.d)).status, 429);
});

Deno.test("normalização: maiúsculas, espaços, @ e caracteres invisíveis", async () => {
  const f = fake();
  igual((await tratar({ acao: "entrar", login: "  @ANA\u200b ", senha: "certa123" }, "1.1.1.1", f.d)).status, 200);
  igual((await tratar({ acao: "entrar", login: " Ana@Teste.LOCAL ", senha: "certa123" }, "1.1.1.1", f.d)).status, 200);
  igual((await tratar({ acao: "entrar", login: "＠ａｎａ", senha: "certa123" }, "1.1.1.1", f.d)).status, 200, "letras de largura total (NFKC)");
});

Deno.test("limite por IP: 30 falhas com @ diferentes bloqueiam o IP", async () => {
  const f = fake();
  for (let i = 0; i < 30; i++) await tratar({ acao: "entrar", login: "@robo" + i, senha: "x" }, "5.5.5.5", f.d);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "5.5.5.5", f.d)).status, 429);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "6.6.6.6", f.d)).status, 200, "outro IP segue");
});

Deno.test("recuperar: mesma mensagem com ou sem conta; só envia quando existe", async () => {
  const f = fake();
  const a = await tratar({ acao: "recuperar", login: "@ana" }, "7.7.7.7", f.d);
  const b = await tratar({ acao: "recuperar", login: "@ninguem" }, "7.7.7.7", f.d);
  igual([a.status, a.body], [b.status, b.body]);
  igual(f.recuperados, ["ana@teste.local"]);
});

Deno.test("logs sem e-mail, @, senha ou token", async () => {
  const f = fake();
  await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "8.8.8.8", f.d);
  await tratar({ acao: "recuperar", login: "ana@teste.local" }, "8.8.8.8", f.d);
  const t = f.logs.join(" ");
  for (const s of ["ana", "certa123", "access_token", "8.8.8.8"]) if (t.includes(s)) throw new Error("log contém " + s);
});

Deno.test("tentativas guardam só HMAC (nada em claro)", async () => {
  const f = fake();
  await tratar({ acao: "entrar", login: "@ana", senha: "x" }, "9.9.9.9", f.d);
  if (f.tent.some((t) => t.chave.includes("ana") || t.chave.includes("9.9.9.9"))) throw new Error("chave em claro");
  igual(new Set(f.tent.map((t) => t.chave.slice(0, 3))).size, 3, "três chaves: conta+IP, IP, conta");
});

Deno.test("dados inválidos e ação desconhecida", async () => {
  const f = fake();
  igual((await tratar({ acao: "apagar" }, "1", f.d)).status, 400);
  igual((await tratar({ acao: "entrar", login: "a", senha: "x" }, "1", f.d)).status, 400);
  igual((await tratar({ acao: "disponivel", usuario: "Ana" }, "1", f.d)).body, { livre: false });
  igual((await tratar({ acao: "disponivel", usuario: "nova_pessoa" }, "1", f.d)).body, { livre: true });
});

Deno.test("tentativa reservada e não concluída conta como falha (função caiu no meio)", async () => {
  const f = fake();
  const quebra = { ...f.d, senha: async () => { throw new Error("rede"); } };
  for (let i = 0; i < 5; i++) await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "7.7.7.7", quebra);
  igual((await tratar({ acao: "entrar", login: "@ana", senha: "certa123" }, "7.7.7.7", f.d)).status, 429);
});

Deno.test("IP: CF-Connecting-IP vence o X-Forwarded-For (que o cliente pode inventar)", async () => {
  const { ipDoPedido } = await import("./logica.ts");
  const h = (m: Record<string, string>) => (n: string) => m[n] ?? null;
  igual(ipDoPedido(h({ "x-forwarded-for": "6.6.6.6, 1.1.1.1", "cf-connecting-ip": "1.1.1.1" })), "1.1.1.1");
  igual(ipDoPedido(h({ "x-forwarded-for": "2.2.2.2" })), "2.2.2.2");
  igual(ipDoPedido(h({})), "");
});

Deno.test("destino do link: só as origens da Savia", async () => {
  const { destinoSeguro } = await import("./logica.ts");
  const O = ["https://savia-wallet.vercel.app"];
  igual(destinoSeguro("https://savia-wallet.vercel.app/", O), "https://savia-wallet.vercel.app/");
  igual(destinoSeguro("https://savia-wallet.vercel.app/?x=1#y", O), "https://savia-wallet.vercel.app/");
  igual(destinoSeguro("https://evil.example/", O), undefined);
  igual(destinoSeguro("https://savia-wallet.vercel.app.evil.example/", O), undefined);
  igual(destinoSeguro("javascript:alert(1)", O), undefined);
  igual(destinoSeguro(42, O), undefined);
});
