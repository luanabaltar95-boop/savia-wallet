-- Desfaz a 0012 (sincronização com versão). Não apaga carteiras.
-- Depois disso, o app da Evolução 002 deixa de gravar (precisa da função):
-- só use junto com o rollback do app para a versão anterior.
begin;
drop function if exists public.wallet_salvar_carteira(jsonb, bigint);
drop trigger if exists wallet_carteira_versao on public.wallet_carteiras;
drop function if exists public.wallet_carteira_versao();
alter table public.wallet_carteiras drop column if exists versao;
notify pgrst, 'reload schema';
commit;
