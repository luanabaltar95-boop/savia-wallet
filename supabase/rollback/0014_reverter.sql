-- Desfaz a 0014 (apoio às funções). Não toca em wallet_* nem nos dados bancários da 0013.
-- Antes: desligar as funções banco e banco-webhook (elas dependem destas funções).
begin;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_%' loop
    execute format('drop function %s', f.sig);
  end loop;
end $$;
drop function if exists bank_privado.limite(text, integer, integer);
drop function if exists bank_privado.salvar_passivos(uuid, jsonb);
drop table if exists bank_privado.limites;
drop function if exists bank_privado.trava_pegar(text, integer);
drop function if exists bank_privado.trava_renovar(text, uuid, integer);
drop function if exists bank_privado.trava_soltar(text, uuid, integer);
drop function if exists bank_privado.gravar_sync(text, uuid, timestamptz, uuid, jsonb, text, text, jsonb, jsonb, text[]);
drop function if exists bank_privado.sync_ok(uuid);
drop table if exists bank_privado.travas;
-- desconectar/registrar_conexao/marcar_status voltam a funcionar pela versão da 0013 se ela for reaplicada;
-- a coluna ambiente fica (sem perda de dado; inofensiva para a 0013).
notify pgrst, 'reload schema';
commit;
