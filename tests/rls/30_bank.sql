-- =========================================================
-- Bank Connect B2 — segurança e integridade das tabelas bank_* (migração 0013).
-- Dois usuários fictícios independentes (A e B) + anônimo + servidor.
-- Nenhum dado bancário real: ids, valores e "tokens" são inventados.
-- Cada verificação imprime OK ou FALHA. Rodar via tests/rls/rodar.sh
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
-- Tenta um comando; OK se for recusado (erro)
create or replace function pg_temp.recusa(cmd text, nome text) returns void language plpgsql as $$
begin execute cmd; perform pg_temp.ok(false, nome); exception when others then perform pg_temp.ok(true, nome); end $$;
-- Linhas afetadas por um comando (0 se recusado)
create or replace function pg_temp.afeta(cmd text) returns int language plpgsql as $$
declare n int; begin execute cmd; get diagnostics n = row_count; return n; exception when others then return 0; end $$;

\set A '''a1a1a1a1-0000-4000-8000-0000000000a1'''
\set B '''b2b2b2b2-0000-4000-8000-0000000000b2'''

-- Dois usuários fictícios só deste teste
insert into auth.users (id, email) values (:A, 'banco-a@teste.local'), (:B, 'banco-b@teste.local') on conflict (id) do nothing;

-- ---------- Preparação pelo SERVIDOR (como as Edge Functions farão na B3) ----------
select pg_temp.como(null, 'service_role');
create temp table ids (nome text primary key, id uuid);
grant all on ids to public;
insert into ids select 'cxA', bank_privado.registrar_conexao(:A, 'sandbox', 'plaid', 'item-A', 'ins_citi', 'Citi (teste)', array['transactions', 'liabilities'], '\x00112233445566778899aabbccddeeff00'::bytea, '\x000102030405060708090a0b'::bytea, 1::smallint);
insert into ids select 'cxB', bank_privado.registrar_conexao(:B, 'sandbox', 'plaid', 'item-B', 'ins_chase', 'Chase (teste)', array['transactions'], '\xffeeddccbbaa99887766554433221100ff'::bytea, '\x0b0a09080706050403020100'::bytea, 1::smallint);
select bank_privado.salvar_contas((select id from ids where nome = 'cxA'), '[{"id_externo":"a-chk","tipo":"corrente","nome":"Checking A","final":"0001","moeda":"USD","saldo_atual":1250.40,"saldo_disponivel":1200.40},
  {"id_externo":"a-cc","tipo":"cartao","nome":"Card A","final":"9999","moeda":"USD","divida":810.55,"limite":2000,"credito_disponivel":1189.45},
  {"id_externo":"a-sav","tipo":"poupanca","nome":"Savings A","moeda":"USD","saldo_atual":null}]');
select bank_privado.salvar_contas((select id from ids where nome = 'cxB'), '[{"id_externo":"b-chk","tipo":"corrente","nome":"Checking B","moeda":"USD","saldo_atual":500}]');
insert into ids select 'contaA', id from bank_contas where id_externo = 'a-chk';
insert into ids select 'contaB', id from bank_contas where id_externo = 'b-chk';
select bank_privado.aplicar_lote((select id from ids where nome = 'cxA'), null, 'cA1',
  '[{"id_externo":"t-sal","conta":"a-chk","data":"2026-12-11","valor":1100,"moeda":"USD","descricao":"EMPRESA TESTE PAYROLL"},
    {"id_externo":"t-net","conta":"a-chk","data":"2026-12-14","valor":-55,"moeda":"USD","descricao":"PROVEDOR INTERNET"},
    {"id_externo":"t-pend","conta":"a-chk","data":"2026-12-15","valor":-20,"moeda":"USD","descricao":"MERCADO","pendente":true}]', '[]', '{}');
select bank_privado.aplicar_lote((select id from ids where nome = 'cxB'), null, 'cB1',
  '[{"id_externo":"tb-1","conta":"b-chk","data":"2026-12-11","valor":900,"moeda":"USD","descricao":"SALARIO B"}]', '[]', '{}');
