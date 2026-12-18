#!/usr/bin/env bash
# Bank Connect B3 — testes das funções sem rede externa:
#  1) unidade (cifragem, assinatura de webhook, travas de ambiente)
#  2) ponta a ponta: banco local com todas as migrações (via tests/rls/rodar.sh) + PostgREST + Plaid simulada
# Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres DENO=/caminho/deno POSTGREST=/caminho/postgrest bash tests/bank/funcoes.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DENO=${DENO:-deno}; POSTGREST=${POSTGREST:-postgrest}
SEGREDO=$(python3 -c "import re;print(re.search(r'SEGREDO\", \"([^\"]+)\"', open('tests/rls/api.py').read()).group(1))")
NO_COLOR=1 $DENO test supabase/functions/_bank/unidade.test.ts
bash tests/rls/rodar.sh > /tmp/bank_rls.txt 2>&1 || { tail -20 /tmp/bank_rls.txt; exit 1; }
CONF=$(mktemp); cat > "$CONF" <<C
db-uri = "postgres://authenticator@/savia_rls?host=${PGHOST:-/tmp}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SEGREDO"
server-port = 3999
C
psql -qd savia_rls -c "alter role authenticator with login" >/dev/null
$POSTGREST "$CONF" > /tmp/bank_pgrst.log 2>&1 & P=$!
trap 'kill $P 2>/dev/null; rm -f "$CONF"' EXIT
sleep 2
API=http://127.0.0.1:3999 SEGREDO="$SEGREDO" NO_COLOR=1 $DENO test --allow-net=127.0.0.1 --allow-run=psql --allow-env supabase/functions/_bank/integracao.test.ts
