-- =========================================================
-- Bank Connect B5 — conciliação com estados de pagamento (migração 0015).
-- Usuários fictícios C e D. Cada verificação imprime OK ou FALHA. Rodar via tests/rls/rodar.sh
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

\set C '''c3c3c3c3-0000-4000-8000-0000000000c3'''
\set D '''d4d4d4d4-0000-4000-8000-0000000000d4'''
reset role;
insert into auth.users (id, email) values (:C, 'banco-c@teste.local'), (:D, 'banco-d@teste.local') on conflict (id) do nothing;
select pg_temp.como(null, 'service_role');
create temp table i5 (nome text primary key, id uuid);
grant all on i5 to public;
insert into i5 select 'cxC', bank_privado.registrar_conexao(:C, 'sandbox', 'plaid', 'item-C', 'ins_citi', 'Citi (teste)', array['transactions'], '\x00112233445566778899aabbccddeeff00'::bytea, '\x000102030405060708090a0b'::bytea, 1::smallint);
select bank_privado.salvar_contas((select id from i5 where nome = 'cxC'), '[{"id_externo":"c-chk","tipo":"corrente","nome":"Checking C","moeda":"USD","saldo_atual":800},{"id_externo":"c-cc","tipo":"cartao","nome":"Card C","moeda":"USD","divida":300}]');
select bank_privado.aplicar_lote((select id from i5 where nome = 'cxC'), null, 'cC1',
  '[{"id_externo":"c-pend","conta":"c-chk","data":"2026-12-14","valor":-55,"moeda":"USD","descricao":"INTERNET","pendente":true},
    {"id_externo":"c-ref","conta":"c-cc","data":"2026-12-14","valor":30,"moeda":"USD","descricao":"LOJA REFUND"},
    {"id_externo":"c-rev","conta":"c-chk","data":"2026-12-14","valor":200,"moeda":"USD","descricao":"TRANSFER REVERSAL"}]', '[]', '{}');
insert into i5 select 'pend', id from bank_transacoes where id_externo = 'c-pend';
reset role;

select pg_temp.como('c3c3c3c3-0000-4000-8000-0000000000c3', 'authenticated');
select pg_temp.recusa(format('select bank_conciliar(%L, ''pagamento_conta'', ''conta'', ''net'', ''2026-12-11'', ''{}'')', (select id from i5 where nome = 'pend')), 'Pendente não vira pagamento antes de o banco confirmar');
select pg_temp.recusa(format('select bank_conciliar(%L, ''pagamento_cartao_devolvido'', ''conta'', ''net'', ''2026-12-11'', ''{}'')', (select id from i5 where nome = 'pend')), 'Pendente não vira devolução');
insert into i5 select 'ligacao', bank_conciliar((select id from i5 where nome = 'pend'), 'pagamento_processando', 'conta', 'net', '2026-12-11', array['plaid:item-C:c-pend>marcar_processando>conta:net@2026-12-11']);
select pg_temp.ok((select tipo from bank_conciliacoes where id = (select id from i5 where nome = 'ligacao')) = 'pagamento_processando', 'Pendente ligada como processando');
select pg_temp.recusa(format('select bank_conciliar(%L, ''pagamento_processando'', ''banco'', ''x'', null, ''{}'')', (select id from bank_transacoes where id_externo = 'c-ref')), 'Processando não serve para transação confirmada');
select pg_temp.recusa(format('select bank_conciliar(%L, ''inventado'', null, null, null, ''{}'')', (select id from bank_transacoes where id_externo = 'c-ref')), 'Tipo fora da lista é recusado');
select pg_temp.ok(bank_conciliar((select id from bank_transacoes where id_externo = 'c-ref'), 'reembolso_compra', 'cartao', 'cartaoC', null, '{}') is not null, 'Reembolso de compra aceito (alvo cartão)');
select pg_temp.ok(bank_conciliar((select id from bank_transacoes where id_externo = 'c-rev'), 'transferencia_revertida', 'transferencia', 'tr-1', null, '{}') is not null, 'Transferência revertida aceita (alvo transferência)');
reset role;

-- O banco confirma a pendente: a confirmada concilia o MESMO alvo do período (a ligação não bloqueia)
select pg_temp.como(null, 'service_role');
select bank_privado.aplicar_lote((select id from i5 where nome = 'cxC'), 'cC1', 'cC2',
  '[{"id_externo":"c-conf","conta":"c-chk","data":"2026-12-15","valor":-55,"moeda":"USD","descricao":"INTERNET","id_pendente_origem":"c-pend"}]', '[]', '{}');
reset role;
select pg_temp.como('c3c3c3c3-0000-4000-8000-0000000000c3', 'authenticated');
select pg_temp.ok((select tipo from bank_conciliacoes where transacao_id = (select id from bank_transacoes where id_externo = 'c-conf') and desfeita_em is null) = 'pagamento_confirmado'
  and (select count(*) from bank_conciliacoes where alvo_id = 'net' and desfeita_em is null) = 1, 'Confirmada herda a ligação: vira pagamento confirmado, um registro só');
select pg_temp.recusa(format('select bank_conciliar(%L, ''pagamento_conta'', ''conta'', ''net'', ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'c-conf')), 'Não concilia a confirmada de novo (sem duplicar)');
select pg_temp.ok((select motivo_remocao from bank_transacoes where id_externo = 'c-pend') = 'confirmada', 'A pendente fica no histórico como substituída');
reset role;

-- Outro usuário não alcança nada de C
select pg_temp.como('d4d4d4d4-0000-4000-8000-0000000000d4', 'authenticated');
select pg_temp.ok((select count(*) from bank_conciliacoes) = 0 and (select count(*) from bank_transacoes) = 0, 'D não vê conciliações nem transações de C');
select pg_temp.recusa(format('select bank_conciliar(%L, ''reembolso_compra'', null, null, null, ''{}'')', (select id from bank_transacoes where id_externo = 'c-ref')), 'D não concilia transação de C');
select pg_temp.recusa(format('select bank_desfazer_conciliacao(%L)', (select id from i5 where nome = 'ligacao')), 'D não desfaz conciliação de C');
reset role;
select pg_temp.como(null, 'anon');
select pg_temp.recusa(format('select bank_conciliar(%L, ''gasto'', null, null, null, ''{}'')', (select id from i5 where nome = 'pend')), 'Anônimo não concilia');
reset role;
