-- =========================================================
-- Savia Wallet — login seguro (parte 2). APLICAR SÓ DEPOIS de:
--   1) Edge Function "entrar" publicada e testada
--   2) app novo (que entra pela função) publicado em produção
-- Fecha as consultas públicas que ligavam @ a e-mail e permitiam
-- testar @ sem limite. O app antigo para de entrar por @ depois disto.
-- Pode rodar mais de uma vez. Não apaga dados.
-- Tudo numa transação.
-- =========================================================
begin;
revoke execute on function public.wallet_email_do_usuario(text) from public, anon, authenticated;
revoke execute on function public.wallet_usuario_livre(text) from public, anon, authenticated;
grant execute on function public.wallet_email_do_usuario(text) to service_role;
grant execute on function public.wallet_usuario_livre(text) to service_role;
notify pgrst, 'reload schema';
commit;
