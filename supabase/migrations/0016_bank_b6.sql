-- =========================================================
-- 0016 — Bank Connect B6.2 / B6.4 (só ACRESCENTA; reexecutável; uma transação)
-- 1) Rastreabilidade das decisões no SERVIDOR (não depende do que o navegador diz):
--    origem = manual · regra · sincronizacao · correcao; desfeita_por = manual · correcao · sincronizacao.
--    Decisão por regra só pela função bank_conciliar_por_regra, que confere NO BANCO a regra
--    (dona, ativa, versão, autorização) e a transação (conta, moeda, sinal, valor, descrição, data).
-- 2) Regra exige trecho da descrição (nunca só pelo valor).
-- 3) Liberação do Bank Connect por pessoa (feature flag no servidor): sem linha, sem Bank Connect.
--    A função "banco" confere antes de qualquer ação; o app só mostra a seção para quem está liberado.
-- Não toca em wallet_*. Pré-requisito: 0013, 0014, 0015.
-- =========================================================
begin;

-- ---------- 1. Colunas de rastreio ----------
alter table public.bank_conciliacoes add column if not exists origem text;
alter table public.bank_conciliacoes add column if not exists regra_autorizada_em timestamptz;
alter table public.bank_conciliacoes add column if not exists corrige_id uuid references public.bank_conciliacoes(id) on delete set null;
alter table public.bank_conciliacoes add column if not exists desfeita_por text;

-- Histórico existente: o que já se sabe, sem inventar
update public.bank_conciliacoes set origem = case
    when por = 'regra' then 'regra'
    when 'herdada_da_pendente' = any (operacoes) then 'sincronizacao'
    else 'manual' end
  where origem is null;
update public.bank_conciliacoes set desfeita_por = 'manual' where desfeita_em is not null and desfeita_por is null;

alter table public.bank_conciliacoes alter column origem set default 'manual';
alter table public.bank_conciliacoes alter column origem set not null;
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_origem_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_origem_check check (origem in ('manual', 'regra', 'sincronizacao', 'correcao'));
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_desfeita_por_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_desfeita_por_check
  check ((desfeita_em is null and desfeita_por is null) or (desfeita_em is not null and desfeita_por in ('manual', 'correcao', 'sincronizacao')));
-- Regra: sempre com regra, versão e autorização gravadas pelo banco
alter table public.bank_conciliacoes drop constraint if exists bank_conciliacoes_regra_rastro_check;
alter table public.bank_conciliacoes add constraint bank_conciliacoes_regra_rastro_check
  check (origem <> 'regra' or (por = 'regra' and regra_versao is not null and regra_autorizada_em is not null)) not valid;
-- (not valid: regras antigas da 0013 não guardavam a autorização; as novas são conferidas)

-- O navegador só lê; nunca grava nessas colunas (as funções abaixo são o único caminho)
revoke insert, update, delete on public.bank_conciliacoes from anon, authenticated;

-- ---------- 2. Herança pendente → confirmada = sincronização bancária ----------
create or replace function bank_privado.conciliacao_herdada() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.transacao_id is distinct from old.transacao_id and old.tipo = 'pagamento_processando' then
    new.tipo := 'pagamento_confirmado';
    new.origem := 'sincronizacao';
    new.operacoes := array_append(new.operacoes, 'herdada_da_pendente');
  end if;
  return new;
end $$;
revoke all on function bank_privado.conciliacao_herdada() from public, anon, authenticated;