insert into ids select 'txA', id from bank_transacoes where id_externo = 't-sal';
insert into ids select 'txB', id from bank_transacoes where id_externo = 'tb-1';
reset role;
insert into wallet_carteiras (user_id, dados, updated_at) values (:A, '{"dono":"A"}', now()) on conflict (user_id) do nothing;
insert into wallet_carteiras (user_id, dados, updated_at) values (:B, '{"dono":"B"}', now()) on conflict (user_id) do nothing;
create temp table carteiras_antes as select user_id, dados, versao from wallet_carteiras where user_id in (:A, :B);

-- ---------- 1. Um usuário não consulta os bancos de outro ----------
select pg_temp.como('a1a1a1a1-0000-4000-8000-0000000000a1', 'authenticated');
select pg_temp.ok((select count(*) from bank_conexoes) = 1 and (select instituicao_id from bank_conexoes) = 'ins_citi', 'A vê só a própria conexão');
select pg_temp.ok((select count(*) from bank_contas) = 3 and not exists (select 1 from bank_contas where id_externo like 'b-%'), 'A vê só as próprias contas');
select pg_temp.ok((select count(*) from bank_transacoes) = 3 and not exists (select 1 from bank_transacoes where id_externo = 'tb-1'), 'A vê só as próprias transações');
select pg_temp.ok((select count(*) from bank_eventos where user_id <> auth.uid()) = 0, 'A vê só os próprios eventos');
-- ids conhecidos não contornam a RLS
select pg_temp.ok((select count(*) from bank_contas where id = (select id from ids where nome = 'contaB')) = 0, 'A filtra pelo id da conta de B → nada');
select pg_temp.ok((select count(*) from bank_transacoes where id = (select id from ids where nome = 'txB')) = 0, 'A filtra pelo id da transação de B → nada');
select pg_temp.ok((select count(*) from bank_conexoes where id = (select id from ids where nome = 'cxB')) = 0, 'A filtra pelo id da conexão de B → nada');
select pg_temp.ok((select count(*) from bank_transacoes where user_id = 'b2b2b2b2-0000-4000-8000-0000000000b2') = 0, 'A filtra pelo user_id de B → nada');

-- ---------- 2. Um usuário não altera os dados financeiros de outro (nem os próprios, direto) ----------
select pg_temp.ok(pg_temp.afeta(format('update bank_transacoes set valor = 0 where id = %L', (select id from ids where nome = 'txB'))) = 0, 'A não altera transação de B');
select pg_temp.ok(pg_temp.afeta('update bank_transacoes set valor = 1 where true') = 0, 'A não altera nem as próprias transações direto (só o servidor grava)');
select pg_temp.ok(pg_temp.afeta('delete from bank_contas where true') = 0, 'A não apaga contas direto');
select pg_temp.recusa(format('insert into bank_transacoes (conta_id, user_id, conexao_id, id_externo, valor) values (%L, %L, %L, ''falsa'', 1)',
  (select id from ids where nome = 'contaB'), 'b2b2b2b2-0000-4000-8000-0000000000b2', (select id from ids where nome = 'cxB')), 'A não insere transação (nem em nome de B)');
select pg_temp.recusa(format('insert into bank_conciliacoes (user_id, transacao_id, por, tipo) values (%L, %L, ''pessoa'', ''gasto'')',
  'a1a1a1a1-0000-4000-8000-0000000000a1', (select id from ids where nome = 'txA')), 'A não grava conciliação direto (só pela função)');
