-- Reverter a 0015 (só no TESTE e só se necessário). Conciliações com os tipos novos são
-- marcadas como desfeitas antes (histórico preservado), para as checagens antigas voltarem.
begin;
drop trigger if exists bank_conciliacao_herdada on public.bank_conciliacoes;
drop function if exists bank_privado.conciliacao_herdada();
update public.bank_conciliacoes set desfeita_em = coalesce(desfeita_em, now())
  where tipo in ('pagamento_processando', 'pagamento_confirmado', 'pagamento_cartao_devolvido', 'reembolso_compra', 'estorno_comercial', 'transferencia_revertida', 'pendente_removida', 'transacao_cancelada')
     or alvo_tipo = 'transferencia';
-- Os tipos novos ficam guardados como "ignorada" + o tipo original nas operações (rastro)
update public.bank_conciliacoes set operacoes = array_append(operacoes, 'tipo_original:' || tipo), tipo = 'ignorada', alvo_tipo = null, alvo_id = null, alvo_periodo = null
  where tipo in ('pagamento_processando', 'pagamento_confirmado', 'pagamento_cartao_devolvido', 'reembolso_compra', 'estorno_comercial', 'transferencia_revertida', 'pendente_removida', 'transacao_cancelada')
     or alvo_tipo = 'transferencia';
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_tipo_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_tipo_check check (tipo in ('entrada', 'pagamento_conta', 'pagamento_fatura', 'transferencia_interna', 'compra_cartao', 'gasto', 'ignorada'));
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_alvo_tipo_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_alvo_tipo_check check (alvo_tipo in ('entrada', 'conta', 'cartao', 'banco'));
drop index if exists public.bank_conciliacoes_alvo_unico;
create unique index if not exists bank_conciliacoes_alvo_unico on public.bank_conciliacoes (user_id, alvo_tipo, alvo_id, alvo_periodo)
  where desfeita_em is null and alvo_id is not null and alvo_periodo is not null and alvo_tipo in ('entrada', 'conta');
create or replace function public.bank_conciliar(p_transacao uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  if not exists (select 1 from public.bank_transacoes where id = p_transacao and user_id = eu and removida_em is null and not pendente) then
    raise exception 'transação não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (eu, p_transacao, 'pessoa', p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  update public.bank_transacoes set revisar = false, atualizada_em = now() where id = p_transacao;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'conciliou', jsonb_build_object('conciliacao', novo, 'por', 'pessoa'));
  return novo;
end $$;
revoke all on function public.bank_conciliar(uuid, text, text, text, text, text[]) from public, anon;
grant execute on function public.bank_conciliar(uuid, text, text, text, text, text[]) to authenticated;
commit;
