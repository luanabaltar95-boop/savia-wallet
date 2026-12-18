// =========================================================
// SENHA — regra única do app para criar, recuperar e trocar senha.
// O Supabase Auth é quem decide no fim (tamanho mínimo, senhas
// vazadas, senha atual, reautenticação); aqui só adiantamos a
// conferência e traduzimos as respostas para mensagens curtas.
// =========================================================
export const SENHA_MIN = 12;

// Conferência antes de enviar. Devolve a mensagem de erro ou null.
export function conferirNovaSenha(nova, repetida) {
  if (String(nova || "").length < SENHA_MIN) return `Senha com pelo menos ${SENHA_MIN} caracteres.`;
  if (nova !== repetida) return "As senhas não são iguais.";
  return null;
}

// Resposta do Supabase Auth → mensagem para a pessoa. Nunca repete
// o texto do servidor (pode trazer detalhes técnicos).
export function mensagemSenha(err) {
  const code = err && (err.code || err.error_code);
  const motivos = (err && err.reasons) || [];
  if (code === "weak_password") {
    if (motivos.includes("pwned")) return "Essa senha aparece em vazamentos conhecidos. Escolha outra.";
    if (motivos.includes("length")) return `Senha com pelo menos ${SENHA_MIN} caracteres.`;
    if (motivos.includes("characters")) return "Use letras maiúsculas, minúsculas, números e símbolos.";
    return "Essa senha é fraca. Escolha outra.";
  }
  if (code === "same_password") return "A nova senha precisa ser diferente da atual.";
  if (code === "current_password_required") return "Digite a senha atual.";
  // Versões do Supabase Auth usam códigos diferentes para "senha atual errada"
  if (code === "current_password_invalid" || code === "current_password_mismatch" || code === "invalid_credentials"
    || /current password/i.test((err && err.message) || "")) return "A senha atual não confere.";
  if (code === "reauthentication_needed") return "Preciso confirmar que sou eu: mandei um código para o meu e-mail.";
  if (code === "reauthentication_not_valid") return "Código errado ou vencido. Peça outro.";
  if (code === "session_not_found" || code === "session_expired" || code === "bad_jwt") return "Minha sessão venceu. Entro de novo e tento outra vez.";
  if (code === "over_request_rate_limit" || code === "over_email_send_rate_limit") return "Muitas tentativas. Espere alguns minutos.";
  return "Não consegui salvar a senha agora. Tente de novo.";
}
