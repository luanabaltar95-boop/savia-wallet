#!/usr/bin/env bash
# Ensaio da 0015 num banco como o de TESTE (0001–0010, 0012, 0013, 0014): antes → 0015 → depois → reversão → reaplicação.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio15; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,12,13,14}_*.sql; do q -f "$f" >/dev/null 2>&1; done
verif supabase/verificacao/0015_antes.sql "verificação ANTES"
q -f supabase/migrations/0015_bank_conciliacao_b5.sql >/dev/null && check t "0015 aplicada" || check f "0015 aplicada"
verif supabase/verificacao/0015_depois.sql "verificação DEPOIS"
q -f supabase/rollback/0015_reverter.sql >/dev/null && check t "reversão" || check f "reversão"
check "$(q -c "select pg_get_constraintdef((select oid from pg_constraint where conname = 'bank_conciliacoes_tipo_check')) not like '%pagamento_processando%'")" "reversão voltou os tipos da 0013"
check "$(q -c "select not exists (select 1 from pg_trigger where tgname = 'bank_conciliacao_herdada')")" "reversão tirou o gatilho"
q -f supabase/migrations/0015_bank_conciliacao_b5.sql >/dev/null && q -f supabase/migrations/0015_bank_conciliacao_b5.sql >/dev/null && check t "0015 reaplicada duas vezes" || check f "reaplicação"
verif supabase/verificacao/0015_depois.sql "verificação DEPOIS (de novo)"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