select pg_temp.recusa(format('select bank_vincular_conta(%L, ''banco'', ''citi'')', (select id from ids where nome = 'contaB')), 'A não vincula a conta de B');
select pg_temp.recusa(format('select bank_conciliar(%L, ''entrada'', ''entrada'', ''sal'', ''2026-12-11'', ''{}'')', (select id from ids where nome = 'txB')), 'A não concilia transação de B');
select pg_temp.recusa(format('select bank_criar_regra(%L, ''entrada'', ''sal'', 900, 1, ''USD'', 3::smallint, 3::smallint, null, true)', (select id from ids where nome = 'contaB')), 'A não cria regra na conta de B');
select pg_temp.recusa(format('select bank_desconectar(%L)', (select id from ids where nome = 'cxB')), 'A não desconecta o banco de B');
select pg_temp.recusa(format('select bank_criar_regra(%L, ''entrada'', ''sal'', 1100, 1, ''USD'', 3::smallint, 3::smallint, null, false)', (select id from ids where nome = 'contaA')), 'Regra sem autorização explícita é recusada');

-- Decisões legítimas de A pelas funções
select bank_vincular_conta((select id from ids where nome = 'contaA'), 'banco', 'citi');
insert into ids select 'concA', bank_conciliar((select id from ids where nome = 'txA'), 'entrada', 'entrada', 'sal', '2026-12-11', array['plaid:item-A:t-sal>confirmar_entrada>entrada:sal@2026-12-11']);
select pg_temp.ok((select vinculo_id from bank_contas where id = (select id from ids where nome = 'contaA')) = 'citi', 'A vincula a própria conta');
select pg_temp.ok((select count(*) from bank_conciliacoes where desfeita_em is null) = 1, 'A concilia a própria transação (histórico gravado)');
select pg_temp.recusa(format('select bank_conciliar(%L, ''entrada'', ''entrada'', ''sal'', ''2026-12-11'', ''{}'')', (select id from ids where nome = 'txA')), 'A mesma transação não é conciliada duas vezes');
select pg_temp.recusa(format('select bank_conciliar(%L, ''entrada'', ''entrada'', ''sal'', ''2026-12-11'', ''{}'')', (select id from bank_transacoes where id_externo = 't-net')), 'O mesmo alvo do mesmo período não é conciliado duas vezes (salário da semana)');
select pg_temp.recusa(format('select bank_conciliar(%L, ''gasto'', null, null, null, ''{}'')', (select id from bank_transacoes where id_externo = 't-pend')), 'Transação pendente não é conciliada');
insert into ids select 'regraA', bank_criar_regra((select id from ids where nome = 'contaA'), 'entrada', 'sal', 1100, 1, 'usd', 3::smallint, 3::smallint, 'Payroll', true);
select pg_temp.ok((select moeda from bank_regras) = 'USD' and (select descricao_contem from bank_regras) = 'payroll', 'Regra autorizada criada (moeda normalizada)');
select bank_ativar_regra((select id from ids where nome = 'regraA'), false);
select pg_temp.ok((select ativa = false and versao = 2 and desativada_em is not null from bank_regras), 'Regra desativada (nova versão, reversível)');
select bank_ativar_regra((select id from ids where nome = 'regraA'), true);
select bank_desfazer_conciliacao((select id from ids where nome = 'concA'));
select pg_temp.ok((select count(*) from bank_conciliacoes where desfeita_em is not null) = 1, 'Desfazer marca a conciliação (histórico preservado)');
select pg_temp.recusa(format('select bank_desfazer_conciliacao(%L)', (select id from ids where nome = 'concA')), 'Não desfaz duas vezes');
select pg_temp.ok((select count(*) from bank_eventos where tipo in ('conciliou', 'desfez', 'regra_criada', 'regra_desativada', 'regra_reativada', 'conta_vinculada')) = 6, 'Histórico de alterações e automações registrado');

