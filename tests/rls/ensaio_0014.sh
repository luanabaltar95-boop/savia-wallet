#!/usr/bin/env bash
# Ensaio da 0014 num banco como o de TESTE (0001–0010, 0012, 0013): antes → 0014 → depois → reversão → reaplicação.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio14; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,12,13}_*.sql; do q -f "$f" >/dev/null 2>&1; done
verif supabase/verificacao/0014_antes.sql "verificação ANTES"
q -f supabase/migrations/0014_bank_servidor.sql >/dev/null && check t "0014 aplicada" || check f "0014 aplicada"
verif supabase/verificacao/0014_depois.sql "verificação DEPOIS"
q -f supabase/rollback/0014_reverter.sql >/dev/null && check t "reversão" || check f "reversão"
check "$(q -c "select count(*) = 0 from pg_proc where proname like 'bank\_srv\_%' and pronamespace = 'public'::regnamespace")" "reversão removeu as funções do servidor"
check "$(q -c "select to_regclass('public.bank_contas') is not null")" "reversão não tocou nas tabelas da 0013"
q -f supabase/migrations/0014_bank_servidor.sql >/dev/null && q -f supabase/migrations/0014_bank_servidor.sql >/dev/null && check t "0014 reaplicada duas vezes" || check f "reaplicação"
verif supabase/verificacao/0014_depois.sql "verificação DEPOIS (de novo)"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
