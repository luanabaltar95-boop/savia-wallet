-- =========================================================
-- 0013 — Bank Connect 001, etapa B2: dados bancários (EUA, Plaid), só leitura.
-- Aditiva e reexecutável. NÃO toca em wallet_carteiras nem em nenhuma tabela
-- existente. Aplicar primeiro no projeto de TESTE. Produção só com aprovação
-- e depois da 0012.
--
-- Desenho (docs/BANK_CONNECT.md):
--  - public.bank_*: o que a pessoa pode VER (RLS: só as próprias linhas).
--    O navegador só LÊ; não insere, não altera, não apaga direto.
--  - Decisões da pessoa (vincular conta, conciliar, desfazer, regras,
--    desconectar) passam por funções que conferem auth.uid().
--  - bank_privado: tokens cifrados, cursores e webhooks. Schema fora da API,
--    sem permissão para anon/authenticated. Só funções do servidor.
--  - Token: cifrado na Edge Function (AES-256-GCM); a chave fica nos secrets
--    da função, nunca no banco. Aqui só existem bytes cifrados + IV + versão.
--  - Dono consistente: cada tabela filha tem (pai_id, user_id) apontando para
--    (id, user_id) do pai — não dá para pendurar dado no registro de outra pessoa.
-- =========================================================
begin;

create schema if not exists bank_privado;
revoke all on schema bank_privado from public, anon, authenticated;

-- ---------- Conexões (uma por login numa instituição = Item da Plaid) ----------
create table if not exists public.bank_conexoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provedor text not null check (provedor in ('plaid')),
  id_externo text not null,                       -- item_id
  instituicao_id text not null,
  instituicao_nome text,
  pais char(2) not null default 'US' check (pais in ('US')),
  status text not null default 'ativa' check (status in ('ativa', 'atualizando', 'reconectar', 'indisponivel', 'desconectando', 'revogada', 'desconectada')),
  consentimento_em timestamptz not null,
  consentimento_escopos text[] not null check (consentimento_escopos <@ array['transactions', 'liabilities', 'balance']::text[] and cardinality(consentimento_escopos) > 0),
  consentimento_expira timestamptz,
  ultima_sync timestamptz,
  erro_codigo text check (erro_codigo is null or erro_codigo ~ '^[A-Z_]{3,60}$'),  -- código, nunca mensagem com dado pessoal
  revogada_em timestamptz,
  desconectada_em timestamptz,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  unique (provedor, id_externo),
  unique (id, user_id)
);
-- Sem duas conexões vivas da mesma instituição para a mesma pessoa (cada uma gasta uma vaga do Trial)
create unique index if not exists bank_conexoes_uma_viva on public.bank_conexoes (user_id, provedor, instituicao_id)
  where status not in ('revogada', 'desconectada');

-- ---------- Contas externas ----------
create table if not exists public.bank_contas (
  id uuid primary key default gen_random_uuid(),
  conexao_id uuid not null,
  user_id uuid not null,
  id_externo text not null,                       -- account_id
  tipo text not null check (tipo in ('corrente', 'poupanca', 'cartao', 'emprestimo', 'investimento', 'outro')),
  subtipo text,
  nome text,
  final text check (final is null or final ~ '^[0-9]{1,4}$'),
  moeda char(3) check (moeda is null or moeda ~ '^[A-Z]{3}$'),    -- null = desconhecida
  saldo_atual numeric(14, 2),                     -- null = desconhecido (nunca zero por falta de dado)
  saldo_disponivel numeric(14, 2),
  divida numeric(14, 2),
  limite numeric(14, 2),
  credito_disponivel numeric(14, 2),
  saldo_em timestamptz,
  vinculo_tipo text check (vinculo_tipo in ('banco', 'cartao')),
  vinculo_id text check (vinculo_id is null or length(vinculo_id) between 1 and 80),
  vinculo_confirmado_em timestamptz,
  encerrada_em timestamptz,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  foreign key (conexao_id, user_id) references public.bank_conexoes (id, user_id) on delete cascade,
  unique (conexao_id, id_externo),
  unique (id, user_id),
  -- dinheiro × dívida nunca se misturam
  check (tipo in ('cartao', 'emprestimo') or (divida is null and credito_disponivel is null)),
  check (tipo not in ('cartao', 'emprestimo') or (saldo_atual is null and saldo_disponivel is null)),
  check ((vinculo_tipo is null) = (vinculo_id is null))
);
-- Uma conta da carteira não fica ligada a duas contas externas vivas
create unique index if not exists bank_contas_vinculo_unico on public.bank_contas (user_id, vinculo_tipo, vinculo_id)
  where vinculo_id is not null and encerrada_em is null;

