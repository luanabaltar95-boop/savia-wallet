-- SÓ COM DECISÃO DA DONA DO PROJETO. Não faz parte do caminho normal nem da reversão das migrações
-- (as reversões 0016→0013 não tocam nas carteiras; isto é só para o caso de uma carteira ter sido alterada).
-- Restaura dados e versão das carteiras a partir de UMA cópia feita por bank_copia_antes.sql.
-- Troque COPIA pelo nome exato da cópia (ex.: wallet_carteiras_antes_bank_20261215_0300) antes de rodar.
-- Atenção: desfaz qualquer alteração feita nas carteiras depois da cópia. Não apaga nem cria carteiras.
begin;
update public.wallet_carteiras c set dados = k.dados, updated_at = now()
  from savia_copias."COPIA" k where k.user_id = c.user_id and c.dados is distinct from k.dados;
commit;