-- ---------- 3. O navegador não acessa tokens ----------
select pg_temp.recusa('select count(*) from bank_privado.segredos', 'A não lê a tabela de tokens');
select pg_temp.recusa('select count(*) from bank_privado.webhooks', 'A não lê webhooks');
select pg_temp.recusa(format('select bank_privado.aplicar_lote(%L, ''cA1'', ''x'', ''[]'', ''[]'', ''{}'')', (select id from ids where nome = 'cxA')), 'A não chama funções do servidor');
select pg_temp.recusa(format('select bank_privado.finalizar_desconexao(%L)', (select id from ids where nome = 'cxB')), 'A não chama finalizar desconexão');
reset role;
select pg_temp.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name like 'bank\_%' and (column_name ilike '%token%' or column_name ilike '%secret%' or column_name ilike '%cursor%')),
  'Nenhuma tabela visível pelo navegador tem coluna de token, segredo ou cursor');
select pg_temp.ok(not has_schema_privilege('authenticated', 'bank_privado', 'USAGE') and not has_schema_privilege('anon', 'bank_privado', 'USAGE'), 'Schema privado fechado para anon e authenticated');
select pg_temp.ok(not has_table_privilege('authenticated', 'bank_privado.segredos', 'SELECT'), 'authenticated sem SELECT nos segredos');
select pg_temp.ok((select bool_and(length(token_cifrado) >= 16 and length(iv) = 12) from bank_privado.segredos), 'Só bytes cifrados + IV no banco (chave fica fora)');

-- ---------- 4. Não autenticado ----------
select pg_temp.como(null, 'anon');
select pg_temp.recusa('select count(*) from bank_transacoes', 'Anônimo não lê transações');
select pg_temp.recusa('select count(*) from bank_contas', 'Anônimo não lê contas');
select pg_temp.recusa('select count(*) from bank_conexoes', 'Anônimo não lê conexões');
select pg_temp.recusa(format('select bank_desconectar(%L)', (select id from ids where nome = 'cxA')), 'Anônimo não chama funções da pessoa');
select pg_temp.recusa('select count(*) from bank_privado.segredos', 'Anônimo não lê tokens');
reset role;

-- ---------- 5. Eventos repetidos e sincronização idempotente (servidor) ----------
select pg_temp.como(null, 'service_role');
select pg_temp.ok(bank_privado.registrar_webhook(repeat('a', 64), 'plaid', 'item-A', 'TRANSACTIONS', 'SYNC_UPDATES_AVAILABLE'), 'Webhook novo é aceito');
select pg_temp.ok(not bank_privado.registrar_webhook(repeat('a', 64), 'plaid', 'item-A', 'TRANSACTIONS', 'SYNC_UPDATES_AVAILABLE'), 'Webhook repetido é ignorado');
select pg_temp.ok((select (bank_privado.aplicar_lote((select id from ids where nome = 'cxA'), null, 'cA1',
  '[{"id_externo":"t-sal","conta":"a-chk","data":"2026-12-11","valor":1100,"moeda":"USD","descricao":"EMPRESA TESTE PAYROLL"}]', '[]', '{}'))->>'aplicado') = 'false'
  and (select count(*) from bank_transacoes where conexao_id = (select id from ids where nome = 'cxA')) = 3, 'Mesmo lote de novo: nada duplica');
select pg_temp.recusa(format('select bank_privado.aplicar_lote(%L, ''c-velho'', ''c9'', ''[]'', ''[]'', ''{}'')', (select id from ids where nome = 'cxA')), 'Lote fora de ordem é recusado');
select pg_temp.ok((select count(*) from bank_transacoes where conexao_id = (select id from ids where nome = 'cxA')) = 3, 'Lote recusado não deixou nada pela metade');
select bank_privado.aplicar_lote((select id from ids where nome = 'cxA'), 'cA1', 'cA2',
  '[{"id_externo":"t-dup","conta":"a-chk","data":"2026-12-16","valor":-9,"moeda":"USD","descricao":"X"},{"id_externo":"t-dup","conta":"a-chk","data":"2026-12-16","valor":-9,"moeda":"USD","descricao":"X"},
    {"id_externo":"t-pend-ok","id_pendente_origem":"t-pend","conta":"a-chk","data":"2026-12-16","valor":-20,"moeda":"USD","descricao":"MERCADO"}]', '[]', '{}');
