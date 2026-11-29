#!/usr/bin/env bash
# =========================================================
# Testes da Edge Function "entrar" PUBLICADA (produção), do seu computador.
# Não precisa publicar o frontend. Use SÓ a conta de TESTE (a do convite).
#
#   bash tests/producao/testar_entrar.sh
#
# Segurança deste script:
#  · URL, chave publishable, @, e-mail e senha são DIGITADOS aqui (read),
#    a chave e a senha sem aparecer na tela; nada vai para o histórico do
#    Terminal (o comando acima é a única linha registrada)
#  · a senha vai para o curl pela entrada padrão (não aparece na lista de
#    processos); a chave, por um arquivo temporário só seu, apagado no fim
#  · as respostas mostram só status, tempo e NOMES dos campos; tokens nunca
#    são exibidos; a sessão aberta pelo teste é encerrada em seguida
#  · nenhuma chave secreta (service_role / sb_secret) é usada ou pedida
#
# Etapa "limite" (opcional, pede confirmação): bloqueia a conta de TESTE
# neste IP por 15 minutos. Sua conta principal não é afetada.
# =========================================================
set -u
umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"; unset SAVIA_SENHA SAVIA_CHAVE' EXIT
ORIGEM="${ORIGEM:-https://savia-wallet.vercel.app}"

read -r -p "URL do projeto (https://xxxx.supabase.co): " SUPA
SUPA="${SUPA%/}"
read -rs -p "Chave publishable/anon do projeto (não aparece): " SAVIA_CHAVE; echo
read -r -p "@ da conta de TESTE (ex.: @teste.savia): " TESTE_AT
read -r -p "E-mail da conta de TESTE: " TESTE_EMAIL
read -rs -p "Senha da conta de TESTE (não aparece): " SAVIA_SENHA; echo
FN="$SUPA/functions/v1/entrar"

printf 'apikey: %s\nAuthorization: Bearer %s\n' "$SAVIA_CHAVE" "$SAVIA_CHAVE" > "$TMP/como_app"
printf 'apikey: %s\n' "$SAVIA_CHAVE" > "$TMP/so_apikey"
case "$SAVIA_CHAVE" in
  sb_publishable_*) TIPO="nova (sb_publishable_…)";;
  eyJ*) TIPO="antiga (JWT anon)";;
  *) TIPO="desconhecido";;
esac
unset SAVIA_CHAVE

esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }
SENHA_J=$(esc "$SAVIA_SENHA"); unset SAVIA_SENHA
AT_J=$(esc "$TESTE_AT"); EMAIL_J=$(esc "$TESTE_EMAIL")
ALEATORIO="naoexiste$(date +%s)$$"

ok=0; atencao=0
res() { if [ "$1" = ok ]; then ok=$((ok+1)); printf '  ✅ %s\n' "$2"; else atencao=$((atencao+1)); printf '  ⚠️  %s\n' "$2"; fi; }