-- ---------- Transações (só os campos necessários; nada de payload bruto, localização ou dados de pagamento) ----------
create table if not exists public.bank_transacoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  user_id uuid not null,
  conexao_id uuid not null,
  id_externo text not null,                       -- transaction_id
  id_pendente_origem text,
  data date,
  data_autorizada date,
  valor numeric(14, 2) not null,                  -- + entrou · − saiu (convenção da Savia)
  moeda char(3) check (moeda is null or moeda ~ '^[A-Z]{3}$'),
  descricao text check (descricao is null or length(descricao) <= 140),
  estabelecimento text check (estabelecimento is null or length(estabelecimento) <= 80),
  categoria_provedor text,
  pendente boolean not null default false,
  removida_em timestamptz,
  motivo_remocao text check (motivo_remocao in ('banco', 'confirmada', 'desconexao')),
  substituida_por uuid references public.bank_transacoes(id) on delete set null,
  revisar boolean not null default false,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  foreign key (conta_id, user_id) references public.bank_contas (id, user_id) on delete cascade,
  foreign key (conexao_id, user_id) references public.bank_conexoes (id, user_id) on delete cascade,
  unique (conexao_id, id_externo),                -- nunca a mesma transação duas vezes
  unique (id, user_id),
  check ((removida_em is null) = (motivo_remocao is null))
);
create index if not exists bank_transacoes_conta_data on public.bank_transacoes (conta_id, data desc);

-- ---------- Passivos de cartão (null = a instituição não informou) ----------
create table if not exists public.bank_passivos (
  conta_id uuid primary key,
  user_id uuid not null,
  saldo_ultima_fatura numeric(14, 2),
  data_ultima_fatura date,
  minimo numeric(14, 2),
  vencimento date,
  aprs jsonb not null default '[]'::jsonb check (jsonb_typeof(aprs) = 'array'),
  ultimo_pagamento_valor numeric(14, 2),
  ultimo_pagamento_data date,
  em_atraso boolean,
  atualizado_em timestamptz not null default now(),
  foreign key (conta_id, user_id) references public.bank_contas (id, user_id) on delete cascade
);

-- ---------- Regras de automação (nível 2) — só com autorização da pessoa ----------
create table if not exists public.bank_regras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  conta_id uuid not null,
  tipo text not null check (tipo in ('entrada', 'conta')),
  alvo_id text not null check (length(alvo_id) between 1 and 80),
  valor numeric(14, 2) not null check (valor > 0),
  tolerancia numeric(14, 2) not null check (tolerancia >= 0),
  moeda char(3) not null check (moeda ~ '^[A-Z]{3}$'),
  janela_antes smallint not null default 3 check (janela_antes between 0 and 10),
  janela_depois smallint not null default 3 check (janela_depois between 0 and 10),
  descricao_contem text check (descricao_contem is null or length(descricao_contem) between 2 and 60),
  ativa boolean not null default true,
  versao integer not null default 1 check (versao >= 1),
  autorizada_em timestamptz not null,
  desativada_em timestamptz,
  criada_em timestamptz not null default now(),
  foreign key (conta_id, user_id) references public.bank_contas (id, user_id) on delete cascade,
  unique (id, user_id)
);

-- ---------- Histórico de conciliação (só acréscimo; desfazer marca, não apaga) ----------
create table if not exists public.bank_conciliacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  transacao_id uuid not null,
  por text not null check (por in ('pessoa', 'regra')),
  regra_id uuid,
  regra_versao integer,
  tipo text not null check (tipo in ('entrada', 'pagamento_conta', 'pagamento_fatura', 'transferencia_interna', 'compra_cartao', 'gasto', 'ignorada')),
  alvo_tipo text check (alvo_tipo in ('entrada', 'conta', 'cartao', 'banco')),
  alvo_id text,
  alvo_periodo text check (alvo_periodo is null or alvo_periodo ~ '^\d{4}-\d{2}-\d{2}$'),
  operacoes text[] not null default '{}',          -- chaves idempotentes das operações (B1)
  em timestamptz not null default now(),
  desfeita_em timestamptz,
  foreign key (transacao_id, user_id) references public.bank_transacoes (id, user_id) on delete cascade,
  foreign key (regra_id, user_id) references public.bank_regras (id, user_id) on delete set null (regra_id),
  check (por = 'pessoa' or regra_versao is not null),   -- regra apagada depois: a versão fica no histórico
  check ((alvo_tipo is null) = (alvo_id is null))
);
-- Uma transação tem no máximo uma conciliação válida
create unique index if not exists bank_conciliacoes_uma_por_tx on public.bank_conciliacoes (transacao_id) where desfeita_em is null;
-- O mesmo alvo do mesmo período não é conciliado duas vezes (ex.: salário da semana)
create unique index if not exists bank_conciliacoes_alvo_unico on public.bank_conciliacoes (user_id, alvo_tipo, alvo_id, alvo_periodo)
  where desfeita_em is null and alvo_id is not null and alvo_periodo is not null and alvo_tipo in ('entrada', 'conta');

