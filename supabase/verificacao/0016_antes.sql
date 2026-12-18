-- Antes da 0016: colunas item, esperado, atual, ok. Sem dados pessoais. Somente leitura.
with c(item, esperado, atual) as (values
  ('0015 aplicada (gatilho de herança)', 'true', exists (select 1 from pg_trigger where tgname = 'bank_conciliacao_herdada')::text),
  ('0016 ainda não aplicada: sem coluna origem', 'false', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bank_conciliacoes' and column_name = 'origem')::text),
  ('0016 ainda não aplicada: sem liberações', 'false', (to_regclass('bank_privado.liberacoes') is not null)::text),
  ('conciliações existentes (informativo)', (select count(*) from public.bank_conciliacoes)::text, (select count(*) from public.bank_conciliacoes)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
