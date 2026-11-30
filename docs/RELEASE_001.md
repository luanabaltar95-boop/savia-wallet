# Release 001 — Product Foundation (publicação controlada)

> Regras: uma etapa por vez; só avança com a anterior **validada**; nenhuma senha, token, chave secreta ou credencial no chat; todo SQL é rodado pela dona do projeto no SQL Editor do Supabase. Em caso de falha **não** se volta automaticamente para políticas vulneráveis: primeiro correção segura ou indisponibilidade temporária da função afetada.

## Controle
| Item | Valor |
|---|---|
| Branch da release | `evolucao-001` |
| Correção isolada | `seguranca-0009` (só SQL + verificações + guia) |
| Versão publicada hoje | `main` em `fcae0a9` (Release 001), desde 2026-11-29 |
| Commit da release | `fcae0a9` (merge do PR #2, 2026-11-29). Último commit com código: `c252bf0`. |
| Deploy de produção | Vercel `Cto9AAEK24pybifknvzjRHtDEWht` (status "Deployment has completed" no `fcae0a9`) |
| Rollback | commit `ca59997` · deploy `https://savia-wallet-f3caphxp6-the-pickle-open-edition-01.vercel.app` → Promote to Production |
| Pull Request | #2 `evolucao-001` → `main`: https://github.com/luanabaltar95-boop/savia-wallet/pull/2 |
| Domínio oficial | https://savia-wallet.vercel.app |
| Preview da branch | https://savia-wallet-git-evolucao-001-the-pickle-open-edition-01.vercel.app — existe e está protegido pela Vercel (pede login na Vercel antes de abrir; só a dona vê). Conferir a faixa na etapa B. |

## Status das etapas
| Etapa | Status | Data | Observações |
|---|---|---|---|
| A. Backup e correção 0009 | ✅ concluída | 2026-11-28 | Aplicada e validada pela proprietária (verificações antes/depois `ok`; app publicado funcionando). |
| B. Validação da versão publicada | ✅ concluída | 2026-11-28 | Produção estável e preview validado pela proprietária. |
| C. Migração 0010 | ✅ concluída | 2026-11-28 | Aplicada e validada pela proprietária (`0010_depois.sql`: 22/22 `ok`). |
| D. Edge Function `entrar` | ✅ concluída | 2026-11-28 | Publicada; `SAVIA_ORIGENS` e `SAVIA_HMAC_SEGREDO` configurados; Verify JWT desligado. |
| E. Auth e confirmação de e-mail | 🔄 em andamento | 2026-11-28 | SMTP pelo Resend (domínio `gosavia.com` verificado, remetente "Savia Wallet"), entrega de convite confirmada. **Falha no aceite do convite** identificada e corrigida na branch (ver E.2); falta publicar o app (etapa G) e, opcionalmente, trocar os modelos de e-mail. |
| F. Testes reais da função | ✅ concluída | 2026-11-28 | Função atualizada com o código do `c252bf0` e testada no Supabase hospedado: **14/14, zero alertas**. Logs conferidos pela proprietária, sem dados sensíveis. |
| G. Aprovação e merge da `evolucao-001` | ✅ concluída | 2026-11-29 | GO da proprietária às 00:19 (horário de Nova York). PR #2 mergeado ("Create a merge commit") no `fcae0a9`, com a árvore idêntica à do `d179751` validado. Deploy de produção concluído na Vercel; domínio oficial servindo o código novo com `api/config` = production. |
| H. Validação no domínio oficial | 🔄 auditoria em andamento | 2026-11-29 | Produção: teste rápido 5/5, acesso sem login 11/11, função 14/14. Local: 36/37 + 2 inconsistências reproduzidas. 8 problemas (2 altos), nenhum corrigido ainda. A–L e banco aguardam a proprietária. Release **não** encerrada. |
| I. Migração 0011 | ⏸ | | |
| J. Desativar o login antigo | ⏸ | | |
| K. Testes finais e encerramento | ⏸ | | |

## Migrações
| Migração | Ambiente local (testes) | Produção |
|---|---|---|
| 0009_seguranca_conexoes | ✅ testada (app publicado, antes/depois, rollback, reaplicar) | ✅ aplicada em 2026-11-28 (commit `bbcee64`, branch `seguranca-0009`) |
| 0010_login_seguro | ✅ revisada e testada (aditiva, app publicado continua; concorrência, privacidade, gatilho) | ✅ aplicada em 2026-11-28 (22/22 `ok`) |
| 0011_fechar_consultas_publicas | ✅ testada (depois do app novo) | ⏸ |

---

## A. Backup e correção 0009
**Objetivo:** fechar as 3 falhas de isolamento na versão publicada, sem mudar o app.
**Arquivos:** `supabase/migrations/0009_seguranca_conexoes.sql`, `supabase/verificacao/0009_antes.sql`, `supabase/verificacao/0009_depois.sql`, `supabase/rollback/snapshot_permissoes.sql`.

**Instruções exatas** (Supabase → projeto `savia-wallet` → SQL Editor, uma consulta nova para cada passo):
1. **Backup das permissões:** colar `snapshot_permissoes.sql` → Run → **Export → CSV**. Guardar como `permissoes-antes-0009-AAAA-MM-DD.csv`.
2. **Backup dos dados (recomendado):** Table Editor → `wallet_carteiras`, `wallet_perfis`, `wallet_conexoes`, `wallet_compartilhados` → Export → CSV. Guardar fora do GitHub (são dados pessoais).
3. **Verificação do estado atual:** colar `0009_antes.sql` → Run.
4. **Aplicar:** colar `0009_seguranca_conexoes.sql` → Run → "Success. No rows returned".
5. **Verificação posterior:** colar `0009_depois.sql` → Run.
6. **Teste no app publicado** (https://savia-wallet.vercel.app): entrar, Ajustes → Conexões (lista carrega), Dividir (itens carregam), registrar e desfazer um pagamento numa conta dividida de teste.

**Resultado esperado:** passo 3 com todas as linhas `ok = true`; passo 5 com todas `ok = true`; passo 6 funcionando igual a antes.
**Validação:** prints dos resultados dos passos 3 e 5 + confirmação do passo 6.
**Interromper se:** qualquer `ok = false` no passo 3 (a produção não está como esperado — **não aplicar**, me mandar o resultado); erro no passo 4; qualquer `false` no passo 5; Conexões/Dividir com erro no passo 6.
**Recuperação segura (nesta ordem):**
1. Erro no passo 4: a migração é transacional por comando e pode rodar de novo; me mandar a mensagem de erro (sem dados pessoais).
2. Algo do app parou: **não** desfazer de imediato. Identificamos a coluna/permissão exata e liberamos só ela (nunca `dono`, `com`, `de` ou `para`). Enquanto isso, Conexões/Dividir ficam temporariamente indisponíveis — os dados continuam intactos e o resto do app funciona.
3. Só como último recurso e com decisão sua: `supabase/rollback/0009_reverter.sql` (reabre as falhas).

**Impacto na versão publicada:** nenhum no uso normal — o app só altera `status` (conexões) e `dados`/`pagamentos`/`atualizado_em` (contas divididas), que continuam permitidos. Testado contra o banco da versão publicada com o Auth oficial local e permissões padrão do Supabase.

## B. Validação da versão publicada
**Objetivo:** confirmar que produção está estável depois da 0009 e que o preview usa só dados fictícios.
**Instruções:** usar o app publicado normalmente por um dia; abrir o preview da `evolucao-001` (Vercel → projeto → Deployments → branch `evolucao-001` → Visit) e conferir a faixa "Teste · dados fictícios" **sem** "sem /api"; entrar como `@ana` / `demo1234`.
**Esperado:** produção sem erros; preview em demonstração.
**Validação:** prints + link exato do preview anotado no Controle.
**Interromper se:** faixa ausente no preview, preview pedindo login real, ou erro em produção.
**Recuperação:** preview errado → não avançar; produção com erro ligado à 0009 → recuperação da etapa A.

## C. Migração 0010
**Objetivo:** preparar o banco para o login seguro, sem afetar o app publicado.
**Arquivos:** `supabase/verificacao/0010_antes.sql`, `supabase/migrations/0010_login_seguro.sql`, `supabase/verificacao/0010_depois.sql`, `supabase/rollback/0010_reverter.sql`.
**Instruções exatas** (SQL Editor, uma consulta por passo):
1. Backup das permissões: `supabase/rollback/snapshot_permissoes.sql` → Export CSV.
2. Conferência: `0010_antes.sql` → todas as linhas `ok = true`. A última linha (contas sem perfil) é informativa.
3. Aplicar: `0010_login_seguro.sql` (transação única: aplica inteira ou nada).
4. Conferência: `0010_depois.sql` → todas as linhas `ok = true`.
5. No app publicado: entrar com @ e com e-mail; Conexões e Dividir; criar um usuário de teste.
**Esperado:** passos 2 e 4 todos `ok`; app publicado igual (login antigo, cadastro, conexões).
**Interromper se:** algum `false` em 2 (não aplicar) ou em 4; erro no passo 3 (nada muda — transação); login/cadastro do app publicado falhar.
**Recuperação segura:** `supabase/rollback/0010_reverter.sql` (transação; não reabre nenhuma falha da 0009; não apaga dados).

## D. Edge Function `entrar`
**Objetivo:** publicar a função de login no Supabase.
**Instruções:** Edge Functions → Deploy new function `entrar` → colar `index.ts` e `logica.ts` → **Verify JWT desligado** → Secrets: `SAVIA_ORIGENS=https://savia-wallet.vercel.app` e **`SAVIA_HMAC_SEGREDO`** (gerado no seu computador, ex.: `openssl rand -base64 48`; 32+ caracteres; colado só no Supabase; nunca no chat, no app ou no GitHub). Sem ele a função responde "Login indisponível" (falha fechada). `SAVIA_ANON_KEY`/`SAVIA_SERVICE_KEY` só se o projeto usar as chaves novas e a função não tiver as padrão.
**Esperado:** função ativa; o app publicado não muda (ele ainda não usa a função).
**Interromper se:** erro no deploy.
**Recuperação:** apagar a função (nada depende dela ainda).

## E. Auth e confirmação de e-mail
**Objetivo:** recuperação de senha apontando para o domínio oficial; cadastro sem revelar e-mails.
**Instruções:** Authentication → URL Configuration: Site URL `https://savia-wallet.vercel.app`; Redirect URLs `https://savia-wallet.vercel.app/**`. Providers → Email → **Confirm email ligado**.
**Esperado:** e-mail de recuperação com link para o domínio oficial.
**Interromper se:** usuários atuais não conseguirem entrar.
**Recuperação:** desligar "Confirm email" (volta ao comportamento atual).

## E.2 Links de e-mail: convite, confirmação, recuperação, troca de e-mail
**Problema (2026-11-28):** ao aceitar um convite enviado pelo Supabase, o app abria com `#access_token=…` na URL e mostrava o login comum, sem configurar a conta.

**Causa:** o supabase-js estava com `flowType: "pkce"` e `detectSessionInUrl: true`, tanto na versão publicada (`main`) quanto na `evolucao-001`. Um convite enviado pelo painel ou pelo servidor não tem código PKCE: o Supabase devolve a sessão no fragmento (`#access_token`, formato "implícito"). O supabase-js recusa esse formato quando está em PKCE (`AuthPKCEGrantCodeExchangeError: Not a valid PKCE flow url`), engole o erro e não abre a sessão. O app então mostra o login e o token **fica na barra de endereço e no histórico**. O mesmo acontecia na `evolucao-001` com a recuperação de senha pela função `entrar`, que também é iniciada no servidor. Além disso:
- o app não tinha tela de convite, só um aviso `PASSWORD_RECOVERY`;
- uma conta sem `@` usava o começo do e-mail como `@` e como chave da cópia local da carteira. Dois e-mails com o mesmo começo podiam abrir, e até enviar ao banco, a cópia local de outra pessoa no mesmo aparelho;
- `?code=` aberto em outro navegador falhava sem explicação.

**Correção (branch `evolucao-001`, testada localmente, não publicada):**
- `js/core/retornoLink.js` é o primeiro módulo carregado. Ele lê os 3 formatos (`#token_hash`, `?code`, `#access_token`) e os erros, e tira tudo da URL e do histórico antes do roteamento por hash e de qualquer requisição. O supabase-js não lê mais a URL (`detectSessionInUrl: false`).
- Uma tela por link, com um toque para confirmar. A validação é sempre no Supabase (`verifyOtp`, `exchangeCodeForSession` ou `setSession` depois de conferir o token com `getUser`).
- **Convite:** Aceitar → **Configurar minha conta** (escolher `@` com `wallet_completar_perfil` e definir a senha) → **Começar** (objetivos) → carteira vazia.
- **Recuperação:** tela própria de nova senha. A sessão de recuperação não pede a senha antiga.
- **Cadastro e troca de e-mail:** confirmação, com o aviso "falta um passo" na troca segura.
- **Links expirados, já usados ou inválidos:** mensagens próprias. O texto de erro que vem na URL nunca é exibido.
- **Outra conta aberta no aparelho:** o app avisa quem sai e de quem é o link, e oferece voltar.
- **Cópia local da carteira:** guardada pelo id da conta, com o dono carimbado. Cópias antigas, guardadas pelo `@`, não são lidas.

**Configuração no Supabase (você faz, sem compartilhar chaves):**
1. **Redirect URLs** (Authentication → URL Configuration): Site URL `https://savia-wallet.vercel.app` (sem barra no fim); Redirect URLs `https://savia-wallet.vercel.app/**`. Se já estiver assim, nada muda.
2. **Modelos de e-mail.** Recomendado, não obrigatório. A correção funciona com os modelos padrão. Em Authentication → Emails, trocar Invite user, Confirm signup, Reset password, Change email address, Magic link e Reauthentication pelos arquivos de `supabase/templates/` (assuntos no comentário de cada arquivo). Vantagens:
   - o link vai direto para o app com `#token_hash` no fragmento, que não chega a servidores nem a logs;
   - leitores automáticos de e-mail não gastam o convite;
   - a confirmação funciona em outro aparelho;
   - os e-mails ficam em português.

   **Fazer só depois da etapa G**, porque a versão publicada hoje não entende esse formato.
3. Senha: mínimo 12, "Prevent use of leaked passwords" e "Require current password" ligados são compatíveis (testado). "Secure password change" (reautenticação) também: Ajustes pede o código enviado por e-mail quando a sessão tem mais de 24 h.

**Validação depois do merge (etapa H):**
1. Convidar um e-mail de teste seu e aceitar no celular. Deve aparecer "Convite para a Savia Wallet", depois "Configurar minha conta", depois os objetivos e a carteira vazia, e a URL deve ficar sem token.
2. Abrir o mesmo convite de novo: deve aparecer "expirou ou já foi usado".
3. Testar "Esqueci minha senha": deve aparecer a tela "Nova senha".

**Interromper se:** o token continuar na URL, aparecer a carteira de outra pessoa ou o login comum depois de aceitar.
**Recuperação:** voltar os modelos de e-mail para o padrão (a correção aceita os dois formatos). O código volta com o rollback normal do deploy da Vercel. Nenhuma migração está envolvida.

## Validação pré-merge (2026-11-28)
Pedido da proprietária: confirmar integridade dos dados locais, troca de conta, redirecionamentos e vazamentos antes do merge. Resultado: **3 problemas de integridade encontrados e corrigidos** na `evolucao-001`; nenhum muda o banco.

| # | Verificação | Resultado |
|---|---|---|
| 1 | Troca da chave local para o id da conta não perde dados não sincronizados | **Problema encontrado e corrigido.** A versão publicada guarda a carteira em `savia-wallet:<@ ou começo do e-mail>`. Se ali houver alterações que não chegaram ao banco (sem internet, erro de sincronização, aba fechada em menos de 0,8 s), o commit `0844e40` deixava de lê-las: não apagava, mas elas nunca chegariam ao banco. |
| 2 | Recuperar a cópia antiga só com prova de dono | **Corrigido** (`js/core/legado.js`). A cópia antiga só volta se três coisas forem verdadeiras ao mesmo tempo: (a) a chave é exatamente a que a versão antiga usaria para esta conta; (b) ela tem registros em comum com a carteira desta conta, conferida no banco (ids gerados pelo app em listas pessoais; listas divididas não contam); (c) ela é mais nova que a do banco. Ao recuperar, a versão do banco que foi substituída fica guardada neste aparelho (`…:antes-de-recuperar`) e a cópia antiga é marcada, não apagada. **Sem prova, nada é importado nem apagado.** É o caso de uma conta sem carteira no banco ou com registros diferentes. |
| 3 | Troca de conta limpa memória, sincronizações pendentes e caches | **Problema encontrado e corrigido.** Antes: (a) rascunhos, caches de conexões e outros estados da conta anterior ficavam na memória quando outra conta entrava na mesma aba; (b) uma gravação disparada durante a abertura da conta (cotação do dia, publicação da divisão, gravação pendente) podia gravar a carteira **vazia** por cima da carteira do banco. Agora: `limparSessao` grava o que estava pendente com a conta anterior, espera a gravação em andamento e apaga todo o estado da conta da memória (fica só o que é do aparelho), além de ciclo e moeda. Cada conta aberta tem um número; gravações e publicações de outra conta são descartadas. Nada é gravado antes de a carteira ser conferida com o banco. |
| 4 | Redirecionamentos externos e tokens fora de logs, analytics e histórico | **Redirecionamento:** o app nunca navega para endereços vindos da URL; a URL limpa é sempre um caminho do próprio site; o Auth recusa destinos fora das Redirect URLs (testado: `evil.example`, `…:8765.evil.example`, destino escondido em parâmetro); a função `entrar` passa a aceitar só as origens de `SAVIA_ORIGENS` (precisa publicar a função de novo). **Logs:** o app registra só a mensagem do erro, nunca a URL nem tokens (testado); a função registra só evento e 8 caracteres do HMAC. **Analytics:** não há nenhum no app. **Histórico:** o token sai da barra e do histórico da aba na hora, mas o navegador pode gravar o endereço original no histórico global. Por isso, no formato padrão do Supabase (`#access_token`), o app troca os tokens duas vezes logo depois de abrir a sessão: o token que ficou no histórico deixa de valer (testado: 400; e quem tentar usá-lo derruba a sessão inteira). Com os modelos da Savia, nenhum token de sessão passa pela URL. **Resíduos:** o `?code=` do fluxo PKCE chega aos logs da Vercel (sem o verificador do aparelho e usado uma vez só, não serve para nada); o link padrão `…/auth/v1/verify?token=…` aparece nos logs do Supabase (vale uma vez); o access token de no máximo 1 h pode ficar no histórico global do navegador até vencer. |
| 5 | Função `entrar` em produção | Roteiro pronto (etapa F). Ele traz um diagnóstico novo: o limite por IP usa o primeiro valor de `X-Forwarded-For`, que o cliente pode inventar. Se o teste mostrar que dá para escapar do limite assim, publicar a versão da branch, que usa `CF-Connecting-IP`. O limite por conta (50 em 15 min) continua valendo em qualquer caso. |

Testes novos: `tests/e2e/dados_locais.test.py` (28) e `tests/legado.test.mjs` (10). Todas as suítes anteriores foram repetidas e passaram.

## F. Testes reais da função
**Objetivo:** provar a função publicada antes de o app depender dela, sem publicar o frontend.
**Instruções:** no seu computador, dentro da pasta do repositório (branch `evolucao-001` atualizada):
```
bash tests/producao/testar_entrar.sh
```
- O script pede, digitados ali mesmo: URL do projeto, chave **publishable/anon** (não aparece na tela), @, e-mail e senha da **conta de teste** (a senha também não aparece). Nada disso vai para o histórico do Terminal: a única linha registrada é o comando acima.
- A senha vai ao `curl` pela entrada padrão, então não aparece na lista de processos. A chave vai por um arquivo temporário só seu, apagado no fim.
- As respostas mostram só status, tempo e nomes de campos. Tokens nunca aparecem, e cada sessão aberta pelo teste é encerrada logo em seguida. Nenhuma chave secreta é usada.
- Se a senha tiver `"` ou `\`, o script trata.

O que o script testa:
1. **Chaves e Secrets:** a função responde e usa o banco. Testa com os cabeçalhos do app (`apikey` + `Authorization: Bearer <publishable>`) e só com `apikey`. Mostra o tipo de chave (`sb_publishable_…` ou JWT antiga), não o valor. 503 indica Secret faltando.
2. **Origem:** outro site recebe 403; o site oficial é aceito e liberado no CORS; a pré-verificação (OPTIONS) não libera outro site.
3. Login válido por **@**.
4. Login válido por **e-mail**.
5. **Erros sem exposição:**
   - senha errada, @ inexistente e e-mail inexistente devolvem 401 com corpo idêntico, sem @ nem e-mail;
   - "recuperar" responde igual com e sem conta (manda 1 e-mail para a conta de teste);
   - cada resposta leva cerca de 0,7 s ou mais.
6. **Controle de tentativas** (opcional, pede confirmação): bloqueia a conta de teste neste IP por 15 min. Bloqueio esperado no 6º erro; a senha certa também recebe 429; um `X-Forwarded-For` inventado não pode escapar.

Depois: Edge Functions → `entrar` → **Logs**. Só podem aparecer linhas como `{"fn":"entrar","evento":"falhou","chave":"1a2b3c4d"}`.
**Esperado:** todas as linhas ✅.
**Se o passo 1 der 401 com os cabeçalhos do app e 200 só com `apikey`:** o projeto usa chave nova e o app precisa mudar o cabeçalho antes do merge. Me avise.
**Se o IP inventado escapar no passo 6:** publique a função da branch (abaixo, passo 1 da sequência) e repita o passo 6 depois de 15 min.

**Resultado real (2026-11-28, Supabase hospedado):** a função `entrar` foi atualizada com o código do commit `c252bf0` e o script deu **14/14, zero alertas**:
- **Chaves e Secrets:** os Secrets funcionam e a nova chave publishable é compatível.
- **Login:** por @ e por e-mail funcionando; as sessões de teste foram encerradas.
- **Origem:** origens não autorizadas são recusadas; CORS validado.
- **Respostas genéricas:** credenciais inválidas recebem resposta genérica; a recuperação de senha também responde de forma genérica.
- **Limite de tentativas:** 5 por conta e IP em 15 min, com HTTP 429; falsificar o `X-Forwarded-For` **não** contorna o bloqueio.
- **Logs:** conferidos pela proprietária, sem informação sensível.
- **E-mails:** SMTP (Resend) funcionando; confirmação de cadastro recebida e conta de teste criada.

## Preparação da etapa G (2026-11-28)
| # | Verificação | Resultado |
|---|---|---|
| 2 | `evolucao-001` sincronizada com o GitHub | ✅ local = `origin/evolucao-001`, sem nada pendente. Último código: `c252bf0`; os commits depois dele mudam só `docs/`. |
| 3 | Pull Request #2 | ✅ aberto, não é rascunho, `evolucao-001` → `main`, "mergeable: clean". |
| 4 | Conflitos com a `main` | ✅ nenhum: a `main` (`ca59997`) já está inteira dentro da branch (0 commits atrás). |
| 5 | Preview da Vercel × commit | ✅ status "Vercel: Deployment has completed" no próprio `c252bf0` (deploy `D4GbwkuZHXe56219kDSpLtNCnuun`). Cada commit de docs gera um preview novo, com o mesmo código: conferir o check verde no último commit do PR. |
| 6 | Preview, celular, sem dados reais | ⏳ **falta você abrir o preview** (pede login na Vercel). O mesmo código foi validado aqui em modo demonstração a 320, 375 e 430 px: telas cabem, a faixa aparece e não houve erros (33/33). Por desenho, o preview não usa o banco real: se as variáveis de Preview apontarem para o projeto de produção, o app cai no modo demonstração. |
| 7 | Regressão final no `c252bf0` | ✅ tudo passou (tabela "Testes realizados"). |
| 7b | Rollback: versão publicada × carteira gravada pela nova | ✅ 7/7: a `main` abre a conta criada pela nova, mostra os dados e grava sem apagar os objetivos novos; a nova volta a ler tudo. Mesmo aparelho, mesma cópia local. |
| 8 | Backup do banco de produção | ⏳ **falta você fazer hoje** (procedimento abaixo). No plano gratuito do Supabase não há backup automático para restaurar. |
| 9 | Risco residual dos dados locais | revisado abaixo. Mitigação antes do merge: sincronizar os aparelhos. |

### GO da etapa G (2026-11-29, confirmado pela proprietária)
| # | Item do checklist | Status |
|---|---|---|
| 6 | Preview da Vercel validado | ✅ proprietária |
| 7 | `SUPABASE_URL` e `SUPABASE_ANON_KEY` **ausentes** nas variáveis da Vercel (produção usa o projeto fixo no código; preview em modo demonstração) | ✅ proprietária |
| 8 | Backup: plano **Pro**, 7 backups físicos automáticos; último em 2026-11-28 08:45:23 UTC; CSVs complementares salvos localmente (fora do Git) | ✅ proprietária |
| 8b | Contagem antes do merge: `wallet_carteiras` 2 · `wallet_compartilhados` 2 · `wallet_conexoes` 1 · `wallet_importacoes` 0 · `wallet_perfis` 3 (total 8) | ✅ (comparar depois do merge) |
| 9 | Aparelhos sincronizados antes do merge | ✅ proprietária |
| 11 | Referência de rollback: commit de produção anterior `ca59997`; deploy anterior `https://savia-wallet-f3caphxp6-the-pickle-open-edition-01.vercel.app` | ✅ |
| — | Função `entrar` 14/14, zero alertas; logs conferidos | ✅ (etapa F) |
| — | Último commit validado `ed97557`; último com código `c252bf0`; desde então só `docs/` | ✅ conferido antes do merge |

**Rollback desta etapa:** Vercel → Deployments → `savia-wallet-f3caphxp6-…` → ⋯ → **Promote to Production** (ou Instant Rollback). O código volta para o `ca59997`, e o banco não precisa de nada.

Com o backup físico do plano Pro, o roteiro de restauração mudou. Ordem de preferência:
1. restaurar só a carteira afetada a partir dos CSVs;
2. só em último caso, Database → Backups → restaurar o backup do dia, o que desfaz tudo que foi gravado depois dele e deixa o projeto fora do ar durante a restauração.

### Backup antes do merge (você faz; nada vai para o Git nem para o chat)
1. Supabase → **Database → Backups**. Se houver backup diário de hoje (planos pagos), anote a data e a hora. Se não houver (plano gratuito), siga o passo 2.
2. **SQL Editor**, uma consulta por vez, **Download → CSV**. Guarde numa pasta sua, fora do repositório, com o nome `PRIVADO-backup-2026-11-28-<tabela>.csv`:
   - `select * from public.wallet_carteiras;`
   - `select * from public.wallet_perfis;`
   - `select * from public.wallet_conexoes;`
   - `select * from public.wallet_compartilhados;`
   - `select * from public.wallet_importacoes;`
3. Conferência só com números (pode me mandar o resultado):
```sql
select 'carteiras' as tabela, count(*) as linhas, max(updated_at)::text as ultima from public.wallet_carteiras
union all select 'perfis', count(*), null from public.wallet_perfis
union all select 'conexoes', count(*), null from public.wallet_conexoes
union all select 'compartilhados', count(*), null from public.wallet_compartilhados
union all select 'importacoes', count(*), null from public.wallet_importacoes;
```
4. Opcional e mais completo: `supabase db dump` no seu computador. A senha do banco é digitada só ali, nunca no chat.

### Risco residual: cópia local antiga e dados mais novos em outro aparelho
- **Quando a importação acontece:** só no aparelho que tem a cópia antiga, e só se as três provas valerem: a chave é da conta; há registros em comum com a carteira do banco; e a cópia é **mais nova** que a do banco, pelo relógio do aparelho.
- **Risco 1, sobrescrita:** a carteira é gravada inteira (vence a mais nova). Exemplo:
  - o aparelho A ficou com mudanças sem sincronizar;
  - depois você usou o aparelho B, mas a última mudança feita no A é mais recente que a do B;
  - ao abrir a versão nova no A, a cópia do A substitui a do banco, e as mudanças feitas no B depois da última sincronização do A somem do banco.

  A versão publicada hoje faria exatamente o mesmo ao abrir no A. A nova acrescenta um backup da versão substituída, mas **só no aparelho A**.
- **Risco 2, relógio adiantado:** num aparelho com o relógio adiantado, a cópia parece mais nova. A versão publicada tem o mesmo comportamento.
- **Risco 3, cópia de outra pessoa:** exigiria a mesma chave e 2 registros pessoais em comum. É desprezível.
- **Mitigação antes do merge:** em **cada aparelho** onde você usou o app, abrir a versão publicada hoje, com internet, esperar ficar "Salvo" e só então fechar. Assim nenhuma cópia antiga fica mais nova que o banco e a importação não acontece. Se, mesmo assim, aparecer "Recuperei alterações deste aparelho…", não edite nada, confira e me avise: o backup local permite voltar.
- **Contas de outras pessoas:** ficam protegidas pelas três provas; o risco 1 vale para elas igual a hoje.

### Rollback
| O que | Como | Efeito nos dados |
|---|---|---|
| App | Vercel → Deployments → deploy de produção anterior ao merge (anotar a URL antes) → ⋯ → **Promote to Production** (Instant Rollback) | Nenhum. A versão publicada lê e grava as carteiras gravadas pela nova (testado, 7/7). Os objetivos novos ficam guardados para quando a nova voltar. |
| Código no Git | se o rollback precisar durar: PR "Revert" do merge no GitHub (sem reescrever a `main`) | Nenhum |
| Função `entrar` | publicar de novo a versão anterior | Nenhum. Só se a função falhar. |
| Banco | **nada a desfazer**: este merge não tem migração. A 0009 e a 0010 são compatíveis com as duas versões. A 0011 **não** foi aplicada. | — |
| Dados (último recurso) | restaurar a partir do backup do passo 8, uma carteira por vez, com um roteiro que eu preparo na hora | Só a carteira restaurada |

**Quando voltar:**
- aparece o login comum depois de aceitar um convite;
- aparece a tela de indisponível ou a faixa de teste no domínio oficial;
- aparecem dados de outra conta;
- dá erro ao abrir a carteira principal.

### Checklist GO / NO-GO
Todos os itens precisam estar ✅ para GO. Um único ❌ significa NO-GO.
| # | Item | Status |
|---|---|---|
| 1 | Etapas A–D concluídas e F com 14/14 | ✅ |
| 2 | `evolucao-001` igual no GitHub; último código `c252bf0`, depois só docs | ✅ |
| 3 | PR #2 aberto, "clean", 0 commits atrás da `main` | ✅ |
| 4 | Check da Vercel verde no **último** commit do PR | ✅ no `c252bf0`; conferir no último commit de docs |
| 5 | Regressão final e rollback | ✅ |
| 6 | Preview aberto por você: faixa "Teste · dados fictícios", entrar como `@ana`/`demo1234`, Home e Ajustes no celular sem rolagem lateral | ⏳ você |
| 7 | Variáveis da Vercel: em **Production**, `SUPABASE_URL`/`SUPABASE_ANON_KEY` ausentes ou exatamente as do projeto real; em **Preview**, ausentes ou de um projeto de teste | ⏳ você (só olhar) |
| 8 | Backup de hoje feito e contagens anotadas | ⏳ você |
| 9 | Aparelhos sincronizados na versão publicada (mitigação do risco residual) | ⏳ você |
| 10 | Conta de teste pronta e janela anônima para o teste pós-merge | ✅ (F) |
| 11 | URL do deploy de produção atual anotada (para o rollback) | ⏳ você |
| 12 | Nada fora do escopo: sem 0011, login antigo mantido (`LOGIN_TRANSICAO = true`), modelos de e-mail padrão, sem Financial Core | ✅ |

**Interromper se:** qualquer diferença entre os erros, e-mail aparecendo em resposta/log, ou erro 5xx.
**Recuperação:** corrigir a função; o app publicado não é afetado.

## Sequência de publicação (depois de F aprovada)
1. ✅ 2026-11-28 · **Função `entrar` (recomendado, mesmo se F passar).** Edge Functions → `entrar` → atualizar `index.ts` e `logica.ts` com os da `evolucao-001`. Verify JWT continua **desligado**; os Secrets não mudam. A versão nova usa `CF-Connecting-IP` e só aceita destinos de `SAVIA_ORIGENS`, e é compatível com o app publicado. Depois, rodar o script de novo (pode responder N ao passo 6).
2. **Preview da branch na Vercel:** abrir o último deploy de preview da `evolucao-001`. Deve mostrar a faixa "Teste · dados fictícios", entrar como `@ana` / `demo1234` e não mostrar erros.
3. **Merge (G), com sua aprovação:** no GitHub, Pull request `evolucao-001` → `main`, revisar e **Merge**. Anotar o commit no Controle.
4. **Vercel:** esperar o deploy de produção ficar "Ready" (Deployments). Anotar a URL do deploy anterior para o rollback.
5. **Fumaça (2 min, janela anônima):** abrir `https://savia-wallet.vercel.app`. Deve aparecer a tela de login, **sem** faixa de teste, sem tela de indisponível, sem erros.
6. **Teste pós-merge com a conta de teste** (roteiro abaixo).
7. **Modelos de e-mail** (só depois do passo 6 ok): copiar o conteúdo atual de cada modelo para um arquivo seu (é o que permite voltar atrás) e colar os 6 arquivos de `supabase/templates/` (tabela abaixo).
8. **Convite de novo**, agora com o modelo da Savia (passo F do roteiro pós-merge).
9. CHANGELOG da publicação (eu faço quando você confirmar).

**Interromper se:** qualquer passo falhar. **Voltar atrás:**
- **App:** Vercel → Deployments → deploy anterior → **Promote to Production**. Nenhuma migração está envolvida e a 0011 continua sem aplicar.
- **Modelos:** colar de volta os conteúdos guardados no passo 7. O app aceita os dois formatos.
- **Função:** publicar de novo a versão anterior.

## Modelos de e-mail (`supabase/templates/`)
Aplicar só depois do frontend publicado. Em Authentication → Emails, para cada aba: assunto + corpo (colar o arquivo inteiro).
| Aba no Supabase | Arquivo | Assunto | Link |
|---|---|---|---|
| Confirm signup | `confirmar.html` | Confirme seu e-mail na Savia Wallet | `{{ .SiteURL }}/#token_hash={{ .TokenHash }}&type=signup` |
| Invite user | `convite.html` | Convite para a Savia Wallet | `…&type=invite` |
| Magic link | `magic_link.html` | Seu link para entrar na Savia Wallet | `…&type=magiclink` |
| Change email address | `trocar_email.html` | Confirme a troca de e-mail na Savia Wallet | `…&type=email_change` (o Supabase manda um para cada endereço) |
| Reset password | `recuperar.html` | Criar nova senha na Savia Wallet | `…&type=recovery` |
| Reauthentication | `reautenticar.html` | Código para confirmar que é você | sem link: `{{ .Token }}` (código de 6 dígitos) |

O Site URL precisa ser `https://savia-wallet.vercel.app`, **sem barra no fim**.

## Teste pós-merge com a conta de teste
**Regras para não tocar na carteira principal:**
- usar uma **janela anônima** (ou outro perfil do navegador) no computador e no celular;
- **não** entrar com a conta principal nesses testes;
- abrir os links dos e-mails de teste **só** nessa janela (copiar o link e colar nela).
- A conta principal só é aberta no item I, no seu aparelho de sempre, e só para olhar.

| # | Passo | Esperado |
|---|---|---|
| A | Entrar com o @ da conta de teste e a senha | Abre a carteira de teste (ou o Começar). Nada da carteira principal aparece. |
| B | Cadastrar um banco fictício "TESTE-POS-MERGE", recarregar a página | Continua lá (gravado no banco). |
| C | Sair e entrar pelo **e-mail** da conta de teste | Entra. |
| D | Errar a senha uma vez | "Usuário ou senha incorretos." |
| E | "Esqueci minha senha" → e-mail → abrir o link na janela anônima | "Criar nova senha" → "Continuar" → "Nova senha" (12+) → entra. A barra de endereço fica sem `access_token`/`token_hash`. |
| F | Painel do Supabase → Users → **Invite** para um 2º e-mail de teste seu (ex.: `seu.email+teste2@…`, se o seu provedor aceitar) → abrir o convite na janela anônima | "Convite para a Savia Wallet" → "Configurar minha conta" (@ + senha) → objetivos → carteira vazia. URL limpa. |
| G | Abrir o mesmo convite de novo | "Este link expirou ou já foi usado". |
| H | Na janela da conta de teste (A), abrir um novo convite do 2º e-mail | Aviso "Este aparelho está conectado como @…" e o botão "Voltar para minha carteira" funciona. |
| I | **No seu aparelho de sempre**, abrir a carteira principal só para olhar | Seus dados como sempre. Se aparecer "Recuperei alterações deste aparelho…", eram mudanças antigas que não tinham chegado ao banco: confira, e a versão anterior ficou guardada neste aparelho. Não edite nada até terminar a conferência. |
| J | Ajustes → Trocar senha na conta de teste, com a senha atual | "Senha trocada ✓" (se o Supabase pedir, chega um código por e-mail). |
| K | Celular (320–430 px): repetir A e E | Telas cabem, sem rolagem lateral. |
| L | Limpeza (opcional) | Sair. Apagar o 2º usuário de teste em Users: os dados dele saem juntos (`on delete cascade`). |

**Interromper se:** algum dado da carteira principal aparecer na conta de teste, a URL guardar token, ou aparecer o login comum depois de aceitar um convite. **Recuperação:** promover o deploy anterior (Sequência, "Voltar atrás").

## G. Aprovação e merge
**Objetivo:** publicar o app novo. **Só depois do GO** (checklist acima).

**Passos exatos:**
1. Vercel → Deployments: copiar a URL do deploy **Production** atual (para o rollback).
2. GitHub → PR #2:
   - aba **Checks**, ou o ✓ ao lado do último commit: tudo verde;
   - **Files changed**: só código do `c252bf0` e docs.
3. **Merge pull request** → **Create a merge commit** → **Confirm merge**. Não apague a branch ainda.
4. Anotar no Controle o commit do merge (aparece no PR).
5. Vercel → Deployments: aparece um deploy **Production** novo, do commit do merge. Esperar **Ready** (1–2 min). Se der **Error**, não mexa em nada: a produção continua na versão anterior. Me avise.
6. **Teste rápido (2 min) em janela anônima:** abrir `https://savia-wallet.vercel.app`.
   - Deve aparecer o login da Savia, **sem** faixa de teste e sem "indisponível".
   - DevTools → Console: sem erros vermelhos.
   - DevTools → Network: `api/config` responde com `"ambiente":"production"`.
7. **Teste pós-merge** com a conta de teste (seção acima), itens A a L.
8. Se tudo der ✅: etapa H concluída. Me avise para eu atualizar o CHANGELOG e o RELEASE_001. Os modelos de e-mail só entram depois disso, com sua autorização (passo 7 da sequência).

**Resultado da etapa G (2026-11-29):**
1. ✅ Checks da Vercel verdes no `d179751`. Desde o `c252bf0` mudaram só `docs/RELEASE_001.md` e `docs/CHANGELOG.md`. PR "clean", 0 commits atrás.
2. ✅ Merge do PR #2 com "Create a merge commit", travado no `d179751`, gerou o `fcae0a9`. O conteúdo do merge é idêntico ao validado.
3. ✅ Vercel concluiu o deploy de produção do `fcae0a9` (`Cto9AAEK24pybifknvzjRHtDEWht`).
4. ✅ No domínio oficial:
   - `api/config` responde `ambiente: production`, sem `SUPABASE_URL`/`SUPABASE_ANON_KEY`, então usa o projeto fixo no código;
   - os arquivos novos estão no ar e `LOGIN_TRANSICAO = true` (login legado mantido);
   - aparece a tela de login sem faixa de teste nem "indisponível";
   - nenhum erro no console e todas as requisições com 200;
   - um link de convite fictício abre a tela de convite e sai da URL (sem tocar em "Aceitar");
   - a tela cabe em 375 px.
5. ⏳ Testes pós-merge A–L com a conta de teste: proprietária.
6. ⏳ Comparar as contagens depois dos testes. A conta de teste e o 2º convite acrescentam linhas esperadas; as carteiras existentes não podem mudar.

**Interromper se:** algum item dos passos 5 a 7 falhar.
**Recuperação:** rollback (tabela acima), promovendo o deploy anotado no passo 1.

## Auditoria pós-publicação (etapa H, em andamento desde 2026-11-29)
Produção em `fcae0a9`. Nenhuma correção aplicada: as correções esperam a aprovação deste relatório.

### Testes em produção (reais)
| Teste | Resultado |
|---|---|
| Teste rápido do deploy: `api/config` = production, código novo no ar, sem faixa de teste, sem erros, link de convite fictício limpo da URL, 375 px | ✅ 5/5 (2026-11-29) |
| **Sem login (chave pública), 11 verificações:** | ✅ 11/11 |
| · as 6 tabelas do app (carteiras, perfis, conexões, compartilhados, importações, tentativas) | recusadas (401/42501) |
| · funções internas (`wallet_buscar_usuario`, `wallet_email_para_login`) | recusadas (401) |
| · `wallet_email_do_usuario` e `wallet_usuario_livre` | abertas, **como esperado até a 0011** (o login legado depende delas) |
| · sessão no navegador de teste | nenhuma |
| Função `entrar` (etapa F) | ✅ 14/14 |
| D · credenciais inválidas pela tela (2026-11-29): @ e e-mail inexistentes | ✅ mesma mensagem ("Usuário ou senha incorretos."); **só** `functions/v1/entrar` foi chamada (o caminho antigo não é usado); nenhuma sessão |
| Recuperação com @ inexistente | ✅ mensagem genérica, só a função chamada |
| K · telas de acesso (Entrar, Criar, Esqueci) em 320/375/390/430 px | ✅ sem rolagem lateral |
| Testes A–C, E–J e L com `@teste.savia` | ⏳ bloqueado: precisa da proprietária para o login (senha), os links de e-mail e o convite pelo painel |
| Contagens e integridade do banco (2026-11-30, rodadas pela proprietária) | ✅ íntegro. Detalhes em "Banco: resultado" |

### Testes locais (pilha local com o Auth oficial; dados fictícios)
`tests/e2e/fundacao.test.py`: 36 de 37 aprovados.

O que passou:
- **Carteira vazia:** carteira vazia sem erros e sem números "confirmados".
- **Onboarding:** com 3 objetivos e um principal.
- **Gravação no banco:** objetivos, valor, ritmo, banco, salário e moeda.
- **Objetivos:** editar e trocar o principal (gravado no banco, e a Home acompanha). O progresso do Organizar sobe de 3 para 4 de 6 ao cadastrar uma conta.
- **Sem internet:** aviso de "salvo neste aparelho", e o gasto chega ao banco ao reabrir o app.
- **Reaproveitamento:** um objetivo novo não pergunta de novo salário nem banco, e nada é duplicado.
- **Isolamento:** cada conta só lê a própria carteira.
- **Telas:** 320, 375, 390 e 430 px sem rolagem lateral.

A trajetória muda por objetivo: céu, etapas e texto próprios (`f7-vistas.png`).

### Problemas encontrados
| # | Problema | Gravidade | Causa | Arquivos | Impacto | Correção sugerida |
|---|---|---|---|---|---|---|
| P1 | "Depois das contas sobram R$6.000,00 · CONFIRMADO" aparece junto com "Falta: Contas que pago". Reproduzido. **Decisão da proprietária (2026-11-29):** ter uma despesa cadastrada não prova que todas as despesas são conhecidas; distinguir confirmado, estimado, incompleto e desconhecido. | **Alta** | O rótulo da sobra vem só da origem da **entrada** (`r.entraFonte`). O cálculo subtrai apenas as contas cadastradas, então sem contas a sobra é a entrada inteira, marcada como confirmada. | `js/goals/recomendacoes.js` (item 2), `js/goals/recursos.js`, `js/pages/home.js` ("Dinheiro deste período") | Falsa precisão: a pessoa pode gastar ou guardar um dinheiro que já é das contas. | A origem da sobra é a pior entre a da entrada e a das contas: sem contas cadastradas, "falta dado" e texto como "Entram R$6.000 — ainda não sei quanto sobra: faltam minhas contas". O mesmo vale no cartão "Dinheiro deste período". |
| P2 | Objetivo mostra "$10.000" (ou "$2.500") numa carteira em BRL. Reproduzido. | **Média** | Símbolo "$" fixo no código. Os **cálculos** estão certos: tudo está na moeda da carteira e não há conversão errada. O problema é só de exibição. | `js/goals/engine.js` (linhas 96, 97 e 101: marcos das etapas), `js/core/jornada.js` (47 e 55), "$" fixo em 32 campos de 13 telas (ex.: `components/objetivos.js`, `pages/comecar.js`) | Confusão sobre a moeda, e quebra da regra "nada fixo no código". | Usar `money()` nos marcos e o símbolo da moeda da carteira nos campos. No onboarding, perguntar a moeda antes do salário. |
| P3 | Objetivos e contas não têm moeda própria: se a moeda da carteira mudar depois, os valores só trocam de símbolo, sem conversão. O onboarding começa em USD. | Média | `config.moeda` é única; o objetivo não guarda `moeda` (`moeda: null`); o padrão do onboarding é `moeda: "USD"`. | `js/pages/comecar.js` (linha 34), `js/goals/modelo.js`, `js/core/cambio.js` | Valores errados se a pessoa trocar a moeda depois. | Guardar a moeda no objetivo e avisar ou converter ao trocar a moeda principal. Padrão do onboarding pelo país ou idioma do aparelho, ou sem padrão. |
| P4 | Dois aparelhos abertos na mesma conta: a mudança de um apaga a do outro. Reproduzido (gasto A perdido). | **Alta** (já existia na versão anterior) | A carteira é um JSON único gravado inteiro, e vence a última gravação. Não há conferência de versão. | `js/core/sync.js` (`escrever`), `js/core/backend.js` (`salvar`), tabela `wallet_carteiras` | Perda silenciosa de lançamentos (celular e computador abertos ao mesmo tempo). | Gravar só se a versão do banco for a que o aparelho carregou (`updated_at` ou número de versão por RPC). Se não for, recarregar, juntar e avisar. |
| P5 | Ao voltar a internet, nada sincroniza sozinho: só na próxima mudança ou ao reabrir. **Decisão da proprietária:** P4 e P5 juntos, numa arquitetura de sincronização com controle de versão, detecção de conflito, preservação de alterações independentes e sincronização automática ao reconectar. Ainda não implementar. | Média | Não há escuta de `online` nem nova tentativa. | `js/core/sync.js`, `js/app.js` | O aviso "salvo neste aparelho" pode ficar por muito tempo, e outro aparelho vê dados velhos (agrava o P4). | Tentar de novo ao ficar `online` ou visível, com espera crescente entre as tentativas. |
| P6 | "Falta: Quanto quero alcançar" sem dizer de qual objetivo. | Baixa | A lista de pendências junta itens de todos os objetivos e mostra só o nome do item. | `js/goals/recomendacoes.js` (item 7) | Pedido confuso quando há vários objetivos. | Incluir o nome do objetivo no texto. |
| P7 | O aviso "Já encontrei na carteira…" do onboarding quase nunca aparece: carteira com dados pula o onboarding. | Baixa | `precisaComecar` exige carteira sem bancos, contas e cartões, que são justamente os dados que o aviso lista. O reaproveitamento funciona pelos Ajustes (testado). | `js/pages/comecar.js` | Nenhum para o usuário. | Remover o aviso ou mostrar quando um objetivo novo for criado. |
| P8 | Números sempre no formato brasileiro (1.000,00), também para quem é dos EUA. | Baixa | `toLocaleString("pt-BR")` fixo. | `js/core/format.js` | Leitura estranha para o mercado dos EUA. | Formato pelo idioma ou país da carteira. |

### Banco: resultado (2026-11-30, produção, consultas rodadas pela proprietária)
| Tabela | Antes do merge | Agora | Diferença |
|---|---|---|---|
| wallet_carteiras | 2 | 3 | +1: a carteira da `@teste.savia`, criada no onboarding da versão nova |
| wallet_perfis | 3 | 3 | 0: o perfil da `@teste.savia` já existia antes do merge (criado na etapa F) |
| wallet_conexoes | 1 | 1 | 0 |
| wallet_compartilhados | 2 | 2 | 0 |
| wallet_importacoes | 0 | 0 | 0 |
| contas sem perfil | — | 1 | provavelmente o 1º convite, aceito antes da correção dos links. **Não excluir** (decisão da proprietária). Ao entrar pela versão nova, essa conta passa pela tela "Configurar minha conta" para escolher o @. |

| Carteira (código anônimo) | De teste | Última gravação (UTC) | Gravada depois do merge |
|---|---|---|---|
| `638cdf0a` | não | 2026-11-28 04:46:00 | não |
| `976b536d` | não | 2026-11-29 03:58:23 | não |
| `dbc19507` | sim | 2026-11-30 01:56:22 | sim (esperado) |

**Conclusão:**
- Nenhuma carteira que não é de teste foi gravada depois do merge.
- A única linha nova é a da conta de teste.
- As carteiras existentes não foram tocadas pela publicação.

### Banco: integridade (consulta usada)
```sql
-- 1) Contagens (compare com: carteiras 2 · compartilhados 2 · conexoes 1 · importacoes 0 · perfis 3)
select 'carteiras' t, count(*) n from public.wallet_carteiras
union all select 'perfis', count(*) from public.wallet_perfis
union all select 'conexoes', count(*) from public.wallet_conexoes
union all select 'compartilhados', count(*) from public.wallet_compartilhados
union all select 'importacoes', count(*) from public.wallet_importacoes;
-- 2) Carteiras sem dados pessoais: conta anônima, se é de teste, última gravação, tamanho e assinatura
select left(md5(c.user_id::text), 8) as conta,
       coalesce(p.usuario like 'teste%', false) as de_teste,
       c.updated_at,
       jsonb_array_length(coalesce(c.dados->'bancos', '[]')) as bancos,
       jsonb_array_length(coalesce(c.dados->'config'->'objetivos', '[]')) as objetivos,
       length(c.dados::text) as tamanho,
       left(md5(c.dados::text), 10) as assinatura
from public.wallet_carteiras c left join public.wallet_perfis p using (user_id)
order by c.updated_at;
```
**Como ler:**
- Carteiras que **não** são de teste devem ter `updated_at` anterior ao merge (2026-11-29, cerca de 05:20 UTC), a não ser que a dona tenha usado a conta depois.
- O `tamanho` deve ser parecido com o do CSV exportado antes do merge.
- As linhas novas esperadas são as da conta de teste e do 2º convite.
- A assinatura serve para comparar daqui para frente.

## H. Validação no domínio oficial
**Objetivo:** usar o login novo de verdade.
**Instruções:** entrar com @, com e-mail; errar a senha; esqueci a senha (e-mail chega, link abre o app, nova senha funciona); criar um usuário de teste; Conexões (privacidade do @); sair e entrar de novo; carteira com os dados de sempre.
**Esperado:** tudo funcionando pela função (DevTools → Network: chamadas a `functions/v1/entrar`, nenhuma a `wallet_email_do_usuario`).
**Interromper se:** qualquer login falhar.
**Recuperação:** promover o deploy anterior (G).

## I. Migração 0011
**Objetivo:** fechar as consultas públicas antigas.
**Instruções:** snapshot (A.1) → colar `0011_fechar_consultas_publicas.sql` → Run → repetir o teste de login da etapa H.
**Esperado:** login segue funcionando; `wallet_email_do_usuario` inacessível do navegador.
**Interromper se:** login falhar.
**Recuperação segura:** primeiro verificar a função (logs). Só em último caso e com decisão sua: `0011_reverter.sql` (reabre a consulta antiga).

## J. Desativar definitivamente o login antigo
**Objetivo:** remover o caminho antigo do código.
**Instruções:** commit que muda `LOGIN_TRANSICAO` para `false` em `js/config/backend.js` e apaga `emailDoLoginAntigo` e os ramos de transição em `js/core/backend.js`; testes; merge com sua aprovação.
**Esperado:** nenhuma referência a `wallet_email_do_usuario`/`wallet_usuario_livre` no app.
**Interromper se:** testes falharem.
**Recuperação:** reverter o commit (o login novo não depende dele).

## K. Testes finais e encerramento
**Objetivo:** fechar a release.
**Instruções:** repetir H; rodar `supabase/verificacao/*_depois.sql`; atualizar este documento e o CHANGELOG com datas, commit e versão.
**Esperado:** tudo verde.

---

## Testes realizados antes da release (local, só dados fictícios)
| Grupo | Resultado |
|---|---|
| Regras financeiras (`tests/goals.test.mjs`) | 23/23 |
| Ambientes (`tests/ambiente.test.mjs`) | 17/17 |
| Produção indisponível no domínio oficial (`tests/ui/producao_indisponivel.test.py`) | 22/22 |
| Lógica da função de login (`logica.test.ts`) | 14/14 (16/16 depois da validação pré-merge) |
| 0010 revisada: concorrência, bloqueio malicioso, privacidade, gatilho, HMAC, compatibilidade (`tests/e2e/login_0010.test.py`) | 22/22 |
| Verificações 0010 antes/depois | 13/13 · 22/22 `ok` |
| Login de ponta a ponta com o Auth oficial (`tests/e2e/auth.test.py`) | 33/33 |
| Sessões: expiração, renovação, logout, revogação, recuperação, CORS (`tests/e2e/sessoes.test.py`) | 14/14 |
| Interface do login e transição (`tests/e2e/ui_auth.test.py`) | 15/15 |
| Isolamento SQL / API (`tests/rls`) | 32/32 · 11/11 |
| 0009 × versão publicada (`tests/e2e/correcao_0009.test.py`) | 9/9 |
| Links de e-mail com o Auth v2.199 configurado como a produção: convite (novo, com outra sessão, expirado, reutilizado), confirmação de cadastro (mesmo e outro navegador), recuperação, troca de senha com senha atual e reautenticação, troca de e-mail em 2 passos, links inválidos, isolamento, URL sem tokens, 320–430 px (`tests/e2e/links.test.py`, modelos padrão e da Savia) | 94/94 |
| Leitura dos links e regra de senha (`tests/link.test.mjs`) | 13/13 |
| Pré-merge: cópia antiga com prova de dono, sem prova, troca de conta, gravação antes da leitura, redirecionamentos, token do histórico (`tests/e2e/dados_locais.test.py`) | 28/28 |
| Regras da cópia antiga (`tests/legado.test.mjs`) | 10/10 |
| **Regressão final no `c252bf0` (preparação da G):** unitários 23 + 17 + 13 + 10; função 16; RLS 32 + 11; links 94; dados locais 28; login/sessões/0010/0009/interface 33 + 14 + 22 + 9 + 15 nas duas versões do Auth; indisponível 22; demonstração 9 | ✅ tudo |
| Demonstração no celular (320/375/430 px: 7 telas, Meu perfil e link) | 33/33 |
| Rollback: versão publicada (`main`) lê e grava a carteira da nova, no mesmo aparelho | 7/7 |
| Lógica da função com IP confiável e destino seguro (`logica.test.ts`) | 16/16 |
| Roteiro da etapa F contra a pilha local (`tests/producao/testar_entrar.sh`) | 13 ✅ + origem conferida direto na função (o gateway local não repassa `Origin`) |
| Suítes de login acima repetidas com o Auth v2.199 | todas iguais |
| Verificações 0009 antes/depois | todas `ok` |

Nenhum teste toca o banco de produção: tudo roda em Postgres local, Auth local, PostgREST local e, na interface, em modo demonstração ou na pilha local. O preview sem variáveis de banco de teste roda em demonstração (dados no navegador).

## Problemas identificados
- Pré-merge: cópia local antiga não seria lida (alterações não sincronizadas ficariam fora do banco); estado da conta anterior na memória ao trocar de conta; gravação de carteira vazia possível durante a abertura. Corrigidos na branch (seção "Validação pré-merge").
- Função publicada: limite por IP baseado no 1º `X-Forwarded-For` (o cliente pode inventar). O passo 6 do roteiro F diagnostica; a correção está na branch.
- Convite aceito abria o login comum, com o token na URL. A causa está no app, não no Supabase. Corrigido na branch (E.2); em produção só depois da etapa G.
- Diferença de tempo residual (~20 ms) entre conta existente e inexistente no login.
- Cadastro revela @ em uso (inevitável) e, sem "Confirm email", e-mail em uso.
- Limites do Auth hospedado com logins passando pela função: verificar na etapa F.
- Preview protegido por login da Vercel (Deployment Protection): bom para privacidade; a faixa "Teste · dados fictícios" é conferida na etapa B, já logada na Vercel.

## Pendências
- GO da etapa G: preview validado, variáveis da Vercel conferidas, backup de hoje, aparelhos sincronizados, URL do deploy atual anotada.
- Publicar a correção dos links (etapa G) antes de mandar novos convites; depois, opcionalmente, os modelos de `supabase/templates/`.
- `supabase/verificacao/0011_antes.sql`/`0011_depois.sql` (preparar antes de I).
- Etapa J (remoção do código antigo) depois da I.

## Procedimentos de recuperação (resumo)
| Situação | Primeiro | Último recurso (com decisão sua) |
|---|---|---|
| 0009 quebrou algo | liberar só a coluna necessária / função indisponível temporariamente | `0009_reverter.sql` |
| 0010 com problema | `0010_reverter.sql` (transação, seguro, não reabre falhas) | — |
| Função com problema | corrigir/apagar a função (antes de G nada depende dela) | — |
| App novo com problema | Vercel → promover o deploy anterior | — |
| 0011 com problema | conferir a função e o app | `0011_reverter.sql` |
