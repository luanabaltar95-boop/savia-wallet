-- Depois da 0013: colunas item, esperado, atual, ok. Sem dados pessoais.
with t(nome) as (values ('bank_conexoes'), ('bank_contas'), ('bank_transacoes'), ('bank_passivos'), ('bank_regras'), ('bank_conciliacoes'), ('bank_eventos')),
f(assinatura) as (values ('public.bank_vincular_conta(uuid,text,text)'), ('public.bank_conciliar(uuid,text,text,text,text,text[])'), ('public.bank_desfazer_conciliacao(uuid)'),
  ('public.bank_criar_regra(uuid,text,text,numeric,numeric,text,smallint,smallint,text,boolean)'), ('public.bank_ativar_regra(uuid,boolean)'), ('public.bank_desconectar(uuid,boolean)')),
c(item, esperado, atual) as (values
  ('7 tabelas bank_* existem', '7', (select count(*) from t where to_regclass('public.' || nome) is not null)::text),
  ('RLS ligada nas 7', '7', (select count(*) from t join pg_class k on k.oid = to_regclass('public.' || t.nome) where k.relrowsecurity)::text),
  ('política "ver os meus" nas 7', '7', (select count(*) from pg_policies where schemaname = 'public' and policyname = 'bank: ver os meus' and cmd = 'SELECT')::text),
  ('authenticated só LÊ (sem insert/update/delete direto)', '0', (select count(*) from t where has_table_privilege('authenticated', 'public.' || nome, 'INSERT') or has_table_privilege('authenticated', 'public.' || nome, 'UPDATE') or has_table_privilege('authenticated', 'public.' || nome, 'DELETE'))::text),
  ('anon sem nenhum acesso às tabelas bank_*', '0', (select count(*) from t where has_table_privilege('anon', 'public.' || nome, 'SELECT') or has_table_privilege('anon', 'public.' || nome, 'INSERT'))::text),
  ('schema bank_privado fechado para anon/authenticated', 'false', (has_schema_privilege('anon', 'bank_privado', 'USAGE') or has_schema_privilege('authenticated', 'bank_privado', 'USAGE'))::text),
  ('nenhuma coluna de token/segredo/cursor nas tabelas visíveis', '0', (select count(*) from information_schema.columns where table_schema = 'public' and table_name like 'bank\_%' and (column_name ilike '%token%' or column_name ilike '%secret%' or column_name ilike '%cursor%'))::text),
  ('funções da pessoa: authenticated executa, anon não', '6', (select count(*) from f where has_function_privilege('authenticated', assinatura, 'EXECUTE') and not has_function_privilege('anon', assinatura, 'EXECUTE'))::text),
  ('funções da pessoa com search_path vazio', '6', (select count(*) from f join pg_proc p on p.oid = to_regprocedure(assinatura) where array_to_string(p.proconfig, ',') like '%search_path=""%')::text),
  ('funções do servidor: nenhuma executável por authenticated/anon', '0', (select count(*) from pg_proc p where p.pronamespace = 'bank_privado'::regnamespace and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE')))::text),
  ('nenhum dado bancário ainda (projeto de teste)', '0', (select count(*) from public.bank_conexoes)::text),
  ('carteiras (informativo; mesmo número de antes)', (select count(*) from public.wallet_carteiras)::text, (select count(*) from public.wallet_carteiras)::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
