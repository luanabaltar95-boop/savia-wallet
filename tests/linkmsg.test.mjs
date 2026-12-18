// Pendências B6.4: mensagens de link e de senha a partir das respostas REAIS do Supabase (conferidas em 17/12)
// e de variações de versões locais do Supabase Auth.
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage ??= globalThis.localStorage;
globalThis.location ??= { origin: "https://gosavia.com", href: "https://gosavia.com/", hostname: "gosavia.com", search: "", hash: "" };
const { motivoLink } = await import("../js/core/backend.js");
const { mensagemSenha } = await import("../js/core/senha.js");
let ok = 0, falhas = 0;
const eq = (a, b, n) => { if (a === b) { ok++; console.log("OK   ", n); } else { falhas++; console.log("FALHA", n, `(esperado ${b}, veio ${a})`); } };
const real = { code: "otp_expired", status: 403, message: "Email link is invalid or has expired" }; // Supabase real: convite, cadastro, recuperação, e-mail
eq(motivoLink(real), "expirado", "Supabase real: link vencido/usado → expirou ou já foi usado");
eq(motivoLink({ status: 401, message: "Token has expired or is invalid" }), "expirado", "convite reutilizado (variação local 401)");
eq(motivoLink({ status: 404, message: "User not found" }), "expirado", "confirmação já usada (variação local 404)");
eq(motivoLink({ status: 422, code: "validation_failed", message: "Token already used" }), "expirado", "convite expirado (variação local 422)");
eq(motivoLink({ code: "flow_state_not_found", status: 404 }), "outro_navegador", "PKCE em outro navegador continua com mensagem própria");
eq(motivoLink({ status: 500, message: "boom" }), "invalido", "erro estranho do servidor: link não é válido");
eq(mensagemSenha({ code: "current_password_mismatch" }), "A senha atual não confere.", "senha atual errada (código atual)");
eq(mensagemSenha({ code: "invalid_credentials" }), "A senha atual não confere.", "senha atual errada (outra versão)");
eq(mensagemSenha({ code: "x", message: "Current password required/incorrect" }), "A senha atual não confere.", "senha atual errada (só mensagem)");
eq(mensagemSenha({ code: "reauthentication_needed" }), "Preciso confirmar que sou eu: mandei um código para o meu e-mail.", "reautenticação continua");
console.log(`${ok} ok, ${falhas} falharam`); if (falhas) process.exit(1);
