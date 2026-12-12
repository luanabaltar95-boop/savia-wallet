-- Depois da 0011: todas as linhas ok = true. Sem dados pessoais. Somente leitura.
with c(item, esperado, atual) as (values
  ('anônimo NÃO consulta @ → e-mail', 'false', has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'execute')::text),
  ('logado NÃO consulta @ → e-mail', 'false', has_function_privilege('authenticated', 'public.wallet_email_do_usuario(text)', 'execute')::text),
  ('anônimo NÃO consulta @ livre direto (só pela função, com limite)', 'false', has_function_privilege('anon', 'public.wallet_usuario_livre(text)', 'execute')::text),
  ('servidor (função entrar) continua consultando @ livre', 'true', has_function_privilege('service_role', 'public.wallet_usuario_livre(text)', 'execute')::text),
  ('servidor continua resolvendo @ → e-mail para o login', 'true', has_function_privilege('service_role', 'public.wallet_email_para_login(text)', 'execute')::text),
  ('busca de @ para conectar continua para logados', 'true', has_function_privilege('authenticated', 'public.wallet_buscar_usuario(text)', 'execute')::text),
  ('busca de @ fechada para anônimo', 'false', has_function_privilege('anon', 'public.wallet_buscar_usuario(text)', 'execute')::text),
  ('RLS continua em wallet_perfis e wallet_carteiras', 'true', ((select relrowsecurity from pg_class where oid = 'public.wallet_perfis'::regclass) and (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass))::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
