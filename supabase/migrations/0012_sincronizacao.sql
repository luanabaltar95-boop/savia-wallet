-- =========================================================
-- 0012 — Sincronização com versão (Evolução 002, fase S)
-- Cada carteira ganha um número de versão. Toda gravação aumenta a versão,
-- inclusive as da versão publicada do app, que grava direto na tabela (o
-- gatilho cuida disso). O app novo grava pela função wallet_salvar_carteira:
-- só grava se a versão do banco for a mesma que o aparelho tinha; se não for,
-- recebe a versão atual para juntar as alterações e tentar de novo.
-- Aditiva e reexecutável: não apaga dados, não muda permissões existentes.
-- Independe da 0011 (que continua sem aplicar).
-- =========================================================
begin;

alter table public.wallet_carteiras add column if not exists versao bigint not null default 1;

-- Toda atualização aumenta a versão (UPDATE e o "upsert" da versão publicada)
create or replace function public.wallet_carteira_versao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.versao := old.versao + 1;
  return new;
end $$;
revoke all on function public.wallet_carteira_versao() from public, anon, authenticated;

drop trigger if exists wallet_carteira_versao on public.wallet_carteiras;
create trigger wallet_carteira_versao before update on public.wallet_carteiras
  for each row execute function public.wallet_carteira_versao();

-- Gravar com controle de versão. Roda com as permissões de quem chama
-- (security invoker): a RLS de wallet_carteiras continua valendo.
--   p_base = versão que o aparelho tinha (0 = carteira ainda não existe no banco)
--   ok = true  → gravou; v = nova versão
--   ok = false → conflito; v, d, em = versão atual do banco para juntar
create or replace function public.wallet_salvar_carteira(p_dados jsonb, p_base bigint)
returns table (ok boolean, v bigint, d jsonb, em timestamptz)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  eu uuid := auth.uid();
  nova bigint;
  quando timestamptz;
begin
  if eu is null then raise exception 'nao autenticado' using errcode = '28000'; end if;
  if p_dados is null or pg_catalog.jsonb_typeof(p_dados) <> 'object' then
    raise exception 'dados invalidos' using errcode = '22023';
  end if;
  if coalesce(p_base, 0) = 0 then
    insert into public.wallet_carteiras as c (user_id, dados, updated_at)
    values (eu, p_dados, pg_catalog.now())
    on conflict (user_id) do nothing
    returning c.versao, c.updated_at into nova, quando;
  else
    update public.wallet_carteiras as c
       set dados = p_dados, updated_at = pg_catalog.now()
     where c.user_id = eu and c.versao = p_base
    returning c.versao, c.updated_at into nova, quando;
  end if;
  if nova is not null then
    return query select true, nova, null::jsonb, quando;
    return;
  end if;
  -- Conflito: devolve o que está no banco agora (ou nada, se a carteira sumiu)
  return query select false, c.versao, c.dados, c.updated_at
    from public.wallet_carteiras as c where c.user_id = eu;
  if not found then
    return query select false, 0::bigint, null::jsonb, null::timestamptz;
  end if;
end $$;
revoke all on function public.wallet_salvar_carteira(jsonb, bigint) from public, anon;
grant execute on function public.wallet_salvar_carteira(jsonb, bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
