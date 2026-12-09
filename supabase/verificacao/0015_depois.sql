-- Depois da 0015 (projeto de TESTE): todas as linhas ok = true. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('tipos novos aceitos', 'true', (pg_get_constraintdef((select oid from pg_constraint where conname = 'bank_conciliacoes_tipo_check')) like '%pagamento_cartao_devolvido%')::text),
  ('alvo transferência aceito', 'true', (pg_get_constraintdef((select oid from pg_constraint where conname = 'bank_conciliacoes_alvo_tipo_check')) like '%transferencia%')::text),
  ('índice do alvo único ignora a ligação da pendente', 'true', (pg_get_indexdef('public.bank_conciliacoes_alvo_unico'::regclass) like '%pagamento_processando%')::text),
  ('confirmada herda a ligação da pendente (gatilho)', 'true', exists (select 1 from pg_trigger where tgname = 'bank_conciliacao_herdada')::text),
  ('bank_conciliar só para authenticated', 'false', has_function_privilege('anon', 'public.bank_conciliar(uuid, text, text, text, text, text[])', 'execute')::text),
  ('bank_conciliar para authenticated', 'true', has_function_privilege('authenticated', 'public.bank_conciliar(uuid, text, text, text, text, text[])', 'execute')::text),
  ('RLS continua nas 7 tabelas bank_*', '7', (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'bank\_%' and relkind = 'r' and relrowsecurity)::text),
  ('nenhuma tabela da carteira mudou de dono/permissão (wallet_carteiras com RLS)', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