-- ---------- Histórico de eventos (auditoria; sem valores, sem tokens) ----------
create table if not exists public.bank_eventos (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conexao_id uuid references public.bank_conexoes(id) on delete set null,
  tipo text not null check (tipo in ('conectou', 'sincronizou', 'falhou', 'reconectar', 'reconectou', 'revogou', 'desconectou',
    'dados_apagados', 'conta_vinculada', 'conciliou', 'desfez', 'regra_criada', 'regra_desativada', 'regra_reativada')),
  detalhe jsonb not null default '{}'::jsonb check (jsonb_typeof(detalhe) = 'object' and not (detalhe ?| array['token', 'access_token', 'secret', 'senha', 'password'])),
  em timestamptz not null default now()
);
create index if not exists bank_eventos_user on public.bank_eventos (user_id, em desc);

-- ---------- Privado: segredos (token cifrado + cursor) ----------
create table if not exists bank_privado.segredos (
  conexao_id uuid primary key references public.bank_conexoes(id) on delete cascade,
  token_cifrado bytea not null check (length(token_cifrado) >= 16),
  iv bytea not null check (length(iv) = 12),     -- AES-GCM
  chave_versao smallint not null check (chave_versao >= 1),
  cursor text,
  atualizado_em timestamptz not null default now()
);

-- ---------- Privado: webhooks recebidos (deduplicação) ----------
create table if not exists bank_privado.webhooks (
  id bigint generated always as identity primary key,
  corpo_sha256 text not null unique check (corpo_sha256 ~ '^[0-9a-f]{64}$'),
  provedor text not null check (provedor in ('plaid')),
  item_externo text,
  tipo text,
  codigo text,
  recebido_em timestamptz not null default now(),
  processado_em timestamptz,
  resultado text
);

-- ---------- Permissões ----------
-- Supabase libera tudo novo no public para anon/authenticated por padrão: aqui fecha.
do $$ declare t text; begin
  foreach t in array array['bank_conexoes', 'bank_contas', 'bank_transacoes', 'bank_passivos', 'bank_regras', 'bank_conciliacoes', 'bank_eventos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "bank: ver os meus" on public.%I', t);
    execute format('create policy "bank: ver os meus" on public.%I for select to authenticated using (user_id = auth.uid())', t);
  end loop;
end $$;
revoke all on all tables in schema bank_privado from public, anon, authenticated;
revoke all on all sequences in schema bank_privado from public, anon, authenticated;
alter table bank_privado.segredos enable row level security;   -- sem política: nem o dono lê pela API
alter table bank_privado.webhooks enable row level security;

-- =========================================================
-- Funções da PESSOA (authenticated). Conferem o dono pelo auth.uid().
-- security definer + search_path vazio; erro genérico quando não é dela
-- (não confirma se o id existe para outra pessoa).
-- =========================================================
create or replace function public.bank_vincular_conta(p_conta uuid, p_tipo text, p_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); n int;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  if p_tipo is not null and p_tipo not in ('banco', 'cartao') then raise exception 'tipo inválido' using errcode = '22023'; end if;
  update public.bank_contas set vinculo_tipo = p_tipo, vinculo_id = case when p_tipo is null then null else p_id end,
    vinculo_confirmado_em = case when p_tipo is null then null else now() end, atualizada_em = now()
  where id = p_conta and user_id = eu and encerrada_em is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'conta não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe)
    select eu, conexao_id, 'conta_vinculada', jsonb_build_object('conta', p_conta, 'vinculo', p_tipo) from public.bank_contas where id = p_conta;
end $$;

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

