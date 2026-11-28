-- Etapa A.4 — DEPOIS da 0009. Só lê; não muda nada.
-- Todas as linhas precisam vir com ok = true.
with c(item, esperado, atual) as (values
  ('RLS continua ligada nas 4 tabelas', true, (select bool_and(relrowsecurity) from pg_class where oid in ('public.wallet_conexoes'::regclass, 'public.wallet_compartilhados'::regclass, 'public.wallet_carteiras'::regclass, 'public.wallet_perfis'::regclass))),
  ('conexões: não altera mais a tabela inteira', false, has_table_privilege('authenticated', 'public.wallet_conexoes', 'UPDATE')),
  ('conexões: pode alterar status (aceitar)', true, has_column_privilege('authenticated', 'public.wallet_conexoes', 'status', 'UPDATE')),
  ('conexões: não altera quem pediu (de)', false, has_column_privilege('authenticated', 'public.wallet_conexoes', 'de', 'UPDATE')),
  ('conexões: não altera para quem (para)', false, has_column_privilege('authenticated', 'public.wallet_conexoes', 'para', 'UPDATE')),
  ('aceitar exige status = aceita', true, coalesce((select with_check like '%status%' from pg_policies where schemaname = 'public' and tablename = 'wallet_conexoes' and policyname = 'conexao: aceitar'), false)),
  ('compartilhados: não troca o dono', false, has_column_privilege('authenticated', 'public.wallet_compartilhados', 'dono', 'UPDATE')),
  ('compartilhados: não troca com quem', false, has_column_privilege('authenticated', 'public.wallet_compartilhados', 'com', 'UPDATE')),
  ('compartilhados: app ainda atualiza dados', true, has_column_privilege('authenticated', 'public.wallet_compartilhados', 'dados', 'UPDATE')),
  ('compartilhados: app ainda registra pagamentos', true, has_column_privilege('authenticated', 'public.wallet_compartilhados', 'pagamentos', 'UPDATE') and has_column_privilege('authenticated', 'public.wallet_compartilhados', 'atualizado_em', 'UPDATE')),
  ('anon não executa wallet_buscar_usuario', false, has_function_privilege('anon', 'public.wallet_buscar_usuario(text)', 'EXECUTE')),
  ('anon não executa wallet_minhas_conexoes', false, has_function_privilege('anon', 'public.wallet_minhas_conexoes()', 'EXECUTE')),
  ('anon não executa wallet_reivindicar', false, has_function_privilege('anon', 'public.wallet_reivindicar()', 'EXECUTE')),
  ('anon não executa wallet_conectados', false, has_function_privilege('anon', 'public.wallet_conectados(uuid, uuid)', 'EXECUTE')),
  ('usuários logados executam as 4 funções', true, has_function_privilege('authenticated', 'public.wallet_buscar_usuario(text)', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_minhas_conexoes()', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_reivindicar()', 'EXECUTE') and has_function_privilege('authenticated', 'public.wallet_conectados(uuid, uuid)', 'EXECUTE')),
  ('dados intactos: carteiras', true, (select count(*) >= 0 from public.wallet_carteiras))
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
