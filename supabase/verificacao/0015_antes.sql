-- Antes da 0015 (projeto de TESTE): colunas item, esperado, atual, ok. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('0014 aplicada (16 funções bank_srv_*)', 'true', ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'bank_srv_%') = 16)::text),
  ('0015 ainda não aplicada: tipo processando não aceito', 'false', (pg_get_constraintdef((select oid from pg_constraint where conname = 'bank_conciliacoes_tipo_check')) like '%pagamento_processando%')::text),
  ('conciliações existentes (informativo)', (select count(*) from public.bank_conciliacoes)::text, (select count(*) from public.bank_conciliacoes)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
