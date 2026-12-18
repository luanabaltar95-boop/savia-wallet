-- 0018 — verificação ANTES (só leitura). Esperado: ok = true em todas.
select item, esperado, atual, esperado = atual as ok from (values
  ('0017 aplicada (controle de vagas existe)', 'true', exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'bank_privado' and c.relname = 'vagas')::text),
  ('pedidos de sincronização ainda não existem', 'false', exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'bank_privado' and c.relname = 'sync_pendentes')::text),
  ('nenhuma trava presa agora', '0', (select count(*) from bank_privado.travas where ate > now())::text),
  ('wallet_carteiras com RLS', 'true', (select relrowsecurity from pg_class where oid = 'public.wallet_carteiras'::regclass)::text)
) v(item, esperado, atual);
