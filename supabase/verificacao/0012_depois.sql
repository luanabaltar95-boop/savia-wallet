-- Depois da 0012: colunas item, esperado, atual, ok. Sem dados pessoais.
with c(item, esperado, atual) as (values
  ('coluna versao existe, obrigatória, padrão 1', 'true', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wallet_carteiras' and column_name = 'versao' and is_nullable = 'NO' and column_default = '1')::text),
  ('nenhuma carteira sem versão', '0', (select count(*) from public.wallet_carteiras where versao is null)::text),
  ('gatilho de versão em wallet_carteiras', 'true', exists (select 1 from pg_trigger where tgname = 'wallet_carteira_versao' and tgrelid = 'public.wallet_carteiras'::regclass and not tgisinternal)::text),
  ('função de gravar existe e roda como quem chama (RLS vale)', 'false', (select prosecdef from pg_proc where oid = to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)'))::text),
  ('função com search_path vazio', 'true', ((select coalesce(array_to_string(proconfig, ','), '') from pg_proc where oid = to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)')) like '%search_path=""%')::text),
  ('anon não grava pela função', 'false', has_function_privilege('anon', 'public.wallet_salvar_carteira(jsonb,bigint)', 'EXECUTE')::text),
  ('PUBLIC não grava pela função', 'false', has_function_privilege('public', 'public.wallet_salvar_carteira(jsonb,bigint)', 'EXECUTE')::text),
  ('usuários logados gravam pela função', 'true', has_function_privilege('authenticated', 'public.wallet_salvar_carteira(jsonb,bigint)', 'EXECUTE')::text),
  ('versão publicada continua gravando direto (compatibilidade)', 'true', (has_table_privilege('authenticated', 'public.wallet_carteiras', 'INSERT') and has_table_privilege('authenticated', 'public.wallet_carteiras', 'UPDATE'))::text),
  ('RLS continua ligada em wallet_carteiras', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text),
  -- Linha válida só até a B6.3: desde 12/12/2026 (B6.4) a 0011 está aplicada e esta linha dá f de propósito.
  ('0011 continua sem aplicar (login legado aberto)', 'true', has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'EXECUTE')::text),
  ('carteiras (informativo; mesmo número de antes)', (select count(*) from public.wallet_carteiras)::text, (select count(*) from public.wallet_carteiras)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
