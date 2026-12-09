#!/usr/bin/env bash
# =========================================================
# Bank Connect B3 — teste das funções PUBLICADAS no projeto de TESTE com a Plaid SANDBOX.
# Roda do seu computador; não precisa de tela (a tela é a B4). Use SÓ a conta de TESTE.
#
#   bash tests/bank/testar_sandbox.sh
#
# Segurança:
#  · URL, chave publishable, e-mail e senha da conta de TESTE são DIGITADOS (read), chave e senha sem eco;
#    nada vai para o histórico; senha via entrada padrão; arquivos temporários só seus, apagados no fim
#  · mostra só status e campos de resumo; NUNCA mostra tokens; encerra a sessão no fim
#  · não usa nem pede chave secreta (service_role / sb_secret), nem credenciais da Plaid
#  · Sandbox: banco de teste da Plaid ("First Platypus Bank"), dados fictícios
# =========================================================
set -u
umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"; unset SAVIA_SENHA SAVIA_CHAVE' EXIT
ORIGEM="${ORIGEM:-}"
read -r -p "URL do projeto de TESTE (https://xxxx.supabase.co): " SUPA; SUPA="${SUPA%/}"
read -rs -p "Chave publishable/anon do projeto de TESTE (não aparece): " SAVIA_CHAVE; echo
read -r -p "E-mail da conta de TESTE: " EMAIL
read -rs -p "Senha da conta de TESTE (não aparece): " SAVIA_SENHA; echo
printf 'apikey: %s\n' "$SAVIA_CHAVE" > "$TMP/apikey"; unset SAVIA_CHAVE
esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
printf '{"email":"%s","password":"%s"}' "$(esc "$EMAIL")" "$(esc "$SAVIA_SENHA")" | curl -sS -o "$TMP/sessao" -w '%{http_code}' \
  -X POST "$SUPA/auth/v1/token?grant_type=password" -H @"$TMP/apikey" -H "Content-Type: application/json" --data-binary @- > "$TMP/st"
unset SAVIA_SENHA
[ "$(cat "$TMP/st")" = 200 ] || { echo "Não consegui entrar com a conta de teste (status $(cat "$TMP/st"))."; exit 1; }
python3 -c "import json,sys;print('Authorization: Bearer '+json.load(open(sys.argv[1]))['access_token'])" "$TMP/sessao" > "$TMP/auth"
python3 -c "import json,sys;d=json.load(open(sys.argv[1]));open(sys.argv[1],'w').write(json.dumps({'refresh_token':d['refresh_token']}))" "$TMP/sessao"
[ -n "$ORIGEM" ] && printf 'Origin: %s\n' "$ORIGEM" > "$TMP/origem" || : > "$TMP/origem"

