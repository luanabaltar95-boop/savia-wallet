-- Etapa C — DEPOIS da 0010. Só lê; não muda nada.
-- Todas as linhas precisam vir com ok = true.
with
defs as (
  select p.proname, p.oid, p.prosrc, coalesce(array_to_string(p.proconfig, ','), '') as cfg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'wallet_%' and p.prosecdef
),
c(item, esperado, atual) as (values
  -- Funções SECURITY DEFINER
  ('todas as funções SECURITY DEFINER do app com search_path vazio', '0', (select count(*) from defs where cfg not like '%search_path=""%')::text),
  ('nenhuma função do app executável por PUBLIC', '0', (select count(*) from defs d where has_function_privilege('public', d.oid, 'EXECUTE'))::text),
  ('funções internas fechadas para anon e authenticated', 'false', (select bool_or(has_function_privilege(r, d.oid, 'EXECUTE')) from defs d cross join (values ('anon'), ('authenticated')) as x(r) where d.proname in ('wallet_email_para_login', 'wallet_login_tentar', 'wallet_login_concluir', 'wallet_novo_usuario'))::text),
  ('servidor (service_role) executa e-mail para login e tentativas', 'true', (has_function_privilege('service_role', 'public.wallet_email_para_login(text)', 'EXECUTE') and has_function_privilege('service_role', 'public.wallet_login_tentar(text[],text,integer[],integer)', 'EXECUTE') and has_function_privilege('service_role', 'public.wallet_login_concluir(bigint[],boolean)', 'EXECUTE'))::text),
  ('compatibilidade até a 0011: anon ainda usa o login antigo por @', 'true', has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'EXECUTE')::text),
  ('compatibilidade até a 0011: anon ainda consulta @ livre', 'true', has_function_privilege('anon', 'public.wallet_usuario_livre(text)', 'EXECUTE')::text),
  ('anon não busca @ nem conexões', 'false', (has_function_privilege('anon', 'public.wallet_buscar_usuario(text)', 'EXECUTE') or has_function_privilege('anon', 'public.wallet_minhas_conexoes()', 'EXECUTE') or has_function_privilege('anon', 'public.wallet_completar_perfil(text)', 'EXECUTE'))::text),
  ('usuários logados: buscar, conexões, reivindicar, conectados e completar perfil', 'true', (has_function_privilege('authenticated', 'public.wallet_buscar_usuario(text)', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_minhas_conexoes()', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_reivindicar()', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_conectados(uuid,uuid)', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_completar_perfil(text)', 'EXECUTE'))::text),
  -- Tentativas
  ('tabela de tentativas existe com RLS', 'true', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.wallet_login_tentativas')), false)::text),
  ('tentativas invisíveis para anon e authenticated', 'false', (has_table_privilege('anon', 'public.wallet_login_tentativas', 'SELECT') or has_table_privilege('authenticated', 'public.wallet_login_tentativas', 'SELECT') or has_table_privilege('authenticated', 'public.wallet_login_tentativas', 'INSERT'))::text),
  ('limite atômico: trava por chave dentro da função', 'true', ((select prosrc from defs where proname = 'wallet_login_tentar') like '%pg_advisory_xact_lock%')::text),
  ('versão em dois passos removida', 'false', (to_regprocedure('public.wallet_login_permitido(text[],text,integer[],integer)') is not null or to_regprocedure('public.wallet_login_registrar(text[],text,boolean)') is not null)::text),
  -- Privacidade e perfis
  ('coluna encontravel existe (padrão true)', 'true', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_perfis' and column_name = 'encontravel' and column_default = 'true')::text),
  ('busca exige conexão ACEITA para quem não é encontrável', 'true', ((select prosrc from defs where proname = 'wallet_buscar_usuario') like '%status = ''aceita''%')::text),
  ('perfis: UPDATE só da coluna encontravel', 'true', (not has_table_privilege('authenticated', 'public.wallet_perfis', 'UPDATE') and has_column_privilege('authenticated', 'public.wallet_perfis', 'encontravel', 'UPDATE') and not has_column_privilege('authenticated', 'public.wallet_perfis', 'usuario', 'UPDATE') and not has_column_privilege('authenticated', 'public.wallet_perfis', 'user_id', 'UPDATE'))::text),
  ('perfis: o app publicado ainda cria o perfil (INSERT)', 'true', (has_table_privilege('authenticated', 'public.wallet_perfis', 'INSERT') and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wallet_perfis' and policyname = 'perfil: criar o meu'))::text),
  ('perfis: anon sem UPDATE', 'false', has_table_privilege('anon', 'public.wallet_perfis', 'UPDATE')::text),
  ('gatilho de perfil em auth.users', 'true', exists (select 1 from pg_trigger where tgname = 'wallet_novo_usuario' and tgrelid = 'auth.users'::regclass and not tgisinternal)::text),
  ('gatilho não engole erros genéricos', 'false', ((select prosrc from defs where proname = 'wallet_novo_usuario') ilike '%when others%')::text),
  -- 0009 continua valendo
  ('0009 intacta: conexões só alteram status', 'true', (has_column_privilege('authenticated', 'public.wallet_conexoes', 'status', 'UPDATE') and not has_table_privilege('authenticated', 'public.wallet_conexoes', 'UPDATE'))::text),
  ('0009 intacta: compartilhados sem trocar dono', 'false', has_column_privilege('authenticated', 'public.wallet_compartilhados', 'dono', 'UPDATE')::text),
  ('RLS continua ligada nas tabelas do app', 'true', (select bool_and(relrowsecurity) from pg_class where oid in ('public.wallet_perfis'::regclass, 'public.wallet_carteiras'::regclass, 'public.wallet_conexoes'::regclass, 'public.wallet_compartilhados'::regclass))::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