-- ---------- 3. Decisão manual (e correção: nova decisão depois de desfazer outra da mesma transação) ----------
create or replace function public.bank_conciliar(p_transacao uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid; pend boolean; anterior uuid;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  select pendente into pend from public.bank_transacoes where id = p_transacao and user_id = eu and removida_em is null;
  if not found then raise exception 'transação não encontrada' using errcode = 'P0002'; end if;
  if pend and p_tipo is distinct from 'pagamento_processando' then raise exception 'pendente só pode ser ligada como processando' using errcode = '22023'; end if;
  if not pend and p_tipo = 'pagamento_processando' then raise exception 'processando é só para pendente' using errcode = '22023'; end if;
  select id into anterior from public.bank_conciliacoes where transacao_id = p_transacao and user_id = eu and desfeita_em is not null order by desfeita_em desc limit 1;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, origem, corrige_id, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (eu, p_transacao, 'pessoa', case when anterior is null then 'manual' else 'correcao' end, anterior, p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  update public.bank_transacoes set revisar = false, atualizada_em = now() where id = p_transacao;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'conciliou',
    jsonb_build_object('conciliacao', novo, 'por', 'pessoa', 'origem', case when anterior is null then 'manual' else 'correcao' end, 'tipo', p_tipo));
  return novo;
end $$;

-- ---------- 4. Decisão automática por regra: o BANCO confere tudo ----------
create or replace function public.bank_conciliar_por_regra(p_transacao uuid, p_regra uuid, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); g record; x record; novo uuid; texto text; ini date;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  select * into g from public.bank_regras where id = p_regra and user_id = eu;
  if not found then raise exception 'regra não encontrada' using errcode = 'P0002'; end if;
  if not g.ativa then raise exception 'regra desligada' using errcode = '22023'; end if;
  if g.descricao_contem is null then raise exception 'regra sem descrição não automatiza' using errcode = '22023'; end if;
  select * into x from public.bank_transacoes where id = p_transacao and user_id = eu and removida_em is null;
  if not found then raise exception 'transação não encontrada' using errcode = 'P0002'; end if;
  if x.pendente then raise exception 'pendente não é conciliada por regra' using errcode = '22023'; end if;
  if x.conta_id <> g.conta_id then raise exception 'regra de outra conta' using errcode = '22023'; end if;
  if x.moeda is distinct from g.moeda then raise exception 'moeda diferente' using errcode = '22023'; end if;
  if (g.tipo = 'entrada' and x.valor <= 0) or (g.tipo = 'conta' and x.valor >= 0) then raise exception 'sentido do dinheiro diferente da regra' using errcode = '22023'; end if;
  if abs(abs(x.valor) - g.valor) > g.tolerancia then raise exception 'valor fora da tolerância' using errcode = '22023'; end if;
  texto := lower(coalesce(x.descricao, '') || ' ' || coalesce(x.estabelecimento, ''));
  if position(g.descricao_contem in texto) = 0 then raise exception 'descrição não confere' using errcode = '22023'; end if;
  if p_periodo is null or p_periodo !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'período inválido' using errcode = '22023'; end if;
  -- A data exata esperada fica na carteira; o banco confere a faixa do período (ciclo de até 31 dias + janela)
  ini := p_periodo::date;
  if x.data is null or x.data < ini - g.janela_antes or x.data > ini + 31 + g.janela_depois then raise exception 'data fora do período da regra' using errcode = '22023'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, origem, regra_id, regra_versao, regra_autorizada_em, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (eu, p_transacao, 'regra', 'regra', g.id, g.versao, g.autorizada_em,
            case g.tipo when 'entrada' then 'entrada' else 'pagamento_conta' end, g.tipo, g.alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  update public.bank_transacoes set revisar = false, atualizada_em = now() where id = p_transacao;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'conciliou',
    jsonb_build_object('conciliacao', novo, 'por', 'regra', 'origem', 'regra', 'regra', g.id, 'versao', g.versao));
  return novo;
end $$;

-- O caminho antigo do servidor (só service_role) passa a gravar o mesmo rastro
create or replace function bank_privado.conciliar_por_regra(p_transacao uuid, p_regra uuid, p_tipo text, p_alvo_tipo text, p_alvo_id text, p_periodo text, p_operacoes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare r record; novo uuid;
begin
  select g.id, g.user_id, g.versao, g.ativa, g.autorizada_em into r from public.bank_regras g
    join public.bank_transacoes x on x.id = p_transacao and x.user_id = g.user_id and x.conta_id = g.conta_id and x.removida_em is null and not x.pendente
    where g.id = p_regra;
  if not found or not r.ativa then raise exception 'regra inativa ou de outra conta' using errcode = 'P0002'; end if;
  insert into public.bank_conciliacoes (user_id, transacao_id, por, origem, regra_id, regra_versao, regra_autorizada_em, tipo, alvo_tipo, alvo_id, alvo_periodo, operacoes)
    values (r.user_id, p_transacao, 'regra', 'regra', r.id, r.versao, r.autorizada_em, p_tipo, p_alvo_tipo, p_alvo_id, p_periodo, coalesce(p_operacoes, '{}'))
    returning id into novo;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (r.user_id, 'conciliou', jsonb_build_object('conciliacao', novo, 'por', 'regra', 'regra', r.id, 'versao', r.versao));
  return novo;
end $$;

-- ---------- 5. Desfazer: quem desfez (pessoa ou correção) fica gravado ----------
create or replace function public.bank_desfazer_conciliacao(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); n int;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  update public.bank_conciliacoes set desfeita_em = now(), desfeita_por = 'manual' where id = p_id and user_id = eu and desfeita_em is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'conciliação não encontrada ou já desfeita' using errcode = 'P0002'; end if;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'desfez', jsonb_build_object('conciliacao', p_id, 'por', 'manual'));
end $$;

-- ---------- 6. Regra nova: autorização explícita + descrição obrigatória ----------
create or replace function public.bank_criar_regra(p_conta uuid, p_tipo text, p_alvo text, p_valor numeric, p_tolerancia numeric, p_moeda text,
  p_antes smallint default 3, p_depois smallint default 3, p_descricao text default null, p_autorizo boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); novo uuid;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  if p_autorizo is not true then raise exception 'regra precisa de autorização explícita' using errcode = '22023'; end if;
  if p_descricao is null or length(trim(p_descricao)) < 3 then raise exception 'regra precisa de um trecho da descrição' using errcode = '22023'; end if;
  if not exists (select 1 from public.bank_contas where id = p_conta and user_id = eu) then raise exception 'conta não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_regras (user_id, conta_id, tipo, alvo_id, valor, tolerancia, moeda, janela_antes, janela_depois, descricao_contem, autorizada_em)
    values (eu, p_conta, p_tipo, p_alvo, p_valor, p_tolerancia, upper(p_moeda), p_antes, p_depois, lower(trim(p_descricao)), now())
    returning id into novo;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, 'regra_criada', jsonb_build_object('regra', novo));
  return novo;