create or replace function public.bank_ativar_regra(p_id uuid, p_ativa boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); n int;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  update public.bank_regras set ativa = p_ativa, versao = versao + 1, desativada_em = case when p_ativa then null else now() end
    where id = p_id and user_id = eu and ativa is distinct from p_ativa;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'regra não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_eventos (user_id, tipo, detalhe) values (eu, case when p_ativa then 'regra_reativada' else 'regra_desativada' end, jsonb_build_object('regra', p_id));
end $$;

-- Desconectar: para a sincronização na hora. O token só é apagado pelo servidor depois de
-- revogar na Plaid (bank_finalizar_desconexao). p_apagar = true: apaga também os dados trazidos.
-- A carteira (wallet_carteiras) nunca é tocada.
create or replace function public.bank_desconectar(p_conexao uuid, p_apagar boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); n int;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  update public.bank_conexoes set status = 'desconectando', atualizada_em = now()
    where id = p_conexao and user_id = eu and status not in ('desconectando', 'desconectada', 'revogada');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'conexão não encontrada' using errcode = 'P0002'; end if;
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe) values (eu, p_conexao, 'desconectou', jsonb_build_object('apagar_dados', p_apagar));
  if p_apagar then
    delete from public.bank_contas where conexao_id = p_conexao and user_id = eu;  -- cascata: transações, passivos, regras, conciliações
    insert into public.bank_eventos (user_id, conexao_id, tipo) values (eu, p_conexao, 'dados_apagados');
  end if;
end $$;

-- =========================================================
-- Funções do SERVIDOR (só service_role, usadas pelas Edge Functions na B3).
-- =========================================================
create or replace function bank_privado.registrar_conexao(p_user uuid, p_provedor text, p_item text, p_instituicao text, p_instituicao_nome text,
  p_escopos text[], p_token bytea, p_iv bytea, p_chave_versao smallint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare novo uuid;
begin
  insert into public.bank_conexoes (user_id, provedor, id_externo, instituicao_id, instituicao_nome, consentimento_em, consentimento_escopos)
    values (p_user, p_provedor, p_item, p_instituicao, p_instituicao_nome, now(), p_escopos) returning id into novo;
  insert into bank_privado.segredos (conexao_id, token_cifrado, iv, chave_versao) values (novo, p_token, p_iv, p_chave_versao);
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe) values (p_user, novo, 'conectou', jsonb_build_object('instituicao', p_instituicao));
  return novo;
end $$;

