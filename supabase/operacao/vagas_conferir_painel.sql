-- Conferência com o painel da Plaid (Overview → "X/10 connections used"). Troque N pelo número X do painel.
-- O servidor passa a usar o MAIOR entre a conta local e o painel. Não apaga nada.
begin;
update bank_privado.cotas set itens_painel = N, conferido_em = now(), atualizado_em = now() where ambiente = 'production';
commit;
select itens_painel, conferido_em, (bank_privado.vagas_uso('production'))->>'efetivo' as uso_efetivo from bank_privado.cotas where ambiente = 'production';
