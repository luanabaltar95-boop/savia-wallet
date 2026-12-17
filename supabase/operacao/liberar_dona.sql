-- SÓ COM AUTORIZAÇÃO ESPECÍFICA DA DONA. Libera o Bank Connect para UMA conta (a dela), por @.
-- Não liga nada para mais ninguém. Reexecutável. Não toca em carteiras.
-- Troque DONO pelo @ (sem o "@"), confira a linha de baixo e só então rode.
begin;
insert into bank_privado.liberacoes (user_id, observacao)
  select p.user_id, 'dona — B6.5' from public.wallet_perfis p where p.usuario = lower('DONO')
  on conflict (user_id) do nothing;
commit;
-- Conferência: exatamente 1 liberada, e é a do @ informado.
select (select count(*) from bank_privado.liberacoes) as liberadas,
       exists (select 1 from bank_privado.liberacoes l join public.wallet_perfis p on p.user_id = l.user_id where p.usuario = lower('DONO')) as e_a_dona;