ok=0; atencao=0
res() { if [ "$1" = ok ]; then ok=$((ok+1)); printf '  ✅ %s\n' "$2"; else atencao=$((atencao+1)); printf '  ⚠️  %s\n' "$2"; fi; }
# banco <corpo-json> [sem-sessao] → STATUS e RESUMO (só campos seguros)
banco() {
  local cab=(-H @"$TMP/apikey" -H @"$TMP/origem"); [ "${2:-}" = sem-sessao ] || cab+=(-H @"$TMP/auth")
  STATUS=$(printf '%s' "$1" | curl -sS -o "$TMP/r" -w '%{http_code}' -X POST "$SUPA/functions/v1/banco" "${cab[@]}" -H "Content-Type: application/json" --data-binary @-)
  RESUMO=$(python3 -c "
import json,sys
try: d=json.load(open(sys.argv[1]))
except Exception: print('(sem json)'); sys.exit()
seguro={k:v for k,v in d.items() if k in ('ok','erro','codigo','contas','passivos','novas','alteradas','removidas','semMudanca','modo','desconectada','dadosApagados','preparando','transacoes','emAndamento','voltas')}
if 'link_token' in d: seguro['link_token']='(recebido, não exibido)'
if 'conexao' in d: seguro['conexao']='(id recebido)'
print(json.dumps(seguro, ensure_ascii=False))" "$TMP/r")
}
conexao() { python3 -c "import json,sys;print(json.load(open(sys.argv[1])).get('conexao',''))" "$TMP/r"; }

echo "1. Segurança básica"
banco '{"acao":"criar_link"}' sem-sessao; [ "$STATUS" = 401 ] && res ok "sem sessão → 401" || res x "sem sessão → $STATUS"
banco '{"acao":"sincronizar","conexao":"00000000-0000-4000-8000-000000000000"}'; [ "$STATUS" = 404 ] && res ok "conexão inexistente/de outra pessoa → 404" || res x "→ $STATUS $RESUMO"
echo "2. Link"
banco '{"acao":"criar_link"}'; [ "$STATUS" = 200 ] && res ok "link token criado $RESUMO" || res x "criar_link → $STATUS $RESUMO"
echo "2b. Cobertura priorizada (catálogo da Plaid; não garante os dados de cada banco real)"
banco '{"acao":"instituicoes"}'; [ "$STATUS" = 200 ] && { res ok "catálogo consultado"; python3 -c "
import json,sys
for i in json.load(open(sys.argv[1])).get('instituicoes',[]): print(f\"     {i['busca']}: {i['nome']} ({i['id']}) · OAuth {'sim' if i['oauth'] else 'não'} · transações {'sim' if i['transacoes'] else 'não'} · cartões {'sim' if i['cartoes'] else 'não'}\")" "$TMP/r"; } || res x "instituicoes → $STATUS $RESUMO"
echo "3. Conectar banco de teste da Plaid (Sandbox)"
banco '{"acao":"sandbox_simular"}'; CX=$(conexao)
[ "$STATUS" = 201 ] && res ok "conectado $RESUMO" || { res x "sandbox_simular → $STATUS $RESUMO"; [ "$STATUS" = 409 ] && echo "     (já existe uma conexão Sandbox ativa nesta conta: rode de novo depois de desconectar no fim)"; }
if [ -n "$CX" ]; then
  J="\"conexao\":\"$CX\""
  echo "4. Dados"
  banco "{\"acao\":\"contas\",$J}"; [ "$STATUS" = 200 ] && res ok "contas $RESUMO" || res x "contas → $STATUS $RESUMO"
  banco "{\"acao\":\"saldos\",$J}"; [ "$STATUS" = 200 ] && res ok "saldos na hora $RESUMO" || res x "saldos → $STATUS $RESUMO"
  banco "{\"acao\":\"passivos\",$J}"; [ "$STATUS" = 200 ] && res ok "cartões/dívidas $RESUMO" || res x "passivos → $STATUS $RESUMO"
  banco "{\"acao\":\"sincronizar\",$J}"; [ "$STATUS" = 200 ] || [ "$STATUS" = 202 ] && res ok "sincronizar $RESUMO" || res x "sincronizar → $STATUS $RESUMO"
  banco "{\"acao\":\"sincronizar\",$J}"; [ "$STATUS" = 200 ] && res ok "repetir não duplica $RESUMO" || res x "repetir → $STATUS $RESUMO"
  echo "5. Webhook (a Plaid chama a função banco-webhook; confira em Edge Functions → banco-webhook → Logs: evento \"processado\")"
  banco "{\"acao\":\"sandbox_testar\",\"teste\":\"webhook\",$J}"; [ "$STATUS" = 200 ] && res ok "webhook disparado" || res x "webhook → $STATUS $RESUMO"
  echo "6. Reconexão"
  banco "{\"acao\":\"sandbox_testar\",\"teste\":\"reset_login\",$J}"; [ "$STATUS" = 200 ] && res ok "login do banco de teste expirado de propósito" || res x "reset_login → $STATUS"
  banco "{\"acao\":\"sincronizar\",$J}"; [ "$STATUS" = 409 ] && res ok "agora pede reconexão $RESUMO" || res x "esperado 409 RECONECTAR, veio $STATUS $RESUMO"
  banco "{\"acao\":\"reconectar\",$J}"; [ "$STATUS" = 200 ] && res ok "link de reconexão (update mode) $RESUMO" || res x "reconectar → $STATUS $RESUMO"
  echo "     (concluir a reconexão exige a tela do Link: fica para a B4)"
  echo "7. Desconectar (revoga na Plaid, apaga token; apaga os dados de teste)"
  banco "{\"acao\":\"desconectar\",\"apagar\":true,$J}"; [ "$STATUS" = 200 ] && res ok "desconectado $RESUMO" || res x "desconectar → $STATUS $RESUMO"
  banco "{\"acao\":\"sincronizar\",$J}"; [ "$STATUS" = 404 ] && res ok "conexão desconectada não responde mais" || res x "→ $STATUS"
fi
curl -sS -o /dev/null -X POST "$SUPA/auth/v1/logout" -H @"$TMP/apikey" -H @"$TMP/auth" || true
echo; echo "Resultado: $ok ok, $atencao para olhar. Sessão de teste encerrada."
