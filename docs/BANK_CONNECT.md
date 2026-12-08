# Savia Bank Connect 001 — integração bancária (EUA, Plaid)

> **Status (07/12/2026):** arquitetura **aprovada**. **B1 concluída** (núcleo sem rede, `js/integracao/`, 40 testes). Nenhum banco conectado, nenhuma chave pedida, nada em produção. Escopo desta fase: **só Estados Unidos** (Wise, Revolut, outras fintechs internacionais e bancos brasileiros ficam para depois, sem mudar a arquitetura).
> Informações da Plaid conferidas na documentação oficial em 07/12/2026. Condições comerciais e cobertura mudam: conferir de novo no Dashboard antes de cada etapa.

## 0. Resumo
- **Provedor inicial:** Plaid, **só leitura**: Link + Transactions + Balance + Liabilities. Sem Auth, Transfer, ACH ou qualquer movimentação de dinheiro.
- **Plano:** Trial gratuito (até **10 Production Items**; remover um Item **não** devolve a vaga). Piloto: Citibank e Chase (2 Items).
- **Arquitetura:** tudo que é sensível roda em **Supabase Edge Functions**; tokens criptografados numa tabela sem acesso pelo navegador; dados bancários em **tabelas próprias** (`bank_*`), separadas da carteira.
- **Regra central:** o servidor **nunca escreve na carteira** (`wallet_carteiras.dados`). O app mostra o que veio do banco e a pessoa confirma; só então a carteira muda, pelo mesmo caminho que já existe (importação de extrato e "Atualizar saldo"). Assim não há despesa automática, nem dupla contagem, nem previsão apagada.
- **Automação progressiva** (seção 5A): 1) dados do banco sincronizados sozinhos; 2) movimentos recorrentes conciliados por **regras autorizadas pela pessoa** (ex.: salário de US$ 1.100 no Citi toda sexta); 3) desconhecido ou ambíguo pede confirmação. Opcional, reversível, auditável e sem duplicar.
- **Saldos** (seção 5B): o saldo do banco aparece sozinho, separado do calculado; diferença nunca vira despesa.
- **Antes de qualquer banco real:** migração 0012 aplicada (**hoje: não aplicada**, ver 1A), testes de segurança e de integridade passando, Sandbox validado, aprovação da dona.

---

## 1. Auditoria da Savia (o que existe e o que pesa na integração)

| Área | Hoje | Impacto na integração |
|---|---|---|
| Hospedagem | Vercel, HTML + ES modules sem build; `/api/config` só devolve ambiente e chaves públicas | Nenhum segredo na Vercel. Plaid Link (script `cdn.plaid.com`) carregado só ao conectar. |
| Domínio | `gosavia.com` (produção) + `savia-wallet.vercel.app` (transição) | Redirect URI de OAuth no domínio oficial. |
| Supabase | Projeto `savia-wallet` (produção) e `savia-dev` (teste). Edge Function `entrar` (login seguro). | Novas funções `banco` e `banco-webhook`; secrets da Plaid só lá. |
| Autenticação | Supabase Auth, login por @ via `entrar`, PKCE | Toda chamada de `banco` exige o JWT do usuário; o `user_id` vem do token, nunca do corpo. |
| RLS | Carteira, perfis, conexões entre pessoas e compartilhados isolados; testes em `tests/rls` | Mesmo padrão nas tabelas `bank_*`, com testes A × B. |
| Carteira | **Um JSON por pessoa** (`wallet_carteiras.dados`), gravado pelo navegador | O servidor não grava nesse JSON (evita conflito com o app aberto em outro aparelho). |
| Sincronização | Junção em três vias + regra "carteira vazia nunca sobrescreve". **Migração 0012** (versão da carteira) escrita e testada; **aplicação pela dona pendente** (a confirmar) | **Pré-requisito:** 0012 aplicada antes de importar transações reais. |
| Bancos | `state.bancos[]` com saldo informado + data; saldo atual = saldo + movimentos registrados; "Atualizar saldo" só guarda histórico (correção de 06/12) | Saldo vindo da Plaid entra como um "Atualizar saldo" confirmado: nunca vira despesa. |
| Cartões | `config.cartoes` (saldo, limite, mínimo, juros, vencimento, débito automático) | Liabilities preenche o que a instituição informar; o resto continua manual e **desconhecido ≠ zero**. |
| Entradas | `config.entradas` (previstas, por ciclo) + avulsas | Depósito real **confirma** a entrada prevista; não cria outra. |
| Gastos / pagamentos | `state.gastos`, `pagos[semana][item]`, `transferencias`, `movs` | Transação conciliada vira o registro já existente (gasto, pagamento, transferência). |
| Conciliação | `js/core/importar.js`: `sugerir()` e `aplicar()` para CSV/OFX, com `state.importados` contra duplicata | **Reaproveitar** como motor de sugestões para as transações da Plaid. |
| Planejamento | Hoje por ciclo (`core/ciclo.js`): previsto, já pago, planejado, atenção; saldo real separado | Recalcula sozinho quando a carteira muda; dado bancário não confirmado não entra no plano. |
| Pendências de segurança | 0011 continua bloqueada (decisão da dona); login legado mantido | Não fazem parte desta etapa e não são mexidas. |

