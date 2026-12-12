-- Reverter a 0016 (só se necessário). Histórico preservado: as colunas de rastreio saem, as linhas ficam.
-- A liberação some = Bank Connect volta a ficar indisponível para todos (estado seguro).
begin;
drop function if exists public.bank_conciliar_por_regra(uuid, uuid, text, text[]);
drop function if exists public.bank_liberado();
drop function if exists public.bank_srv_liberado(uuid);
drop table if exists bank_privado.liberacoes;
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_regra_rastro_check;
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_desfeita_por_check;
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_origem_check;
alter table public.bank_conciliacoes drop column if exists corrige_id;
alter table public.bank_conciliacoes drop column if exists desfeita_por;
alter table public.bank_conciliacoes drop column if exists regra_autorizada_em;
alter table public.bank_conciliacoes drop column if exists origem;
-- Funções voltam à versão da 0015 (gatilho, conciliar) e da 0013 (desfazer, criar regra, por regra)
create or replace function bank_privado.conciliacao_herdada() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.transacao_id is distinct from old.transacao_id and old.tipo = 'pagamento_processando' then
    new.tipo := 'pagamento_confirmado';
    new.operacoes := array_append(new.operacoes, 'herdada_da_pendente');
  end if;
  return new;
end $$;
create or replace function public.bank_conciliar(p_transacao uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid; pend boolean;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  select pendente into pend from public.bank_transacoes where id = p_transacao and user_id = eu and removida_em is null;
  if not found then raise exception 'transação não encontrada' using errcode = 'P0002'; end if;
  if pend and p_tipo is distinct from 'pagamento_processando' then raise exception 'pendente só pode ser ligada como processando' using errcode = '22023'; end if;
  if not pend and p_tipo = 'pagamento_processando' then raise exception 'processando é só para pendente' using errcode = '22023'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (eu, p_transacao, 'pessoa', p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  update public.bank_transacoes set revisar = false, atualizada_em = now() where id = p_transacao;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'conciliou', jsonb_build_object('conciliacao', novo, 'por', 'pessoa', 'tipo', p_tipo));
  return novo;
end $$;
create or replace function public.bank_desfazer_conciliacao(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); n int;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  update public.bank_conciliacoes set desfeita_em = now() where id = p_id and user_id = eu and desfeita_em is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'conciliação não encontrada ou já desfeita' using errcode = 'P0002'; end if;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'desfez', jsonb_build_object('conciliacao', p_id));
end $$;
create or replace function public.bank_criar_regra(p_conta uuid, p_tipo text, p_alvo text, p_valor numeric, p_tolerancia numeric, p_moeda text,
  p_antes smallint default 3, p_depois smallint default 3, p_descricao text default null, p_autorizo boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  if p_autorizo is not true then raise exception 'regra precisa de autorização explícita' using errcode = '22023'; end if;
  if not exists (select 1 from public.bank_contas where id = p_conta and user_id = eu) then raise exception 'conta não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_regras (user_id, conta_id, tipo, alvo_id, valor, tolerancia, moeda, janela_antes, janela_depois, descricao_contem, autorizada_em)
    values (eu, p_conta, p_tipo, p_alvo, p_valor, p_tolerancia, upper(p_moeda), p_antes, p_depois, nullif(lower(trim(p_descricao)), ''), now())
    returning id into novo;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'regra_criada', jsonb_build_object('regra', novo));
  return novo;
end $$;
create or replace function bank_privado.conciliar_por_regra(p_transacao uuid, p_regra uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare r record; novo uuid;
begin
  select g.id, g.user_id, g.versao, g.ativa into r from public.bank_regras g
    join public.bank_transacoes x on x.id = p_transacao and x.user_id = g.user_id and x.conta_id = g.conta_id and x.removida_em is null and not x.pendente
    where g.id = p_regra;
  if not found or not r.ativa then raise exception 'regra inativa ou de outra conta' using errcode = 'P0002'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, regra_id, regra_versao, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (r.user_id, p_transacao, 'regra', r.id, r.versao, p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (r.user_id, 'conciliou', jsonb_build_object('conciliacao', novo, 'por', 'regra', 'regra', r.id, 'versao', r.versao));
  return novo;
end $$;
revoke all on function public.bank_conciliar(uuid, text, text, text, text, text[]) from public, anon;
grant execute on function public.bank_conciliar(uuid, text, text, text, text, text[]) to authenticated;
revoke all on function public.bank_desfazer_conciliacao(uuid) from public, anon;
grant execute on function public.bank_desfazer_conciliacao(uuid) to authenticated;
revoke all on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) from public, anon;
grant execute on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) to authenticated;
revoke all on function bank_privado.conciliar_por_regra(uuid, uuid, text, text, text, text, text[]) from public, anon, authenticated;
commit;
