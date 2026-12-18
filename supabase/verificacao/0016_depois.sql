-- Depois da 0016: todas as linhas ok = true. Sem dados pessoais. Somente leitura.
with c(item, esperado, atual) as (values
  ('origem preenchida em todas as conciliações', '0', (select count(*) from public.bank_conciliacoes where origem is null)::text),
  ('origem só manual/regra/sincronizacao/correcao', 'true', (pg_get_constraintdef((select oid from pg_constraint where conname = 'bank_conciliacoes_origem_check')) like '%correcao%')::text),
  ('desfeita_por gravado em toda conciliação desfeita', '0', (select count(*) from public.bank_conciliacoes where desfeita_em is not null and desfeita_por is null)::text),
  ('bank_conciliar_por_regra só para authenticated', 'false', has_function_privilege('anon', 'public.bank_conciliar_por_regra(uuid, uuid, text, text[])', 'execute')::text),
  ('bank_conciliar_por_regra para authenticated', 'true', has_function_privilege('authenticated', 'public.bank_conciliar_por_regra(uuid, uuid, text, text[])', 'execute')::text),
  ('navegador não grava conciliações direto', 'false', has_table_privilege('authenticated', 'public.bank_conciliacoes', 'INSERT')::text),
  ('liberações fora do alcance do navegador', 'false', has_table_privilege('authenticated', 'bank_privado.liberacoes', 'SELECT')::text),
  ('bank_srv_liberado só do servidor', 'false', has_function_privilege('authenticated', 'public.bank_srv_liberado(uuid)', 'execute')::text),
  ('bank_liberado para authenticated', 'true', has_function_privilege('authenticated', 'public.bank_liberado()', 'execute')::text),
  ('RLS continua nas 7 tabelas bank_*', '7', (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'bank\_%' and relkind = 'r' and relrowsecurity)::text),
  ('wallet_carteiras intocada (RLS)', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
