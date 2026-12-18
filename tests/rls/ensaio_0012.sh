#!/usr/bin/env bash
# Ensaio da 0012 num banco igual à PRODUÇÃO de hoje: 0001–0010 aplicadas, 0011 NÃO, 0012 NÃO.
# Sequência real: app publicado gravando direto → cópia → verificação antes → 0012 → verificação depois →
# app antigo e novo juntos → dois aparelhos em conflito → reversão → app sem versão → reaplicação.
# Só dados fictícios. Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres bash tests/rls/ensaio_0012.sh
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=savia_ensaio; OK=0; FALHA=0
q() { psql -qtA -v ON_ERROR_STOP=1 -d $DB "$@" 2> >(grep -v NOTICE >&2); }
check() { if [ "$1" = "t" ]; then echo "OK    $2"; OK=$((OK+1)); else echo "FALHA $2 (obtido: $1)"; FALHA=$((FALHA+1)); fi; }
verif() { local saida; saida=$(q -F'|' -f "$1") || { check erro "$2"; return; }
  local n; n=$(echo "$saida" | grep -c '|f$'); check "$([ "$n" = 0 ] && echo t || echo "$n linha(s) ok=false")" "$2 ($(echo "$saida" | grep -c '|t$') linhas ok)"; }
U1=e5e5e5e5-0000-4000-8000-0000000000e5; U2=f6f6f6f6-0000-4000-8000-0000000000f6
como() { echo "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false); set role authenticated;"; }
# Gravação do app publicado: upsert direto na tabela
app_antigo() { q -c "$(como $1) insert into public.wallet_carteiras (user_id, dados, updated_at) values ('$1', '$2', now()) on conflict (user_id) do update set dados = excluded.dados, updated_at = excluded.updated_at;" >/dev/null; }
# Gravação do app novo: função com versão → "t|versao" ou "f|versao"
app_novo() { q -c "$(como $1) select (case when ok then 't' else 'f' end) || '|' || v from public.wallet_salvar_carteira('$2', $3);" | tail -1; }
ler() { q -c "select $2 from public.wallet_carteiras where user_id = '$1'"; }

psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -f tests/rls/00_supabase_shim.sql >/dev/null 2>&1
for f in supabase/migrations/00{01,03,05,06,07,08,09,10}_*.sql; do q -f "$f" >/dev/null 2>&1; done
echo "== produção simulada: 0001–0010 (0011 e 0012 ausentes)"
q -c "insert into auth.users (id, email) values ('$U1', 'u1@teste.local'), ('$U2', 'u2@teste.local')" >/dev/null
app_antigo $U1 '{"contas":[{"id":"x","saldo":100}]}'; app_antigo $U2 '{"contas":[{"id":"y","saldo":50}]}'
check "$(q -c "select to_regprocedure('public.wallet_salvar_carteira(jsonb,bigint)') is null")" "sem a 0012: função não existe (app usa o modo sem versão)"
check "$(q -c "select count(*) = 2 from public.wallet_carteiras")" "app publicado grava direto sem a 0012"

echo "== 1. cópia"
COPIA=$(q -F'|' -f supabase/backup/0012_copia_antes.sql | tail -1)
check "$([ "$COPIA" = "2|2|t|f" ] && echo t || echo "$COPIA")" "cópia: 2 = 2, iguais, fora do navegador"
q -f supabase/backup/0012_copia_antes.sql >/dev/null; check "$(q -c "select count(*) = 2 from savia_copias.wallet_carteiras_antes_0012")" "cópia reexecutada não duplica"
echo "== 2. antes";  verif supabase/verificacao/0012_antes.sql "verificação ANTES"
echo "== 3. migração"; q -f supabase/migrations/0012_sincronizacao.sql >/dev/null && check t "0012 aplicada" || check f "0012 aplicada"
echo "== 4. depois"; verif supabase/verificacao/0012_depois.sql "verificação DEPOIS"
check "$(q -c "select count(*) = 2 and bool_and(versao = 1) from public.wallet_carteiras")" "carteiras existentes ficaram com versão 1, mesmos dados"
check "$(q -c "select (select md5(string_agg(user_id::text || dados::text, '|' order by user_id)) from public.wallet_carteiras) = (select md5(string_agg(user_id::text || dados::text, '|' order by user_id)) from savia_copias.wallet_carteiras_antes_0012)")" "conteúdo idêntico à cópia"

