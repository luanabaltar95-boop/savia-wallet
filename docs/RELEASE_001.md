# Release 001 — Product Foundation (publicação controlada)

> Regras: uma etapa por vez; só avança com a anterior **validada**; nenhuma senha, token, chave secreta ou credencial no chat; todo SQL é rodado pela dona do projeto no SQL Editor do Supabase. Em caso de falha **não** se volta automaticamente para políticas vulneráveis: primeiro correção segura ou indisponibilidade temporária da função afetada.

## Controle
| Item | Valor |
|---|---|
| Branch da release | `evolucao-001` |
| Correção isolada | `seguranca-0009` (só SQL + verificações + guia) |
| Versão publicada hoje | `main` (antes da release) |
| Commit da release | preencher no merge (etapa G) |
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
| F. Testes reais da função | ⏸ | | |
| G. Aprovação e merge da `evolucao-001` | ⏸ | | |
| H. Validação no domínio oficial | ⏸ | | |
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

## F. Testes reais da função
**Objetivo:** provar a função no projeto real antes de o app depender dela.
**Instruções:** os comandos `curl` de `docs/DEPLOY_SEGURANCA.md` (C.4), com uma conta de teste sua: @ certo, e-mail certo, senha errada, @ inexistente, recuperar; checar logs da função (Edge Functions → Logs) sem e-mail/senha/token; conferir em Authentication → Rate Limits se o limite de sign-in não está sendo consumido por todos ao mesmo tempo.
**Esperado:** 200 com sessão para dados certos; mesma mensagem para os erros; logs limpos.
**Interromper se:** qualquer diferença entre os erros, e-mail aparecendo em resposta/log, ou erro 5xx.
**Recuperação:** corrigir a função; o app publicado não é afetado.

## G. Aprovação e merge
**Objetivo:** publicar o app novo.
**Instruções:** com sua aprovação, merge da `evolucao-001` na `main`; anotar o commit no Controle.
**Esperado:** Vercel publica; faixa de teste **não** aparece no domínio oficial.
**Interromper se:** tela de indisponível no domínio oficial, ou faixa de teste no domínio oficial.
**Recuperação:** Vercel → Deployments → deploy anterior → **Promote to Production** (volta o app antigo; o banco segue compatível porque a 0011 ainda não foi aplicada).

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
| Lógica da função de login (`logica.test.ts`) | 14/14 |
| 0010 revisada: concorrência, bloqueio malicioso, privacidade, gatilho, HMAC, compatibilidade (`tests/e2e/login_0010.test.py`) | 22/22 |
| Verificações 0010 antes/depois | 13/13 · 22/22 `ok` |
| Login de ponta a ponta com o Auth oficial (`tests/e2e/auth.test.py`) | 33/33 |
| Sessões: expiração, renovação, logout, revogação, recuperação, CORS (`tests/e2e/sessoes.test.py`) | 14/14 |
| Interface do login e transição (`tests/e2e/ui_auth.test.py`) | 15/15 |
| Isolamento SQL / API (`tests/rls`) | 32/32 · 11/11 |
| 0009 × versão publicada (`tests/e2e/correcao_0009.test.py`) | 9/9 |
| Links de e-mail com o Auth v2.199 configurado como a produção: convite (novo, com outra sessão, expirado, reutilizado), confirmação de cadastro (mesmo e outro navegador), recuperação, troca de senha com senha atual e reautenticação, troca de e-mail em 2 passos, links inválidos, isolamento, URL sem tokens, 320–430 px (`tests/e2e/links.test.py`, modelos padrão e da Savia) | 94/94 |
| Leitura dos links e regra de senha (`tests/link.test.mjs`) | 13/13 |
| Suítes de login acima repetidas com o Auth v2.199 | todas iguais |
| Verificações 0009 antes/depois | todas `ok` |

Nenhum teste toca o banco de produção: tudo roda em Postgres local, Auth local, PostgREST local e, na interface, em modo demonstração ou na pilha local. O preview sem variáveis de banco de teste roda em demonstração (dados no navegador).

## Problemas identificados
- Convite aceito abria o login comum, com o token na URL. A causa está no app, não no Supabase. Corrigido na branch (E.2); em produção só depois da etapa G.
- Diferença de tempo residual (~20 ms) entre conta existente e inexistente no login.
- Cadastro revela @ em uso (inevitável) e, sem "Confirm email", e-mail em uso.
- Limites do Auth hospedado com logins passando pela função: verificar na etapa F.
- Preview protegido por login da Vercel (Deployment Protection): bom para privacidade; a faixa "Teste · dados fictícios" é conferida na etapa B, já logada na Vercel.

## Pendências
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
