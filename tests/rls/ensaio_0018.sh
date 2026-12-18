#!/usr/bin/env bash
# Ensaio da 0018 num banco igual ao de PRODUÇÃO (0001, 0003, 0005–0017) com carteiras fictícias:
# antes → 0018 → depois → carteiras intactas → reversão → reaplicação (2x). Nada real.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio18; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
impressao() { q -c "select (select md5(coalesce(string_agg(user_id::text || dados::text || versao::text, '|' order by user_id), '')) from public.wallet_carteiras) || (select md5(coalesce(string_agg(id::text || coalesce(saldo_atual::text,'null') || coalesce(saldo_disponivel::text,'null'), '|' order by id), '')) from public.bank_contas)"; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,11,12,13,14,15,16,17}_*.sql; do q -f "$f" >/dev/null || check f "base: $f"; done
q >/dev/null <<'SQL'
insert into auth.users (id, email) values ('f8000000-0000-4000-8000-000000000001', 'e1@ensaio.local');
insert into public.wallet_carteiras (user_id, dados) values ('f8000000-0000-4000-8000-000000000001', '{"x":1}');
insert into public.bank_conexoes (id, user_id, provedor, id_externo, instituicao_id, status, consentimento_em, consentimento_escopos, ambiente)
values ('f8000000-1111-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'plaid', 'item-e1', 'ins_e', 'ativa', now(), array['transactions'], 'production');
insert into public.bank_contas (conexao_id, user_id, id_externo, tipo, nome, moeda, saldo_atual, saldo_disponivel)
values ('f8000000-1111-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'a1', 'corrente', 'C', 'USD', 0, 0),
       ('f8000000-1111-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'a2', 'poupanca', 'P', 'USD', null, null);
SQL
ANTES=$(impressao)
verif supabase/verificacao/0018_antes.sql "0018 ANTES"
q -f supabase/migrations/0018_bank_saldo_sync.sql >/dev/null && check t "0018 aplicada" || check f "0018 aplicada"
verif supabase/verificacao/0018_depois.sql "0018 DEPOIS"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "0018 não tocou em carteiras nem saldos"
check "$(q -c "select saldo_atual is null and saldo_disponivel is null from public.bank_contas where id_externo = 'a2'")" "saldo desconhecido continua null"
q -f supabase/migrations/0018_bank_saldo_sync.sql >/dev/null && check t "0018 reaplicada (idempotente)" || check f "0018 reaplicada"
q -c "select public.bank_srv_sync_pedir('f8000000-1111-4000-8000-000000000001', 'AVISO')" >/dev/null
q -f supabase/rollback/0018_reverter.sql >/dev/null && check t "reversão aplicada" || check f "reversão"
verif supabase/verificacao/0018_antes.sql "depois da reversão = ANTES"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "reversão não tocou em carteiras nem saldos"
q -f supabase/migrations/0018_bank_saldo_sync.sql >/dev/null && q -f supabase/migrations/0018_bank_saldo_sync.sql >/dev/null && check t "reaplicada 2x após reversão" || check f "reaplicada 2x"
verif supabase/verificacao/0018_depois.sql "0018 DEPOIS (de novo)"
psql -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1
echo; echo "$OK ok, $FALHA falharam"; [ $FALHA = 0 ]