select pg_temp.ok((select count(*) from bank_transacoes where id_externo = 't-dup') = 1, 'Mesma transação duas vezes no lote: uma só');
select pg_temp.ok((select motivo_remocao from bank_transacoes where id_externo = 't-pend') = 'confirmada'
  and (select count(*) from bank_transacoes where id_externo = 't-pend-ok' and removida_em is null) = 1, 'Pendente → confirmada sem duplicar');
reset role;
-- concilia de novo (pessoa) e o banco muda o valor depois: pede revisão, não desfaz
select pg_temp.como('a1a1a1a1-0000-4000-8000-0000000000a1', 'authenticated');
select bank_conciliar((select id from bank_transacoes where id_externo = 't-net'), 'pagamento_conta', 'conta', 'net', '2026-12-11', '{}');
reset role;
select pg_temp.como(null, 'service_role');
select bank_privado.aplicar_lote((select id from ids where nome = 'cxA'), 'cA2', 'cA3', '[]',
  '[{"id_externo":"t-net","conta":"a-chk","data":"2026-12-14","valor":-60,"moeda":"USD","descricao":"PROVEDOR INTERNET"}]', '{}');
select pg_temp.ok((select revisar and valor = -60 from bank_transacoes where id_externo = 't-net')
  and (select count(*) from bank_conciliacoes where desfeita_em is null and transacao_id = (select id from bank_transacoes where id_externo = 't-net')) = 1,
  'Banco mudou transação conciliada: marca para revisão, conciliação fica');
-- regra de outra conta / inativa não concilia
select pg_temp.recusa(format('select bank_privado.conciliar_por_regra(%L, %L, ''entrada'', ''entrada'', ''sal'', ''2026-12-18'', ''{}'')',
  (select id from ids where nome = 'txB'), (select id from ids where nome = 'regraA')), 'Regra de A não concilia transação de B');

-- ---------- 6. Integridade referencial e dados ----------
select pg_temp.recusa(format('insert into bank_contas (conexao_id, user_id, id_externo, tipo) values (%L, %L, ''x'', ''corrente'')',
  (select id from ids where nome = 'cxA'), 'b2b2b2b2-0000-4000-8000-0000000000b2'), 'Conta não pode ser de dono diferente da conexão');
select pg_temp.recusa(format('select bank_privado.registrar_conexao(%L, ''sandbox'', ''plaid'', ''item-A2'', ''ins_citi'', null, array[''transactions''], ''\x00112233445566778899aabbccddeeff''::bytea, ''\x000102030405060708090a0b''::bytea, 1::smallint)',
  'a1a1a1a1-0000-4000-8000-0000000000a1'), 'Segunda conexão viva da mesma instituição é recusada (protege as vagas do Trial)');
select pg_temp.recusa(format('select bank_privado.salvar_contas(%L, ''[{"id_externo":"a-cc2","tipo":"cartao","saldo_atual":10}]'')', (select id from ids where nome = 'cxA')), 'Cartão com saldo de dinheiro é recusado (dívida ≠ dinheiro)');
select pg_temp.recusa(format('select bank_privado.salvar_contas(%L, ''[{"id_externo":"a-x","tipo":"corrente","moeda":"usd"}]'')', (select id from ids where nome = 'cxA')), 'Moeda fora do padrão ISO é recusada');
select pg_temp.recusa(format('insert into bank_eventos (user_id, tipo, detalhe) values (%L, ''falhou'', ''{"access_token":"x"}'')', 'a1a1a1a1-0000-4000-8000-0000000000a1'), 'Evento com token no detalhe é recusado');
select pg_temp.ok((select saldo_atual is null from bank_contas where id_externo = 'a-sav'), 'Saldo desconhecido continua null (nunca zero)');
select pg_temp.ok((select divida = 810.55 and saldo_atual is null and credito_disponivel = 1189.45 from bank_contas where id_externo = 'a-cc'), 'Cartão: dívida e crédito separados do dinheiro');
select bank_privado.salvar_contas((select id from ids where nome = 'cxB'), '[{"id_externo":"b-eur","tipo":"corrente","moeda":"EUR","saldo_atual":10}]');
select pg_temp.ok((select count(distinct moeda) from bank_contas where user_id = 'b2b2b2b2-0000-4000-8000-0000000000b2') = 2, 'Multimoeda: cada conta guarda a sua moeda');
select pg_temp.ok((select count(*) from bank_privado.segredos) = 2 and (select count(*) from bank_privado.segredos where cursor = 'cA3') = 1, 'Cursor guardado no lugar privado');
reset role;

