-- =========================================================
-- Sincronização com versão (0012) — evidências. Rodar via tests/rls/rodar.sh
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
reset role;
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-00000000000d', 'd@teste.local') on conflict do nothing;

select pg_temp.como('aaaaaaaa-0000-0000-0000-00000000000a', 'authenticated');
do $$ declare v0 bigint; r record; begin
  select versao into v0 from wallet_carteiras;
  select * into r from wallet_salvar_carteira('{"dono":"A","n":1}', v0);
  perform pg_temp.ok(r.ok and r.v = v0 + 1, 'grava com a versão certa e a versão sobe');
  select * into r from wallet_salvar_carteira('{"dono":"A","n":2}', v0);
  perform pg_temp.ok(not r.ok and r.v = v0 + 1 and r.d->>'n' = '1', 'versão velha: não grava e devolve a versão atual');
  perform pg_temp.ok((select dados->>'n' from wallet_carteiras) = '1', 'conflito não muda a carteira');
  update wallet_carteiras set dados = '{"dono":"A","n":3}';
  perform pg_temp.ok((select versao from wallet_carteiras) = v0 + 2, 'gravação direta (versão publicada) também sobe a versão');
  select * into r from wallet_salvar_carteira('{"dono":"A","n":4}', v0 + 1);
  perform pg_temp.ok(not r.ok and r.d->>'n' = '3', 'depois da gravação direta, a versão velha vira conflito');
  select * into r from wallet_salvar_carteira('[]'::jsonb, v0 + 2);
  perform pg_temp.ok(false, 'recusa dados que não são objeto');
exception when others then perform pg_temp.ok(sqlstate = '22023', 'recusa dados que não são objeto'); end $$;
do $$ declare r record; begin
  select * into r from wallet_salvar_carteira('{"dono":"A","novo":true}', 0);
  perform pg_temp.ok(not r.ok and r.d->>'dono' = 'A', 'base 0 com carteira existente: conflito, não sobrescreve');
end $$;
do $$ declare n int; begin
  perform wallet_salvar_carteira('{"hack":1}', (select versao from wallet_carteiras));
  reset role; select count(*) into n from wallet_carteiras where user_id = 'bbbbbbbb-0000-0000-0000-00000000000b' and dados ? 'hack';
  perform pg_temp.ok(n = 0, 'A nunca grava na carteira de B pela função');
end $$;

select pg_temp.como('dddddddd-0000-0000-0000-00000000000d', 'authenticated');
do $$ declare r record; begin
  select * into r from wallet_salvar_carteira('{"dono":"D"}', 0);
  perform pg_temp.ok(r.ok and r.v = 1, 'carteira nova: base 0 cria com versão 1');
  perform pg_temp.ok((select count(*) from wallet_carteiras) = 1 and (select dados->>'dono' from wallet_carteiras) = 'D', 'D só vê a própria carteira');
end $$;

select pg_temp.como(null, 'anon');
do $$ begin perform wallet_salvar_carteira('{}', 0); perform pg_temp.ok(false, 'anônimo não grava pela função');
  exception when others then perform pg_temp.ok(true, 'anônimo não grava pela função'); end $$;
reset role;
