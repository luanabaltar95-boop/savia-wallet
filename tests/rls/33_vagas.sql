-- =========================================================
-- Bank Connect B6.4 — controle de novas conexões / vagas do Trial (migração 0017).
-- Ambiente "production" simulado no banco local (nenhuma Plaid real). Pessoas fictícias D (dona) e O (outra).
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
create or replace function pg_temp.recusa(cmd text, nome text) returns void language plpgsql as $$
begin execute cmd; perform pg_temp.ok(false, nome); exception when others then perform pg_temp.ok(true, nome); end $$;

\set D '''d0d0d0d0-0000-4000-8000-0000000000d0'''
\set O '''e1e1e1e1-0000-4000-8000-0000000000e1'''
reset role;
insert into auth.users (id, email) values (:D, 'vaga-d@teste.local'), (:O, 'vaga-o@teste.local') on conflict (id) do nothing;
create temp table v7 (nome text primary key, valor text);
grant all on v7 to public;

-- 1. Produção começa bloqueada para todos
select pg_temp.como(null, 'service_role');
insert into v7 values ('r0', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
reset role;
select pg_temp.ok((select valor::jsonb->>'motivo' from v7 where nome = 'r0') = 'SEM_VAGAS', 'produção sem autorização: nenhuma vaga (SEM_VAGAS)');

-- 2. Dona autoriza 1 vaga global e 1 só para ela (padrão por pessoa continua 0)
update bank_privado.cotas set limite_global = 1, limite_pessoa_padrao = 0 where ambiente = 'production';
insert into bank_privado.cotas_pessoa (user_id, ambiente, limite) values (:D, 'production', 1) on conflict (user_id, ambiente) do update set limite = 1;
select pg_temp.como(null, 'service_role');
insert into v7 values ('ro', (public.bank_srv_vaga_reservar(:O, 'production'))::text);
insert into v7 values ('r1', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
insert into v7 values ('r2', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
reset role;
select pg_temp.ok((select valor::jsonb->>'motivo' from v7 where nome = 'ro') = 'SEM_VAGAS_PESSOA', 'outra pessoa sem exceção: recusada (SEM_VAGAS_PESSOA)');
select pg_temp.ok((select (valor::jsonb->>'ok')::boolean from v7 where nome = 'r1'), 'dona: primeira reserva aceita');
select pg_temp.ok((select valor::jsonb->>'motivo' from v7 where nome = 'r2') = 'EM_ANDAMENTO', 'segunda tentativa da dona com a primeira aberta: EM_ANDAMENTO');

-- 3. Link terminou sem conexão: vaga volta; a dona pode tentar de novo
select pg_temp.como(null, 'service_role');
insert into v7 values ('c1', public.bank_srv_vaga_cancelar(((select valor from v7 where nome = 'r1')::jsonb->>'vaga')::uuid, :D, 'link_saiu')::text);
insert into v7 values ('c1o', public.bank_srv_vaga_cancelar(((select valor from v7 where nome = 'r1')::jsonb->>'vaga')::uuid, :O, 'link_saiu')::text);
insert into v7 values ('r3', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
reset role;
select pg_temp.ok((select valor from v7 where nome = 'c1') = 'true', 'Link sem conexão: reserva cancelada');
select pg_temp.ok((select valor from v7 where nome = 'c1o') = 'false', 'outra pessoa não cancela reserva alheia');
select pg_temp.ok((select (valor::jsonb->>'ok')::boolean from v7 where nome = 'r3'), 'depois de cancelar, nova reserva aceita');

-- 4. Link concluiu: vaga consumida (definitiva); limite atingido
select pg_temp.como(null, 'service_role');
select public.bank_srv_vaga_link(((select valor from v7 where nome = 'r3')::jsonb->>'vaga')::uuid, :D, now() + interval '4 hours', null, null);
insert into v7 values ('k1', (public.bank_srv_vaga_consumir(((select valor from v7 where nome = 'r3')::jsonb->>'vaga')::uuid, :D, 'production'))::text);
insert into v7 values ('k2', (public.bank_srv_vaga_consumir(((select valor from v7 where nome = 'r3')::jsonb->>'vaga')::uuid, :D, 'production'))::text);
insert into v7 values ('x1', public.bank_srv_vaga_cancelar(((select valor from v7 where nome = 'r3')::jsonb->>'vaga')::uuid, :D, 'link_saiu')::text);
insert into v7 values ('r4', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
insert into v7 values ('k3', (public.bank_srv_vaga_consumir(null, :D, 'production'))::text);
reset role;
select pg_temp.ok((select (valor::jsonb->>'ok')::boolean from v7 where nome = 'k1'), 'Link concluído: vaga consumida');
select pg_temp.ok((select (valor::jsonb->>'repetida')::boolean from v7 where nome = 'k2'), 'repetir a conclusão não gasta outra vaga');
select pg_temp.ok((select valor from v7 where nome = 'x1') = 'false', 'vaga consumida não volta a ser cancelada');
select pg_temp.ok((select valor::jsonb->>'motivo' from v7 where nome = 'r4') = 'SEM_VAGAS', 'limite de 1 atingido: nova conexão bloqueada');
select pg_temp.ok((select valor::jsonb->>'motivo' from v7 where nome = 'k3') = 'SEM_VAGAS', 'troca sem reserva também respeita o limite');
select pg_temp.ok((select count(*) from bank_privado.vagas where ambiente = 'production' and estado = 'consumida') = 1, 'contador: 1 consumida');

-- 5. Remover a conexão não devolve a vaga; vaga não é apagada nem "desconsumida"
select pg_temp.recusa($$delete from bank_privado.vagas$$, 'vagas não podem ser apagadas');
select pg_temp.recusa($$update bank_privado.vagas set estado = 'cancelada' where estado = 'consumida'$$, 'consumida não volta para cancelada');
select pg_temp.recusa($$delete from bank_privado.vagas_eventos$$, 'registro de tentativas não é apagado');
select pg_temp.ok((public.bank_srv_vaga_reservar(:D, 'production'))->>'motivo' = 'SEM_VAGAS', 'mesmo sem conexão ativa, o contador continua (remoção não devolve)');

-- 6. Aumento administrativo do limite
update bank_privado.cotas set limite_global = 2 where ambiente = 'production';
update bank_privado.cotas_pessoa set limite = 2 where user_id = :D and ambiente = 'production';
insert into v7 values ('r5', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
select pg_temp.ok((select (valor::jsonb->>'ok')::boolean from v7 where nome = 'r5'), 'depois do aumento autorizado: nova reserva aceita');

-- 7. Reserva vencida sem resposta continua contando (pode ter virado Item)
update bank_privado.vagas set expira_em = now() - interval '1 minute' where id = ((select valor from v7 where nome = 'r5')::jsonb->>'vaga')::uuid;
select pg_temp.ok((public.bank_srv_vaga_reservar(:D, 'production'))->>'motivo' in ('SEM_VAGAS', 'SEM_VAGAS_PESSOA'), 'reserva vencida sem resposta continua ocupando a vaga');

-- 8. Conferência com o painel: o maior número vale
update bank_privado.vagas set estado = 'cancelada', motivo = 'conferido_no_painel', resolvida_em = now()
  where id = ((select valor from v7 where nome = 'r5')::jsonb->>'vaga')::uuid;
update bank_privado.cotas set itens_painel = 2, conferido_em = now() where ambiente = 'production';
select pg_temp.ok((bank_privado.vagas_uso('production'))->>'efetivo' = '2', 'painel mostra 2 Items: uso efetivo 2 (maior que a conta local 1)');
select pg_temp.ok((public.bank_srv_vaga_reservar(:D, 'production'))->>'motivo' = 'SEM_VAGAS', 'com o painel em 2 e limite 2: bloqueado');

-- 9. Concluir depois de cancelar (Link terminou mesmo assim): conta de verdade
update bank_privado.cotas set limite_global = 3, itens_painel = null, conferido_em = null where ambiente = 'production';
update bank_privado.cotas_pessoa set limite = 3 where user_id = :D and ambiente = 'production';
insert into v7 values ('r6', (public.bank_srv_vaga_reservar(:D, 'production'))::text);
select public.bank_srv_vaga_cancelar(((select valor from v7 where nome = 'r6')::jsonb->>'vaga')::uuid, :D, 'link_saiu');
insert into v7 values ('k6', (public.bank_srv_vaga_consumir(((select valor from v7 where nome = 'r6')::jsonb->>'vaga')::uuid, :D, 'production'))::text);
select pg_temp.ok((select estado = 'consumida' and motivo = 'concluiu_depois_de_cancelada' from bank_privado.vagas where id = ((select valor from v7 where nome = 'r6')::jsonb->>'vaga')::uuid), 'Link concluído depois de cancelar: vaga conta (registrado)');

-- 10. Navegador não alcança nada
select pg_temp.como(:D, 'authenticated');
select pg_temp.recusa($$select public.bank_srv_vaga_reservar(auth.uid(), 'production')$$, 'logado não reserva vaga direto');
select pg_temp.recusa($$select * from bank_privado.vagas$$, 'logado não lê vagas');
select pg_temp.recusa($$update bank_privado.cotas set limite_global = 999$$, 'logado não muda limite');
select pg_temp.recusa($$insert into bank_privado.cotas_pessoa values (auth.uid(), 'production', 99)$$, 'logado não se dá exceção');
select pg_temp.como(null, 'anon');
select pg_temp.recusa($$select public.bank_srv_vaga_consumir(null, '00000000-0000-0000-0000-000000000000', 'production')$$, 'anônimo não consome vaga');
reset role;

-- 11. Registro: tentativas, negações e sucessos, sem tokens
select pg_temp.ok((select count(*) filter (where evento = 'reserva_negada') >= 5 and count(*) filter (where evento = 'consumida') >= 2
  and count(*) filter (where evento = 'cancelada') >= 2 and count(*) filter (where evento = 'link_criado') >= 1 from bank_privado.vagas_eventos where ambiente = 'production'),
  'registro com reservas negadas, cancelamentos, link criado e consumos');
select pg_temp.ok(not exists (select 1 from bank_privado.vagas_eventos where detalhe ilike '%access%' or detalhe ilike '%public-%' or detalhe ilike '%link-%'), 'registro sem tokens');
-- Limpa o cenário (as vagas de teste ficam; o ambiente production volta a bloqueado)
update bank_privado.cotas set limite_global = 0, limite_pessoa_padrao = 0, itens_painel = null, conferido_em = null where ambiente = 'production';
delete from bank_privado.cotas_pessoa where user_id in (:D, :O);
