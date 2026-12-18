-- =========================================================
-- 0015 — Bank Connect B5: conciliação com os estados de pagamento da PE-003.
-- Aditiva e reexecutável. Não apaga dados, não mexe em wallet_*, não muda permissões.
--  · novos tipos de conciliação: pagamento processando/confirmado, pagamento devolvido,
--    reembolso de compra, estorno comercial, transferência revertida, pendente removida,
--    transação cancelada;
--  · alvo "transferencia" (transferência revertida);
--  · pendente pode ser ligada SÓ como "pagamento_processando" (protege o dinheiro;
--    nada vira pago antes de o banco confirmar);
--  · a ligação da pendente não conta como "alvo já conciliado": a confirmada que herda
--    a mesma ligação pode conciliar o mesmo alvo do período.
-- Ordem no projeto de TESTE: verificacao/0015_antes → esta → verificacao/0015_depois.
-- Produção só na B6, com aprovação.
-- =========================================================
begin;

alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_tipo_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_tipo_check check (tipo in (
  'entrada', 'pagamento_conta', 'pagamento_fatura', 'transferencia_interna', 'compra_cartao', 'gasto', 'ignorada',
  'pagamento_processando', 'pagamento_confirmado', 'pagamento_cartao_devolvido', 'reembolso_compra',
  'estorno_comercial', 'transferencia_revertida', 'pendente_removida', 'transacao_cancelada'));

alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_alvo_tipo_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_alvo_tipo_check
  check (alvo_tipo in ('entrada', 'conta', 'cartao', 'banco', 'transferencia'));

-- Um alvo de período: uma conciliação válida — exceto a ligação da pendente (a confirmada herda)
drop index if exists public.bank_conciliacoes_alvo_unico;
create unique index if not exists bank_conciliacoes_alvo_unico on public.bank_conciliacoes (user_id, alvo_tipo, alvo_id, alvo_periodo)
  where desfeita_em is null and alvo_id is not null and alvo_periodo is not null and alvo_tipo in ('entrada', 'conta')
    and tipo <> 'pagamento_processando';

create or replace function public.bank_conciliar(p_transacao uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid; pend boolean;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  select pendente into pend from public.bank_transacoes where id = p_transacao and user_id = eu and removida_em is null;
  if not found then raise exception 'transação não encontrada' using errcode = 'P0002'; end if;
  -- Pendente: só a ligação "processando" (nunca pago, devolução ou gasto antes de o banco confirmar)
  if pend and p_tipo is distinct from 'pagamento_processando' then raise exception 'pendente só pode ser ligada como processando' using errcode = '22023'; end if;
  if not pend and p_tipo = 'pagamento_processando' then raise exception 'processando é só para pendente' using errcode = '22023'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (eu, p_transacao, 'pessoa', p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  update public.bank_transacoes set revisar = false, atualizada_em = now() where id = p_transacao;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'conciliou', jsonb_build_object('conciliacao', novo, 'por', 'pessoa', 'tipo', p_tipo));
  return novo;
end $$;
-- Quando o banco confirma a pendente, a sincronização (aplicar_lote) passa a conciliação para a
-- confirmada. A ligação "processando" vira "confirmado" nessa hora: um registro só, com rastro.
create or replace function bank_privado.conciliacao_herdada() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.transacao_id is distinct from old.transacao_id and old.tipo = 'pagamento_processando' then
    new.tipo := 'pagamento_confirmado';
    new.operacoes := array_append(new.operacoes, 'herdada_da_pendente');
  end if;
  return new;
end $$;
revoke all on function bank_privado.conciliacao_herdada() from public, anon, authenticated;
drop trigger if exists bank_conciliacao_herdada on public.bank_conciliacoes;
create trigger bank_conciliacao_herdada before update of transacao_id on public.bank_conciliacoes
  for each row execute function bank_privado.conciliacao_herdada();

revoke all on function public.bank_conciliar(uuid, text, text, text, text, text[]) from public, anon;
grant execute on function public.bank_conciliar(uuid, text, text, text, text, text[]) to authenticated;

commit;
