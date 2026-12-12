// Supabase da Savia (a chave "anon" é pública: quem protege os dados são as regras do banco)
export const SUPABASE_URL = "https://zjhgapytrukehawoolwu.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_oFpmOcH5DwPCR-Jhm7mN2g_rhEg6-UO"; // publishable key (Project Settings → API Keys)
// Domínio(s) oficial(is) de produção: o banco real só é usado aqui.
// Domínio novo (ex.: próprio)? Acrescente aqui antes de apontar o DNS.
// gosavia.com: domínio oficial (Brand Identity 001.1). www.gosavia.com redireciona (301) para ele na Vercel.
// savia-wallet.vercel.app continua até a transição terminar (docs/DOMAIN_MIGRATION.md).
export const PRODUCAO_HOSTS = ["savia-wallet.vercel.app", "gosavia.com"];

// Transição do login (Release 001) ENCERRADA (B6.3, junto com a 0011): login, cadastro e
// recuperação só pela Edge Function "entrar". O navegador nunca mais consulta @ → e-mail.
// Se a função faltar (404) ou falhar, a tela diz "indisponível" — nunca usa o caminho antigo.
export const LOGIN_TRANSICAO = false;
