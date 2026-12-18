-- Reverter a 0018 (só com decisão da dona). Apaga só os pedidos de sincronização em aberto e as
-- colunas de origem do saldo; nenhum saldo, transação ou carteira é tocado.
-- Sem a 0018, a função "banco" publicada com ela segue funcionando como na 0014 (os RPCs novos
-- falham em silêncio: o aviso volta a depender só da trava).
begin;
drop function if exists public.bank_srv_sync_pedir(uuid, text);
drop function if exists public.bank_srv_sync_consumir(uuid);
drop function if exists public.bank_srv_sync_falhou(uuid, text);
drop function if exists public.bank_srv_sync_pendentes(uuid);
drop function if exists public.bank_srv_marcar_saldo(uuid, text, timestamptz);
drop table if exists bank_privado.sync_pendentes;
alter table public.bank_contas drop constraint if exists bank_contas_saldo_fonte_ck;
alter table public.bank_contas drop column if exists saldo_fonte;
alter table public.bank_contas drop column if exists saldo_obtido_em;
notify pgrst, 'reload schema';
commit;