end $$;

-- ---------- 7. Liberação por pessoa (feature flag no servidor) ----------
create table if not exists bank_privado.liberacoes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  liberado_em timestamptz not null default now(),
  observacao text check (observacao is null or length(observacao) <= 80)
);
alter table bank_privado.liberacoes enable row level security; -- sem política: ninguém pelo navegador
revoke all on bank_privado.liberacoes from public, anon, authenticated;

-- A pessoa só pergunta sobre si mesma
create or replace function public.bank_liberado()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from bank_privado.liberacoes where user_id = auth.uid());
$$;
-- A função "banco" (service_role) confere antes de qualquer ação
create or replace function public.bank_srv_liberado(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from bank_privado.liberacoes where user_id = p_user);
$$;

-- ---------- Permissões ----------
revoke all on function public.bank_conciliar(uuid, text, text, text, text, text[]) from public, anon;
grant execute on function public.bank_conciliar(uuid, text, text, text, text, text[]) to authenticated;
revoke all on function public.bank_conciliar_por_regra(uuid, uuid, text, text[]) from public, anon;
grant execute on function public.bank_conciliar_por_regra(uuid, uuid, text, text[]) to authenticated;
revoke all on function public.bank_desfazer_conciliacao(uuid) from public, anon;
grant execute on function public.bank_desfazer_conciliacao(uuid) to authenticated;
revoke all on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) from public, anon;
grant execute on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) to authenticated;
revoke all on function public.bank_liberado() from public, anon;
grant execute on function public.bank_liberado() to authenticated;
revoke all on function public.bank_srv_liberado(uuid) from public, anon, authenticated;
grant execute on function public.bank_srv_liberado(uuid) to service_role;
revoke all on function bank_privado.conciliar_por_regra(uuid, uuid, text, text, text, text, text[]) from public, anon, authenticated;

commit;
