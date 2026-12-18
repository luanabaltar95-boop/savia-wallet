-- B6.4 — Cópia de segurança das carteiras ANTES das migrações bancárias (0013–0016).
-- Rodar no SQL Editor do projeto de produção. Pode rodar de novo no dia da aplicação:
-- cada execução cria uma cópia NOVA com a data/hora no nome (nunca sobrescreve nem apaga uma anterior).
-- Fica dentro do banco, no schema privado savia_copias (sem acesso para anon/authenticated). Nada é exportado.
begin;
create schema if not exists savia_copias;
revoke all on schema savia_copias from public, anon, authenticated;
do $$
declare t text := 'wallet_carteiras_antes_bank_' || to_char(now() at time zone 'utc', 'YYYYMMDD_HH24MI');
begin
  if to_regclass('savia_copias.' || t) is null then
    execute format('create table savia_copias.%I as select user_id, dados, versao, updated_at, now() as copiado_em from public.wallet_carteiras', t);
    execute format('alter table savia_copias.%I enable row level security', t);
  end if;
end $$;
revoke all on all tables in schema savia_copias from public, anon, authenticated;
commit;
-- Conferência (sem dados pessoais) da cópia mais recente: contagens e impressões iguais, cópia não exposta.
with ultima as (
  select table_name from information_schema.tables
  where table_schema = 'savia_copias' and table_name like 'wallet_carteiras_antes_bank_%' order by table_name desc limit 1)
select (select table_name from ultima) as copia,
       (select count(*) from public.wallet_carteiras) as carteiras,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from savia_copias.%I', (select table_name from ultima)), false, true, '')))[1]::text::int as copiadas,
       (select md5(string_agg(user_id::text || dados::text || versao::text, '|' order by user_id)) from public.wallet_carteiras)
         = (xpath('/row/m/text()', query_to_xml(format('select md5(string_agg(user_id::text || dados::text || versao::text, ''|'' order by user_id)) as m from savia_copias.%I', (select table_name from ultima)), false, true, '')))[1]::text as iguais,
       has_schema_privilege('anon', 'savia_copias', 'USAGE') or has_schema_privilege('authenticated', 'savia_copias', 'USAGE') as copia_exposta;
-- Esperado: carteiras = copiadas, iguais = true, copia_exposta = false.
