-- Rodar no SQL Editor ANTES de cada migração de segurança e guardar o resultado
-- (Download CSV). É a "foto" das permissões para comparar ou voltar à mão.
-- Só lê; não muda nada.
select 'policy' as tipo, tablename as objeto, policyname as nome, cmd as acao,
       array_to_string(roles, ',') as papeis, coalesce(qual, '') || ' | ' || coalesce(with_check, '') as regra
from pg_policies where schemaname = 'public' and tablename like 'wallet_%'
union all
select 'grant_tabela', table_name, grantee, privilege_type, '', ''
from information_schema.role_table_grants where table_schema = 'public' and table_name like 'wallet_%' and grantee in ('anon', 'authenticated', 'public', 'service_role')
union all
select 'grant_coluna', table_name || '.' || column_name, grantee, privilege_type, '', ''
from information_schema.column_privileges where table_schema = 'public' and table_name like 'wallet_%' and grantee in ('anon', 'authenticated')
union all
select 'grant_funcao', p.proname, r.rolname, 'EXECUTE', '', ''
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) r
where n.nspname = 'public' and p.proname like 'wallet_%' and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
order by 1, 2, 3;