echo "== 5. app antigo e app novo juntos"
check "$([ "$(app_novo $U1 '{"contas":[{"id":"x","saldo":110}]}' 1)" = "t|2" ] && echo t || echo f)" "app novo grava com versão (1 → 2)"
app_antigo $U1 '{"contas":[{"id":"x","saldo":120}]}'
check "$(q -c "select versao = 3 from public.wallet_carteiras where user_id = '$U1'")" "app antigo (cache) ainda grava e a versão sobe (2 → 3)"
check "$([ "$(app_novo $U1 '{"contas":[{"id":"x","saldo":999}]}' 2)" = "f|3" ] && echo t || echo f)" "app novo com versão velha NÃO sobrescreve o que o antigo gravou (conflito)"
check "$([ "$(ler $U1 "dados->'contas'->0->>'saldo'")" = 120 ] && echo t || echo f)" "valor do antigo preservado"

echo "== 6. dois aparelhos"
V=$(ler $U2 versao)
R1=$(app_novo $U2 '{"contas":[{"id":"y","saldo":60}],"aparelho":"celular"}' $V)
R2=$(app_novo $U2 '{"contas":[{"id":"y","saldo":70}],"aparelho":"notebook"}' $V)
check "$([ "${R1%%|*}" = t ] && [ "${R2%%|*}" = f ] && echo t || echo "$R1 / $R2")" "celular grava; notebook com a mesma base recebe conflito"
check "$([ "$(ler $U2 "dados->>'aparelho'")" = celular ] && echo t || echo f)" "gravação do notebook não apagou a do celular"
R3=$(app_novo $U2 '{"contas":[{"id":"y","saldo":70}],"aparelho":"celular+notebook"}' "${R2#*|}")
check "$([ "${R3%%|*}" = t ] && echo t || echo "$R3")" "notebook junta com a versão atual e grava"
check "$(q -c "$(como $U1) select count(*) = 0 from public.wallet_salvar_carteira('{\"hack\":1}', 0) where ok; reset role;" | tail -1)" "U1 não cria/sobrescreve nada usando base 0"
check "$(q -c "select not (dados ? 'hack') from public.wallet_carteiras where user_id = '$U2'")" "carteira de U2 intacta"

echo "== 7. reversão"
q -f supabase/rollback/0012_reverter.sql >/dev/null && check t "rollback aplicado" || check f "rollback aplicado"
check "$(q -c "select count(*) = 2 from public.wallet_carteiras")" "rollback não apagou carteiras"
check "$([ "$(ler $U2 "dados->>'aparelho'")" = celular+notebook ] && echo t || echo f)" "rollback manteve o conteúdo mais recente"
app_antigo $U1 '{"contas":[{"id":"x","saldo":130}]}'
check "$([ "$(ler $U1 "dados->'contas'->0->>'saldo'")" = 130 ] && echo t || echo f)" "depois do rollback o app grava no modo sem versão"
q -c "$(como $U1) select * from public.wallet_salvar_carteira('{}', 1);" >/dev/null 2>&1; check "$([ $? -ne 0 ] && echo t || echo f)" "função some (o app detecta e cai no modo sem versão)"
check "$(q -c "select has_function_privilege('anon', 'public.wallet_email_do_usuario(text)', 'EXECUTE')")" "login legado preservado (0011 continua fora)"

echo "== 8. reaplicação"
q -f supabase/migrations/0012_sincronizacao.sql >/dev/null && q -f supabase/migrations/0012_sincronizacao.sql >/dev/null && check t "0012 reaplicada duas vezes sem erro" || check f "0012 reaplicada"
verif supabase/verificacao/0012_depois.sql "verificação DEPOIS (de novo)"

echo "== 9. restauração (só com decisão da dona)"
q -f supabase/backup/0012_restaurar.sql >/dev/null
check "$([ "$(ler $U1 "dados->'contas'->0->>'saldo'")" = 100 ] && echo t || echo f)" "restauração devolve o conteúdo da cópia"
q -f supabase/backup/0012_apagar_copia.sql >/dev/null; check "$(q -c "select to_regnamespace('savia_copias') is null")" "cópia apagada no fim"
echo; echo "$OK ok, $FALHA falharam"; [ "$FALHA" = 0 ]
