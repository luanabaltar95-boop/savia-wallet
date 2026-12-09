-- Antes da 0013 (projeto de TESTE): colunas item, esperado, atual, ok. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('0012 aplicada (pré-requisito para dados bancários reais)', 'true', (to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)') is not null)::text),
  ('0013 ainda não aplicada: sem bank_conexoes', 'false', (to_regclass('public.bank_conexoes') is not null)::text),
  ('0013 ainda não aplicada: sem schema bank_privado', 'false', (to_regnamespace('bank_privado') is not null)::text),
  ('pgcrypto/gen_random_uuid disponível', 'true', (to_regproc('gen_random_uuid') is not null)::text),
  ('carteiras hoje (informativo; compare depois)', (select count(*) from public.wallet_carteiras)::text, (select count(*) from public.wallet_carteiras)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