-- Contas: upsert pelo id externo (idempotente). p_contas: [{id_externo,tipo,subtipo,nome,final,moeda,saldo_atual,...}]
create or replace function bank_privado.salvar_contas(p_conexao uuid, p_contas jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare dono uuid; n int;
begin
  select user_id into dono from public.bank_conexoes where id = p_conexao and status in ('ativa', 'atualizando', 'reconectar') for update;
  if dono is null then raise exception 'conexão inativa' using errcode = 'P0002'; end if;
  insert into public.bank_contas (conexao_id, user_id, id_externo, tipo, subtipo, nome, final, moeda, saldo_atual, saldo_disponivel, divida, limite, credito_disponivel, saldo_em)
  select p_conexao, dono, c->>'id_externo', c->>'tipo', c->>'subtipo', c->>'nome', c->>'final', c->>'moeda',
    (c->>'saldo_atual')::numeric, (c->>'saldo_disponivel')::numeric, (c->>'divida')::numeric, (c->>'limite')::numeric,
    (c->>'credito_disponivel')::numeric, (c->>'saldo_em')::timestamptz
  from jsonb_array_elements(p_contas) c
  on conflict (conexao_id, id_externo) do update set tipo = excluded.tipo, subtipo = excluded.subtipo, nome = excluded.nome, final = excluded.final,
    moeda = excluded.moeda, saldo_atual = excluded.saldo_atual, saldo_disponivel = excluded.saldo_disponivel, divida = excluded.divida,
    limite = excluded.limite, credito_disponivel = excluded.credito_disponivel, saldo_em = excluded.saldo_em, atualizada_em = now(), encerrada_em = null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Lote do /transactions/sync, já normalizado pela B1 (sinal da Savia). Tudo ou nada.
-- Cursor: compara-e-troca com trava; reenvio do lote já aplicado = nada muda.
create or replace function bank_privado.aplicar_lote(p_conexao uuid, p_cursor_anterior text, p_proximo_cursor text,
  p_adicionadas jsonb, p_modificadas jsonb, p_removidas text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare dono uuid; atual text; t jsonb; tid uuid; pid uuid; existia boolean; igual boolean; conc boolean; conciliada boolean;
  novas int := 0; alteradas int := 0; removidas int := 0; ignoradas int := 0; revisar int := 0; rid text;
begin
  select c.user_id into dono from public.bank_conexoes c where c.id = p_conexao and c.status in ('ativa', 'atualizando', 'reconectar');
  if dono is null then raise exception 'conexão inativa' using errcode = 'P0002'; end if;
  select s.cursor into atual from bank_privado.segredos s where s.conexao_id = p_conexao for update;
  if not found then raise exception 'conexão sem segredo' using errcode = 'P0002'; end if;
  if p_proximo_cursor is not null and atual is not distinct from p_proximo_cursor and atual is distinct from p_cursor_anterior then
    return jsonb_build_object('aplicado', false, 'motivo', 'reenvio', 'cursor', atual);
  end if;
  if atual is distinct from p_cursor_anterior then
    raise exception 'cursor divergente' using errcode = '40001';
  end if;

  for t in select * from jsonb_array_elements(coalesce(p_adicionadas, '[]') || coalesce(p_modificadas, '[]')) loop
    existia := false; igual := false; conc := false;
    select true,
      (x.removida_em is null and x.valor = (t->>'valor')::numeric and x.data is not distinct from (t->>'data')::date
        and x.pendente = coalesce((t->>'pendente')::boolean, false) and x.descricao is not distinct from t->>'descricao'
        and x.moeda is not distinct from t->>'moeda'),
      exists (select 1 from public.bank_conciliacoes k where k.transacao_id = x.id and k.desfeita_em is null)
      into existia, igual, conc
      from public.bank_transacoes x where x.conexao_id = p_conexao and x.id_externo = t->>'id_externo';
    existia := coalesce(existia, false);
    if existia and igual then ignoradas := ignoradas + 1; continue; end if;
    tid := null;
    insert into public.bank_transacoes (conta_id, user_id, conexao_id, id_externo, id_pendente_origem, data, data_autorizada, valor, moeda,
      descricao, estabelecimento, categoria_provedor, pendente)
    select ct.id, dono, p_conexao, t->>'id_externo', t->>'id_pendente_origem', (t->>'data')::date, (t->>'data_autorizada')::date,
      (t->>'valor')::numeric, t->>'moeda', t->>'descricao', t->>'estabelecimento', t->>'categoria_provedor', coalesce((t->>'pendente')::boolean, false)
    from public.bank_contas ct where ct.conexao_id = p_conexao and ct.id_externo = t->>'conta'
    on conflict (conexao_id, id_externo) do update set valor = excluded.valor, data = excluded.data, data_autorizada = excluded.data_autorizada,
      moeda = excluded.moeda, descricao = excluded.descricao, estabelecimento = excluded.estabelecimento, categoria_provedor = excluded.categoria_provedor,
      pendente = excluded.pendente, removida_em = null, motivo_remocao = null,
      revisar = public.bank_transacoes.revisar or exists (select 1 from public.bank_conciliacoes k where k.transacao_id = public.bank_transacoes.id and k.desfeita_em is null),
      atualizada_em = now()
    returning id into tid;
    if tid is null then raise exception 'conta desconhecida no lote' using errcode = '23503'; end if;
    if existia then alteradas := alteradas + 1; if conc then revisar := revisar + 1; end if;
    else novas := novas + 1; end if;
    -- pendente → confirmada: a conciliação passa para a confirmada; a pendente sai com motivo
    if t->>'id_pendente_origem' is not null then
      pid := null;
      select x.id into pid from public.bank_transacoes x where x.conexao_id = p_conexao and x.id_externo = t->>'id_pendente_origem' and x.removida_em is null;
      if pid is not null then
        update public.bank_conciliacoes set transacao_id = tid where transacao_id = pid and desfeita_em is null
          and not exists (select 1 from public.bank_conciliacoes k where k.transacao_id = tid and k.desfeita_em is null);
        update public.bank_transacoes set removida_em = now(), motivo_remocao = 'confirmada', substituida_por = tid, atualizada_em = now() where id = pid;
      end if;
    end if;
  end loop;

  foreach rid in array coalesce(p_removidas, '{}') loop
    update public.bank_transacoes x set removida_em = now(), motivo_remocao = 'banco', atualizada_em = now(),
      revisar = exists (select 1 from public.bank_conciliacoes k where k.transacao_id = x.id and k.desfeita_em is null)
    where x.conexao_id = p_conexao and x.id_externo = rid and x.removida_em is null
    returning x.revisar into conciliada;
    if found then removidas := removidas + 1; if conciliada then revisar := revisar + 1; end if; else ignoradas := ignoradas + 1; end if;
  end loop;

  update bank_privado.segredos set cursor = p_proximo_cursor, atualizado_em = now() where conexao_id = p_conexao;
  update public.bank_conexoes set ultima_sync = now(), status = 'ativa', erro_codigo = null, atualizada_em = now() where id = p_conexao;
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe)
    values (dono, p_conexao, 'sincronizou', jsonb_build_object('novas', novas, 'alteradas', alteradas, 'removidas', removidas));
  return jsonb_build_object('aplicado', true, 'novas', novas, 'alteradas', alteradas, 'removidas', removidas, 'ignoradas', ignoradas, 'revisar', revisar, 'cursor', p_proximo_cursor);
end $$;

-- Conciliação automática por regra (o servidor só chama depois de avaliar com a B1)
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

-- Webhook: true = novo (processar); false = repetido (ignorar)
create or replace function bank_privado.registrar_webhook(p_sha text, p_provedor text, p_item text, p_tipo text, p_codigo text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into bank_privado.webhooks (corpo_sha256, provedor, item_externo, tipo, codigo) values (p_sha, p_provedor, p_item, p_tipo, p_codigo);
  return true;
exception when unique_violation then return false;
end $$;

-- Estado da conexão vindo do provedor (reconectar, revogada, indisponível…)
create or replace function bank_privado.marcar_status(p_conexao uuid, p_status text, p_erro text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare dono uuid;
begin
  update public.bank_conexoes set status = p_status, erro_codigo = p_erro, atualizada_em = now(),
    revogada_em = case when p_status = 'revogada' then now() else revogada_em end
    where id = p_conexao and status not in ('desconectada') returning user_id into dono;
  if dono is null then return; end if;
  if p_status = 'revogada' then delete from bank_privado.segredos where conexao_id = p_conexao; end if;  -- sem consentimento, sem token
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe) values (dono, p_conexao,
    case p_status when 'reconectar' then 'reconectar' when 'revogada' then 'revogou' when 'ativa' then 'reconectou' else 'falhou' end,
    case when p_erro is null then '{}'::jsonb else jsonb_build_object('codigo', p_erro) end);
end $$;

-- Depois de revogar na Plaid (/item/remove): apaga token e cursor, conexão vira histórico
create or replace function bank_privado.finalizar_desconexao(p_conexao uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from bank_privado.segredos where conexao_id = p_conexao;
  update public.bank_conexoes set status = 'desconectada', desconectada_em = now(), atualizada_em = now() where id = p_conexao;
  update public.bank_regras set ativa = false, desativada_em = now(), versao = versao + 1
    where ativa and conta_id in (select id from public.bank_contas where conexao_id = p_conexao);
end $$;

-- Funções: pessoa → authenticated; servidor → só service_role
revoke all on function public.bank_vincular_conta(uuid, text, text) from public, anon;
revoke all on function public.bank_conciliar(uuid, text, text, text, text, text[]) from public, anon;
revoke all on function public.bank_desfazer_conciliacao(uuid) from public, anon;
revoke all on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) from public, anon;
revoke all on function public.bank_ativar_regra(uuid, boolean) from public, anon;
revoke all on function public.bank_desconectar(uuid, boolean) from public, anon;
grant execute on function public.bank_vincular_conta(uuid, text, text) to authenticated;
grant execute on function public.bank_conciliar(uuid, text, text, text, text, text[]) to authenticated;
grant execute on function public.bank_desfazer_conciliacao(uuid) to authenticated;
grant execute on function public.bank_criar_regra(uuid, text, text, numeric, numeric, text, smallint, smallint, text, boolean) to authenticated;
grant execute on function public.bank_ativar_regra(uuid, boolean) to authenticated;
grant execute on function public.bank_desconectar(uuid, boolean) to authenticated;
revoke all on all functions in schema bank_privado from public, anon, authenticated;
grant usage on schema bank_privado to service_role;
grant execute on all functions in schema bank_privado to service_role;
grant select, insert, update, delete on all tables in schema bank_privado to service_role;
grant select, insert, update, delete on public.bank_conexoes, public.bank_contas, public.bank_transacoes, public.bank_passivos,
  public.bank_regras, public.bank_conciliacoes, public.bank_eventos to service_role;

notify pgrst, 'reload schema';
commit;
