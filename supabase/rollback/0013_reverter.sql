-- Desfaz a 0013 (Bank Connect). NÃO toca em wallet_carteiras nem em nenhuma tabela anterior.
-- Apaga as tabelas bank_* e os segredos: só usar enquanto não houver conexão real (fase de teste),
-- ou depois de revogar todas as conexões na Plaid (/item/remove) e com decisão da dona.
begin;
drop function if exists public.bank_vincular_conta(uuid, text, text);
drop function if exists public.bank_conciliar(uuid, text, text, text, text, text[]);
drop function if exists public.bank_desfazer_conciliacao(uuid);
drop function if exists public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean);
drop function if exists public.bank_ativar_regra(uuid, boolean);
drop function if exists public.bank_desconectar(uuid, boolean);
drop schema if exists bank_privado cascade;   -- segredos, webhooks e funções do servidor
drop table if exists public.bank_eventos, public.bank_conciliacoes, public.bank_regras, public.bank_passivos,
  public.bank_transacoes, public.bank_contas, public.bank_conexoes;
notify pgrst, 'reload schema';
commit;
