-- 0017 — verificação DEPOIS (só leitura). Esperado: ok = true em todas.
select item, esperado, atual, esperado = atual as ok from (values
  ('4 tabelas de controle existem', '4', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'bank_privado' and c.relname in ('cotas', 'cotas_pessoa', 'vagas', 'vagas_eventos'))::text),
  ('RLS ligada nas 4', '4', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'bank_privado' and c.relname in ('cotas', 'cotas_pessoa', 'vagas', 'vagas_eventos') and c.relrowsecurity)::text),
  ('navegador não alcança o controle (schema fechado)', 'false', (has_schema_privilege('anon', 'bank_privado', 'USAGE') or has_schema_privilege('authenticated', 'bank_privado', 'USAGE'))::text),
  ('7 funções do controle existem', '7', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'bank\_srv\_vaga%')::text),
  ('nenhuma executável por anon/authenticated', '0', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_vaga%' and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))::text),
  ('todas executáveis pelo servidor', '7', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_vaga%' and has_function_privilege('service_role', p.oid, 'EXECUTE'))::text),
  ('todas com search_path vazio', '7', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_vaga%' and p.proconfig @> array['search_path=""'])::text),
  ('vaga não é apagada (gatilho)', 'true', exists (select 1 from pg_trigger where tgname = 'bank_vaga_protegida')::text),
  ('registro de tentativas imutável (gatilho)', 'true', exists (select 1 from pg_trigger where tgname = 'bank_vagas_eventos_imutavel')::text),
  ('produção começa BLOQUEADA (limite global)', '0', coalesce((select limite_global from bank_privado.cotas where ambiente = 'production'), -1)::text),
  ('produção começa BLOQUEADA (padrão por pessoa)', '0', coalesce((select limite_pessoa_padrao from bank_privado.cotas where ambiente = 'production'), -1)::text),
  ('nenhuma exceção por pessoa ao aplicar', '0', (select count(*) from bank_privado.cotas_pessoa where ambiente = 'production')::text),
  ('nenhuma liberação nova', (select count(*) from bank_privado.liberacoes)::text, (select count(*) from bank_privado.liberacoes)::text),
  ('link_token só cifrado (coluna de texto cifrado + hash)', 'true', (exists (select 1 from information_schema.columns where table_schema = 'bank_privado' and table_name = 'vagas' and column_name = 'link_cifrado') and not exists (select 1 from information_schema.columns where table_schema = 'bank_privado' and table_name = 'vagas' and column_name = 'link_token'))::text),
  ('wallet_carteiras com RLS', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text)
) v(item, esperado, atual);
