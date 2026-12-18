#!/usr/bin/env bash
# Ensaio da 0013 num banco como o de TESTE: 0001–0010 + 0012 (0011 fora). antes → 0013 → depois → reversão → reaplicação.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio13; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,12}_*.sql; do q -f "$f" >/dev/null 2>&1; done
q -c "insert into auth.users (id, email) values ('e5e5e5e5-0000-4000-8000-0000000000e5', 'u1@teste.local'); insert into public.wallet_carteiras (user_id, dados) values ('e5e5e5e5-0000-4000-8000-0000000000e5', '{\"x\":1}')" >/dev/null
verif supabase/verificacao/0013_antes.sql "verificação ANTES"
q -f supabase/migrations/0013_bank_connect.sql >/dev/null && check t "0013 aplicada" || check f "0013 aplicada"
verif supabase/verificacao/0013_depois.sql "verificação DEPOIS"
q -f supabase/rollback/0013_reverter.sql >/dev/null && check t "reversão aplicada" || check f "reversão"
check "$(q -c "select to_regclass('public.bank_contas') is null and to_regnamespace('bank_privado') is null and (select dados->>'x' = '1' and versao = 1 from public.wallet_carteiras)")" "reversão limpa tudo do banco e não toca na carteira"
q -f supabase/migrations/0013_bank_connect.sql >/dev/null && q -f supabase/migrations/0013_bank_connect.sql >/dev/null && check t "0013 reaplicada duas vezes" || check f "reaplicação"
verif supabase/verificacao/0013_depois.sql "verificação DEPOIS (de novo)"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
