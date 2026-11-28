-- Desfaz a 0010. Não apaga a tabela de tentativas nem a coluna "encontravel"
-- (ficam sem uso); só tira gatilho, funções novas e volta a busca antiga.
drop trigger if exists wallet_novo_usuario on auth.users;
drop function if exists public.wallet_novo_usuario();
drop function if exists public.wallet_email_para_login(text);
drop function if exists public.wallet_login_permitido(text[], text, int[], int);
drop function if exists public.wallet_login_registrar(text[], text, boolean);
drop policy if exists "perfil: atualizar o meu" on public.wallet_perfis;
grant update on public.wallet_perfis to authenticated;
create or replace function public.wallet_buscar_usuario(p_usuario text)
returns table (user_id uuid, usuario text)
language sql stable security definer set search_path = public as $$
  select user_id, usuario from public.wallet_perfis where usuario = lower(trim(leading '@' from p_usuario)) limit 1;
$$;
notify pgrst, 'reload schema';
