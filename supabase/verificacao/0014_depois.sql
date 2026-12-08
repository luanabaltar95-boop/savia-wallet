-- Depois da 0014: colunas item, esperado, atual, ok. Sem dados pessoais.
with f as (select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_%'),
c(item, esperado, atual) as (values
  ('coluna ambiente obrigatória (sandbox | production)', 'true', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bank_conexoes' and column_name = 'ambiente' and is_nullable = 'NO')::text),
  ('13 funções do servidor (bank_srv_*)', '13', (select count(*) from f)::text),
  ('nenhuma executável por anon', '0', (select count(*) from f where has_function_privilege('anon', f.oid, 'EXECUTE'))::text),
  ('nenhuma executável por authenticated', '0', (select count(*) from f where has_function_privilege('authenticated', f.oid, 'EXECUTE'))::text),
  ('todas executáveis por service_role', '13', (select count(*) from f where has_function_privilege('service_role', f.oid, 'EXECUTE'))::text),
  ('todas com search_path vazio', '13', (select count(*) from f join pg_proc p on p.oid = f.oid where array_to_string(p.proconfig, ',') like '%search_path=""%')::text),
  ('tabela de limites fora do alcance do navegador', 'false', (has_schema_privilege('authenticated', 'bank_privado', 'USAGE') or has_schema_privilege('anon', 'bank_privado', 'USAGE'))::text),
  ('pessoa continua podendo desconectar o próprio banco', 'true', has_function_privilege('authenticated', 'public.bank_desconectar(uuid,boolean)', 'EXECUTE')::text),
  ('carteiras (informativo; mesmo número de antes)', (select count(*) from public.wallet_carteiras)::text, (select count(*) from public.wallet_carteiras)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