-- ---------- 7. Desconexão, retenção e integridade da carteira ----------
-- A desconecta mantendo os dados
select pg_temp.como('a1a1a1a1-0000-4000-8000-0000000000a1', 'authenticated');
select bank_desconectar((select id from ids where nome = 'cxA'), false);
select pg_temp.ok((select status from bank_conexoes) = 'desconectando', 'A desconectou: sincronização parada na hora');
reset role;
select pg_temp.como(null, 'service_role');
select pg_temp.recusa(format('select bank_privado.aplicar_lote(%L, ''cA3'', ''cA4'', ''[]'', ''[]'', ''{}'')', (select id from ids where nome = 'cxA')), 'Conexão desconectando não sincroniza');
select bank_privado.finalizar_desconexao((select id from ids where nome = 'cxA'));
select pg_temp.ok(not exists (select 1 from bank_privado.segredos where conexao_id = (select id from ids where nome = 'cxA')), 'Depois de revogar no provedor: token e cursor apagados');
select pg_temp.ok((select status from bank_conexoes where id = (select id from ids where nome = 'cxA')) = 'desconectada'
  and (select count(*) from bank_transacoes where conexao_id = (select id from ids where nome = 'cxA')) > 0
  and (select bool_and(not ativa) from bank_regras where user_id = 'a1a1a1a1-0000-4000-8000-0000000000a1'), 'Histórico mantido (escolha da pessoa) e regras desligadas');
select pg_temp.ok(bank_privado.registrar_conexao('a1a1a1a1-0000-4000-8000-0000000000a1', 'sandbox', 'plaid', 'item-A-novo', 'ins_citi', null, array['transactions'],
  '\x00112233445566778899aabbccddeeff'::bytea, '\x000102030405060708090a0b'::bytea, 1::smallint) is not null, 'Depois de desconectada, pode conectar a mesma instituição de novo');
-- B: revogação pelo banco e depois desconexão apagando os dados
select bank_privado.marcar_status((select id from ids where nome = 'cxB'), 'revogada');
select pg_temp.ok(not exists (select 1 from bank_privado.segredos where conexao_id = (select id from ids where nome = 'cxB')), 'Acesso revogado no banco: token apagado na hora');
reset role;
select pg_temp.como('b2b2b2b2-0000-4000-8000-0000000000b2', 'authenticated');
select pg_temp.recusa(format('select bank_desconectar(%L, true)', (select id from ids where nome = 'cxB')), 'Conexão já revogada não é "desconectada" de novo');
reset role;
update bank_conexoes set status = 'ativa' where id = (select id from ids where nome = 'cxB');
select pg_temp.como('b2b2b2b2-0000-4000-8000-0000000000b2', 'authenticated');
select bank_desconectar((select id from ids where nome = 'cxB'), true);
select pg_temp.ok((select count(*) from bank_contas) = 0 and (select count(*) from bank_transacoes) = 0, 'B pediu para apagar: contas e transações apagadas');
select pg_temp.ok((select count(*) from bank_eventos where tipo = 'dados_apagados') = 1, 'Registro de que os dados foram apagados (sem valores)');
reset role;
select pg_temp.ok((select count(*) = 2 and bool_and(c.dados = a.dados and c.versao = a.versao) from wallet_carteiras c join carteiras_antes a using (user_id)), 'Carteiras de A e B intactas depois de tudo (desconexão não toca a carteira)');
-- Pessoa excluída: tudo dela some em cascata (inclusive segredos)
delete from auth.users where id = 'b2b2b2b2-0000-4000-8000-0000000000b2';
select pg_temp.ok(not exists (select 1 from bank_conexoes where user_id = 'b2b2b2b2-0000-4000-8000-0000000000b2') and not exists (select 1 from bank_eventos where user_id = 'b2b2b2b2-0000-4000-8000-0000000000b2')
  and (select count(*) from bank_privado.segredos s join bank_conexoes c on c.id = s.conexao_id where c.user_id = 'b2b2b2b2-0000-4000-8000-0000000000b2') = 0, 'Conta excluída: dados bancários e segredos apagados em cascata');

