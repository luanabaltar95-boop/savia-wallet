-- B6.1 — Auditoria de produção, SÓ LEITURA (nenhum insert/update/delete/DDL).
-- Roda dentro de uma transação somente leitura: qualquer escrita seria recusada pelo próprio Postgres.
-- Sem dados pessoais: só existência de objetos, permissões e contagens agregadas.
begin transaction read only;

with
tabelas as (
  select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as forca,
         (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as politicas,
         has_table_privilege('anon', c.oid, 'SELECT') as anon_le,
         has_table_privilege('anon', c.oid, 'INSERT') or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE') as anon_escreve
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
),
funcoes as (
  select p.oid, p.proname as f, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as definer,
         coalesce(array_to_string(p.proconfig, ','), '') as config,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
linhas(ordem, grupo, item, valor) as (
  select 1, 'migrações', '0001 wallet_carteiras / wallet_perfis', (to_regclass('public.wallet_carteiras') is not null and to_regclass('public.wallet_perfis') is not null)::text
  union all select 2, 'migrações', '0003 wallet_importacoes + wallet_email_do_usuario', (to_regclass('public.wallet_importacoes') is not null and exists (select 1 from funcoes where f = 'wallet_email_do_usuario'))::text
  union all select 3, 'migrações', '0006 wallet_conexoes / wallet_compartilhados', (to_regclass('public.wallet_conexoes') is not null and to_regclass('public.wallet_compartilhados') is not null)::text
  union all select 4, 'migrações', '0008 compartilhados.dados', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_compartilhados' and column_name = 'dados')::text
  union all select 5, 'migrações', '0009 buscar_usuario sem anon', (not coalesce((select bool_or(anon_exec) from funcoes where f = 'wallet_buscar_usuario'), false))::text
  union all select 6, 'migrações', '0010 login seguro (tentativas + login_tentar + perfis.encontravel)', (to_regclass('public.wallet_login_tentativas') is not null and exists (select 1 from funcoes where f = 'wallet_login_tentar') and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_perfis' and column_name = 'encontravel'))::text
  union all select 7, 'migrações', '0011 aplicada? (anon NÃO executa wallet_email_do_usuario)', (not coalesce((select bool_or(anon_exec) from funcoes where f = 'wallet_email_do_usuario'), false))::text
  union all select 8, 'migrações', '0012 coluna wallet_carteiras.versao', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_carteiras' and column_name = 'versao')::text
  union all select 9, 'migrações', '0012 função wallet_salvar_carteira(jsonb,bigint)', (to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)') is not null)::text
  union all select 10, 'migrações', '0012 gatilho de versão', exists (select 1 from pg_trigger where tgname = 'wallet_carteira_versao' and not tgisinternal)::text
  union all select 11, 'migrações', '0013+ tabelas bank_* (quantas)', (select count(*) from tabelas where t like 'bank\_%')::text
  union all select 12, 'migrações', '0013+ schema bank_privado', exists (select 1 from pg_namespace where nspname = 'bank_privado')::text
  union all select 13, 'migrações', 'cópia de segurança da 0012 (schema backup)', exists (select 1 from pg_namespace where nspname = 'savia_copias')::text
  union all select 20, 'rls', 'tabelas no public', (select count(*) from tabelas)::text
  union all select 21, 'rls', 'tabelas SEM rls', coalesce((select string_agg(t, ', ') from tabelas where not rls), '(nenhuma)')
  union all select 22, 'rls', 'tabelas com rls e sem política', coalesce((select string_agg(t, ', ') from tabelas where rls and politicas = 0), '(nenhuma)')
  union all select 23, 'rls', 'anon pode ESCREVER em', coalesce((select string_agg(t, ', ') from tabelas where anon_escreve), '(nenhuma)')
  union all select 24, 'rls', 'anon tem SELECT (protegido pela RLS) em', coalesce((select string_agg(t, ', ') from tabelas where anon_le), '(nenhuma)')
  union all select 25, 'rls', 'políticas por tabela', (select string_agg(t || '=' || politicas, ', ' order by t) from tabelas)
  union all select 30, 'funções', 'security definer sem search_path fixo', coalesce((select string_agg(f, ', ') from funcoes where definer and config not like '%search_path%'), '(nenhuma)')
  union all select 31, 'funções', 'executáveis por anon', coalesce((select string_agg(f || '(' || args || ')', '; ' order by f) from funcoes where anon_exec and f like 'wallet\_%'), '(nenhuma)')
  union all select 32, 'funções', 'executáveis por authenticated', coalesce((select string_agg(f, ', ' order by f) from funcoes where auth_exec and f like 'wallet\_%'), '(nenhuma)')
  union all select 40, 'dados (agregado)', 'carteiras', (select count(*) from public.wallet_carteiras)::text
  union all select 41, 'dados (agregado)', 'perfis', (select count(*) from public.wallet_perfis)::text
  union all select 42, 'dados (agregado)', 'contas no Auth', (select count(*) from auth.users)::text
  union all select 43, 'dados (agregado)', 'carteiras alteradas nos últimos 7 dias', (select count(*) from public.wallet_carteiras where updated_at > now() - interval '7 days')::text
  union all select 50, 'servidor', 'Postgres', current_setting('server_version')
  union all select 51, 'servidor', 'extensões', (select string_agg(extname || ' ' || extversion, ', ' order by extname) from pg_extension)
  union all select 52, 'servidor', 'transação somente leitura', current_setting('transaction_read_only')
)
select grupo, item, valor from linhas order by ordem;

rollback;
