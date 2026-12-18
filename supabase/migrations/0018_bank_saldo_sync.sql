-- =========================================================
-- 0018 — Bank Connect 002: origem do saldo e avisos que não se perdem
-- 1) Saldo: guarda QUANDO a Savia recebeu o saldo e DE ONDE veio (a Plaid manda o saldo que ela
--    tem guardado da última atualização do banco; a data do próprio banco — last_updated_datetime —
--    muitas vezes vem vazia). Saldo desconhecido continua null (nunca zero).
-- 2) Sincronização: um aviso (webhook) que chega com outra sincronização em curso vira um PEDIDO
--    PERSISTENTE (bank_privado.sync_pendentes). A sincronização em curso consome o pedido e repete;
--    se ela cair, o pedido fica gravado e é retomado no próximo aviso, ao abrir a página ou ao pedir
--    para atualizar. Antes (0014) o pedido vivia só na trava e se perdia quando a trava vencia ou
--    depois de 3 voltas.
-- Só ACRESCENTA. Reexecutável. Não toca em wallet_* nem apaga dados.
-- =========================================================
begin;

alter table public.bank_contas add column if not exists saldo_obtido_em timestamptz;
alter table public.bank_contas add column if not exists saldo_fonte text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bank_contas_saldo_fonte_ck') then
    alter table public.bank_contas add constraint bank_contas_saldo_fonte_ck check (saldo_fonte is null or saldo_fonte in ('sincronizacao', 'tempo_real'));
  end if;
end $$;

-- Pedidos de sincronização que não podem se perder
create table if not exists bank_privado.sync_pendentes (
  conexao_id uuid primary key references public.bank_conexoes(id) on delete cascade,
  pedido_em timestamptz not null default now(),
  motivo text not null check (motivo ~ '^[A-Z_]{3,60}$'),
  pedidos integer not null default 1 check (pedidos >= 1),
  tentativas integer not null default 0 check (tentativas >= 0)
);
alter table bank_privado.sync_pendentes enable row level security;
revoke all on bank_privado.sync_pendentes from public, anon, authenticated;

-- Pede uma sincronização (aviso chegou com a trava ocupada, ou falhou no meio)
create or replace function public.bank_srv_sync_pedir(p_conexao uuid, p_motivo text)
returns void language sql security definer set search_path = '' as $$
  insert into bank_privado.sync_pendentes (conexao_id, motivo)
  values (p_conexao, case when p_motivo ~ '^[A-Z_]{3,60}$' then p_motivo else 'AVISO' end)
  on conflict (conexao_id) do update set pedidos = bank_privado.sync_pendentes.pedidos + 1, pedido_em = now(), motivo = excluded.motivo
$$;

-- O dono da trava consome o pedido ANTES de reler o cursor: o que chegar depois cria um novo pedido.
create or replace function public.bank_srv_sync_consumir(p_conexao uuid)
returns boolean language sql security definer set search_path = '' as $$
  with d as (delete from bank_privado.sync_pendentes where conexao_id = p_conexao returning 1) select exists (select 1 from d)
$$;

-- Falhou: o pedido volta (com a contagem de tentativas) para ser retomado depois
create or replace function public.bank_srv_sync_falhou(p_conexao uuid, p_motivo text)
returns void language sql security definer set search_path = '' as $$
  insert into bank_privado.sync_pendentes (conexao_id, motivo, tentativas)
  values (p_conexao, case when p_motivo ~ '^[A-Z_]{3,60}$' then p_motivo else 'FALHA' end, 1)
  on conflict (conexao_id) do update set tentativas = bank_privado.sync_pendentes.tentativas + 1, motivo = excluded.motivo
$$;

-- Conexões da pessoa com pedido em aberto (para retomar ao abrir a página)
create or replace function public.bank_srv_sync_pendentes(p_user uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.conexao_id), '{}') from bank_privado.sync_pendentes p
  join public.bank_conexoes c on c.id = p.conexao_id
  where c.user_id = p_user and c.status in ('ativa', 'atualizando', 'reconectar', 'indisponivel') and p.tentativas < 20
$$;

-- Marca de onde e quando veio o saldo das contas gravadas nesta chamada
create or replace function public.bank_srv_marcar_saldo(p_conexao uuid, p_fonte text, p_desde timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_fonte not in ('sincronizacao', 'tempo_real') then raise exception 'fonte inválida' using errcode = '22023'; end if;
  update public.bank_contas set saldo_obtido_em = now(), saldo_fonte = p_fonte
    where conexao_id = p_conexao and atualizada_em >= p_desde;
  get diagnostics n = row_count;
  return n;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('bank_srv_sync_pedir', 'bank_srv_sync_consumir', 'bank_srv_sync_falhou', 'bank_srv_sync_pendentes', 'bank_srv_marcar_saldo') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant select, insert, update, delete on bank_privado.sync_pendentes to service_role;

notify pgrst, 'reload schema';
commit;
