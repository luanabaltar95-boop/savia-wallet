-- Interruptor: nenhuma conexão NOVA em produção (as existentes continuam). Reexecutável.
begin;
update bank_privado.cotas set limite_global = 0, atualizado_em = now(), observacao = 'bloqueado pela dona' where ambiente = 'production';
commit;
select limite_global from bank_privado.cotas where ambiente = 'production'; -- esperado: 0