**Pendências de integridade antes de dados reais**
1. Confirmar/aplicar a **0012** em produção (gravação com versão).
2. Bloco `origem` (`manual` · `importacao` · `integracao`) nas entidades que receberem dado do banco (`docs/DATA_MODEL.md` já prevê).
3. `id` estável em gastos/transferências criados por conciliação (para desfazer e para não duplicar).
4. Suite de integridade (seção 9) passando na carteira de teste.

### 1A. Migração 0012 — status verificado em 07/12/2026
Verificação só de leitura no painel do Supabase (Database → Functions e Triggers do projeto `savia-wallet`): **não existe** a função `wallet_salvar_carteira` nem o gatilho `wallet_carteira_versao`. Conclusão: **a 0012 não está aplicada**. O app publicado funciona assim mesmo (grava sem versão), mas **sem a proteção contra sobrescrita entre aparelhos**, que é obrigatória antes de dados bancários reais.

Como aplicar (pela dona, no SQL Editor do Supabase; detalhes em `RELEASE_002.md`, Fase S):
1. Backup/export das tabelas `wallet_*`; anotar contagens.
2. Rodar `supabase/verificacao/0012_antes.sql` → todas as linhas `ok = true`.
3. Rodar `supabase/migrations/0012_sincronizacao.sql` (numa transação: aplica inteira ou nada).
4. Rodar `supabase/verificacao/0012_depois.sql` → 12 linhas `ok = true`; contagens iguais.
5. Teste com conta de teste: duas abas, um gasto em cada → os dois ficam.
Rollback: `supabase/rollback/0012_reverter.sql` (remove função, gatilho e coluna; dados ficam). Não mexe em permissões. Pode ser aplicada antes ou depois de qualquer deploy.

---

## 2. Produtos Plaid

| Produto | Para quê | Como | Custo no Trial |
|---|---|---|---|
| **Link** | a pessoa entra no banco pelo fluxo oficial (OAuth da instituição); a Savia nunca vê senha | `link_token` criado no servidor; Link na página Bancos | incluído |
| **Transactions** | entradas, gastos, pagamentos, pendentes/confirmadas | `/transactions/sync` com cursor; webhook `SYNC_UPDATES_AVAILABLE` | incluído |
| **Balance** | saldo na hora, quando a pessoa pede "Atualizar agora" | `/accounts/balance/get` só sob demanda; no dia a dia, o saldo que já vem no `/transactions/sync`/`/accounts/get` | incluído |
| **Liabilities** | fatura, mínimo, vencimento, APR, último pagamento, atraso | `/liabilities/get` após conectar e a cada sincronização | incluído |

Fora do escopo (e fora do pedido): **Auth** (dados de conta/roteamento), **Transfer**, **Signal**, **Identity**, **Payment Initiation**. A Savia não terá permissão para tirar ou mover dinheiro.

Fatos da documentação que moldam o desenho:
- `/transactions/sync` devolve `added`, `modified`, `removed`, `next_cursor` e `has_more`; a primeira chamada vai sem cursor e o cursor retornado é guardado para a próxima. Se mudar algo durante a paginação, recomeça do cursor original.
- Quando uma pendente vira confirmada, a pendente aparece em `removed` e a nova em `added` (com `pending_transaction_id`).
- O saldo "em cache" vem de graça em `/accounts/get` e no sync; `/accounts/balance/get` busca na hora, com latência maior (p50 ~3 s, p95 ~11 s). Capital One não dá saldo em tempo real de cartões.
- Campos de Liabilities podem vir nulos; APR não é informado por todos os emissores.
- Webhooks de Item relevantes: `ERROR` (`ITEM_LOGIN_REQUIRED`), `PENDING_DISCONNECT`, `USER_PERMISSION_REVOKED`, `USER_ACCOUNT_REVOKED`, `NEW_ACCOUNTS_AVAILABLE`, `LOGIN_REPAIRED`. Reconexão = Link em **update mode** (não cria Item novo).

