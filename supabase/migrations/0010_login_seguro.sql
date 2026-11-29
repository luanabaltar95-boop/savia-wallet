-- =========================================================
-- Savia Wallet — 0010: login seguro por @ ou e-mail (parte 1, aditiva).
-- Não quebra a versão publicada: wallet_email_do_usuario e
-- wallet_usuario_livre continuam abertas até a 0011 (aplicar só depois
-- do app novo e da Edge Function "entrar" estarem no ar).
--
--   1. Funções SECURITY DEFINER revisadas: search_path vazio, nomes
--      qualificados, EXECUTE só para quem precisa.
--   2. @ → e-mail só para o servidor (service_role).
--   3. Limite de tentativas ATÔMICO: verificar e reservar na mesma
--      transação, com trava por chave (sem corrida entre pedidos simultâneos).
--   4. Perfil nasce junto com o usuário; @ de outra pessoa cancela o
--      cadastro (sem conta sem perfil); cadastro sem @ válido pode ser
--      completado depois (wallet_completar_perfil).
--   5. Privacidade: quem desligou "encontrável" só é achado por conexões ACEITAS.
--
-- Tudo numa transação: ou aplica inteira, ou nada muda.
-- Pode rodar mais de uma vez. Não apaga dados.
-- =========================================================
begin;

-- ---------- Funções antigas (0001/0003/0006): mesma regra, search_path seguro ----------
create or replace function public.wallet_usuario_livre(p_usuario text)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.wallet_perfis p
    where p.usuario = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@')));
$$;
revoke all on function public.wallet_usuario_livre(text) from public;
grant execute on function public.wallet_usuario_livre(text) to anon, authenticated, service_role; -- compatibilidade até a 0011

create or replace function public.wallet_email_do_usuario(p_usuario text)
returns text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.wallet_perfis p join auth.users u on u.id = p.user_id
  where p.usuario = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@')) limit 1;
$$;
revoke all on function public.wallet_email_do_usuario(text) from public;
grant execute on function public.wallet_email_do_usuario(text) to anon, authenticated, service_role; -- compatibilidade até a 0011

create or replace function public.wallet_reivindicar()
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_usuario text; v_dados jsonb;
begin
  select p.usuario into v_usuario from public.wallet_perfis p where p.user_id = auth.uid();
  if v_usuario is null then return false; end if;
  delete from public.wallet_importacoes i where i.usuario = v_usuario returning i.dados into v_dados;
  if v_dados is null then return false; end if;
  insert into public.wallet_carteiras (user_id, dados, updated_at) values (auth.uid(), v_dados, pg_catalog.now())
  on conflict (user_id) do update set dados = excluded.dados, updated_at = pg_catalog.now();
  return true;
end $$;
revoke all on function public.wallet_reivindicar() from public, anon;
grant execute on function public.wallet_reivindicar() to authenticated;

create or replace function public.wallet_conectados(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wallet_conexoes c
    where c.status = 'aceita' and ((c.de = a and c.para = b) or (c.de = b and c.para = a)));
$$;
revoke all on function public.wallet_conectados(uuid, uuid) from public, anon;
grant execute on function public.wallet_conectados(uuid, uuid) to authenticated;

create or replace function public.wallet_minhas_conexoes()
returns table (id uuid, outro uuid, usuario text, status text, enviada boolean)
language sql stable security definer set search_path = '' as $$
  select c.id,
         case when c.de = auth.uid() then c.para else c.de end,
         p.usuario, c.status, c.de = auth.uid()
  from public.wallet_conexoes c
  join public.wallet_perfis p on p.user_id = case when c.de = auth.uid() then c.para else c.de end
  where auth.uid() in (c.de, c.para)
  order by c.criado_em;
$$;
revoke all on function public.wallet_minhas_conexoes() from public, anon;
grant execute on function public.wallet_minhas_conexoes() to authenticated;

-- ---------- Privacidade do @ ----------
alter table public.wallet_perfis add column if not exists encontravel boolean not null default true;

