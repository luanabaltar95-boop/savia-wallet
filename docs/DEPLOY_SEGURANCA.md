# Aplicar as correções de segurança em produção

> Passo a passo da publicação, com status: `docs/RELEASE_001.md`.
> Em falha, **não** voltar automaticamente para permissões vulneráveis: primeiro liberar só o necessário ou deixar a função afetada indisponível; rollback só como último recurso, com decisão da dona.
> Nada aqui foi executado em produção. Cada passo precisa da autorização da dona do projeto e é feito por ela no painel do Supabase/Vercel. Nunca compartilhe a chave secreta (service_role/sb_secret) nem a senha do banco.

## Visão geral
| Etapa | O quê | Depende de | Quebra a versão publicada? |
|---|---|---|---|
| **A** | `0009_seguranca_conexoes.sql` — correção isolada | nada | **Não** (testado com o app publicado) |
| **B** | `0010_login_seguro.sql` — aditiva | nada | Não |
| **C** | Edge Function `entrar` + segredos | B | Não |
| **D** | Publicar o app novo (merge da `evolucao-001`) | C | — |
| **E** | `0011_fechar_consultas_publicas.sql` | D | Sim para o app antigo (por isso só depois do D) |

A pode ser feita **hoje**, sem esperar a Evolução 001. Ela está também sozinha na branch `seguranca-0009` (só o SQL, o rollback e este guia).

## Antes de cada etapa: backup
As migrações A, B e E **não alteram dados** (só permissões, funções, uma tabela nova vazia, uma coluna nova com valor padrão e um gatilho). O backup que importa é o das permissões:
1. SQL Editor → colar `supabase/rollback/snapshot_permissoes.sql` → Run → **Download CSV**. Guardar com a data.
2. (Opcional, dados) Table Editor → cada tabela `wallet_*` → Export → CSV. Ou, no seu computador, com a senha do banco **que fica com você**: `pg_dump --schema=public` pelo connection string do painel.
3. O plano gratuito não tem backup automático para baixar; por isso o passo 1 é obrigatório.

## A — 0009 (correção isolada)
**Corrige:**
1. Quem aceita um pedido de conexão conseguia trocar quem pediu (fabricar conexão com outra pessoa).
2. Um participante de conta dividida conseguia passá-la para uma terceira pessoa (que passava a vê-la).
3. Funções internas (`wallet_buscar_usuario`, `wallet_minhas_conexoes`, `wallet_reivindicar`, `wallet_conectados`) estavam executáveis por quem não entrou.

**Muda:**
| Tipo | Objeto | Antes | Depois |
|---|---|---|---|
| Permissão | `wallet_conexoes` UPDATE | todas as colunas | só `status` |
| Política | `conexao: aceitar` | check `para = eu` | check `para = eu` **e** `status = 'aceita'` |
| Permissão | `wallet_compartilhados` UPDATE | todas as colunas | `tipo, nome, valor, freq, pagamentos, dados, atualizado_em` (não `dono`/`com`) |
| Função | `wallet_buscar_usuario`, `wallet_minhas_conexoes`, `wallet_reivindicar`, `wallet_conectados` | executável por todos | só `authenticated` |

**Impacto nos usuários:** nenhum no uso normal. O app publicado só atualiza `status` em conexões e `dados`/`pagamentos`/`atualizado_em` em contas divididas — tudo continua permitido (teste `tests/e2e/correcao_0009.test.py`).
**Dependências:** tabelas e funções da 0006 (já em produção).
**Antes:** `supabase/verificacao/0009_antes.sql` (todas as linhas `ok = true`; se não, parar).
**Aplicar:** SQL Editor → colar `supabase/migrations/0009_seguranca_conexoes.sql` → Run (pode rodar de novo sem problema).
**Depois:** `supabase/verificacao/0009_depois.sql` (todas `ok = true`) e, no app, Conexões e Dividir funcionando.
**Se algo quebrar:** liberar só a coluna necessária (nunca `dono`, `com`, `de`, `para`) ou deixar Conexões/Dividir indisponíveis enquanto corrigimos. Último recurso, com decisão sua: `supabase/rollback/0009_reverter.sql` (reabre as falhas).

