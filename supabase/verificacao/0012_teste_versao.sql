-- Teste do salvamento com versão DEPOIS da 0012, SEM mudar nada: as gravações acontecem numa
-- subtransação que é DESFEITA no fim (só os resultados ficam). Usa a carteira gravada há mais tempo.
-- Não mostra id, nome nem valores. Resultado: tabela "passo | ok | v".
create or replace function pg_temp.b6_teste_versao() returns table (passo text, ok boolean, v bigint) language plpgsql as $$
declare
  r1 record; r2 record; vis int := -1; anonvis int := -1; h1 text; h2 text; desfeito boolean := false;
begin
  select md5(string_agg(c.user_id::text || c.dados::text || c.versao::text, '|' order by c.user_id)) into h1 from public.wallet_carteiras c;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', (select c.user_id from public.wallet_carteiras c order by c.updated_at limit 1), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select * into r1 from public.wallet_salvar_carteira((select c.dados from public.wallet_carteiras c), (select c.versao from public.wallet_carteiras c));
    select * into r2 from public.wallet_salvar_carteira((select c.dados from public.wallet_carteiras c), (select c.versao - 1 from public.wallet_carteiras c));
    select count(*) into vis from public.wallet_carteiras;
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    begin
      select count(*) into anonvis from public.wallet_carteiras;
    exception when insufficient_privilege then anonvis := 0;
    end;
    raise exception 'desfazer teste' using errcode = 'P0001';
  exception when sqlstate 'P0001' then desfeito := true;
  end;
  select md5(string_agg(c.user_id::text || c.dados::text || c.versao::text, '|' order by c.user_id)) into h2 from public.wallet_carteiras c;
  return query values
    ('1. grava com a versão atual: aceito e a versão sobe', r1.ok, r1.v),
    ('2. outro aparelho com versão velha: recusado (conflito) e recebe a atual', r2.ok = false and r2.d is not null, r2.v),
    ('3. a pessoa só enxerga a própria carteira', vis = 1, null::bigint),
    ('4. anônimo não lê carteiras', anonvis = 0, null::bigint),
    ('5. teste desfeito: dados e versões iguais ao início', desfeito and h1 = h2, null::bigint);
end $$;
select * from pg_temp.b6_teste_versao();
