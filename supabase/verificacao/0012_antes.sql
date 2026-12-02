-- Antes da 0012: colunas item, esperado, atual, ok. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('0010 aplicada: tabela de tentativas existe', 'true', (to_regclass('public.wallet_login_tentativas') is not null)::text),
  ('0012 ainda não aplicada: sem coluna versao', 'false', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_carteiras' and column_name = 'versao')::text),
  ('0012 ainda não aplicada: sem função de gravar com versão', 'false', (to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)') is not null)::text),
  ('RLS ligada em wallet_carteiras', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text),
  ('usuários logados gravam a própria carteira (versão publicada)', 'true', (has_table_privilege('authenticated', 'public.wallet_carteiras', 'INSERT') and has_table_privilege('authenticated', 'public.wallet_carteiras', 'UPDATE'))::text),
  ('carteiras hoje (informativo; compare depois)', (select count(*) from public.wallet_carteiras)::text, (select count(*) from public.wallet_carteiras)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