---

## 3. Cobertura das instituições
Fonte de verdade: `/institutions/search` (com `products`) e o Dashboard da Plaid. A tabela abaixo é o que foi possível confirmar em páginas públicas; **cada uma será conferida no Sandbox e no Dashboard antes de conectar.**

| Instituição | Situação conhecida | Liabilities | Observação |
|---|---|---|---|
| **Citibank** (piloto) | instituição OAuth na Plaid | a confirmar | Trial cobre "a maioria" das instituições OAuth: confirmar Citi na página de OAuth do Dashboard |
| **Chase** (piloto) | OAuth; Trial cita Chase explicitamente | a confirmar | Chase informa validade do consentimento (`consent_expiration_time`) → aviso de reconexão |
| Capital One | OAuth | a confirmar | sem saldo em tempo real de cartão (só cache) |
| American Express | OAuth | a confirmar | — |
| Bank of America | OAuth; citado no Trial | a confirmar | — |
| Marcus (Goldman Sachs) | página pública lista Assets, Auth, Balance, Transactions, Investments | **não listado** | provável só conta/poupança |
| Wise | a confirmar | — | Wise usa a Plaid para mover dinheiro; leitura de transações precisa ser verificada |
| Amazon Store Card | emitido pela Synchrony: página pública lista Assets, Auth, Balance | a confirmar | Transactions não listado → pode ficar no manual/CSV |
| Affirm | a confirmar | — | — |
| **Apple Card** | **não disponível via Plaid na web** | — | O acesso oficial é o FinanceKit da Apple, que exige **app nativo de iPhone** (iOS 17.4+). Num PWA não funciona → continua manual/CSV. Rever só se a Savia tiver app iOS. |

---

## 4. Arquitetura

```
Navegador (gosavia.com)                         Supabase (servidor)                         Plaid
───────────────────────                         ───────────────────                         ─────
Bancos → "Conectar banco" ──JWT──▶ fn banco: criar_link ───────────────────────────▶ /link/token/create
Plaid Link (OAuth do banco) ◀──────────── link_token
   onSuccess(public_token) ──JWT──▶ fn banco: trocar ──▶ /item/public_token/exchange
                                       │ access_token ─▶ bank_segredos (cifrado)
                                       │ contas ───────▶ bank_contas
                                       └ sync inicial ─▶ bank_transacoes, bank_passivos
Plaid ──webhook (JWT ES256)──────────▶ fn banco-webhook: verifica, deduplica, enfileira sync
App abre / "Atualizar" ──JWT──▶ fn banco: sincronizar (cursor) ──▶ /transactions/sync, /liabilities/get
App lê bank_contas/bank_transacoes (RLS: só as minhas, sem token)
   └▶ Conciliação no app (importar.js) → a pessoa confirma → carteira (JSON) muda como hoje
```

### Camada independente do provedor
`supabase/functions/banco/`:
- `provedor.ts` — contrato: `criarLink`, `trocarToken`, `contas`, `sincronizar(cursor)`, `passivos`, `saldoAgora`, `reconectar`, `remover`, `verificarWebhook`.
- `provedores/plaid.ts` — única parte que conhece a Plaid.
- `normalizar.ts` — converte para o formato da Savia (abaixo). Brasil (Open Finance) ou outro país = outro arquivo em `provedores/`, mesmo contrato, mesmas tabelas.

### Formato normalizado (o resto da Savia só vê isto)
- **Conta externa:** `{ idExterno, tipo: "corrente"|"poupanca"|"cartao"|"emprestimo"|"outro", nome, final (4 dígitos), moeda, saldoAtual, saldoDisponivel, limite, saldoEm }`
- **Transação:** `{ idExterno, conta, data, valor (positivo = entrou, negativo = saiu), moeda, descricao, estabelecimento, categoriaProvedor, pendente, idPendenteOrigem }`. A Plaid usa o sinal ao contrário (positivo = saiu); a conversão fica só no normalizador e tem teste.
- **Cartão (passivos):** `{ saldoUltimaFatura, dataFatura, minimo, vencimento, aprs[], ultimoPagamento {valor,data}, emAtraso }`, **com `null` para o que a instituição não informar**.

