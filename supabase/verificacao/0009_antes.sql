-- Etapa A.2 — ANTES da 0009. Só lê; não muda nada.
-- Confere se a produção está exatamente no estado esperado (da 0006).
-- Todas as linhas precisam vir com ok = true. Se alguma vier false: PARAR e me mostrar o resultado.
with c(item, esperado, atual) as (values
  ('RLS ligada em wallet_conexoes', true, (select relrowsecurity from pg_class where oid = 'public.wallet_conexoes'::regclass)),
  ('RLS ligada em wallet_compartilhados', true, (select relrowsecurity from pg_class where oid = 'public.wallet_compartilhados'::regclass)),
  ('RLS ligada em wallet_carteiras', true, (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)),
  ('RLS ligada em wallet_perfis', true, (select relrowsecurity from pg_class where oid = 'public.wallet_perfis'::regclass)),
  ('conexões: authenticated pode alterar a tabela inteira (vulnerável)', true, has_table_privilege('authenticated', 'public.wallet_conexoes', 'UPDATE')),
  ('compartilhados: authenticated pode alterar a tabela inteira (vulnerável)', true, has_table_privilege('authenticated', 'public.wallet_compartilhados', 'UPDATE')),
  ('política "conexao: aceitar" existe', true, exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'wallet_conexoes' and policyname = 'conexao: aceitar')),
  ('política "conexao: aceitar" ainda não exige status (vulnerável)', false, coalesce((select with_check like '%status%' from pg_policies where schemaname = 'public' and tablename = 'wallet_conexoes' and policyname = 'conexao: aceitar'), false)),
  ('anon executa wallet_buscar_usuario (vulnerável)', true, has_function_privilege('anon', 'public.wallet_buscar_usuario(text)', 'EXECUTE')),
  ('funções da 0006 existem', true, to_regprocedure('public.wallet_minhas_conexoes()') is not null and to_regprocedure('public.wallet_conectados(uuid, uuid)') is not null and to_regprocedure('public.wallet_reivindicar()') is not null)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
