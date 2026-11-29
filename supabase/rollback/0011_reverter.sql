-- Desfaz a 0011 (reabre o login antigo por @). Usar só se o login novo falhar.
grant execute on function public.wallet_email_do_usuario(text) to anon, authenticated;
grant execute on function public.wallet_usuario_livre(text) to anon, authenticated;
notify pgrst, 'reload schema';