---

## 5. Armazenamento (migração 0013, aditiva e reexecutável)

| Tabela | Conteúdo | Quem acessa |
|---|---|---|
| `bank_conexoes` | por Item: provedor, instituição, status (`ativa`, `atualizando`, `reconectar`, `indisponivel`, `revogada`, `desconectada`), última sincronização, erro (código, sem dados pessoais), validade do consentimento | navegador: **ler as minhas**. Escrita: só funções |
| `bank_segredos` | `access_token` **cifrado** (AES-256-GCM, chave só nos secrets da função) + cursor do sync | **ninguém pelo navegador**: RLS ligada, sem política, `revoke all` de `anon`/`authenticated` |
| `bank_contas` | contas externas normalizadas + **vínculo** com banco/cartão da carteira (`vinculo_tipo`, `vinculo_id`, `vinculo_confirmado`) | ler as minhas; o vínculo é confirmado pela pessoa (função) |
| `bank_transacoes` | normalizadas; `unique (conta_id, id_externo)`; `removida_em`; `conciliacao` (`nova`, `sugerida`, `conciliada`, `ignorada`) + alvo | ler as minhas; marcar conciliação pela função |
| `bank_passivos` | dados de cartão/empréstimo da instituição, com data | ler as minhas |
| `bank_webhooks` | recebidos: hash do corpo (único), Item, tipo/código, recebido/processado, resultado | só funções |
| `bank_eventos` | log de segurança (conectou, sincronizou, falhou, reconectou, revogou, desconectou), **sem valores nem tokens** | ler os meus |

Regras: chaves estrangeiras com `on delete cascade` a partir de `auth.users`; nenhuma tabela `bank_*` dentro do JSON da carteira; nenhum dado de outra pessoa alcançável por join ou função.

---

## 5A. Automação progressiva (três níveis)
| Nível | O que acontece | Quando |
|---|---|---|
| **1. Sincronizado** | saldos, transações e dados de cartão chegam sozinhos nas tabelas `bank_*` | sempre (não muda a carteira) |
| **2. Regra autorizada** | movimento recorrente reconhecido por uma **regra que a pessoa criou/autorizou** é conciliado sem pedir confirmação | só com regra ativa |
| **3. Confirmação** | sugestão boa = 1 toque; ambíguo ou desconhecido = pergunta simples | sem regra, ou regra não segura |

Regra = critério explícito, sem aprendizado: conta do banco, tipo (`entrada` ou `conta`), alvo (ex.: a entrada "Salário"), valor + tolerância, moeda, janela de dias e, opcionalmente, texto da descrição. Proposta pela Savia depois de uma confirmação ("Sempre que cair ~US$ 1.100 no Citi perto de sexta, é o meu salário?"), **criada só com autorização**.

Proteções:
- **Opcional e reversível:** sem regra, nada é automático; desativar a regra para na hora; cada conciliação automática tem **desfazer** (operação inversa).
- **Auditável:** cada conciliação registra autor (`pessoa` ou `regra` + id/versão da regra), transação, alvo e operações.
- **Sem duplicar:** o alvo de um período só é conciliado uma vez (segundo depósito igual na mesma semana → confirmação); cada operação tem chave idempotente (`transação > tipo > alvo`).
- **Conservadora:** pendente, moeda diferente, valor fora da tolerância, mais de uma regra ou mais de uma ocorrência na janela → não automatiza.
- Tabelas na B2: `bank_regras` (versão, ativa, criada/desativada em) e `bank_conciliacoes` (registro de auditoria).

## 5B. Saldos
- O saldo informado pelo banco **aparece sozinho** (fonte "banco" + data); a pessoa não redigita.
- O saldo **calculado** pela Savia (saldo base + movimentos registrados) fica **ao lado**, identificado; a diferença é mostrada, nunca vira despesa.
- Aceitar o saldo do banco = operação `atualizar_saldo` (o mesmo "Atualizar saldo" de hoje: saldo + data + histórico).
- Um saldo digitado à mão **mais recente** que o do banco continua valendo até a próxima sincronização.
- Saldo desconhecido fica de fora da soma "Nos bancos", que avisa que está incompleta; cartão e crédito disponível nunca entram.
- Multimoeda: cada conta tem a sua moeda; somas avisam quando misturam moedas (conversão segue as cotações que a Savia já usa).

