-- =========================================================
-- 0017 — Bank Connect B6.4: controle de NOVAS conexões (vagas do Trial da Plaid)
-- Por quê: no Trial da Plaid cada Item criado em produção gasta uma das 10 vagas, e /item/remove
-- NÃO devolve a vaga. O Item nasce quando a pessoa conclui o Plaid Link — antes de a Savia trocar o
-- public_token. Por isso a vaga é RESERVADA no servidor antes de criar o link_token e só é liberada
-- de novo se o Link terminar sem conexão (onExit) ou se o link_token nem chegar a ser criado.
--
-- Regras:
--  · Limites por ambiente, guardados no banco (sem publicar o app): limite global de novas conexões
--    e limite por pessoa (padrão do ambiente, com exceção individual). Sem linha = bloqueado.
--  · Contador persistente: cada vaga é uma linha que nunca é apagada; "consumida" é definitiva
--    (remover a conexão NÃO devolve a vaga). Reserva vencida sem resposta continua contando
--    (pode ter virado um Item na Plaid): só a dona a cancela, depois de conferir o painel.
--  · Concorrência: reservar trava o ambiente (advisory lock na transação); duas abas ao mesmo tempo
--    não passam do limite. Uma reserva aberta por pessoa: a segunda tentativa é recusada (EM_ANDAMENTO).
--  · Conferência com o painel da Plaid: a dona grava quantos Items o painel mostra; o uso efetivo é
--    o MAIOR entre a conta local e o painel (+ o que entrou depois da conferência).
--  · Reconectar (update mode) NÃO usa vaga: abre o mesmo Item (documentação da Plaid).
--  · Registro de tentativas, sucessos e falhas (sem tokens, sem dados bancários).
-- Só ACRESCENTA. Reexecutável. Não toca em wallet_* nem nas tabelas bank_* existentes.
-- Começa com: sandbox (projeto de teste) aberto para testes; production com limite 0 (bloqueado).
-- =========================================================
begin;

-- ---------- 1. Limites por ambiente ----------
create table if not exists bank_privado.cotas (
  ambiente text primary key check (ambiente in ('sandbox', 'production')),
  limite_global integer not null default 0 check (limite_global between 0 and 1000),
  limite_pessoa_padrao integer not null default 0 check (limite_pessoa_padrao between 0 and 100),
  itens_painel integer check (itens_painel is null or itens_painel between 0 and 100000), -- última conferência com o painel da Plaid
  conferido_em timestamptz,
  atualizado_em timestamptz not null default now(),
  observacao text check (observacao is null or length(observacao) <= 120)
);
insert into bank_privado.cotas (ambiente, limite_global, limite_pessoa_padrao, observacao) values
  ('sandbox', 1000, 100, 'projeto de teste: Sandbox não gasta vagas reais'),
  ('production', 0, 0, 'bloqueado até autorização da dona')
on conflict (ambiente) do nothing;

-- Exceção por pessoa (ex.: só a dona com 1)
create table if not exists bank_privado.cotas_pessoa (
  user_id uuid not null,
  ambiente text not null check (ambiente in ('sandbox', 'production')),
  limite integer not null check (limite between 0 and 100),
  atualizado_em timestamptz not null default now(),
  primary key (user_id, ambiente)
);

-- ---------- 2. Vagas (contador persistente) ----------
create table if not exists bank_privado.vagas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,               -- sem FK: apagar a conta não apaga o histórico de vagas
  ambiente text not null check (ambiente in ('sandbox', 'production')),
  estado text not null default 'reservada' check (estado in ('reservada', 'consumida', 'cancelada', 'link_falhou')),
  criada_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '30 minutes', -- trocado pela validade do link_token
  resolvida_em timestamptz,
  motivo text check (motivo is null or motivo ~ '^[a-z_]{3,40}$')
);
-- Confirmação pelo servidor: o link_token fica CIFRADO (mesmo cofre dos tokens; só o servidor abre)
-- para perguntar à Plaid (/link/token/get) o que aconteceu na sessão; hash para achar a vaga pelo webhook LINK.
alter table bank_privado.vagas add column if not exists link_cifrado text check (link_cifrado is null or length(link_cifrado) <= 2000);
alter table bank_privado.vagas add column if not exists link_hash text check (link_hash is null or link_hash ~ '^[0-9a-f]{64}$');
create unique index if not exists bank_vagas_link_hash on bank_privado.vagas (link_hash) where link_hash is not null;
create index if not exists bank_vagas_uso on bank_privado.vagas (ambiente, estado);
create index if not exists bank_vagas_pessoa on bank_privado.vagas (user_id, ambiente, estado);

-- Registro de tentativas (sem tokens e sem dados bancários)
create table if not exists bank_privado.vagas_eventos (
  id bigint generated always as identity primary key,
  vaga_id uuid,
  user_id uuid,
  ambiente text not null,
  evento text not null check (evento ~ '^[a-z_]{3,40}$'),
  detalhe text check (detalhe is null or detalhe ~ '^[A-Za-z0-9_]{1,60}$'),
  em timestamptz not null default now()
);

