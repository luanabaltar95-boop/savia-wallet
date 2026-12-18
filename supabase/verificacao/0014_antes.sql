-- Antes da 0014 (projeto de TESTE): colunas item, esperado, atual, ok. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('0013 aplicada', 'true', (to_regclass('public.bank_conexoes') is not null and to_regnamespace('bank_privado') is not null)::text),
  ('0014 ainda não aplicada: sem coluna ambiente', 'false', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bank_conexoes' and column_name = 'ambiente')::text),
  ('conexões bancárias existentes (informativo; esperado 0 no teste)', (select count(*) from public.bank_conexoes)::text, (select count(*) from public.bank_conexoes)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
