-- =========================================================
-- Bank Connect B6.2 — rastreabilidade no servidor e liberação por pessoa (migração 0016).
-- Usuários fictícios G e H. Cada verificação imprime OK ou FALHA. Rodar via tests/rls/rodar.sh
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

\set G '''a7a7a7a7-0000-4000-8000-0000000000a7'''
\set H '''b8b8b8b8-0000-4000-8000-0000000000b8'''
reset role;
insert into auth.users (id, email) values (:G, 'banco-g@teste.local'), (:H, 'banco-h@teste.local') on conflict (id) do nothing;
select pg_temp.como(null, 'service_role');
create temp table i6 (nome text primary key, id uuid);
grant all on i6 to public;
insert into i6 select 'cx', bank_privado.registrar_conexao(:G, 'sandbox', 'plaid', 'item-G', 'ins_citi', 'Citi (teste)', array['transactions'], '\x00112233445566778899aabbccddeeff00'::bytea, '\x000102030405060708090a0b'::bytea, 1::smallint);
select bank_privado.salvar_contas((select id from i6 where nome = 'cx'), '[{"id_externo":"g-chk","tipo":"corrente","nome":"Checking G","moeda":"USD","saldo_atual":800},{"id_externo":"g-sav","tipo":"poupanca","nome":"Savings G","moeda":"USD","saldo_atual":50}]');
select bank_privado.aplicar_lote((select id from i6 where nome = 'cx'), null, 'g1',
  '[{"id_externo":"g-sal1","conta":"g-chk","data":"2026-12-11","valor":1100,"moeda":"USD","descricao":"EMPRESA PAYROLL"},
    {"id_externo":"g-sal2","conta":"g-chk","data":"2026-12-18","valor":1250,"moeda":"USD","descricao":"EMPRESA PAYROLL"},
    {"id_externo":"g-out","conta":"g-chk","data":"2026-12-12","valor":1100,"moeda":"USD","descricao":"OUTRA COISA"},
    {"id_externo":"g-eur","conta":"g-chk","data":"2026-12-12","valor":1100,"moeda":"EUR","descricao":"EMPRESA PAYROLL"},
    {"id_externo":"g-sav1","conta":"g-sav","data":"2026-12-12","valor":1100,"moeda":"USD","descricao":"EMPRESA PAYROLL"},
    {"id_externo":"g-tarde","conta":"g-chk","data":"2027-02-20","valor":1100,"moeda":"USD","descricao":"EMPRESA PAYROLL"},
    {"id_externo":"g-man","conta":"g-chk","data":"2026-12-13","valor":-40,"moeda":"USD","descricao":"WATER"}]', '[]', '{}');
reset role;
\set TX 'select id from bank_transacoes where id_externo = '

-- ---------- Regras: autorização e descrição no servidor ----------
select pg_temp.como('a7a7a7a7-0000-4000-8000-0000000000a7', 'authenticated');
select pg_temp.recusa(format('select bank_criar_regra(%L, ''entrada'', ''sal'', 1100, 11, ''USD'', 3::smallint, 3::smallint, ''empresa payroll'', false)', (select id from bank_contas where id_externo = 'g-chk')), 'Regra sem autorização explícita é recusada');
select pg_temp.recusa(format('select bank_criar_regra(%L, ''entrada'', ''sal'', 1100, 11, ''USD'', 3::smallint, 3::smallint, null, true)', (select id from bank_contas where id_externo = 'g-chk')), 'Regra só pelo valor (sem descrição) é recusada');
insert into i6 select 'regra', bank_criar_regra((select id from bank_contas where id_externo = 'g-chk'), 'entrada', 'sal', 1100, 11, 'USD', 3::smallint, 3::smallint, 'Empresa Payroll', true);
select pg_temp.ok((select autorizada_em is not null and descricao_contem = 'empresa payroll' from bank_regras where id = (select id from i6 where nome = 'regra')), 'Regra autorizada guarda autorização e descrição');

