// Testes dos links de e-mail e da regra de senha (node tests/link.test.mjs). Sem dependências.
const { lerRetorno, urlLimpa } = await import("../js/core/retornoLink.js");
const { conferirNovaSenha, mensagemSenha, SENHA_MIN } = await import("../js/core/senha.js");
let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("✓", nome); } catch (e) { falhou++; console.log("✗", nome, "→", e.message); } };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };
const B = "https://savia-wallet.vercel.app/";

t("rota da Savia não é link", () => { eq(lerRetorno(B + "#home"), null); eq(lerRetorno(B + "#extra-lyft"), null); eq(lerRetorno(B), null); eq(lerRetorno(B + "?mock"), null); });
t("modelo Savia: token_hash no #", () => eq(lerRetorno(B + "#token_hash=abc&type=invite"), { tipo: "invite", tokenHash: "abc" }));
t("token_hash na query também", () => eq(lerRetorno(B + "?token_hash=abc&type=recovery"), { tipo: "recovery", tokenHash: "abc" }));
t("token_hash sem tipo válido → inválido", () => { eq(lerRetorno(B + "#token_hash=abc").erro, "invalido"); eq(lerRetorno(B + "#token_hash=abc&type=xpto").erro, "invalido"); });
t("PKCE ?code", () => eq(lerRetorno(B + "?code=123"), { tipo: null, code: "123" }));
t("formato padrão do Supabase (#access_token)", () => eq(lerRetorno(B + "#access_token=a&expires_in=3600&refresh_token=r&token_type=bearer&type=invite"), { tipo: "invite", sessao: { access_token: "a", refresh_token: "r" } }));
t("access_token sem refresh → inválido", () => eq(lerRetorno(B + "#access_token=a&type=invite").erro, "invalido"));
t("erro vencido/usado", () => eq(lerRetorno(B + "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid"), { tipo: null, erro: "expirado" }));
t("outros erros → inválido, sem guardar a descrição", () => { const r = lerRetorno(B + "?error=server_error&error_description=%3Cb%3Ex"); eq(r, { tipo: null, erro: "invalido" }); });
t("troca de e-mail em 2 passos (#message)", () => eq(lerRetorno(B + "#message=Confirmation+link+accepted"), { tipo: null, mensagem: "falta_outro_email" }));
t("URL limpa: tira tudo de autenticação", () => {
  eq(urlLimpa(B + "#access_token=a&refresh_token=r&type=invite"), "/");
  eq(urlLimpa(B + "?code=1&mock=1#home"), "/?mock=1#home");
  eq(urlLimpa(B + "?token_hash=x&type=signup"), "/");
  eq(urlLimpa(B + "#home"), "/#home");
});
t("senha: mínimo e confirmação", () => {
  eq(SENHA_MIN, 12);
  eq(conferirNovaSenha("curta", "curta"), "Senha com pelo menos 12 caracteres.");
  eq(conferirNovaSenha("doze-caracts", "doze-caractX"), "As senhas não são iguais.");
  eq(conferirNovaSenha("doze-caracts", "doze-caracts"), null);
});
t("senha: respostas do Supabase", () => {
  if (!/vazamentos/.test(mensagemSenha({ code: "weak_password", reasons: ["pwned"] }))) throw new Error("pwned");
  if (!/12/.test(mensagemSenha({ code: "weak_password", reasons: ["length"] }))) throw new Error("length");
  if (!/diferente/.test(mensagemSenha({ code: "same_password" }))) throw new Error("same");
  if (!/não confere/.test(mensagemSenha({ code: "current_password_invalid" }))) throw new Error("atual");
  if (!/código/.test(mensagemSenha({ code: "reauthentication_needed" }))) throw new Error("reauth");
  if (/Error|error/.test(mensagemSenha({ code: "qualquer", message: "Internal error xyz" }))) throw new Error("vazou texto do servidor");
});
console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
