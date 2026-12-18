-- Reverter a 0017 (só com decisão da dona). Atenção: apaga o histórico de vagas e os limites.
-- Antes de reverter em produção, anote o resultado de supabase/operacao/vagas_situacao.sql.
-- Sem a 0017, a função "banco" publicada com o controle de vagas recusa criar conexões novas (falha fechada).
begin;
drop function if exists public.bank_srv_vaga_resultado(uuid, uuid, text, boolean, text);
drop function if exists public.bank_srv_vaga_consumir(uuid, uuid, text);
drop function if exists public.bank_srv_vaga_cancelar(uuid, uuid, text);
drop function if exists public.bank_srv_vaga_link(uuid, uuid, timestamptz);
drop function if exists public.bank_srv_vaga_link(uuid, uuid, timestamptz, text, text);
drop function if exists public.bank_srv_vagas_pendentes(uuid, text);
drop function if exists public.bank_srv_vaga_por_link(text, text);
drop function if exists public.bank_srv_vaga_reservar(uuid, text);
drop function if exists bank_privado.vagas_uso(text, uuid);
drop function if exists bank_privado.vaga_evento(uuid, uuid, text, text, text);
drop table if exists bank_privado.vagas_eventos;
drop table if exists bank_privado.vagas;
drop table if exists bank_privado.cotas_pessoa;
drop table if exists bank_privado.cotas;
drop function if exists bank_privado.vaga_protegida();
drop function if exists bank_privado.evento_imutavel();
notify pgrst, 'reload schema';
commit;