-- Busca por @: só para quem entrou; devolve id e @ (nunca e-mail).
-- Quem desligou "encontrável" só é achado por quem já tem conexão ACEITA (pedido pendente não conta).
create or replace function public.wallet_buscar_usuario(p_usuario text)
returns table (user_id uuid, usuario text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.usuario from public.wallet_perfis p
  where p.usuario = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@'))
    and auth.uid() is not null
    and (p.encontravel
         or p.user_id = auth.uid()
         or exists (select 1 from public.wallet_conexoes c
                    where c.status = 'aceita'
                      and ((c.de = auth.uid() and c.para = p.user_id) or (c.para = auth.uid() and c.de = p.user_id))))
  limit 1;
$$;
revoke all on function public.wallet_buscar_usuario(text) from public, anon;
grant execute on function public.wallet_buscar_usuario(text) to authenticated;

-- Cada um muda só a própria privacidade; o @ não muda por aqui.
-- (O app publicado nunca faz UPDATE em wallet_perfis: só INSERT e SELECT.)
drop policy if exists "perfil: atualizar o meu" on public.wallet_perfis;
create policy "perfil: atualizar o meu" on public.wallet_perfis for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.wallet_perfis from authenticated, anon;
grant update (encontravel) on public.wallet_perfis to authenticated;

-- ---------- @ → e-mail: só o servidor ----------
create or replace function public.wallet_email_para_login(p_usuario text)
returns text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.wallet_perfis p join auth.users u on u.id = p.user_id
  where p.usuario = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@')) limit 1;
$$;
revoke all on function public.wallet_email_para_login(text) from public, anon, authenticated;
grant execute on function public.wallet_email_para_login(text) to service_role;

-- ---------- Limite de tentativas (atômico) ----------
-- As chaves chegam como HMAC (segredo só do servidor): nada de e-mail, @ ou IP em claro.
create table if not exists public.wallet_login_tentativas (
  id bigint generated always as identity primary key,
  chave text not null,
  acao text not null,
  ok boolean,               -- null = em andamento (conta como falha até concluir)
  em timestamptz not null default now()
);
create index if not exists wallet_login_tentativas_chave_em on public.wallet_login_tentativas (chave, acao, em);
alter table public.wallet_login_tentativas enable row level security;
revoke all on public.wallet_login_tentativas from public, anon, authenticated;
grant select, insert, update, delete on public.wallet_login_tentativas to service_role;

-- Versão anterior (não aplicada em produção) era em dois passos: some.
drop function if exists public.wallet_login_permitido(text[], text, int[], int);
drop function if exists public.wallet_login_registrar(text[], text, boolean);

-- Verifica E reserva numa só transação. Trava cada chave (ordem fixa, sem
-- impasse) até o fim da transação: pedidos simultâneos da mesma chave
-- passam um de cada vez, então o limite nunca é ultrapassado.
-- Devolve os ids reservados, ou NULL se alguma chave passou do limite.
create or replace function public.wallet_login_tentar(p_chaves text[], p_acao text, p_limites int[], p_janela_min int default 15)
returns bigint[] language plpgsql volatile security definer set search_path = '' as $$
declare i int; n bigint; k text; ids bigint[];
begin
  if coalesce(pg_catalog.array_length(p_chaves, 1), 0) = 0
     or pg_catalog.array_length(p_chaves, 1) <> coalesce(pg_catalog.array_length(p_limites, 1), 0)
     or p_acao is null or p_janela_min is null or p_janela_min < 1 then
    raise exception 'parametros invalidos' using errcode = '22023';
  end if;
  for k in select distinct x from pg_catalog.unnest(p_chaves) as x order by 1 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wallet_login|' || p_acao || '|' || k, 0));
  end loop;
  delete from public.wallet_login_tentativas t where t.em < pg_catalog.now() - interval '1 day';
  for i in 1 .. pg_catalog.array_length(p_chaves, 1) loop
    if p_limites[i] is null then continue; end if;
    select count(*) into n from public.wallet_login_tentativas t
      where t.chave = p_chaves[i] and t.acao = p_acao and t.ok is not true
        and t.em > pg_catalog.now() - pg_catalog.make_interval(mins => p_janela_min);
    if n >= p_limites[i] then return null; end if;
  end loop;
  with novos as (
    insert into public.wallet_login_tentativas (chave, acao, ok)
    select x, p_acao, null from pg_catalog.unnest(p_chaves) as x
    returning id
  ) select pg_catalog.array_agg(id) into ids from novos;
  return ids;
end $$;
revoke all on function public.wallet_login_tentar(text[], text, int[], int) from public, anon, authenticated;
grant execute on function public.wallet_login_tentar(text[], text, int[], int) to service_role;

-- Fecha a tentativa reservada: true (deu certo, não conta) ou false (falha).
-- Se a função cair antes de concluir, a reserva continua contando como falha.
create or replace function public.wallet_login_concluir(p_ids bigint[], p_ok boolean)
returns void language sql volatile security definer set search_path = '' as $$
  update public.wallet_login_tentativas t set ok = coalesce(p_ok, false) where t.id = any (p_ids) and t.ok is null;
$$;
revoke all on function public.wallet_login_concluir(bigint[], boolean) from public, anon, authenticated;
grant execute on function public.wallet_login_concluir(bigint[], boolean) to service_role;

-- ---------- Perfil junto com o usuário ----------
-- @ válido nos dados do cadastro → cria o perfil na mesma transação do usuário.
-- @ já é de outra pessoa → o cadastro inteiro é cancelado (nunca fica conta sem perfil por conflito).
-- Sem @ válido (ex.: cadastro antigo) → conta criada sem perfil; completa depois com wallet_completar_perfil.
-- Qualquer outro erro também cancela o cadastro (nada é engolido).
create or replace function public.wallet_novo_usuario()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v text := pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'usuario', '')), '@'));
begin
  if v !~ '^[a-z0-9._]{3,30}$' then
    return new;
  end if;
  insert into public.wallet_perfis (user_id, usuario) values (new.id, v)
  on conflict (user_id) do nothing;
  return new;
exception when unique_violation then
  raise exception 'wallet_usuario_em_uso' using errcode = '23505', hint = 'Escolha outro @.';
end $$;
revoke all on function public.wallet_novo_usuario() from public, anon, authenticated;
drop trigger if exists wallet_novo_usuario on auth.users;
create trigger wallet_novo_usuario after insert on auth.users for each row execute function public.wallet_novo_usuario();

-- Recuperação de cadastro incompleto: quem entrou e ainda não tem perfil escolhe o @.
-- Resposta: ok | ja_tem | invalido | em_uso
create or replace function public.wallet_completar_perfil(p_usuario text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v text := pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@'));
        eu uuid := auth.uid();
begin
  if eu is null then raise exception 'nao autenticado' using errcode = '28000'; end if;
  if exists (select 1 from public.wallet_perfis p where p.user_id = eu) then return 'ja_tem'; end if;
  if v !~ '^[a-z0-9._]{3,30}$' then return 'invalido'; end if;
  begin
    insert into public.wallet_perfis (user_id, usuario) values (eu, v);
  exception when unique_violation then
    if exists (select 1 from public.wallet_perfis p where p.user_id = eu) then return 'ja_tem'; end if;
    return 'em_uso';
  end;
  return 'ok';
end $$;
revoke all on function public.wallet_completar_perfil(text) from public, anon;
grant execute on function public.wallet_completar_perfil(text) to authenticated;

notify pgrst, 'reload schema';
commit;