-- Vaga consumida é definitiva; nenhuma vaga é apagada
create or replace function bank_privado.vaga_protegida() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'vagas não são apagadas' using errcode = '42501'; end if;
  if old.estado = 'consumida' and new.estado <> 'consumida' then raise exception 'vaga consumida é definitiva' using errcode = '42501'; end if;
  if new.user_id <> old.user_id or new.ambiente <> old.ambiente then raise exception 'vaga não muda de dona nem de ambiente' using errcode = '42501'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists bank_vaga_protegida on bank_privado.vagas;
create trigger bank_vaga_protegida before update or delete on bank_privado.vagas
  for each row execute function bank_privado.vaga_protegida();
create or replace function bank_privado.evento_imutavel() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'registro de tentativas não é alterado' using errcode = '42501'; end $$;
drop trigger if exists bank_vagas_eventos_imutavel on bank_privado.vagas_eventos;
create trigger bank_vagas_eventos_imutavel before update or delete on bank_privado.vagas_eventos
  for each row execute function bank_privado.evento_imutavel();

alter table bank_privado.cotas enable row level security;
alter table bank_privado.cotas_pessoa enable row level security;
alter table bank_privado.vagas enable row level security;
alter table bank_privado.vagas_eventos enable row level security;
revoke all on bank_privado.cotas, bank_privado.cotas_pessoa, bank_privado.vagas, bank_privado.vagas_eventos from public, anon, authenticated;

-- ---------- 3. Uso (o que conta) ----------
-- Conta: reservada (aberta ou vencida) + consumida. Não conta: cancelada, link_falhou.
create or replace function bank_privado.vagas_uso(p_ambiente text, p_user uuid default null)
returns jsonb language sql stable set search_path = '' as $$
  with c as (select * from bank_privado.cotas where ambiente = p_ambiente),
  v as (select * from bank_privado.vagas where ambiente = p_ambiente and estado in ('reservada', 'consumida'))
  select jsonb_build_object(
    'local', (select count(*) from v),
    'efetivo', greatest(
      (select count(*) from v),
      coalesce((select itens_painel from c), 0)
        + (select count(*) from v where (select conferido_em from c) is not null and v.criada_em > (select conferido_em from c))),
    'limite', coalesce((select limite_global from c), 0),
    'pessoa', case when p_user is null then null else (select count(*) from v where v.user_id = p_user) end,
    'limite_pessoa', case when p_user is null then null else coalesce(
      (select limite from bank_privado.cotas_pessoa where user_id = p_user and ambiente = p_ambiente),
      (select limite_pessoa_padrao from c), 0) end,
    'abertas_pessoa', case when p_user is null then null else
      (select count(*) from v where v.user_id = p_user and v.estado = 'reservada' and v.expira_em > now()) end)
$$;

create or replace function bank_privado.vaga_evento(p_vaga uuid, p_user uuid, p_ambiente text, p_evento text, p_detalhe text default null)
returns void language sql set search_path = '' as $$
  insert into bank_privado.vagas_eventos (vaga_id, user_id, ambiente, evento, detalhe)
  values (p_vaga, p_user, p_ambiente, p_evento, case when p_detalhe ~ '^[A-Za-z0-9_]{1,60}$' then p_detalhe end)
$$;

-- ---------- 4. Funções do servidor (só service_role) ----------
-- Reserva ANTES de criar o link_token. Uma por vez no ambiente (advisory lock).
create or replace function public.bank_srv_vaga_reservar(p_user uuid, p_ambiente text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u jsonb; nova uuid; motivo text;
begin
  if p_ambiente not in ('sandbox', 'production') then raise exception 'ambiente inválido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bank_vagas:' || p_ambiente, 0));
  u := bank_privado.vagas_uso(p_ambiente, p_user);
  motivo := case
    when (u->>'abertas_pessoa')::int > 0 then 'EM_ANDAMENTO'
    when (u->>'efetivo')::int >= (u->>'limite')::int then 'SEM_VAGAS'
    when (u->>'pessoa')::int >= (u->>'limite_pessoa')::int then 'SEM_VAGAS_PESSOA'
  end;
  if motivo is not null then
    perform bank_privado.vaga_evento(null, p_user, p_ambiente, 'reserva_negada', motivo);
    return jsonb_build_object('ok', false, 'motivo', motivo);
  end if;
  insert into bank_privado.vagas (user_id, ambiente) values (p_user, p_ambiente) returning id into nova;
  perform bank_privado.vaga_evento(nova, p_user, p_ambiente, 'reservada');
  return jsonb_build_object('ok', true, 'vaga', nova);
end $$;

