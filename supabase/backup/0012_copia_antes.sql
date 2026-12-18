-- Cópia de segurança das carteiras ANTES da 0012. Rodar no SQL Editor, logo antes da migração.
-- Fica DENTRO do próprio banco, num schema privado (fora da API, sem acesso para anon/authenticated).
-- Não exporta nada, não vai para o Git, não aparece no navegador.
-- Reexecutável: se a cópia já existir, não sobrescreve (a primeira cópia é a que vale).
begin;
create schema if not exists savia_copias;
revoke all on schema savia_copias from public, anon, authenticated;
create table if not exists savia_copias.wallet_carteiras_antes_0012 as
  select user_id, dados, updated_at, now() as copiado_em from public.wallet_carteiras;
revoke all on all tables in schema savia_copias from public, anon, authenticated;
alter table savia_copias.wallet_carteiras_antes_0012 enable row level security;
commit;
-- Conferência (sem dados pessoais): as duas contagens e as duas "impressões digitais" devem ser iguais.
select (select count(*) from public.wallet_carteiras) as carteiras,
       (select count(*) from savia_copias.wallet_carteiras_antes_0012) as copiadas,
       (select md5(string_agg(user_id::text || dados::text, '|' order by user_id)) from public.wallet_carteiras)
         = (select md5(string_agg(user_id::text || dados::text, '|' order by user_id)) from savia_copias.wallet_carteiras_antes_0012) as iguais,
       has_schema_privilege('anon', 'savia_copias', 'USAGE') or has_schema_privilege('authenticated', 'savia_copias', 'USAGE') as copia_exposta;
-- Esperado: carteiras = copiadas, iguais = true, copia_exposta = false.