-- ---------- Conciliação por regra: o banco confere tudo ----------
insert into i6 select 'c-regra', bank_conciliar_por_regra((select id from bank_transacoes where id_externo = 'g-sal1'), (select id from i6 where nome = 'regra'), '2026-12-11', array['k1']);
select pg_temp.ok((select origem = 'regra' and por = 'regra' and regra_id = (select id from i6 where nome = 'regra') and regra_versao = 1 and regra_autorizada_em is not null
  and tipo = 'entrada' and alvo_tipo = 'entrada' and alvo_id = 'sal' and em is not null from bank_conciliacoes where id = (select id from i6 where nome = 'c-regra')),
  'Decisão por regra grava regra, versão, autorização, data, movimento e resultado (pelo banco)');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-18'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-sal2'), (select id from i6 where nome = 'regra')), 'Valor fora da tolerância: regra recusada');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-out'), (select id from i6 where nome = 'regra')), 'Descrição diferente: regra recusada');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-eur'), (select id from i6 where nome = 'regra')), 'Moeda diferente: regra recusada');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-sav1'), (select id from i6 where nome = 'regra')), 'Outra conta: regra recusada');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-tarde'), (select id from i6 where nome = 'regra')), 'Data fora do período: regra recusada');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-man'), (select id from i6 where nome = 'regra')), 'Débito numa regra de entrada: recusada');
select bank_ativar_regra((select id from i6 where nome = 'regra'), false);
select bank_desfazer_conciliacao((select id from i6 where nome = 'c-regra'));
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 'g-sal1'), (select id from i6 where nome = 'regra')), 'Regra desligada não concilia');
select pg_temp.ok((select desfeita_por = 'manual' from bank_conciliacoes where id = (select id from i6 where nome = 'c-regra')), 'Desfazer grava quem desfez');

-- ---------- Correção: nova decisão depois de desfazer ----------
insert into i6 select 'c-corr', bank_conciliar((select id from bank_transacoes where id_externo = 'g-sal1'), 'entrada', 'entrada', 'extra', '2026-12-11', array['k2']);
select pg_temp.ok((select origem = 'correcao' and corrige_id = (select id from i6 where nome = 'c-regra') from bank_conciliacoes where id = (select id from i6 where nome = 'c-corr')), 'Nova decisão depois de desfazer fica como correção, ligada à anterior');
insert into i6 select 'c-man', bank_conciliar((select id from bank_transacoes where id_externo = 'g-man'), 'pagamento_conta', 'conta', 'agua', '2026-12-11', array['k3']);
select pg_temp.ok((select origem = 'manual' and corrige_id is null from bank_conciliacoes where id = (select id from i6 where nome = 'c-man')), 'Decisão manual fica como manual');
select pg_temp.recusa(format('update bank_conciliacoes set origem = ''regra'' where id = %L', (select id from i6 where nome = 'c-man')), 'Navegador não reescreve a origem');
select pg_temp.recusa(format('insert into bank_conciliacoes (user_id, transacao_id, por, origem, tipo) values (%L, %L, ''regra'', ''regra'', ''entrada'')', 'a7a7a7a7-0000-4000-8000-0000000000a7', (select id from bank_transacoes where id_externo = 'g-out')), 'Navegador não grava conciliação direto');
reset role;

-- ---------- Liberação por pessoa (feature flag no servidor) ----------
select pg_temp.como('a7a7a7a7-0000-4000-8000-0000000000a7', 'authenticated');
select pg_temp.ok(not bank_liberado(), 'Sem liberação: bank_liberado = false');
select pg_temp.recusa('select count(*) from bank_privado.liberacoes', 'Navegador não lê a lista de liberações');
select pg_temp.recusa(format('select bank_srv_liberado(%L)', 'a7a7a7a7-0000-4000-8000-0000000000a7'), 'Navegador não usa a função do servidor');
reset role;
insert into bank_privado.liberacoes (user_id, observacao) values (:G, 'teste') on conflict do nothing;
select pg_temp.como('a7a7a7a7-0000-4000-8000-0000000000a7', 'authenticated');
select pg_temp.ok(bank_liberado(), 'Liberada: bank_liberado = true (só sobre si mesma)');
reset role;
select pg_temp.como('b8b8b8b8-0000-4000-8000-0000000000b8', 'authenticated');
select pg_temp.ok(not bank_liberado(), 'Outra pessoa continua sem liberação');
select pg_temp.recusa(format('select bank_conciliar_por_regra(%L, %L, ''2026-12-11'', ''{}'')', (select id from i6 where nome = 'c-man'), (select id from i6 where nome = 'regra')), 'H não usa regra nem transação de G');
reset role;
select pg_temp.como(null, 'service_role');
select pg_temp.ok(bank_srv_liberado('a7a7a7a7-0000-4000-8000-0000000000a7') and not bank_srv_liberado('b8b8b8b8-0000-4000-8000-0000000000b8'), 'Servidor confere a liberação por pessoa');
reset role;
select pg_temp.como(null, 'anon');
select pg_temp.recusa('select bank_liberado()', 'Anônimo não consulta liberação');
reset role;
