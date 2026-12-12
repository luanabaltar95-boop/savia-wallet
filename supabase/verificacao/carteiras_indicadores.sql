-- Indicadores de integridade das carteiras (SÓ LEITURA, sem dados pessoais): contagens e impressões digitais.
-- Rodar antes e depois de qualquer migração e comparar. Não mostra ids, nomes nem valores.
begin transaction read only;
select
  (select count(*) from public.wallet_carteiras) as carteiras,
  (select count(*) from public.wallet_perfis) as perfis,
  (select md5(string_agg(user_id::text || dados::text, '|' order by user_id)) from public.wallet_carteiras) as impressao_dados,
  (select sum(length(dados::text)) from public.wallet_carteiras) as tamanho_total,
  (select sum((select count(*) from jsonb_object_keys(dados))) from public.wallet_carteiras) as chaves_topo,
  (select max(updated_at) from public.wallet_carteiras) as ultima_gravacao,
  (select count(*) from savia_copias.wallet_carteiras_antes_0012) as copia_linhas;
rollback;
