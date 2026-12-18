#!/usr/bin/env bash
# Ensaio da 0017 num banco igual ao de PRODUÇÃO (0001, 0003, 0005–0016) com carteiras fictícias:
# antes → 0017 → depois → corrida de 20 sessões simultâneas → reversão → reaplicação (2x). Nada real.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio17; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
impressao() { q -c "select md5(coalesce(string_agg(user_id::text || dados::text || versao::text, '|' order by user_id), '')) from public.wallet_carteiras"; }
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,11,12,13,14,15,16}_*.sql; do q -f "$f" >/dev/null || check f "base: $f"; done
q >/dev/null <<'SQL'
insert into auth.users (id, email) select ('f0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'p' || i || '@ensaio.local' from generate_series(1, 20) i;
insert into public.wallet_carteiras (user_id, dados) select id, jsonb_build_object('x', email) from auth.users where email like '%@ensaio.local' and email in ('p1@ensaio.local', 'p2@ensaio.local');
SQL
ANTES=$(impressao)
verif supabase/verificacao/0017_antes.sql "0017 ANTES"
q -f supabase/migrations/0017_bank_vagas.sql >/dev/null && check t "0017 aplicada" || check f "0017 aplicada"
verif supabase/verificacao/0017_depois.sql "0017 DEPOIS"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "0017 não tocou nas carteiras"

# Corrida 1: 20 pessoas diferentes, todas com exceção 1, limite global 1 → exatamente 1 reserva
q -c "update bank_privado.cotas set limite_global = 1 where ambiente = 'production'; insert into bank_privado.cotas_pessoa select id, 'production', 1 from auth.users where email like '%@ensaio.local';" >/dev/null
for i in $(seq 1 20); do
  psql -qtA -d $DB -c "set role service_role; select public.bank_srv_vaga_reservar('f0000000-0000-4000-8000-$(printf %012d $i)', 'production')->>'ok'" > /tmp/corrida_$i.txt 2>&1 &
done; wait
check "$([ "$(cat /tmp/corrida_*.txt | grep -c '^true$')" = 1 ] && echo t || echo f)" "20 sessões simultâneas, limite 1: exatamente 1 reserva ($(cat /tmp/corrida_*.txt | grep -c '^true$'))"
check "$(q -c "select count(*) = 1 from bank_privado.vagas where ambiente = 'production' and estado = 'reservada'")" "banco confirma 1 reserva"
# Corrida 2: a mesma pessoa em 10 abas ao mesmo tempo, limite 5 → 1 reserva (as outras EM_ANDAMENTO)
q -c "update bank_privado.cotas set limite_global = 5 where ambiente = 'production'; update bank_privado.cotas_pessoa set limite = 5; update bank_privado.vagas set estado = 'cancelada', resolvida_em = now() where estado = 'reservada';" >/dev/null
rm -f /tmp/corrida_*.txt
for i in $(seq 1 10); do
  psql -qtA -d $DB -c "set role service_role; select public.bank_srv_vaga_reservar('f0000000-0000-4000-8000-000000000002', 'production')->>'ok'" > /tmp/corrida_$i.txt 2>&1 &
done; wait
check "$([ "$(cat /tmp/corrida_*.txt | grep -c '^true$')" = 1 ] && echo t || echo f)" "mesma pessoa em 10 abas: exatamente 1 reserva ($(cat /tmp/corrida_*.txt | grep -c '^true$'))"
rm -f /tmp/corrida_*.txt
# Produção volta ao estado inicial do ensaio
q -c "update bank_privado.cotas set limite_global = 0 where ambiente = 'production'; delete from bank_privado.cotas_pessoa;" >/dev/null
verif supabase/verificacao/0016_depois.sql "0016 continua íntegra"
verif supabase/verificacao/0011_depois.sql "0011 continua íntegra"
q -f supabase/rollback/0017_reverter.sql >/dev/null && check t "reversão" || check f "reversão"
check "$(q -c "select to_regclass('bank_privado.vagas') is null and to_regclass('bank_privado.cotas') is null")" "reversão tirou o controle"
verif supabase/verificacao/0016_depois.sql "após reversão: 0016 íntegra"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "após reversão: carteiras idênticas"
q -f supabase/migrations/0017_bank_vagas.sql >/dev/null && q -f supabase/migrations/0017_bank_vagas.sql >/dev/null && check t "0017 reaplicada duas vezes" || check f "reaplicação"
verif supabase/verificacao/0017_depois.sql "0017 DEPOIS (de novo)"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
