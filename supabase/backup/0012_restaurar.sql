-- SÓ COM DECISÃO DA DONA DO PROJETO. Não faz parte do caminho normal nem do rollback.
-- Restaura o conteúdo (dados) das carteiras a partir da cópia feita antes da 0012.
-- Atenção: desfaz qualquer alteração feita nas carteiras depois da cópia.
-- Não apaga carteiras criadas depois da cópia; não mexe em permissões.
begin;
update public.wallet_carteiras c set dados = k.dados, updated_at = now()
  from savia_copias.wallet_carteiras_antes_0012 k where k.user_id = c.user_id and c.dados is distinct from k.dados;
commit;
