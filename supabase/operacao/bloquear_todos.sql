-- Interruptor de emergência: tira a liberação de TODO MUNDO (o Bank Connect some para todos na hora).
-- Não apaga conexões nem dados bancários; não toca em carteiras. Reexecutável.
begin;
delete from bank_privado.liberacoes;
commit;
select count(*) as liberadas from bank_privado.liberacoes; -- esperado: 0