-- ---------- 8. Funções do servidor (0014): o navegador nunca chama ----------
select pg_temp.ok((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_%'
  and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))) = 0, 'Nenhuma função bank_srv_* executável por anon/authenticated');
select pg_temp.como('a1a1a1a1-0000-4000-8000-0000000000a1', 'authenticated');
select pg_temp.recusa(format('select bank_srv_conexao(%L)', (select id from ids where nome = 'cxA')), 'Pessoa não lê token cifrado pela função do servidor');
select pg_temp.recusa('select bank_srv_limite(''x'', 60, 1000)', 'Pessoa não mexe nos limites');
select pg_temp.recusa('select bank_srv_registrar_webhook(repeat(''b'', 64), null, null, null)', 'Pessoa não registra webhook');
reset role;

-- ---------- 9. Trava com dono (0014): quem perdeu a trava não grava nem solta a de outro ----------
select pg_temp.como(null, 'service_role');
create temp table trv (nome text primary key, dono uuid);
insert into trv select 'velho', bank_srv_trava('sync:teste', 1);
select pg_sleep(1.2);
insert into trv select 'novo', bank_srv_trava('sync:teste', 60);
select pg_temp.ok((select dono from trv where nome = 'novo') is not null, 'Trava vencida pode ser pega por outro');
select pg_temp.ok(not bank_srv_renovar('sync:teste', (select dono from trv where nome = 'velho'), 60), 'Dono antigo não renova');
select pg_temp.ok(not bank_srv_soltar('sync:teste', (select dono from trv where nome = 'velho'), 60)
  and exists (select 1 from bank_privado.travas where chave = 'sync:teste' and dono = (select dono from trv where nome = 'novo')), 'Dono antigo não solta a trava do novo');
select pg_temp.recusa(format('select bank_srv_gravar_sync(''sync:teste'', %L, now(), %L, ''[]'', null, ''x'', ''[{"id_externo":"z","conta":"a-chk","valor":1}]'', ''[]'', ''{}'')',
  (select dono from trv where nome = 'velho'), (select id from ids where nome = 'cxA')), 'Dono antigo não grava (trava perdida)');
select pg_temp.ok(not exists (select 1 from bank_transacoes where id_externo = 'z'), 'Nada gravado pelo dono antigo');
select pg_temp.ok(bank_srv_trava('sync:teste', 60) is null, 'Trava ocupada: outro pedido não pega');
select pg_temp.ok((select de_novo from bank_privado.travas where chave = 'sync:teste'), 'Pedido marca mais uma volta');
select pg_temp.ok(bank_srv_soltar('sync:teste', (select dono from trv where nome = 'novo'), 60), 'Dono atual vê o pedido de mais uma volta');
select pg_temp.ok(not bank_srv_soltar('sync:teste', (select dono from trv where nome = 'novo'), 60), 'Dono atual solta no fim');
select pg_temp.ok(not exists (select 1 from bank_privado.travas where chave = 'sync:teste'), 'Trava removida');
reset role;