## 6. Conciliação (como o dado do banco entra no plano)

Princípio: **o banco informa, a pessoa decide.** Nada é marcado como pago só porque o valor parece igual.

1. **Vínculo de contas** (ao conectar): para cada conta externa, sugestão do banco/cartão já cadastrado (mesma instituição + final + tipo). A pessoa confirma ou escolhe "conta nova". Nada é criado sozinho; dados manuais e histórico ficam.
2. **Saldo**: saldo da conta corrente vinculada → aparece como "o banco diz $X" e, ao confirmar, vira um **"Atualizar saldo"** (grava saldo + data, histórico em `state.conferencias`, **sem despesa**). Crédito disponível de cartão **nunca** entra em "Nos bancos", renda ou dinheiro do plano.
3. **Transações** → `importar.sugerir()` adaptado, em "Conferir movimentos" (Bancos):
   | Transação | Sugestão | Confirmação |
   |---|---|---|
   | Depósito ≈ entrada prevista do ciclo (mesmo banco, valor dentro de tolerância, data perto) | "É o salário de 11 dez?" → **confirma a entrada existente** | sim, 1 toque |
   | Débito ≈ conta do plano (mesmo valor e janela de vencimento) | "Pagou a Internet?" → marca **essa** conta como paga | sim |
   | Pagamento de fatura (corrente → cartão vinculado) | **transferência entre minhas contas**, não despesa | sim |
   | Débito e crédito iguais entre duas contas minhas (±3 dias) | transferência interna | sim |
   | Compra no cartão | gasto no cartão (`cobraEm`), que entra na dívida do cartão; o pagamento da fatura depois não conta de novo | sim, ou "ignorar" |
   | Assinatura recorrente conhecida | sugere a conta fixa correspondente | sim |
   | Sem correspondência | gasto (categoria sugerida) ou ignorar | sim |
   Lote: "confirmar todas as sugestões certas" para não virar trabalho; dúvida = pergunta simples.
4. **Pendentes**: aparecem como "pendente" e **não** mudam a carteira; quando chega a confirmada (`pending_transaction_id`), a sugestão migra para ela.
5. **Modificadas/removidas**: se ainda não conciliada, atualiza/some. Se já conciliada, aviso "o banco mudou este movimento" com desfazer.
6. **Idempotência**: `unique (conta, id_externo)` no banco de dados, `state.importados` no app, e o alvo da conciliação gravado nos dois lados. Rodar o sync duas vezes não cria nada.
7. **Plano**: a Hoje recalcula quando a carteira muda (confirmações). Previsões nunca são apagadas pelo sync; uma entrada prevista confirmada passa de "a receber" para "recebido".

---

## 7. Segurança
- Plaid Secret, chave de cifragem e service role **só** em secrets das Edge Functions. Nada na Vercel, no navegador, no localStorage, em logs, commits ou screenshots. Nunca pedidos no chat.
- `access_token` cifrado em `bank_segredos`; a função decifra só na hora da chamada e **nunca** o devolve ao navegador.
- Função `banco`: valida o JWT do Supabase, pega `user_id` do token, confere que a conexão é do usuário antes de qualquer ação; CORS só para `SAVIA_ORIGENS`.
- Função `banco-webhook` (sem JWT do Supabase, porque quem chama é a Plaid): verifica o `Plaid-Verification` — JWT com `alg` **ES256** (rejeita outro), chave por `kid` via `/webhook_verification_key/get` (com cache), `iat` de no máximo 5 min, **SHA-256 do corpo bruto** igual ao do token. Inválido → 401, sem processar.
- Webhook repetido: hash do corpo único em `bank_webhooks`; o webhook só **agenda** um sync (que é idempotente pelo cursor). Evento de Item desconhecido → ignorado e registrado.
- RLS + testes A × B (ler, alterar, apagar) em todas as tabelas `bank_*`; teste de que `bank_segredos` não é legível nem por quem é dono.
- Desconectar: `/item/remove` na Plaid, apaga token e cursor; as transações já trazidas ficam (ou são apagadas se a pessoa pedir). `USER_PERMISSION_REVOKED` → mesmo tratamento.
- Somente leitura: o link token pede só `transactions` e `liabilities`; nenhum produto de pagamento é habilitado.
- Sem dados bancários reais em previews (preview = demo ou Sandbox).

