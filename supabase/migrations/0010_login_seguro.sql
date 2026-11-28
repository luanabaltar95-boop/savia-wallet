-- =========================================================
-- Savia Wallet — login seguro por @ ou e-mail (parte 1: aditiva).
-- Não quebra a versão publicada: só ACRESCENTA. A função antiga
-- wallet_email_do_usuario continua até a 0011 (aplicar depois que
-- o novo app e a Edge Function "entrar" estiverem no ar).
--   · e-mail do @ só para o servidor (service_role), nunca no navegador
--   · contador de tentativas (proteção contra robôs), só servidor
--   · perfil criado junto com o usuário (funciona com "Confirm email")
--   · privacidade: escolho se me encontram pelo @
-- Pode rodar mais de uma vez. Não apaga dados.
-- =========================================================

-- 1) Resolver @ → e-mail: só o servidor
create or replace function public.wallet_email_para_login(p_usuario text)
returns text language sql stable security definer set search_path = public, auth as $$
  select u.email from public.wallet_perfis p join auth.users u on u.id = p.user_id
  where p.usuario = lower(trim(leading '@' from p_usuario)) limit 1;
$$;
revoke execute on function public.wallet_email_para_login(text) from public, anon, authenticated;
grant execute on function public.wallet_email_para_login(text) to service_role;

-- 2) Tentativas de login/recuperação (chaves já chegam com hash; nada de e-mail, @ ou IP em claro)
create table if not exists public.wallet_login_tentativas (
  id bigint generated always as identity primary key,
  chave text not null,          -- "id:<sha256>" ou "ip:<sha256>"
  acao text not null,           -- entrar | recuperar | disponivel
  ok boolean,
  em timestamptz not null default now()
);
create index if not exists wallet_login_tentativas_chave_em on public.wallet_login_tentativas (chave, em);
alter table public.wallet_login_tentativas enable row level security;
revoke all on public.wallet_login_tentativas from public, anon, authenticated;
grant select, insert, delete on public.wallet_login_tentativas to service_role;

-- Pode tentar? Conta falhas recentes por chave. Registra a tentativa.
create or replace function public.wallet_login_permitido(p_chaves text[], p_acao text, p_limites int[], p_janela_min int default 15)
returns boolean language plpgsql security definer set search_path = public as $$
declare i int; n int;
begin
  delete from public.wallet_login_tentativas where em < now() - interval '1 day';
  for i in 1 .. coalesce(array_length(p_chaves, 1), 0) loop
    select count(*) into n from public.wallet_login_tentativas
      where chave = p_chaves[i] and acao = p_acao and coalesce(ok, false) = false and em > now() - make_interval(mins => p_janela_min);
    if n >= p_limites[i] then return false; end if;
  end loop;
  return true;
end $$;
create or replace function public.wallet_login_registrar(p_chaves text[], p_acao text, p_ok boolean)
returns void language sql security definer set search_path = public as $$
  insert into public.wallet_login_tentativas (chave, acao, ok) select unnest(p_chaves), p_acao, p_ok;
$$;
revoke execute on function public.wallet_login_permitido(text[], text, int[], int) from public, anon, authenticated;
revoke execute on function public.wallet_login_registrar(text[], text, boolean) from public, anon, authenticated;
grant execute on function public.wallet_login_permitido(text[], text, int[], int) to service_role;
grant execute on function public.wallet_login_registrar(text[], text, boolean) to service_role;

-- 3) Perfil nasce junto com o usuário (o @ vem do cadastro). Se o @ já existir, não cria.
create or replace function public.wallet_novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(leading '@' from coalesce(new.raw_user_meta_data->>'usuario', '')));
begin
  if v ~ '^[a-z0-9_.]{3,30}$' then
    insert into public.wallet_perfis (user_id, usuario) values (new.id, v) on conflict do nothing;
  end if;
  return new;
exception when others then return new; -- nunca impede o cadastro
end $$;
drop trigger if exists wallet_novo_usuario on auth.users;
create trigger wallet_novo_usuario after insert on auth.users for each row execute function public.wallet_novo_usuario();

-- 4) Privacidade do @: posso escolher não ser encontrada por quem não está conectado
alter table public.wallet_perfis add column if not exists encontravel boolean not null default true;
drop policy if exists "perfil: atualizar o meu" on public.wallet_perfis;
create policy "perfil: atualizar o meu" on public.wallet_perfis for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.wallet_perfis from authenticated;
grant update (encontravel) on public.wallet_perfis to authenticated;

create or replace function public.wallet_buscar_usuario(p_usuario text)
returns table (user_id uuid, usuario text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.usuario from public.wallet_perfis p
  where p.usuario = lower(trim(leading '@' from p_usuario))
    and auth.uid() is not null
    and (p.encontravel or exists (select 1 from public.wallet_conexoes c
         where (c.de = auth.uid() and c.para = p.user_id) or (c.para = auth.uid() and c.de = p.user_id)))
  limit 1;
$$;
revoke execute on function public.wallet_buscar_usuario(text) from public, anon;
grant execute on function public.wallet_buscar_usuario(text) to authenticated;

notify pgrst, 'reload schema';
