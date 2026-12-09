-- =========================================================
-- 0014 — Bank Connect 001, etapa B3: apoio às Edge Functions `banco` e `banco-webhook`.
-- Aditiva e reexecutável. Depende da 0013. Não toca em wallet_*.
--  - Cada conexão guarda o AMBIENTE (sandbox | production): a função recusa
--    usar uma conexão de outro ambiente (sem "cair" para produção).
--  - Limite de uso (rate limiting) por chave, atômico.
--  - Funções bank_srv_* no schema public, executáveis SÓ por service_role
--    (a API do Supabase só expõe o public; o schema privado continua fechado).
--    Bytes cifrados trafegam em base64; a chave de cifragem nunca chega aqui.
--  - Desconexão pelo servidor (com dono conferido), passivos, rotação de chave.
-- =========================================================
begin;

alter table public.bank_conexoes add column if not exists ambiente text;
update public.bank_conexoes set ambiente = 'sandbox' where ambiente is null;   -- só existe dado de teste antes desta migração
alter table public.bank_conexoes alter column ambiente set not null;
alter table public.bank_conexoes drop constraint if exists bank_conexoes_ambiente_check;
alter table public.bank_conexoes add constraint bank_conexoes_ambiente_check check (ambiente in ('sandbox', 'production'));

-- ---------- Limites de uso ----------
create table if not exists bank_privado.limites (
  id bigint generated always as identity primary key,
  chave text not null check (length(chave) between 3 and 200),
  em timestamptz not null default now()
);
create index if not exists bank_limites_chave on bank_privado.limites (chave, em desc);
alter table bank_privado.limites enable row level security;
revoke all on bank_privado.limites from public, anon, authenticated;

create or replace function bank_privado.limite(p_chave text, p_janela_seg integer, p_max integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('bank_limite:' || p_chave));
  select count(*) into n from bank_privado.limites where chave = p_chave and em > now() - make_interval(secs => p_janela_seg);
  if n >= p_max then return false; end if;
  insert into bank_privado.limites (chave) values (p_chave);
  delete from bank_privado.limites where chave = p_chave and em < now() - interval '1 day';
  return true;
end $$;

-- ---------- Trava de sincronização (uma por conexão, COM DONO; expira sozinha se a função cair) ----------
-- Quem pega a trava recebe um "dono" (uuid). Renovar, soltar e GRAVAR exigem o mesmo dono e a trava
-- ainda válida — conferido dentro da transação da gravação. Uma sincronização que demorou além do prazo
-- e perdeu a trava não grava nada (nem contas, nem transações, nem cursor) e não solta a trava de outra.
-- Pedido que chega com a trava ocupada marca "de_novo": o dono faz mais uma volta antes de soltar.
create table if not exists bank_privado.travas (
  chave text primary key check (length(chave) between 3 and 200),
  ate timestamptz not null,
  de_novo boolean not null default false
);
alter table bank_privado.travas add column if not exists dono uuid;
alter table bank_privado.travas enable row level security;
revoke all on bank_privado.travas from public, anon, authenticated;

drop function if exists public.bank_srv_trava(text, integer);
drop function if exists public.bank_srv_soltar(text, integer);
drop function if exists public.bank_srv_sync_ok(uuid);
drop function if exists public.bank_srv_aplicar_lote(uuid, text, text, jsonb, jsonb, text[]);
drop function if exists bank_privado.trava_pegar(text, integer);
drop function if exists bank_privado.trava_soltar(text, integer);