---

## 8. Configuração necessária

### Plaid Dashboard (feito pela dona; eu não crio contas nem vejo segredos)
1. Criar a conta em dashboard.plaid.com/signup e verificar o e-mail. Ligar 2FA.
2. Pedir o **Trial plan** (dashboard.plaid.com/trial-plan). Elegível: time novo nos EUA/Canadá, sem pedido de Production anterior. **Atenção:** pedir Production depois **não tem volta** para o Trial.
3. Chaves: `client_id`, secret de **Sandbox** e, depois da aprovação final, secret de **Production**. Copiar direto para os secrets do Supabase, nunca para o chat.
4. **Allowed redirect URIs:** `https://gosavia.com/contas/bancos` (retorno do OAuth).
5. Conferir na página de **OAuth institutions** se Citi e Chase estão liberadas.
6. Perfil do app no Link (nome "Savia", logo, uso dos dados) conforme o Dashboard pedir.

### Supabase
- **Teste (`savia-dev`)** primeiro: migração 0013, funções `banco` e `banco-webhook`, secrets `PLAID_CLIENT_ID`, `PLAID_SECRET` (Sandbox), `PLAID_ENV=sandbox`, `SAVIA_BANK_KEY` (chave de cifragem gerada pela dona), `SAVIA_ORIGENS`.
- **Produção** só depois da validação: mesma migração (aplicada pela dona, com verificação antes/depois e rollback), funções, secrets de Production.
- `banco-webhook` publicada sem verificação de JWT do Supabase (a verificação é a da Plaid, no código).

### Vercel
- Nenhum secret novo. Preview com variáveis do Supabase de teste para usar o Sandbox.
- `/contas/bancos` já tem reescrita (rotas limpas); o retorno do OAuth chega com `?oauth_state_id=…`, tratado na página Bancos.

---

## 9. Plano de testes
**Unidade (Node, sem rede):** normalizador (sinal, tipos, moeda, campos nulos continuam nulos); aplicar sync (`added`/`modified`/`removed`, pendente → confirmada, mesma página duas vezes = nada novo); sugestões de conciliação (entrada prevista confirmada sem criar outra; conta só sugerida, nunca marcada sozinha; pagamento de fatura = transferência; compra + pagamento do cartão sem dupla despesa; crédito disponível fora de renda e de "Nos bancos"); "Atualizar saldo" vindo do banco não cria despesa.

**Funções (Deno + Supabase local, Plaid simulada):** JWT obrigatório; usuário A não sincroniza conexão de B; token nunca aparece na resposta nem no log; webhook válido / `alg` errado / `iat` velho / corpo alterado / repetido; `ITEM_LOGIN_REQUIRED` → status "reconectar"; revogado → token apagado.

**RLS (`tests/rls`):** A × B em todas as `bank_*`; `bank_segredos` inacessível para `anon` e `authenticated`.

**Sandbox Plaid (projeto de teste):** usuário de teste da Plaid; `/sandbox/item/fire_webhook`; `/sandbox/item/reset_login` para reconexão; transações pendentes e removidas.

**Interface (Playwright, demo/Sandbox):** conectar, vincular a banco existente sem duplicar, estados (Conectado, Atualizando, Precisa reconectar, Atualização manual, Temporariamente indisponível), última atualização, conferir movimentos, desconectar; 320/430/desktop; acessibilidade.

**Integridade (carteira de teste com histórico):** antes e depois da conciliação: saldos, entradas, pagas, dívidas e Hoje batem; nada apagado; nenhuma duplicata.

---

## 10. Custos e limites
- **Trial:** grátis, até **10 Production Items**; `/item/remove` **não** libera vaga; Sandbox não conta.
- **1 Item = 1 login numa instituição** (Citi = 1, Chase = 1, mesmo com várias contas dentro).
- Reconectar (update mode) **não** cria Item. Conectar o mesmo banco de novo **cria**: a função recusa se já existir conexão ativa da mesma instituição, e o app mostra quantas vagas restam antes de cada conexão.
- Orçamento sugerido: piloto = 2 Items (Citi, Chase); expansão = até 6; 2 de reserva para erros.
- Produtos usados (Transactions, Balance, Liabilities) estão no pacote do Trial. Nenhum produto pago sem autorização.
- Plano pago: preços só aparecem no pedido de Production ou com vendas. Decisão da dona quando passar de 10 Items.

