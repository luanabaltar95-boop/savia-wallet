#!/usr/bin/env bash
# =========================================================
# Pilha local "tipo Supabase" sem Docker, para testar o login seguro
# de ponta a ponta com o Auth OFICIAL do Supabase (binário supabase/auth),
# PostgREST (mesma API do Supabase) e a Edge Function "entrar" no Deno.
# Requisitos: Postgres 15+ (psql), e os binários em $FERR:
#   auth (github.com/supabase/auth/releases), postgrest, deno
# Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools bash tests/e2e/subir.sh [ate]
#   ate = 0010 (simula o meio da transição) ou 0011 (padrão: tudo)
# Tudo fictício. Nunca aponte para o banco de produção.
# =========================================================
set -euo pipefail
cd "$(dirname "$0")/../.."
FERR=${FERR:-/tmp/tools}; DB=${DB:-savia_e2e}; ATE=${1:-0011}
SEGREDO="segredo-de-teste-local-com-32-caracteres!!"
pkill -f "/auth serve" 2>/dev/null || true; pkill -f "postgrest" 2>/dev/null || true; pkill -f "deno run.*entrar" 2>/dev/null || true; sleep 1
psql -qd postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
psql -qd $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login password 'auth' createrole; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login password 'teste' noinherit; end if;
end \$\$;
grant anon, authenticated, service_role to authenticator;
create schema if not exists auth authorization supabase_auth_admin;
grant create on database $DB to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
SQL
export GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin:auth@127.0.0.1:${PGPORT:-5499}/$DB?sslmode=disable"
export GOTRUE_DB_MIGRATIONS_PATH="$FERR/migrations" GOTRUE_JWT_SECRET="$SEGREDO" GOTRUE_JWT_EXP=${JWT_EXP:-3600} GOTRUE_JWT_AUD=authenticated
export GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role API_EXTERNAL_URL=http://127.0.0.1:9999
export GOTRUE_SITE_URL=http://127.0.0.1:8765 GOTRUE_URI_ALLOW_LIST="http://127.0.0.1:8765/*" GOTRUE_API_HOST=127.0.0.1 PORT=9999
# Como a produção ("https://savia-wallet.vercel.app/**")
if [ "${AUTH_PRODUCAO:-0}" = 1 ]; then export GOTRUE_URI_ALLOW_LIST="http://127.0.0.1:8765/**"; fi
# Regras do Auth. Padrão = testes antigos. AUTH_PRODUCAO=1 = regras da produção
# (confirmar e-mail, senha 12+, senha atual ao trocar, reautenticação).
if [ "${AUTH_PRODUCAO:-0}" = 1 ]; then
  export GOTRUE_MAILER_AUTOCONFIRM=false GOTRUE_PASSWORD_MIN_LENGTH=12
  export GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_CURRENT_PASSWORD=true GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION=true
  export GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED=true GOTRUE_MAILER_OTP_EXP=${OTP_EXP:-3600}
  export GOTRUE_SMTP_SENDER_NAME="Savia Wallet"
  # MODELOS=savia: modelos de e-mail do repositório (supabase/templates), servidos pelo gateway
  if [ "${MODELOS:-padrao}" = savia ]; then
    T=http://127.0.0.1:8765/supabase/templates
    export GOTRUE_MAILER_TEMPLATES_INVITE=$T/convite.html GOTRUE_MAILER_TEMPLATES_CONFIRMATION=$T/confirmar.html
    export GOTRUE_MAILER_TEMPLATES_RECOVERY=$T/recuperar.html GOTRUE_MAILER_TEMPLATES_EMAIL_CHANGE=$T/trocar_email.html
    export GOTRUE_MAILER_TEMPLATES_MAGIC_LINK=$T/magic_link.html GOTRUE_MAILER_TEMPLATES_REAUTHENTICATION=$T/reautenticar.html
    export GOTRUE_MAILER_SUBJECTS_INVITE="Convite para a Savia Wallet" GOTRUE_MAILER_SUBJECTS_RECOVERY="Criar nova senha na Savia Wallet"
  fi
else
  export GOTRUE_MAILER_AUTOCONFIRM=true
fi
export GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=2525
export GOTRUE_SMTP_ADMIN_EMAIL=nao-responda@teste.local GOTRUE_LOG_LEVEL=warn GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 GOTRUE_SMTP_MAX_FREQUENCY=1s
"$FERR/auth" migrate >/dev/null
# Permissões padrão do Supabase
psql -qd $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Como no Supabase hospedado: tudo novo no schema public já nasce liberado para os papéis da API
-- (quem protege é a RLS e os revokes das migrações)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL
for f in supabase/migrations/*.sql; do
  case "$f" in *PRIVADO*) continue;; esac
  n=$(basename "$f" | cut -c1-4); if [ "$n" \> "$ATE" ]; then continue; fi
  # PULAR="0011 …": migrações que ficam de fora (ex.: 0011 ainda não aplicada em produção)
  case " ${PULAR:-} " in *" $n "*) continue;; esac
  psql -qd $DB -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
psql -qd $DB -c "grant all on all tables in schema public to service_role; grant all on all sequences in schema public to service_role;" >/dev/null
echo "migrações aplicadas até $ATE"
nohup "$FERR/auth" serve > /tmp/e2e-auth.log 2>&1 &
cat > /tmp/e2e-pgrst.conf <<CONF
db-uri = "postgres://authenticator:teste@127.0.0.1:${PGPORT:-5499}/$DB"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$SEGREDO"
server-port = 3999
server-host = "127.0.0.1"
CONF
nohup "$FERR/postgrest" /tmp/e2e-pgrst.conf > /tmp/e2e-pgrst.log 2>&1 &
CHAVES=$(python3 tests/e2e/chaves.py "$SEGREDO")
ANON=$(echo "$CHAVES" | sed -n 1p); SERV=$(echo "$CHAVES" | sed -n 2p)
SUPABASE_URL=http://127.0.0.1:3999 SAVIA_AUTH_URL=http://127.0.0.1:9999 SAVIA_REST_URL=http://127.0.0.1:3999 \
SUPABASE_ANON_KEY="$ANON" SUPABASE_SERVICE_ROLE_KEY="$SERV" SAVIA_ORIGENS="http://127.0.0.1:8765" SAVIA_HMAC_SEGREDO="segredo-hmac-so-para-testes-locais-0123456789" DENO_DIR=/tmp/denodir DENO_NO_UPDATE_CHECK=1 \
nohup "$FERR/deno" run --allow-net --allow-env supabase/functions/entrar/index.ts > /tmp/e2e-funcao.log 2>&1 &
sleep 4
echo "auth :9999 · api :3999 · função :8000 · logs em /tmp/e2e-*.log"
