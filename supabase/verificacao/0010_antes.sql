-- Etapa C — ANTES da 0010. Só lê; não muda nada.
-- Confere se a produção está como esperado (0009 aplicada, 0010 ainda não).
-- Todas as linhas precisam vir com ok = true. Se alguma vier false: PARAR.
with c(item, esperado, atual) as (values
  ('0009 aplicada: conexões só alteram status', 'true', (has_column_privilege('authenticated', 'public.wallet_conexoes', 'status', 'UPDATE') and not has_table_privilege('authenticated', 'public.wallet_conexoes', 'UPDATE'))::text),
  ('0009 aplicada: anon não executa wallet_buscar_usuario', 'false', has_function_privilege('anon', 'public.wallet_buscar_usuario(text)', 'EXECUTE')::text),
  ('tabela wallet_perfis existe com @ único', 'true', exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'wallet_perfis' and indexdef ilike '%unique%(usuario)%')::text),
  ('RLS ligada em wallet_perfis', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_perfis'::regclass)::text),
  ('perfis: política de criar o meu existe (o app publicado cria o perfil)', 'true', exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wallet_perfis' and policyname = 'perfil: criar o meu' and cmd = 'INSERT')::text),
  ('perfis: nenhuma política de UPDATE ainda (UPDATE já bloqueado pela RLS)', 'false', exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wallet_perfis' and cmd = 'UPDATE')::text),
  ('login antigo por @ funciona para anon (app publicado)', 'true', has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'EXECUTE')::text),
  ('consulta de @ livre funciona para anon (cadastro publicado)', 'true', has_function_privilege('anon', 'public.wallet_usuario_livre(text)', 'EXECUTE')::text),
  ('0010 ainda não aplicada: sem coluna encontravel', 'false', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_perfis' and column_name = 'encontravel')::text),
  ('0010 ainda não aplicada: sem tabela de tentativas', 'false', (to_regclass('public.wallet_login_tentativas') is not null)::text),
  ('0010 ainda não aplicada: sem gatilho de perfil', 'false', exists (select 1 from pg_trigger where tgname = 'wallet_novo_usuario' and not tgisinternal)::text),
  ('nenhum outro gatilho do app em auth.users', '0', (select count(*) from pg_trigger t join pg_proc f on f.oid = t.tgfoid where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal and f.proname like 'wallet%')::text),
  ('contas sem perfil hoje (informativo: serão completadas depois)', (select count(*) from auth.users u where not exists (select 1 from public.wallet_perfis p where p.user_id = u.id))::text, (select count(*) from auth.users u where not exists (select 1 from public.wallet_perfis p where p.user_id = u.id))::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