---

## 11. Implementação incremental
| Etapa | Entrega | Dado real? | Aprovação |
|---|---|---|---|
| **B0** | este documento | não | revisar |
| **B1** ✅ | núcleo sem rede (`js/integracao/`): modelo normalizado, provedor Plaid (só conversão), catálogo de provedores, sincronização idempotente, saldos, conciliação, regras (nível 2), auditoria, operações; 40 testes | não | **feita — aguardando revisão** |
| **B2** | migração 0013 + testes RLS (local e `savia-dev`) | não | dona aplica no teste |
| **B3** | funções `banco` e `banco-webhook` com Plaid **Sandbox**; testes de funções e webhook | Sandbox | preview |
| **B4** | Bancos: Conectar banco, vincular, estados, última atualização, desconectar; Sandbox no preview | Sandbox | preview |
| **B5** | Conferir movimentos + Hoje (entradas confirmadas, pagamentos, transferências, cartões) | Sandbox | preview |
| **B6** | revisão de segurança + suite de integridade + 0012 confirmada → aprovação → Trial → **conectar Citi (1 Item)** → validar → Chase | **sim** | dona, a cada passo |
| **B7** | expansão (Capital One, Amex, BoA, …) conforme cobertura | sim | dona |

## 12. Resultado da B1 (07/12/2026)
**Arquivos** (`js/integracao/`, sem rede, sem DOM, sem chaves; roda no navegador, no Node e no Deno):
| Arquivo | Papel |
|---|---|
| `modelo.js` | formato normalizado (conta externa, transação, passivo de cartão, lote), chave estável `provedor:conexão:id`, desconhecido = `null`, moeda ISO |
| `provedores/plaid.js` | JSON da Plaid → modelo (sinal invertido, crédito = dívida, campos nulos) |
| `provedores/index.js` | catálogo e contrato comum dos provedores (hoje: Plaid, EUA, só leitura) |
| `sincronizacao.js` | aplica lotes do `/transactions/sync`: idempotente, tudo ou nada, recusa cursor fora de ordem, pendente → confirmada, revisão quando o banco muda algo já conciliado |
| `saldos.js` | banco × calculado × manual, soma "Nos bancos" com desconhecidos, dívida do cartão |
| `conciliacao.js` | decisão por transação: aguardar / automática / sugerida / confirmar |
| `regras.js` | regras autorizadas (nível 2), desativar/reativar, proposta de regra |
| `auditoria.js` | registro de conciliações e desfazer |
| `operacoes.js` | únicas operações que podem mudar a carteira, com chave idempotente e inversa |

**Testes:** `node tests/integracao.test.mjs` → **40/40**. Unidade total do projeto: **173/173**. Nenhum arquivo do app, das telas ou do banco de dados foi alterado.

**Riscos e dependências para seguir**
- **0012 não aplicada** → bloqueia dados reais (B6). Pode ser aplicada a qualquer momento pela dona.
- Na B5, a carteira precisa guardar o registro de conciliações e as chaves de operação aplicadas (para desfazer e não duplicar entre aparelhos) — depende da 0012.
- Tolerâncias (US$ 1 ou 1%; janelas de 4–5 dias) são iniciais: calibrar com o Sandbox e com o histórico real da dona.
- Cobertura de Liabilities por instituição ainda não confirmada (Citi/Chase): conferir no Sandbox/Dashboard.
- B2 cria tabelas no banco: migração 0013 aplicada **primeiro no projeto de teste** e só depois, com aprovação, em produção.
- Trial: cada conexão real gasta 1 das 10 vagas para sempre; a B6 conecta uma instituição por vez.

Fontes: Plaid Docs — Trial plans e billing (plaid.com/docs/account/billing), produtos do Trial (support.plaid.com, "How do I add new Plaid products"), Transactions e `/transactions/sync`, Transaction states, Balance, Liabilities, Webhook verification, Items/webhooks e update mode, OAuth guide, Institutions API; Apple Developer — FinanceKit.
