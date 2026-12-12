-- Antes da 0011: colunas item, esperado, atual, ok. Sem dados pessoais. Somente leitura.
with c(item, esperado, atual) as (values
  ('0010 aplicada (login pela função: wallet_email_para_login só do servidor)', 'false', has_function_privilege('anon', 'public.wallet_email_para_login(text)', 'execute')::text),
  ('0011 ainda não aplicada: anônimo ainda consulta @ → e-mail', 'true', has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'execute')::text),
  ('0011 ainda não aplicada: anônimo ainda consulta @ livre', 'true', has_function_privilege('anon', 'public.wallet_usuario_livre(text)', 'execute')::text)
)
select item, esperado, atual, esperado is not distinct from atual as ok from c;
