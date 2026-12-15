#!/usr/bin/env bash
# B6.4 — Ensaio das migrações bancárias num banco igual ao de PRODUÇÃO:
# 0001, 0003, 0005–0012 (inclusive a 0011, aplicada em produção em 12/12) com carteiras fictícias,
# depois 0013 → 0016 (antes → aplica → depois, uma de cada vez), conferências de integridade,
# reversão em cadeia 0016 → 0013 e reaplicação (duas vezes). Só dados de teste; nada de produção.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio_b64; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 ($1)"; FALHA=$((FALHA+1)); fi; }
verif() { local s; s=$(q -F'|' -f "$1") || { check erro "$2"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$2 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$2"; }; }
# A 0012_depois tem uma linha da B6.3 ("0011 continua sem aplicar") que deixou de valer com a 0011 em produção: ignorada só ela.
verif12() { local s; s=$(q -F'|' -f supabase/verificacao/0012_depois.sql | grep -v '^0011 continua sem aplicar') || { check erro "$1"; return; }; local n; n=$(echo "$s" | grep -c '|f$'); [ "$n" = 0 ] && check t "$1 ($(echo "$s" | grep -c '|t$') linhas ok)" || { echo "$s" | grep '|f$'; check f "$1"; }; }
impressao() { q -c "select md5(coalesce(string_agg(user_id::text || dados::text || versao::text, '|' order by user_id), '')) from public.wallet_carteiras"; }

psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10,11,12}_*.sql; do q -f "$f" >/dev/null || check f "base: $f"; done

# Três carteiras fictícias, como em produção (tamanhos diferentes, uma com versão avançada)
q >/dev/null <<'SQL'
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'a@ensaio.local'),
  ('b0000000-0000-0000-0000-00000000000b', 'b@ensaio.local'),
  ('c0000000-0000-0000-0000-00000000000c', 'c@ensaio.local');
insert into public.wallet_perfis (user_id, usuario) values
  ('a0000000-0000-0000-0000-00000000000a', 'ensaio_a'), ('b0000000-0000-0000-0000-00000000000b', 'ensaio_b'), ('c0000000-0000-0000-0000-00000000000c', 'ensaio_c');
insert into public.wallet_carteiras (user_id, dados) values
  ('a0000000-0000-0000-0000-00000000000a', jsonb_build_object('contas', jsonb_build_array(jsonb_build_object('id','c1','nome','Conta fictícia','saldo',100)), 'gastos', '[]'::jsonb, 'tema', 'claro')),
  ('b0000000-0000-0000-0000-00000000000b', '{"contas":[]}'::jsonb),
  ('c0000000-0000-0000-0000-00000000000c', '{}'::jsonb);
update public.wallet_carteiras set dados = dados || '{"x":1}'::jsonb where user_id = 'a0000000-0000-0000-0000-00000000000a';
SQL
check "$(q -c "select (select versao from public.wallet_carteiras where user_id = 'a0000000-0000-0000-0000-00000000000a') > 1")" "base igual à produção: versão da carteira avança (0012)"
verif supabase/verificacao/0011_depois.sql "base: privacidade 0011 em vigor"
verif12 "base: sincronização 0012 em vigor"
ANTES=$(impressao)

for n in 0013 0014 0015 0016; do
  verif supabase/verificacao/${n}_antes.sql "$n ANTES"
  q -f supabase/migrations/${n}_*.sql >/dev/null && check t "$n aplicada" || check f "$n aplicada"
  verif supabase/verificacao/${n}_depois.sql "$n DEPOIS"
  check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "$n não tocou nas carteiras"
done

verif supabase/verificacao/0011_depois.sql "depois das bancárias: privacidade 0011 continua"
verif12 "depois das bancárias: sincronização 0012 continua"
check "$(q -c "select count(*) = 0 from bank_privado.liberacoes")" "ninguém liberado (liberações vazias)"
check "$(q -c "select bool_and(not public.bank_srv_liberado(id)) from auth.users")" "nenhuma conta liberada pelo servidor"
check "$(q -c "select (select count(*) from public.bank_conexoes) = 0")" "nenhuma conexão bancária criada"
check "$(q -c "select not has_function_privilege('anon', 'public.bank_liberado()', 'execute')")" "anônimo não consulta liberação"
check "$(q -c "select not has_table_privilege('authenticated', 'bank_privado.liberacoes', 'insert') and not has_table_privilege('authenticated', 'bank_privado.liberacoes', 'select')")" "usuário logado não se libera sozinho"

# Reversão em cadeia e reaplicação
for n in 0016 0015 0014 0013; do
  q -f supabase/rollback/${n}_reverter.sql >/dev/null && check t "reversão $n" || check f "reversão $n"
done
check "$(q -c "select to_regclass('public.bank_conexoes') is null and to_regclass('bank_privado.liberacoes') is null")" "reversão completa: nada do Bank Connect sobra"
verif supabase/verificacao/0011_depois.sql "após reversão: 0011 intacta"
verif12 "após reversão: 0012 intacta"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "após reversão: carteiras idênticas"
for i in 1 2; do for n in 0013 0014 0015 0016; do q -f supabase/migrations/${n}_*.sql >/dev/null || check f "reaplicação $i: $n"; done; done
check t "0013–0016 reaplicadas duas vezes"
verif supabase/verificacao/0016_depois.sql "reaplicação: 0016 DEPOIS"
check "$([ "$(impressao)" = "$ANTES" ] && echo t || echo f)" "reaplicação: carteiras idênticas"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
