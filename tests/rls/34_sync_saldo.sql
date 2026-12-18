-- =========================================================
-- Bank Connect 002 — pedidos de sincronização persistentes e origem do saldo (migração 0018).
-- Pessoas fictícias P e Q. Cada verificação imprime OK ou FALHA. Rodar via tests/rls/rodar.sh
-- =========================================================
\set ON_ERROR_STOP 0
set client_min_messages = notice;
create or replace function pg_temp.ok(cond boolean, nome text) returns void language plpgsql as $$
begin raise notice '% %', case when cond then 'OK   ' else 'FALHA' end, nome; end $$;
create or replace function pg_temp.como(uid text, papel text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when uid is null then json_build_object('role', papel)::text else json_build_object('sub', uid, 'role', papel)::text end, false);
  execute format('set role %I', papel);
end $$;
create or replace function pg_temp.recusa(cmd text, nome text) returns void language plpgsql as $$
begin execute cmd; perform pg_temp.ok(false, nome); exception when others then perform pg_temp.ok(true, nome); end $$;

\set P '''f0f0f0f0-0000-4000-8000-0000000000f0'''
\set Q '''f1f1f1f1-0000-4000-8000-0000000000f1'''
reset role;
insert into auth.users (id, email) values (:P, 'sync-p@teste.local'), (:Q, 'sync-q@teste.local') on conflict (id) do nothing;
delete from bank_conexoes where user_id in (:P, :Q);
insert into bank_conexoes (id, user_id, provedor, id_externo, instituicao_id, instituicao_nome, status, consentimento_em, consentimento_escopos, ambiente)
values ('f0f0f0f0-1111-4000-8000-0000000000f0', :P, 'plaid', 'item-sync-p', 'ins_x', 'Banco X', 'ativa', now(), array['transactions'], 'sandbox');

-- 1. Pedido gravado, somado, consumido uma vez só
select bank_srv_sync_pedir('f0f0f0f0-1111-4000-8000-0000000000f0', 'SYNC_UPDATES_AVAILABLE');
select bank_srv_sync_pedir('f0f0f0f0-1111-4000-8000-0000000000f0', 'DEFAULT_UPDATE');
select pg_temp.ok((select pedidos from bank_privado.sync_pendentes where conexao_id = 'f0f0f0f0-1111-4000-8000-0000000000f0') = 2, 'dois avisos = um pedido com contagem 2');
select pg_temp.ok(bank_srv_sync_pendentes(:P) = array['f0f0f0f0-1111-4000-8000-0000000000f0']::uuid[], 'pendente aparece para a dona');
select pg_temp.ok(bank_srv_sync_pendentes(:Q) = '{}'::uuid[], 'não aparece para outra pessoa');
select pg_temp.ok(bank_srv_sync_consumir('f0f0f0f0-1111-4000-8000-0000000000f0'), 'consumir: havia pedido');
select pg_temp.ok(not bank_srv_sync_consumir('f0f0f0f0-1111-4000-8000-0000000000f0'), 'consumir de novo: nada (idempotente)');
-- 2. Falha guarda o pedido e conta tentativas
select bank_srv_sync_falhou('f0f0f0f0-1111-4000-8000-0000000000f0', 'API_ERROR');
select bank_srv_sync_falhou('f0f0f0f0-1111-4000-8000-0000000000f0', 'API_ERROR');
select pg_temp.ok((select tentativas from bank_privado.sync_pendentes where conexao_id = 'f0f0f0f0-1111-4000-8000-0000000000f0') = 2, 'falhas contam tentativas');
select bank_srv_sync_pedir('f0f0f0f0-1111-4000-8000-0000000000f0', 'x; drop table');
select pg_temp.ok((select motivo from bank_privado.sync_pendentes where conexao_id = 'f0f0f0f0-1111-4000-8000-0000000000f0') = 'AVISO', 'motivo fora do formato vira AVISO');
-- 3. Ninguém de fora chama nem lê
select pg_temp.como(:P, 'authenticated');
select pg_temp.recusa($$select bank_srv_sync_pedir('f0f0f0f0-1111-4000-8000-0000000000f0', 'AVISO')$$, 'pessoa logada não pede pelo banco');
select pg_temp.recusa($$select bank_srv_sync_pendentes('f0f0f0f0-0000-4000-8000-0000000000f0')$$, 'pessoa logada não lista pendentes');
select pg_temp.recusa($$select * from bank_privado.sync_pendentes$$, 'tabela privada fechada');
select pg_temp.recusa($$select bank_srv_marcar_saldo('f0f0f0f0-1111-4000-8000-0000000000f0', 'tempo_real', now())$$, 'pessoa logada não marca saldo');
reset role;
select pg_temp.como(null, 'anon');
select pg_temp.recusa($$select bank_srv_sync_consumir('f0f0f0f0-1111-4000-8000-0000000000f0')$$, 'anônimo não consome');
reset role;
-- 4. Origem do saldo
insert into bank_contas (conexao_id, user_id, id_externo, tipo, nome, moeda, saldo_atual, saldo_disponivel)
values ('f0f0f0f0-1111-4000-8000-0000000000f0', :P, 'acc-p', 'corrente', 'Checking', 'USD', null, null) on conflict do nothing;
select pg_temp.recusa($$select bank_srv_marcar_saldo('f0f0f0f0-1111-4000-8000-0000000000f0', 'inventada', now())$$, 'fonte inválida recusada');
select pg_temp.ok(bank_srv_marcar_saldo('f0f0f0f0-1111-4000-8000-0000000000f0', 'sincronizacao', now() - interval '1 minute') = 1, 'marca a conta gravada agora');
select pg_temp.ok((select saldo_atual is null and saldo_disponivel is null and saldo_fonte = 'sincronizacao' and saldo_obtido_em is not null from bank_contas where id_externo = 'acc-p'), 'saldo desconhecido continua null (não vira zero)');
select pg_temp.ok(bank_srv_marcar_saldo('f0f0f0f0-1111-4000-8000-0000000000f0', 'tempo_real', now() + interval '1 minute') = 0, 'conta não regravada não é marcada');
-- 5. Desconectar apaga pedidos (cascade não roda em soft delete; pendentes de conexão desconectada não aparecem)
update bank_conexoes set status = 'desconectada' where id = 'f0f0f0f0-1111-4000-8000-0000000000f0';
select pg_temp.ok(bank_srv_sync_pendentes(:P) = '{}'::uuid[], 'conexão desconectada não é retomada');
delete from bank_conexoes where user_id in (:P, :Q);
select pg_temp.ok(not exists (select 1 from bank_privado.sync_pendentes where conexao_id = 'f0f0f0f0-1111-4000-8000-0000000000f0'), 'apagar a conexão apaga o pedido');
