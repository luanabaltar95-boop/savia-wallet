-- 0017 — verificação ANTES (só leitura). Esperado: ok = true em todas.
select item, esperado, atual, esperado = atual as ok from (values
  ('0016 aplicada (liberações existem)', 'true', (to_regclass('bank_privado.liberacoes') is not null)::text),
  ('0017 ainda não aplicada: sem vagas', 'false', (to_regclass('bank_privado.vagas') is not null)::text),
  ('conexões existentes (informativo)', (select count(*) from public.bank_conexoes)::text, (select count(*) from public.bank_conexoes)::text),
  ('liberações existentes (informativo)', (select count(*) from bank_privado.liberacoes)::text, (select count(*) from bank_privado.liberacoes)::text)
) v(item, esperado, atual);