-- link_token criado: a reserva vale até o link_token vencer; guarda o link_token cifrado e o hash
drop function if exists public.bank_srv_vaga_link(uuid, uuid, timestamptz);
create or replace function public.bank_srv_vaga_link(p_vaga uuid, p_user uuid, p_expira timestamptz, p_link_cifrado text, p_link_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare amb text;
begin
  update bank_privado.vagas set expira_em = least(greatest(p_expira, now() + interval '5 minutes'), now() + interval '24 hours'),
      link_cifrado = coalesce(p_link_cifrado, link_cifrado), link_hash = coalesce(p_link_hash, link_hash)
    where id = p_vaga and user_id = p_user and estado = 'reservada' returning ambiente into amb;
  if amb is null then return false; end if;
  perform bank_privado.vaga_evento(p_vaga, p_user, amb, 'link_criado');
  return true;
end $$;

-- Link não chegou a ser criado (link_falhou) ou terminou sem conexão (cancelada). Só sai de "reservada".
create or replace function public.bank_srv_vaga_cancelar(p_vaga uuid, p_user uuid, p_motivo text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare amb text; novo text := case when p_motivo = 'link_falhou' then 'link_falhou' else 'cancelada' end;
begin
  update bank_privado.vagas set estado = novo, resolvida_em = now(),
    motivo = case when p_motivo ~ '^[a-z_]{3,40}$' then p_motivo end
    where id = p_vaga and user_id = p_user and estado = 'reservada' returning ambiente into amb;
  if amb is null then return false; end if;
  perform bank_privado.vaga_evento(p_vaga, p_user, amb, novo, upper(coalesce(p_motivo, 'saiu')));
  return true;
end $$;

-- Link concluído (public_token recebido): a vaga é gasta, mesmo que a troca falhe depois.
-- Sem vaga informada: usa a reserva ainda aberta (ou vencida) da própria pessoa — o public_token veio desse Link;
-- sem nenhuma (ferramenta do Sandbox), reserva e gasta na hora, respeitando os limites.
create or replace function public.bank_srv_vaga_consumir(p_vaga uuid, p_user uuid, p_ambiente text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; v uuid := p_vaga; est text;
begin
  if v is null then
    perform pg_advisory_xact_lock(hashtextextended('bank_vagas:' || p_ambiente, 0));
    select id into v from bank_privado.vagas where user_id = p_user and ambiente = p_ambiente and estado = 'reservada'
      order by criada_em desc limit 1;
  end if;
  if v is null then
    r := public.bank_srv_vaga_reservar(p_user, p_ambiente);
    if not (r->>'ok')::boolean then return r; end if;
    v := (r->>'vaga')::uuid;
  end if;
  select estado into est from bank_privado.vagas where id = v and user_id = p_user and ambiente = p_ambiente for update;
  if est is null then
    perform bank_privado.vaga_evento(null, p_user, p_ambiente, 'consumo_negado', 'VAGA_DESCONHECIDA');
    return jsonb_build_object('ok', false, 'motivo', 'VAGA_DESCONHECIDA');
  end if;
  if est = 'consumida' then return jsonb_build_object('ok', true, 'vaga', v, 'repetida', true); end if;
  -- cancelada/link_falhou não deveria virar Item; se virou (Link concluiu depois), a vaga conta de verdade
  update bank_privado.vagas set estado = 'consumida', resolvida_em = now(),
    motivo = case when est = 'reservada' then null else 'concluiu_depois_de_' || est end where id = v;
  perform bank_privado.vaga_evento(v, p_user, p_ambiente, 'consumida', case when est = 'reservada' then null else upper(est) end);
  return jsonb_build_object('ok', true, 'vaga', v);
end $$;

-- Vagas da pessoa que ainda precisam de resposta da Plaid (reservadas; a Plaid guarda a sessão por 6 h depois do fim)
create or replace function public.bank_srv_vagas_pendentes(p_user uuid, p_ambiente text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('vaga', id, 'link_cifrado', link_cifrado, 'expira_em', expira_em, 'criada_em', criada_em) order by criada_em), '[]'::jsonb)
  from bank_privado.vagas where user_id = p_user and ambiente = p_ambiente and estado = 'reservada'
$$;

-- Webhook LINK (ITEM_ADD_RESULT / SESSION_FINISHED): acha a vaga e a pessoa pelo hash do link_token
create or replace function public.bank_srv_vaga_por_link(p_link_hash text, p_ambiente text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('vaga', id, 'user_id', user_id, 'estado', estado)
  from bank_privado.vagas where link_hash = p_link_hash and ambiente = p_ambiente
$$;

-- Resultado da troca (conexão registrada ou falha), só para o registro
create or replace function public.bank_srv_vaga_resultado(p_vaga uuid, p_user uuid, p_ambiente text, p_ok boolean, p_codigo text)
returns void language sql security definer set search_path = '' as $$
  select bank_privado.vaga_evento(p_vaga, p_user, p_ambiente, case when p_ok then 'conexao_registrada' else 'troca_falhou' end, p_codigo)
$$;

-- ---------- 5. Permissões ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_vaga%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
revoke all on function bank_privado.vagas_uso(text, uuid), bank_privado.vaga_evento(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function bank_privado.vagas_uso(text, uuid), bank_privado.vaga_evento(uuid, uuid, text, text, text) to service_role;
-- O servidor lê/escreve as vagas só pelas funções; as tabelas ficam com o dono (postgres)
revoke all on bank_privado.cotas, bank_privado.cotas_pessoa, bank_privado.vagas, bank_privado.vagas_eventos from service_role;

notify pgrst, 'reload schema';
commit;
