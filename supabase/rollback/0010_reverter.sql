-- Desfaz a 0010 sem reabrir nenhuma falha corrigida pela 0009 e sem apagar dados.
-- Mantém (sem uso) a tabela wallet_login_tentativas e a coluna encontravel.
-- As funções antigas voltam à regra da 0006/0003/0001, com search_path seguro
-- e as permissões que já tinham depois da 0009.
begin;
drop trigger if exists wallet_novo_usuario on auth.users;
drop function if exists public.wallet_novo_usuario();
drop function if exists public.wallet_completar_perfil(text);
drop function if exists public.wallet_email_para_login(text);
drop function if exists public.wallet_login_tentar(text[], text, int[], int);
drop function if exists public.wallet_login_concluir(bigint[], boolean);
drop policy if exists "perfil: atualizar o meu" on public.wallet_perfis;
-- Volta ao estado anterior: tabela com UPDATE liberado, mas sem política de UPDATE (a RLS bloqueia)
grant update on public.wallet_perfis to authenticated;
create or replace function public.wallet_buscar_usuario(p_usuario text)
returns table (user_id uuid, usuario text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.usuario from public.wallet_perfis p
  where p.usuario = pg_catalog.lower(pg_catalog.ltrim(pg_catalog.btrim(coalesce(p_usuario, '')), '@')) limit 1;
$$;
revoke all on function public.wallet_buscar_usuario(text) from public, anon;
grant execute on function public.wallet_buscar_usuario(text) to authenticated;
notify pgrst, 'reload schema';
commit;
