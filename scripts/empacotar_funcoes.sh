#!/usr/bin/env bash
# Gera um arquivo único por Edge Function (banco, banco-teste, banco-webhook, entrar) (sem importações), para publicar pelo editor
# do painel do Supabase quando o CLI não estiver disponível. Saída: supabase/pacotes/<função>.js
# Requer esbuild (npx esbuild). Não editar os pacotes à mão: rode este script de novo.
set -euo pipefail
cd "$(dirname "$0")/.."
ESBUILD=${ESBUILD:-npx --yes esbuild@0.24}
for f in banco banco-teste banco-webhook entrar; do
  $ESBUILD "supabase/functions/$f/index.ts" --bundle --format=esm --platform=neutral --target=es2022 \
    --outfile="supabase/pacotes/$f.js" --log-level=warning --legal-comments=none \
    --banner:js="// Savia Bank Connect — pacote da função $f, gerado por scripts/empacotar_funcoes.sh a partir de supabase/functions/$f. Não editar à mão."
done
# B6.2: o pacote de PRODUÇÃO não pode ter nenhuma ferramenta de teste
if grep -qE "\"sandbox_[a-z]+\"|sandbox/public_token|sandbox/transactions/create|sandbox/item/|user_transactions_dynamic|CENARIOS_SANDBOX|ferramentasSandbox" supabase/pacotes/banco.js supabase/pacotes/banco-webhook.js; then
  echo "ERRO: ferramenta de teste no pacote de produção" >&2; exit 1
fi
ls -l supabase/pacotes/