# chamar <arquivo-de-saida> <cabecalhos(como_app|so_apikey)> <corpo-json> [cabeçalho extra...]
chamar() {
  local saida="$1" cab="$2" corpo="$3"; shift 3
  local extra=(); local h
  for h in "$@"; do extra+=(-H "$h"); done
  printf '%s' "$corpo" | curl -sS -o "$TMP/$saida.corpo" -D "$TMP/$saida.cab" -w '%{http_code} %{time_total}' \
    -X POST "$FN" -H @"$TMP/$cab" -H "Content-Type: application/json" ${extra[@]+"${extra[@]}"} --data-binary @- > "$TMP/$saida.st" 2>/dev/null
  STATUS=000; TEMPO=0
  read -r STATUS TEMPO < "$TMP/$saida.st" || true
  STATUS=${STATUS:-000}
  if grep -q '"access_token"' "$TMP/$saida.corpo" 2>/dev/null; then CAMPOS="sessao (conteúdo não exibido)"
  else CAMPOS=$(grep -o '"[a-z_]*":' "$TMP/$saida.corpo" 2>/dev/null | sort -u | tr -d '":' | tr '\n' ' '); fi
  ERRO=$(sed -n 's/.*"erro":"\([^"]*\)".*/\1/p' "$TMP/$saida.corpo" 2>/dev/null)
  printf '  → %s em %ss · campos: %s%s\n' "$STATUS" "$TEMPO" "${CAMPOS:-nenhum}" "${ERRO:+· \"$ERRO\"}"
}
# encerra a sessão que o teste abriu (o token não aparece em lugar nenhum)
encerrar() {
  local tok; tok=$(sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p' "$TMP/$1.corpo")
  [ -n "$tok" ] || return 0
  printf 'Authorization: Bearer %s\n' "$tok" > "$TMP/bearer"; unset tok
  local st; st=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$SUPA/auth/v1/logout?scope=local" -H @"$TMP/so_apikey" -H @"$TMP/bearer")
  rm -f "$TMP/bearer" "$TMP/$1.corpo"
  printf '  (sessão do teste encerrada: %s)\n' "$st"
}

echo; echo "== 1. Chaves e Secrets (chave $TIPO) =="
echo "Consulta de @ livre, com os mesmos cabeçalhos do app:"
chamar disp1 como_app "{\"acao\":\"disponivel\",\"usuario\":\"$ALEATORIO\"}"
if [ "$STATUS" = 200 ]; then res ok "função responde e usa o banco com a chave do servidor (Secrets e chaves funcionando)"
elif [ "$STATUS" = 503 ]; then res x "503: falta SAVIA_HMAC_SEGREDO (32+), SAVIA_ORIGENS ou as chaves do servidor"
elif [ "$STATUS" = 401 ]; then res x "401 antes da função: o Supabase recusou o cabeçalho Authorization com esta chave (ver passo seguinte)"
else res x "resposta inesperada ($STATUS)"; fi
echo "Só com o cabeçalho apikey:"
chamar disp2 so_apikey "{\"acao\":\"disponivel\",\"usuario\":\"$ALEATORIO\"}"
[ "$STATUS" = 200 ] && res ok "funciona também só com apikey" || res x "só com apikey: $STATUS"

echo; echo "== 2. Restrição de origem =="
echo "Navegador de outro site:"
chamar orig1 como_app "{\"acao\":\"disponivel\",\"usuario\":\"$ALEATORIO\"}" "Origin: https://site-estranho.example"
[ "$STATUS" = 403 ] && res ok "outra origem recusada (403)" || res x "outra origem NÃO foi recusada ($STATUS)"
echo "Site oficial:"
chamar orig2 como_app "{\"acao\":\"disponivel\",\"usuario\":\"$ALEATORIO\"}" "Origin: $ORIGEM"
ACAO=$(tr -d '\r' < "$TMP/orig2.cab" | sed -n 's/^[Aa]ccess-[Cc]ontrol-[Aa]llow-[Oo]rigin: //p')
[ "$STATUS" = 200 ] && [ "$ACAO" = "$ORIGEM" ] && res ok "origem oficial aceita e liberada no CORS" || res x "origem oficial: $STATUS, CORS: ${ACAO:-ausente}"
PRE=$(curl -sS -o /dev/null -D - -X OPTIONS "$FN" -H "Origin: https://site-estranho.example" -H "Access-Control-Request-Method: POST" | tr -d '\r' | sed -n 's/^[Aa]ccess-[Cc]ontrol-[Aa]llow-[Oo]rigin: //p')
[ "$PRE" != "https://site-estranho.example" ] && res ok "pré-verificação (CORS) não libera outro site" || res x "CORS libera outro site"

echo; echo "== 3. Login válido por @ =="
chamar at como_app "{\"acao\":\"entrar\",\"login\":\"$AT_J\",\"senha\":\"$SENHA_J\"}" "Origin: $ORIGEM"
grep -q '"access_token"' "$TMP/at.corpo" && [ "$STATUS" = 200 ] && res ok "entrou por @ (sessão recebida; não exibida)" || res x "login por @: $STATUS"
encerrar at

echo; echo "== 4. Login válido por e-mail =="
chamar em como_app "{\"acao\":\"entrar\",\"login\":\"$EMAIL_J\",\"senha\":\"$SENHA_J\"}" "Origin: $ORIGEM"
grep -q '"access_token"' "$TMP/em.corpo" && [ "$STATUS" = 200 ] && res ok "entrou por e-mail" || res x "login por e-mail: $STATUS"
encerrar em

echo; echo "== 5. Senha incorreta / usuário inexistente (respostas iguais, sem dados pessoais) =="
echo "Senha errada:";        chamar e1 como_app "{\"acao\":\"entrar\",\"login\":\"$AT_J\",\"senha\":\"errada-de-proposito-1\"}" "Origin: $ORIGEM"; S1=$STATUS
echo "@ inexistente:";       chamar e2 como_app "{\"acao\":\"entrar\",\"login\":\"@$ALEATORIO\",\"senha\":\"errada-de-proposito-1\"}" "Origin: $ORIGEM"; S2=$STATUS
echo "E-mail inexistente:";  chamar e3 como_app "{\"acao\":\"entrar\",\"login\":\"$ALEATORIO@exemplo.invalid\",\"senha\":\"errada-de-proposito-1\"}" "Origin: $ORIGEM"; S3=$STATUS
[ "$S1" = 401 ] && [ "$S2" = 401 ] && [ "$S3" = 401 ] && res ok "os três: 401" || res x "status diferentes: $S1 / $S2 / $S3"
cmp -s "$TMP/e1.corpo" "$TMP/e2.corpo" && cmp -s "$TMP/e1.corpo" "$TMP/e3.corpo" && res ok "corpo idêntico nos três (não revela se a conta existe)" || res x "corpos diferentes entre os erros"
if grep -q '@' "$TMP/e1.corpo" "$TMP/e2.corpo" "$TMP/e3.corpo"; then res x "resposta de erro contém @ ou e-mail"; else res ok "nenhum @ ou e-mail nas respostas de erro"; fi
echo "Recuperar senha (conta de teste × inexistente) — manda 1 e-mail para a conta de teste:"
chamar r1 como_app "{\"acao\":\"recuperar\",\"login\":\"$AT_J\",\"redirectTo\":\"$ORIGEM/\"}" "Origin: $ORIGEM"; R1=$STATUS
chamar r2 como_app "{\"acao\":\"recuperar\",\"login\":\"@$ALEATORIO\",\"redirectTo\":\"$ORIGEM/\"}" "Origin: $ORIGEM"; R2=$STATUS
[ "$R1" = 200 ] && [ "$R2" = 200 ] && cmp -s "$TMP/r1.corpo" "$TMP/r2.corpo" && res ok "recuperar: mesma resposta com ou sem conta" || res x "recuperar: $R1 / $R2 ou corpos diferentes"

echo; echo "== 6. Controle de tentativas =="
read -r -p "Bloquear a conta de TESTE neste IP por 15 min para provar o limite? (s/N) " SIM
if [ "${SIM:-N}" = s ] || [ "${SIM:-N}" = S ]; then
  n=0; while [ $n -lt 8 ]; do
    n=$((n+1)); chamar lim como_app "{\"acao\":\"entrar\",\"login\":\"$AT_J\",\"senha\":\"errada-de-proposito-2\"}" "Origin: $ORIGEM"
    [ "$STATUS" = 429 ] && break
  done
  [ "$STATUS" = 429 ] && res ok "bloqueou na tentativa $n desta rodada (+1 erro do passo 5; limite: 5 por conta e IP em 15 min)" || res x "não bloqueou depois de 8 tentativas"
  echo "Senha CERTA durante o bloqueio:"
  chamar blq como_app "{\"acao\":\"entrar\",\"login\":\"$AT_J\",\"senha\":\"$SENHA_J\"}" "Origin: $ORIGEM"
  [ "$STATUS" = 429 ] && res ok "bloqueio vale também para a senha certa (429, sem sessão)" || { res x "senha certa passou durante o bloqueio ($STATUS)"; encerrar blq; }
  echo "Mesmo pedido fingindo outro IP (cabeçalho X-Forwarded-For inventado):"
  chamar spoof como_app "{\"acao\":\"entrar\",\"login\":\"$AT_J\",\"senha\":\"errada-de-proposito-2\"}" "Origin: $ORIGEM" "X-Forwarded-For: 203.0.113.$((RANDOM % 250 + 1))"
  if [ "$STATUS" = 429 ]; then res ok "IP inventado não escapa do limite"
  else res x "IP inventado escapou do limite ($STATUS): publicar a versão da função com CF-Connecting-IP (branch evolucao-001)"; fi
else
  echo "  (pulado)"
fi

echo; echo "== Resultado: $ok ok, $atencao com atenção =="
echo "Agora: Supabase → Edge Functions → entrar → Logs. Devem aparecer só linhas como"
echo '  {"fn":"entrar","evento":"falhou","chave":"1a2b3c4d"}  — sem e-mail, @, senha ou token.'