create or replace function bank_privado.trava_pegar(p_chave text, p_segundos integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare novo uuid := gen_random_uuid(); n int;
begin
  insert into bank_privado.travas (chave, ate, dono) values (p_chave, now() + make_interval(secs => p_segundos), novo)
    on conflict (chave) do update set ate = excluded.ate, dono = excluded.dono, de_novo = false where bank_privado.travas.ate < now();
  get diagnostics n = row_count;
  if n = 0 then update bank_privado.travas set de_novo = true where chave = p_chave; return null; end if;
  return novo;
end $$;

create or replace function bank_privado.trava_renovar(p_chave text, p_dono uuid, p_segundos integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update bank_privado.travas set ate = now() + make_interval(secs => p_segundos) where chave = p_chave and dono = p_dono and ate >= now();
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Solta (só o dono). true = alguém pediu outra volta: a trava continua com o mesmo dono, renovada.
create or replace function bank_privado.trava_soltar(p_chave text, p_dono uuid, p_segundos integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare outra boolean;
begin
  update bank_privado.travas set de_novo = false, ate = now() + make_interval(secs => p_segundos)
    where chave = p_chave and dono = p_dono and ate >= now() and de_novo returning true into outra;
  if outra then return true; end if;
  delete from bank_privado.travas where chave = p_chave and dono = p_dono;
  return false;
end $$;

-- Sincronização que terminou sem novidade também conta como bem-sucedida
create or replace function bank_privado.sync_ok(p_conexao uuid)
returns void language sql security definer set search_path = '' as $$
  update public.bank_conexoes set ultima_sync = now(), status = 'ativa', erro_codigo = null, atualizada_em = now()
    where id = p_conexao and status in ('ativa', 'atualizando', 'reconectar', 'indisponivel')
$$;

-- Gravação da sincronização numa transação só: confere a trava (dono + prazo, com a linha travada),
-- grava as contas (sem sobrescrever o que foi atualizado depois do início desta sincronização),
-- aplica o lote e avança o cursor — ou registra "sem novidade". Sem trava válida: nada é gravado.
create or replace function bank_privado.gravar_sync(p_chave text, p_dono uuid, p_inicio timestamptz, p_conexao uuid, p_contas jsonb,
  p_cursor_anterior text, p_proximo_cursor text, p_adicionadas jsonb, p_modificadas jsonb, p_removidas text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid; r jsonb;
begin
  perform 1 from bank_privado.travas t where t.chave = p_chave and t.dono = p_dono and t.ate >= now() for update;
  if not found then raise exception 'trava perdida' using errcode = '55P03'; end if;
  select user_id into v_user from public.bank_conexoes where id = p_conexao and status in ('ativa', 'atualizando', 'reconectar', 'indisponivel');
  if v_user is null then raise exception 'conexão inativa' using errcode = 'P0002'; end if;
  if p_contas is not null and jsonb_array_length(p_contas) > 0 then
    insert into public.bank_contas (conexao_id, user_id, id_externo, tipo, subtipo, nome, final, moeda, saldo_atual, saldo_disponivel, divida, limite, credito_disponivel, saldo_em)
    select p_conexao, v_user, c->>'id_externo', c->>'tipo', c->>'subtipo', c->>'nome', c->>'final', c->>'moeda',
      (c->>'saldo_atual')::numeric, (c->>'saldo_disponivel')::numeric, (c->>'divida')::numeric, (c->>'limite')::numeric,
      (c->>'credito_disponivel')::numeric, (c->>'saldo_em')::timestamptz
    from jsonb_array_elements(p_contas) c
    on conflict (conexao_id, id_externo) do update set tipo = excluded.tipo, subtipo = excluded.subtipo, nome = excluded.nome, final = excluded.final,
      moeda = excluded.moeda, saldo_atual = excluded.saldo_atual, saldo_disponivel = excluded.saldo_disponivel, divida = excluded.divida,
      limite = excluded.limite, credito_disponivel = excluded.credito_disponivel, saldo_em = excluded.saldo_em, atualizada_em = now(), encerrada_em = null
      where public.bank_contas.atualizada_em <= p_inicio;   -- saldo mais novo (ex.: "saldo agora") não é trocado por um mais velho
  end if;
  if p_proximo_cursor is not distinct from p_cursor_anterior and coalesce(jsonb_array_length(p_adicionadas), 0) = 0
     and coalesce(jsonb_array_length(p_modificadas), 0) = 0 and coalesce(cardinality(p_removidas), 0) = 0 then
    perform bank_privado.sync_ok(p_conexao);
    return jsonb_build_object('aplicado', true, 'novas', 0, 'alteradas', 0, 'removidas', 0, 'semMudanca', true);
  end if;
  r := bank_privado.aplicar_lote(p_conexao, p_cursor_anterior, p_proximo_cursor, p_adicionadas, p_modificadas, p_removidas);
  update bank_privado.travas t set ate = greatest(t.ate, now() + interval '30 seconds') where t.chave = p_chave and t.dono = p_dono;
  return r;
end $$;

-- ---------- Registrar conexão com ambiente (substitui a versão da 0013) ----------
drop function if exists bank_privado.registrar_conexao(uuid, text, text, text, text, text[], bytea, bytea, smallint);
create or replace function bank_privado.registrar_conexao(p_user uuid, p_ambiente text, p_provedor text, p_item text, p_instituicao text,
  p_instituicao_nome text, p_escopos text[], p_token bytea, p_iv bytea, p_chave_versao smallint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare novo uuid;
begin
  insert into public.bank_conexoes (user_id, ambiente, provedor, id_externo, instituicao_id, instituicao_nome, consentimento_em, consentimento_escopos)
    values (p_user, p_ambiente, p_provedor, p_item, p_instituicao, p_instituicao_nome, now(), p_escopos) returning id into novo;
  insert into bank_privado.segredos (conexao_id, token_cifrado, iv, chave_versao) values (novo, p_token, p_iv, p_chave_versao);
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe)
    values (p_user, novo, 'conectou', jsonb_build_object('instituicao', p_instituicao, 'ambiente', p_ambiente));
  return novo;
end $$;

-- ---------- Passivos de cartão (upsert pela conta externa) ----------
create or replace function bank_privado.salvar_passivos(p_conexao uuid, p_passivos jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.bank_passivos (conta_id, user_id, saldo_ultima_fatura, data_ultima_fatura, minimo, vencimento, aprs,
    ultimo_pagamento_valor, ultimo_pagamento_data, em_atraso, atualizado_em)
  select ct.id, ct.user_id, (p->>'saldo_ultima_fatura')::numeric, (p->>'data_ultima_fatura')::date, (p->>'minimo')::numeric,
    (p->>'vencimento')::date, coalesce(p->'aprs', '[]'::jsonb), (p->>'ultimo_pagamento_valor')::numeric, (p->>'ultimo_pagamento_data')::date,
    (p->>'em_atraso')::boolean, now()
  from jsonb_array_elements(p_passivos) p
  join public.bank_contas ct on ct.conexao_id = p_conexao and ct.id_externo = p->>'conta' and ct.tipo in ('cartao', 'emprestimo')
  join public.bank_conexoes cx on cx.id = p_conexao and cx.status in ('ativa', 'atualizando', 'reconectar')
  on conflict (conta_id) do update set saldo_ultima_fatura = excluded.saldo_ultima_fatura, data_ultima_fatura = excluded.data_ultima_fatura,
    minimo = excluded.minimo, vencimento = excluded.vencimento, aprs = excluded.aprs, ultimo_pagamento_valor = excluded.ultimo_pagamento_valor,
    ultimo_pagamento_data = excluded.ultimo_pagamento_data, em_atraso = excluded.em_atraso, atualizado_em = now();
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Estado vindo do provedor (substitui a versão da 0013: "atualizando" não gera evento) ----------
create or replace function bank_privado.marcar_status(p_conexao uuid, p_status text, p_erro text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare dono uuid; antes text;
begin
  select user_id, status into dono, antes from public.bank_conexoes where id = p_conexao and status not in ('desconectada', 'desconectando') for update;
  if dono is null then return; end if;
  update public.bank_conexoes set status = p_status, erro_codigo = p_erro, atualizada_em = now(),
    revogada_em = case when p_status = 'revogada' then now() else revogada_em end where id = p_conexao;
  if p_status = 'revogada' then delete from bank_privado.segredos where conexao_id = p_conexao; end if;  -- sem consentimento, sem token
  if p_status = 'atualizando' or p_status = antes then return; end if;
  insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe) values (dono, p_conexao,
    case p_status when 'reconectar' then 'reconectar' when 'revogada' then 'revogou' when 'ativa' then 'reconectou' else 'falhou' end,
    case when p_erro is null then '{}'::jsonb else jsonb_build_object('codigo', p_erro) end);
end $$;

-- ---------- Desconexão (mesma regra para a pessoa e para o servidor) ----------
-- Primeira etapa: para a sincronização (status desconectando). Repetir numa conexão já
-- "desconectando" é permitido (nova tentativa de revogar no provedor). p_apagar apaga os dados trazidos.
create or replace function bank_privado.desconectar(p_conexao uuid, p_user uuid, p_apagar boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare st text;
begin
  select status into st from public.bank_conexoes where id = p_conexao and user_id = p_user for update;
  if st is null or st in ('desconectada') then raise exception 'conexão não encontrada' using errcode = 'P0002'; end if;
  if st = 'revogada' then
    update public.bank_conexoes set status = 'desconectada', desconectada_em = now(), atualizada_em = now() where id = p_conexao;
  elsif st <> 'desconectando' then
    update public.bank_conexoes set status = 'desconectando', atualizada_em = now() where id = p_conexao;
    insert into public.bank_eventos (user_id, conexao_id, tipo, detalhe) values (p_user, p_conexao, 'desconectou', jsonb_build_object('apagar_dados', p_apagar));
  end if;
  if p_apagar then
    delete from public.bank_contas where conexao_id = p_conexao and user_id = p_user;  -- cascata: transações, passivos, regras, conciliações
    insert into public.bank_eventos (user_id, conexao_id, tipo) values (p_user, p_conexao, 'dados_apagados');
  end if;
  return st;
end $$;

create or replace function public.bank_desconectar(p_conexao uuid, p_apagar boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare eu uuid := auth.uid(); st text;
begin
  if eu is null then raise exception 'não autenticado' using errcode = '42501'; end if;
  select status into st from public.bank_conexoes where id = p_conexao and user_id = eu;
  if st is null or st in ('desconectando', 'desconectada', 'revogada') then raise exception 'conexão não encontrada' using errcode = 'P0002'; end if;
  perform bank_privado.desconectar(p_conexao, eu, p_apagar);
end $$;

-- =========================================================
-- Funções do SERVIDOR expostas na API (public), só service_role.
-- =========================================================
-- Conexão + segredo, para uso imediato pela função. p_user: confere o dono (null = webhook, pelo item).
create or replace function public.bank_srv_conexao(p_conexao uuid default null, p_user uuid default null, p_item text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'user_id', c.user_id, 'status', c.status, 'ambiente', c.ambiente, 'provedor', c.provedor,
    'item', c.id_externo, 'instituicao', c.instituicao_id, 'escopos', c.consentimento_escopos,
    'token', case when s.token_cifrado is null then null else encode(s.token_cifrado, 'base64') end,
    'iv', case when s.iv is null then null else encode(s.iv, 'base64') end, 'chave_versao', s.chave_versao, 'cursor', s.cursor)
  from public.bank_conexoes c left join bank_privado.segredos s on s.conexao_id = c.id
  where ((p_conexao is not null and c.id = p_conexao) or (p_conexao is null and p_item is not null and c.id_externo = p_item))
    and (p_user is null or c.user_id = p_user)
  limit 1
$$;

create or replace function public.bank_srv_conexao_viva(p_user uuid, p_instituicao text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bank_conexoes where user_id = p_user and instituicao_id = p_instituicao and status not in ('revogada', 'desconectada'))
$$;

create or replace function public.bank_srv_registrar_conexao(p_user uuid, p_ambiente text, p_item text, p_instituicao text, p_instituicao_nome text,
  p_escopos text[], p_token text, p_iv text, p_chave_versao smallint)
returns uuid language sql security definer set search_path = '' as $$
  select bank_privado.registrar_conexao(p_user, p_ambiente, 'plaid', p_item, p_instituicao, p_instituicao_nome, p_escopos,
    decode(p_token, 'base64'), decode(p_iv, 'base64'), p_chave_versao)
$$;

-- Rotação de chave: regrava o token cifrado com a chave nova (só se ainda estiver na versão antiga)
create or replace function public.bank_srv_trocar_segredo(p_conexao uuid, p_versao_antiga smallint, p_token text, p_iv text, p_chave_versao smallint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update bank_privado.segredos set token_cifrado = decode(p_token, 'base64'), iv = decode(p_iv, 'base64'), chave_versao = p_chave_versao, atualizado_em = now()
    where conexao_id = p_conexao and chave_versao = p_versao_antiga;
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.bank_srv_salvar_contas(p_conexao uuid, p_contas jsonb)
returns integer language sql security definer set search_path = '' as $$ select bank_privado.salvar_contas(p_conexao, p_contas) $$;

create or replace function public.bank_srv_salvar_passivos(p_conexao uuid, p_passivos jsonb)
returns integer language sql security definer set search_path = '' as $$ select bank_privado.salvar_passivos(p_conexao, p_passivos) $$;

create or replace function public.bank_srv_registrar_webhook(p_sha text, p_item text, p_tipo text, p_codigo text)
returns boolean language sql security definer set search_path = '' as $$ select bank_privado.registrar_webhook(p_sha, 'plaid', p_item, p_tipo, p_codigo) $$;

create or replace function public.bank_srv_webhook_resultado(p_sha text, p_resultado text)
returns void language sql security definer set search_path = '' as $$
  update bank_privado.webhooks set processado_em = now(), resultado = left(p_resultado, 60) where corpo_sha256 = p_sha
$$;

create or replace function public.bank_srv_marcar_status(p_conexao uuid, p_status text, p_erro text default null)
returns void language sql security definer set search_path = '' as $$ select bank_privado.marcar_status(p_conexao, p_status, p_erro) $$;

create or replace function public.bank_srv_desconectar(p_conexao uuid, p_user uuid, p_apagar boolean)
returns text language sql security definer set search_path = '' as $$ select bank_privado.desconectar(p_conexao, p_user, p_apagar) $$;

create or replace function public.bank_srv_finalizar_desconexao(p_conexao uuid)
returns void language sql security definer set search_path = '' as $$ select bank_privado.finalizar_desconexao(p_conexao) $$;

create or replace function public.bank_srv_limite(p_chave text, p_janela_seg integer, p_max integer)
returns boolean language sql security definer set search_path = '' as $$ select bank_privado.limite(p_chave, p_janela_seg, p_max) $$;

create or replace function public.bank_srv_trava(p_chave text, p_segundos integer)
returns uuid language sql security definer set search_path = '' as $$ select bank_privado.trava_pegar(p_chave, p_segundos) $$;
create or replace function public.bank_srv_renovar(p_chave text, p_dono uuid, p_segundos integer)
returns boolean language sql security definer set search_path = '' as $$ select bank_privado.trava_renovar(p_chave, p_dono, p_segundos) $$;
create or replace function public.bank_srv_soltar(p_chave text, p_dono uuid, p_segundos integer)
returns boolean language sql security definer set search_path = '' as $$ select bank_privado.trava_soltar(p_chave, p_dono, p_segundos) $$;
create or replace function public.bank_srv_gravar_sync(p_chave text, p_dono uuid, p_inicio timestamptz, p_conexao uuid, p_contas jsonb,
  p_cursor_anterior text, p_proximo_cursor text, p_adicionadas jsonb, p_modificadas jsonb, p_removidas text[])
returns jsonb language sql security definer set search_path = '' as $$
  select bank_privado.gravar_sync(p_chave, p_dono, p_inicio, p_conexao, p_contas, p_cursor_anterior, p_proximo_cursor, p_adicionadas, p_modificadas, p_removidas)
$$;

-- ---------- Permissões ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'bank\_srv\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
revoke all on function public.bank_desconectar(uuid, boolean) from public, anon;
grant execute on function public.bank_desconectar(uuid, boolean) to authenticated;
revoke all on all functions in schema bank_privado from public, anon, authenticated;
grant execute on all functions in schema bank_privado to service_role;
grant select, insert, update, delete on all tables in schema bank_privado to service_role;

notify pgrst, 'reload schema';
commit;
