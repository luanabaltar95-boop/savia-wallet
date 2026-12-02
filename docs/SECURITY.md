# Segurança multiusuário — evidências

Atualizado na Finalização da Product Foundation.

Ambiente de teste: Postgres 16 local + **Supabase Auth oficial** (binário `supabase/auth` v2.164.0) + PostgREST 12 + a Edge Function no Deno 2. Usuários fictícios. Nada rodou no banco de produção.

## Resultado
| Verificação | Antes da 0009 | Depois da 0009 |
|---|---|---|
| A consulta a carteira de B (SQL e API, filtrando pelo id) | bloqueado | bloqueado |
| A altera / exclui a carteira de B | bloqueado | bloqueado |
| A transfere a própria carteira para B / cria carteira ou perfil em nome de C | bloqueado | bloqueado |
| A vê objetivos de B (ficam dentro da carteira) | bloqueado | bloqueado |
| A cria conexão já aceita ou em nome de C | bloqueado | bloqueado |
| **B, ao aceitar um pedido, troca quem pediu (fabrica conexão com C)** | **FALHA** | bloqueado |
| **B passa um item compartilhado de A para C** | **FALHA** | bloqueado |
| C (sem conexão) vê conexões/itens de A e B | **FALHA** (efeito do item acima) | bloqueado |
| Anônimo lê carteiras/perfis, grava carteira | bloqueado | bloqueado |
| **Anônimo chama funções internas (buscar usuário)** | **FALHA** | bloqueado |
| Token com assinatura falsa | recusado (401) | recusado (401) |
| **Anônimo descobre o e-mail de um @ (`wallet_email_do_usuario`)** | **FALHA** | bloqueado (com 0010 + 0011) |
| Migrações reexecutadas | sem erro | sem erro |

Totais atuais (com as permissões padrão do Supabase hospedado simuladas): SQL 32; API 11; login de ponta a ponta 33; sessões 14; correção 0009 × app publicado 9; interface do login 15; lógica da função 13 — todos OK.

## Correção: `supabase/migrations/0009_seguranca_conexoes.sql`
Sem mexer em dados; pode rodar mais de uma vez.
1. Conexões: quem aceita só muda `status`, e só para `aceita`.
2. Itens compartilhados: `dono` e `com` não mudam depois de criados.
3. Funções internas só para quem entrou (o Postgres libera para todos por padrão).
**Não aplicada em produção** — procedimento, backup e rollback em `DEPLOY_SEGURANCA.md`. Testada contra o banco da versão publicada: o app continua funcionando e as 3 falhas fecham; rollback e reaplicação funcionam (`tests/e2e/correcao_0009.test.py`).

## Login seguro por @ ou e-mail (opção B — implementada, aguardando aplicação)
- **Edge Function `entrar`** (`supabase/functions/entrar/`): recebe @ ou e-mail + senha; resolve @ → e-mail **no servidor** (`wallet_email_para_login`, só `service_role`); chama o **Supabase Auth oficial** (password grant) e devolve só a sessão. O navegador nunca vê o e-mail do @.
- **Sem enumeração:** mesma mensagem e status para senha errada, @ inexistente e e-mail inexistente; o Auth é consultado nos três casos; tempo mínimo de 700 ms (+ruído) em todas as respostas; "esqueci a senha" responde igual com ou sem conta; bloqueio por limite é igual para @ que existe ou não.
- **Contra robôs:** conta+IP 5, IP 30, conta 50 falhas em 15 min (recuperar: 3/10/10; consultar @ no cadastro: 40 por IP). **Atômico:** `wallet_login_tentar` verifica e reserva na mesma transação com trava por chave — 20 pedidos simultâneos deixam passar exatamente 5. Chaves em **HMAC-SHA256 com segredo do servidor** (`SAVIA_HMAC_SEGREDO`), não hash simples: sem o segredo não dá para testar @, e-mails ou IPs contra a tabela. Tabela invisível para o navegador, limpa após 1 dia.
- **Senhas:** só no Supabase Auth. **Logs:** só evento + 8 caracteres do hash; nada de senha, e-mail, @, IP ou token.
- **Cadastro:** disponibilidade do @ pela função (com limite); mensagem única quando o e-mail já existe; perfil criado por gatilho junto com o usuário (funciona com "Confirm email").
- **@ para conexões:** busca só para quem entrou, devolve só `user_id` + `@`; quem desligou `encontravel` só é achado por conexão **aceita** (pedido pendente, enviado ou recebido, não contorna).
- **Perfil e cadastro:** perfil criado na mesma transação do usuário; @ de outra pessoa cancela o cadastro inteiro (testado com 8 cadastros simultâneos: 1 conta, 1 perfil, nenhuma órfã); cadastro sem @ válido pode ser completado pela própria pessoa (`wallet_completar_perfil`, tela "Configurar minha conta", a mesma do convite).
- **Funções SECURITY DEFINER:** todas com `search_path` vazio e nomes qualificados; nenhuma executável por PUBLIC; internas só `service_role`.
- **Transição segura:** 0010 é aditiva (app publicado continua); 0011 fecha `wallet_email_do_usuario` e `wallet_usuario_livre` depois que o app novo e a função estiverem no ar. Ordem e rollback em `DEPLOY_SEGURANCA.md`.

