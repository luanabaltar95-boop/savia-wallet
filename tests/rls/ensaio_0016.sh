#!/usr/bin/env bash
# Ensaio da 0016 num banco como o de TESTE (0001–0010, 0012–0015): antes → 0016 → depois → reversão → reaplicação.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio16; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,12,13,14,15}_*.sql; do q -f "$f" >/dev/null 2>&1; done
verif supabase/verificacao/0016_antes.sql "verificação ANTES"
q -f supabase/migrations/0016_bank_b6.sql >/dev/null && check t "0016 aplicada" || check f "0016 aplicada"
verif supabase/verificacao/0016_depois.sql "verificação DEPOIS"
q -f supabase/rollback/0016_reverter.sql >/dev/null && check t "reversão" || check f "reversão"
check "$(q -c "select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bank_conciliacoes' and column_name = 'origem')")" "reversão tirou as colunas de rastreio"
check "$(q -c "select to_regclass('bank_privado.liberacoes') is null")" "reversão tirou as liberações (Bank Connect indisponível para todos)"
verif supabase/verificacao/0015_depois.sql "reversão volta ao estado da 0015"
q -f supabase/migrations/0016_bank_b6.sql >/dev/null && q -f supabase/migrations/0016_bank_b6.sql >/dev/null && check t "0016 reaplicada duas vezes" || check f "reaplicação"
verif supabase/verificacao/0016_depois.sql "verificação DEPOIS (de novo)"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