## B — 0010 (aditiva, revisada)
**Cria/muda (numa transação):**
- Funções SECURITY DEFINER do app (antigas e novas) com `search_path` vazio, nomes qualificados e EXECUTE mínimo; nenhuma executável por PUBLIC.
- `wallet_email_para_login` (só servidor).
- Limite **atômico**: `wallet_login_tentar` verifica e reserva na mesma transação, com trava por chave (pedidos simultâneos não passam do limite); `wallet_login_concluir` fecha a tentativa. Reserva não concluída conta como falha.
- Tabela `wallet_login_tentativas` (só servidor; chaves em HMAC).
- Gatilho do perfil: @ válido → perfil na mesma transação do usuário; @ de outra pessoa → cadastro cancelado inteiro; sem @ válido → conta sem perfil, completada depois por `wallet_completar_perfil` (só a própria pessoa logada). Nenhum erro é engolido.
- Privacidade: `encontravel` (padrão `true`); quem desligou só é achado por conexão **aceita** (pendente não conta).
- `wallet_perfis`: UPDATE só da coluna `encontravel` (o app publicado nunca faz UPDATE em perfis; antes já era bloqueado pela RLS).
**Compatível com o app publicado:** login antigo por @ e consulta de @ livre continuam até a 0011; cadastro publicado continua (o insert repetido do app é ignorado por ele).
**Verificar:** `supabase/verificacao/0010_antes.sql` e `0010_depois.sql`.
**Voltar atrás:** `supabase/rollback/0010_reverter.sql` (transação; mantém tabela e coluna sem uso; não reabre falhas).

## C — Edge Function `entrar`
1. Supabase → Edge Functions → Deploy new function → nome `entrar` → colar `supabase/functions/entrar/index.ts` e `logica.ts` (ou, com o CLI no seu computador: `supabase functions deploy entrar --no-verify-jwt`).
2. **Desligar "Verify JWT"** dessa função (ela é a porta de entrada; valida e limita sozinha).
3. Secrets da função (Edge Functions → Secrets):
   - `SAVIA_ORIGENS` = `https://savia-wallet.vercel.app`
   - `SAVIA_HMAC_SEGREDO` = valor aleatório de 32+ caracteres gerado por você (ex.: `openssl rand -base64 48`). Protege @, e-mail e IP nos contadores. Trocar o segredo zera os contadores (não afeta contas). Sem ele: "Login indisponível".
   - Se o projeto usa as chaves novas (`sb_publishable_…`/`sb_secret_…`) e as variáveis `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` não estiverem disponíveis na função: `SAVIA_ANON_KEY` (publishable) e `SAVIA_SERVICE_KEY` (secret). **Ficam só no Supabase**, nunca no app nem no GitHub.
4. Teste rápido (do seu computador): `curl -X POST https://<projeto>.supabase.co/functions/v1/entrar -H "apikey: <publishable>" -H "Content-Type: application/json" -d '{"acao":"entrar","login":"@naoexiste","senha":"x"}'` → deve responder `{"erro":"Usuário ou senha incorretos."}` depois de ~0,7 s.
**Voltar atrás:** apagar a função. O app novo volta sozinho para o login antigo (enquanto a 0011 não estiver aplicada).

## D — Publicar o app novo
Merge da `evolucao-001` na `main` (com a sua aprovação). Depois testar: entrar com @, com e-mail, senha errada, esqueci a senha, criar usuário.

## E — 0011 (fecha as consultas públicas)
**Só depois de D testado.** Fecha `wallet_email_do_usuario` e `wallet_usuario_livre` para o navegador (ficam só para o servidor).
**Impacto:** o app antigo deixa de entrar por @ (por isso vem por último). Usuários e senhas não mudam.
**Voltar atrás:** `supabase/rollback/0011_reverter.sql`.

## Configurações do Supabase Auth (painel)
- Authentication → URL Configuration: **Site URL** `https://savia-wallet.vercel.app`; **Redirect URLs** inclui `https://savia-wallet.vercel.app/**` (recuperação de senha).
- Authentication → Providers → Email: **"Confirm email" ligado** é recomendado — com ele o Supabase responde igual no cadastro de um e-mail que já existe (evita descobrir e-mails pelo cadastro). O app já mostra "Mandei um e-mail para confirmar".
- Authentication → Rate Limits: como os logins passam pela função, verificar depois do passo C se o limite de "sign-in" do Supabase está sendo contado pelo IP de cada pessoa (a função repassa `X-Forwarded-For`). Se todo mundo parecer vir do mesmo IP, aumentar esse limite — a proteção por pessoa/IP já é feita pela função.