### Transição e sessões (Release 001)
- O login antigo só é usado se a função **não existir** (404) **e** `LOGIN_TRANSICAO = true`. Erro da função (5xx) ou rede fora → "Não consegui entrar agora", nunca o caminho antigo. Depois da 0011 o caminho antigo já não funciona; na etapa J ele é apagado do código.
- **Bloqueio malicioso:** os limites usam três chaves — conta+IP (5), IP (30) e conta (50 em 15 min). Quem erra a minha senha de outro IP não me bloqueia; só um ataque com muitos IPs chega ao teto da conta, por 15 min.
- **Normalização:** NFKC, sem espaços e caracteres invisíveis, minúsculas (e-mail e @).
- **CORS:** só `SAVIA_ORIGENS`; navegador de outra origem recebe 403.
- **Sessões (Auth oficial, testado):** token expira (API e Auth recusam), renovação gera novo acesso, logout encerra, "sair das outras sessões" derruba as demais, recuperação completa (e-mail → link oficial → nova senha; a antiga deixa de valer).
- **Chaves da função:** só nas variáveis/segredos do Supabase; nunca na resposta nem no log; chave nova (`sb_secret`) vai só no cabeçalho `apikey`.

### Limitações
- O cadastro ainda revela se um **@** está em uso (inevitável: o @ é público para conexões) — com limite por IP.
- O cadastro revela se um **e-mail** já tem conta enquanto "Confirm email" estiver desligado no Supabase (recomendado ligar).
- Diferença de tempo residual: ~20 ms medidos localmente entre os casos (abaixo do ruído de rede); não é zero.
- Limites do próprio Supabase Auth: confirmar no projeto que contam o IP da pessoa (repassado pela função) e não o da função.
- Os testes usam o **binário oficial** do Supabase Auth local (v2.164.0 e v2.199.0, o mais recente em 2026-11-28); a versão hospedada pode ter pequenas diferenças de resposta (a função trata qualquer falha como "incorretos").

## Links de e-mail: convite, confirmação, recuperação, troca de e-mail (Release 001, E.2)
- **Antes do roteamento:** `js/core/retornoLink.js` é o primeiro módulo carregado. Ele lê `#token_hash`/`?token_hash`, `?code`, `#access_token` e erros, guarda só na memória e tira tudo da URL e do histórico (`history.replaceState`) antes do roteamento por hash e de qualquer requisição. Um link colado na mesma aba (só o `#` muda) recarrega a página e passa pelo mesmo caminho.
- **Validação no Supabase:**
  - `verifyOtp` (token_hash);
  - `exchangeCodeForSession` (PKCE);
  - formato `#access_token`: primeiro `getUser(token)` confere de quem é a conta sem salvar nada; só depois do toque é feito o `setSession`.
  - O tipo informado na URL é conferido com a conta: um convite exige `invited_at`, uma recuperação exige `recovery_sent_at`.
