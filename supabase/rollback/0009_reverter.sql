-- Desfaz a 0009 (volta exatamente às permissões da 0006). Só usar se a 0009
-- quebrar algo em produção. Não mexe em dados.
grant update on public.wallet_conexoes to authenticated;
drop policy if exists "conexao: aceitar" on public.wallet_conexoes;
create policy "conexao: aceitar" on public.wallet_conexoes for update to authenticated
  using (para = auth.uid()) with check (para = auth.uid());
grant update on public.wallet_compartilhados to authenticated;
grant execute on function public.wallet_buscar_usuario(text) to public;
grant execute on function public.wallet_minhas_conexoes() to public;
grant execute on function public.wallet_reivindicar() to public;
grant execute on function public.wallet_conectados(uuid, uuid) to public;
notify pgrst, 'reload schema';
