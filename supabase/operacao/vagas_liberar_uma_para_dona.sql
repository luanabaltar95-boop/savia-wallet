-- SÓ COM AUTORIZAÇÃO ESPECÍFICA DA DONA. Produção: 1 nova conexão no total, só para a conta do @ informado.
-- Troque DONO pelo @ (sem "@"). Reexecutável. Não libera ninguém para o Bank Connect (isso é liberar_dona.sql).
begin;
update bank_privado.cotas set limite_global = 1, limite_pessoa_padrao = 0, atualizado_em = now(), observacao = 'B6.5: uma conexão, só a dona'
  where ambiente = 'production';
insert into bank_privado.cotas_pessoa (user_id, ambiente, limite)
  select p.user_id, 'production', 1 from public.wallet_perfis p where p.usuario = lower('DONO')
  on conflict (user_id, ambiente) do update set limite = 1, atualizado_em = now();
commit;
select limite_global, limite_pessoa_padrao,
       (select count(*) from bank_privado.cotas_pessoa where ambiente = 'production') as excecoes,
       exists (select 1 from bank_privado.cotas_pessoa k join public.wallet_perfis p on p.user_id = k.user_id where p.usuario = lower('DONO') and k.ambiente = 'production' and k.limite = 1) as e_a_dona
from bank_privado.cotas where ambiente = 'production';
-- Esperado: 1 | 0 | 1 | true