- **Um toque para confirmar:** leitores automáticos de e-mail não gastam o link nos modelos da Savia. O texto `error_description` da URL nunca é exibido; o app só usa o código de erro.
- **Sessões que não se misturam:** com outra conta aberta, o app mostra quem sai e de quem é o link, e oferece voltar. A troca sai só deste aparelho. Cópia local da carteira:
  - guardada por **id da conta**, com o dono carimbado (`savia-wallet:u:<id>`), e nunca carregada para outra conta;
  - cópias antigas, guardadas pelo `@`, não são lidas, porque o app antigo podia usar o começo do e-mail como `@`;
  - o `@` vem do perfil no banco, nunca do e-mail.
  - Teste: convidada no navegador da @ana não vê nem envia dados da @ana; a @ana volta e encontra os seus.
- **Sem vazamento de tokens:**
  - nenhum token em URLs de requisições do app nem no console (testado);
  - `referrer` desligado (`no-referrer`);
  - sem analytics no app;
  - logs só com `err.message`.
  - Nos modelos da Savia, o `token_hash` vai no fragmento (`#`), que o navegador não envia ao servidor.
- **Senha:**
  - mínimo de 12 no app (`js/core/senha.js`) e no Supabase;
  - senha vazada, senha igual, senha atual errada e reautenticação recebem mensagens próprias, sem repetir o texto do servidor;
  - convite e recuperação usam a sessão do link: o Supabase não pede a senha atual nessas sessões;
  - Ajustes pede a senha atual e, para sessões com mais de 24 h, o código de reautenticação.
- **Sem chaves privilegiadas:** convites são enviados pelo painel do Supabase; o app usa só a chave publishable/anon.

### Validação pré-merge (integridade e troca de conta)
- **Cópia antiga:** volta só com prova de dono (chave da versão antiga para esta conta, registros em comum com a carteira do banco e cópia mais nova). Há backup da versão substituída; sem prova, nada é importado nem apagado. Ver `js/core/legado.js` e `RELEASE_001.md`.
- **Troca de conta:** `limparSessao` grava o pendente da conta anterior e zera a memória dela. Cada conta aberta tem um número, e o que for de outra conta é descartado. Nada é gravado antes de conferir com o banco.
- **Tokens no histórico:** no formato `#access_token`, os tokens são trocados duas vezes ao abrir a sessão. O refresh token que ficou no histórico global do navegador passa a ser recusado (e, se alguém tentar usá-lo, o Supabase encerra a sessão inteira).
- **Função `entrar`:**
  - o IP vem de `CF-Connecting-IP`, porque o `X-Forwarded-For` pode ser inventado pelo cliente;
  - o destino do e-mail de recuperação só é aceito se estiver em `SAVIA_ORIGENS`, além da lista de Redirect URLs do Auth.

## Sincronização com versão (Evolução 002, fase S — migração 0012)
- `wallet_salvar_carteira` é **security invoker** com `search_path` vazio: grava só com as permissões e a RLS de quem chama. Anônimo não executa; uma conta não grava a carteira de outra (testado em `tests/rls/20_sincronizacao.sql`).
- Só aceita objeto JSON (outro tipo → erro 22023). O gatilho de versão não pode ser chamado direto.
- Em conflito, devolve só a carteira de quem chamou.
- Ao sair com tudo enviado, a cópia financeira da conta é apagada do aparelho (P10). Com pendência, fica guardada e o login avisa; ela só é lida pela mesma conta.
- Rollback: `supabase/rollback/0012_reverter.sql` (remove função, gatilho e coluna; os dados ficam).

## Outras verificações
- Chaves no frontend: só a **publishable/anon** (pública por definição). Nenhuma `service_role`/`sb_secret`/JWT de serviço no repositório nem no histórico.
- Dados pessoais versionados: nenhum (busca por nomes, bancos, valores e e-mails no código, docs, testes e histórico). Arquivos `*PRIVADO*` no `.gitignore`.
- Documentos e arquivos: não existem ainda (sem Storage). Quando existir, buckets privados com RLS por dono.
- Objetivos: ficam dentro de `wallet_carteiras.dados` → mesmo isolamento da carteira (testado).
- `wallet_usuario_livre` (anônimo) responde só sim/não para um @ — permite saber se um @ existe; aceito para o cadastro.
- Integridade das migrações: todas reexecutáveis. `0007_sem_notas.sql` é uma migração **de dados** antiga (remove observações); rodar de novo não faz mal, mas não é só estrutura. As migrações `0002`/`0004` eram dados pessoais e nunca foram versionadas.
