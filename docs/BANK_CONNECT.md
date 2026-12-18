# Savia Bank Connect 001 — integração bancária (EUA, Plaid)

> **Status (07/12/2026):** arquitetura **aprovada**. **B1 aprovada** (núcleo sem rede, `js/integracao/`, 40 testes). **B2 aprovada** (migração 0013 + testes de segurança; pacote seguro da 0012). **Ambiente de teste configurado em 09/12 (§17)**; **B3 aprovada (testes locais) e complementada** com os itens 4–10 (seção 15): trava de sincronização, registro da última sincronização, recuperação testada, cobertura Citi/Chase, custos, configuração e checklist de migrações. Nada publicado. **Validação no Sandbox real obrigatória antes de qualquer banco real.** Nenhum banco conectado, nenhuma chave pedida, nada em produção. Escopo desta fase: **só Estados Unidos** (Wise, Revolut, outras fintechs internacionais e bancos brasileiros ficam para depois, sem mudar a arquitetura).
> Informações da Plaid conferidas na documentação oficial em 07/12/2026. Condições comerciais e cobertura mudam: conferir de novo no Dashboard antes de cada etapa.

## 0. Resumo
- **Provedor inicial:** Plaid, **só leitura**: Link + Transactions + Balance + Liabilities. Sem Auth, Transfer, ACH ou qualquer movimentação de dinheiro.
- **Plano:** Trial gratuito (até **10 Production Items**; remover um Item **não** devolve a vaga). Piloto: Citibank e Chase (2 Items).
- **Arquitetura:** tudo que é sensível roda em **Supabase Edge Functions**; tokens criptografados numa tabela sem acesso pelo navegador; dados bancários em **tabelas próprias** (`bank_*`), separadas da carteira.
- **Regra central:** o servidor **nunca escreve na carteira** (`wallet_carteiras.dados`). O app mostra o que veio do banco e a pessoa confirma; só então a carteira muda, pelo mesmo caminho que já existe (importação de extrato e "Atualizar saldo"). Assim não há despesa automática, nem dupla contagem, nem previsão apagada.
- **Automação progressiva** (seção 5A): 1) dados do banco sincronizados sozinhos; 2) movimentos recorrentes conciliados por **regras autorizadas pela pessoa** (ex.: salário de US$ 1.100 no Citi toda sexta); 3) desconhecido ou ambíguo pede confirmação. Opcional, reversível, auditável e sem duplicar.
- **Saldos** (seção 5B): o saldo do banco aparece sozinho, separado do calculado; diferença nunca vira despesa.
- **Antes de qualquer banco real:** migração 0012 aplicada em produção (**hoje: não aplicada**; pacote pronto, ver 1A), testes de segurança e de integridade passando, Sandbox validado, aprovação da dona.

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

### 1A. Migração 0012 — status e execução segura (atualizado na B2)
**Status em produção (verificado só leitura, 07/12/2026): NÃO aplicada.** O app publicado funciona (grava sem versão), mas **sem a proteção contra sobrescrita entre aparelhos**. Enquanto ela faltar, **a conexão com bancos reais continua bloqueada** (B6).

**Revisão de compatibilidade**
- O app publicado em gosavia.com **já tem** o caminho com versão (`backend.js`: `wallet_salvar_carteira` + `semVersao`; `core/mesclar.js` junta alterações em conflito). Hoje ele cai no modo sem versão porque a função não existe; assim que a 0012 entra, passa a usar a versão sozinho.
- **Não é preciso publicar frontend junto.** A ordem pode ser: aplicar a 0012 a qualquer hora; nada no app muda de código.
- App antigo em cache (grava direto na tabela) continua funcionando: o gatilho sobe a versão, e o app novo detecta o conflito em vez de sobrescrever (ensaiado).
- Sem troca de permissões; a 0011 continua fora; login legado intacto (conferido na verificação).

**Ensaio local** (`tests/rls/ensaio_0012.sh`, banco igual à produção: 0001–0010, sem 0011): cópia → antes → 0012 → depois → app antigo e novo juntos → dois aparelhos em conflito → reversão → app sem versão → reaplicação → restauração. **28/28 OK.**

**Instruções exatas** (a dona, no SQL Editor do Supabase do projeto `savia-wallet`; primeiro no projeto de teste, se quiser repetir o ensaio lá):
1. Abrir **SQL Editor → New query**. Colar e rodar `supabase/backup/0012_copia_antes.sql`.
   Esperado na última tabela: `carteiras` = `copiadas`, `iguais = true`, `copia_exposta = false`. (A cópia fica dentro do banco, num schema sem acesso pela API; nada é baixado nem vai para o Git.)
2. Nova query: `supabase/verificacao/0012_antes.sql` → **6 linhas `ok = true`**. Se alguma for `false`, parar e me mandar só a coluna `item` das linhas falsas.
3. Nova query: `supabase/migrations/0012_sincronizacao.sql` → "Success. No rows returned". (É uma transação: entra inteira ou nada.)
4. Nova query: `supabase/verificacao/0012_depois.sql` → **12 linhas `ok = true`**; a contagem de carteiras igual à do passo 1.
5. No app (conta de teste, não a carteira principal): abrir em duas abas, lançar um gasto em cada, recarregar → os dois ficam.
6. Após alguns dias estável e com sua aprovação: `supabase/backup/0012_apagar_copia.sql` (não guardar cópia de dados pessoais sem necessidade).

**Se algo der errado**
- Falha no passo 3: nada foi aplicado (transação). Pode repetir depois de entender o erro.
- Depois de aplicada, se o app se comportar mal: `supabase/rollback/0012_reverter.sql` (remove função, gatilho e coluna; **carteiras ficam**; o app volta sozinho ao modo sem versão — ensaiado).
- Só se o **conteúdo** das carteiras tiver sido danificado, e com decisão sua: `supabase/backup/0012_restaurar.sql` (volta os dados da cópia; desfaz o que mudou depois da cópia).
- Nenhum caminho de volta mexe em permissões nem reabre políticas antigas.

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

## 5. Armazenamento (migração 0013 — feita na B2)
Detalhes, diagrama, políticas e testes na **seção 13**. Resumo:

| Tabela | Conteúdo | Navegador |
|---|---|---|
| `public.bank_conexoes` | uma por login na instituição (Item): status, consentimento (data, escopos, validade), revogação, desconexão, última sync, código de erro | **ler as minhas** |
| `public.bank_contas` | contas externas; dinheiro × dívida separados; saldos `null` = desconhecido; vínculo com banco/cartão da carteira | ler as minhas |
| `public.bank_transacoes` | só campos necessários; `unique (conexao_id, id_externo)`; pendente → confirmada; removida com motivo; `revisar` | ler as minhas |
| `public.bank_passivos` | fatura, mínimo, vencimento, APRs do cartão (campos nulos se a instituição não informa) | ler as minhas |
| `public.bank_regras` | regras de automação autorizadas (nível 2), com versão | ler as minhas |
| `public.bank_conciliacoes` | histórico de conciliação (pessoa ou regra+versão), desfazer marca, não apaga | ler as minhas |
| `public.bank_eventos` | histórico de alterações e automações, sem valores nem tokens | ler os meus |
| `bank_privado.segredos` | token **cifrado** (AES-256-GCM) + IV + versão da chave + cursor | **nenhum acesso** |
| `bank_privado.webhooks` | hash do corpo (único) para ignorar repetidos | **nenhum acesso** |

O navegador **só lê**. Decisões da pessoa passam por 6 funções que conferem `auth.uid()`; gravação de dados do banco só pelas funções do servidor (`bank_privado.*`, executáveis apenas por `service_role`, usadas pelas Edge Functions na B3).

---|---|---|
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
| **B1** ✅ | núcleo sem rede (`js/integracao/`): modelo normalizado, provedor Plaid (só conversão), catálogo de provedores, sincronização idempotente, saldos, conciliação, regras (nível 2), auditoria, operações; 40 testes | não | **aprovada** |
| **B2** ✅ | migração 0013 + 70 testes no banco + 27 pela API (dois usuários fictícios) + pacote seguro da 0012 (ensaio 28/28) | não | **aprovada**; dona aplica no teste |
| **B3** ✅ | funções `banco` e `banco-webhook` (só Sandbox) + migração 0014; testes ponta a ponta com banco local e Plaid simulada; roteiro de validação no Sandbox real; complemento dos itens 4–10 (§15) | Sandbox | **aprovada (local)**; complemento aguardando revisão; dona publica no teste e valida no Sandbox real |
| **B4** ✅ | Bancos: conectar, ligar a bancos/cartões já cadastrados sem duplicar, estados, última atualização, saldo do banco × calculado, reconectar, desconectar (§16) | Sandbox / demonstração | **feita — aguardando revisão**; validar no preview (etapa 10) |
| **B5** ✅ | Conferir movimentos + Hoje (entradas confirmadas, pagamentos, transferências, cartões) com os estados da PE-003 (processando, devolvido) e tipos de movimento (§19) | Sandbox | **feita — aguardando revisão** |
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
- **0012 não aplicada** → bloqueia dados reais (B6). Pacote seguro pronto na B2 (seção 1A).
- Na B5, a carteira precisa guardar o registro de conciliações e as chaves de operação aplicadas (para desfazer e não duplicar entre aparelhos) — depende da 0012.
- Tolerâncias (US$ 1 ou 1%; janelas de 4–5 dias) são iniciais: calibrar com o Sandbox e com o histórico real da dona.
- Cobertura de Liabilities por instituição ainda não confirmada (Citi/Chase): conferir no Sandbox/Dashboard.
- B2 cria tabelas no banco: migração 0013 aplicada **primeiro no projeto de teste** e só depois, com aprovação, em produção.
- Trial: cada conexão real gasta 1 das 10 vagas para sempre; a B6 conecta uma instituição por vez.

## 13. Resultado da B2 (07/12/2026)
Nada foi aplicado no Supabase (nem teste, nem produção). Tudo rodou num Postgres local que simula o Supabase hospedado (permissões padrão abertas no `public`, `auth.uid()` pelo JWT, PostgREST como API).

### 13.1 Arquivos
| Arquivo | Papel |
|---|---|
| `supabase/migrations/0013_bank_connect.sql` | tabelas, índices, RLS, permissões e funções; aditiva, reexecutável, numa transação; não toca em `wallet_*` |
| `supabase/verificacao/0013_antes.sql` · `0013_depois.sql` | conferências sem dados pessoais (5 e 12 linhas `ok`) |
| `supabase/rollback/0013_reverter.sql` | remove tudo da 0013; carteira intocada (só antes de existir conexão real) |
| `tests/rls/30_bank.sql` | 70 verificações no banco (A, B, anônimo, servidor) — roda dentro de `tests/rls/rodar.sh` |
| `tests/rls/bank_api.py` | 27 verificações pelo caminho do navegador (PostgREST + JWT), usuários X e Y |
| `tests/rls/ensaio_0013.sh` | antes → 0013 → depois → reversão → reaplicação (7/7) |
| `supabase/backup/0012_*.sql` · `tests/rls/ensaio_0012.sh` | pacote seguro da 0012 (seção 1A) |

### 13.2 Relacionamentos
```
auth.users ─┬─< bank_conexoes ─┬─< bank_contas ─┬─< bank_transacoes ──< bank_conciliacoes >── bank_regras
            │   (provedor,     │   (conexao,     ├─── bank_passivos (1:1, cartão)              │
            │    id_externo)   │    id_externo)  └─< bank_regras ──────────────────────────────┘
            │                  ├── bank_privado.segredos (1:1, token cifrado + cursor)
            │                  └─< bank_eventos (conexão opcional; set null)
            └─< bank_eventos
bank_privado.webhooks (sem dono: deduplicação pelo hash do corpo)
wallet_carteiras (sem nenhuma ligação com bank_*; o servidor nunca grava na carteira)
```
Toda tabela filha aponta para o pai por **(id, user_id)**: é impossível pendurar uma conta, transação, regra ou conciliação no registro de outra pessoa, mesmo pelo servidor. Exclusão da conta da pessoa apaga tudo em cascata (inclusive o token).

### 13.3 Requisitos → como foram atendidos
| Requisito | Como |
|---|---|
| Isolamento absoluto | RLS `user_id = auth.uid()` nas 7 tabelas; FKs compostas (id, user_id); funções conferem o dono e respondem "não encontrado" igual para id de outra pessoa ou inexistente |
| RLS em toda tabela com dado financeiro | 7/7 com RLS e só `SELECT` para `authenticated`; `anon` sem nada (revokes explícitos, porque o Supabase libera tudo novo por padrão) |
| Tabelas privadas para o sensível | schema `bank_privado` sem `USAGE` para `anon`/`authenticated`, fora da API; RLS ligada sem política |
| Tokens cifrados, chave separada | só `token_cifrado` + `iv` (12 bytes) + `chave_versao`; a cifragem AES-256-GCM é feita na Edge Function com a chave nos secrets dela (B3). **A chave nunca entra no banco**; `chave_versao` permite trocar a chave |
| Identificadores únicos | `unique (provedor, id_externo)` na conexão; `unique (conexao_id, id_externo)` em contas e transações |
| Sincronização idempotente | `aplicar_lote` trava o cursor (compara-e-troca): reenvio = nada muda; fora de ordem = recusado sem deixar nada pela metade; transação repetida no lote = uma só; pendente → confirmada sem duplicar |
| Histórico de conciliação | `bank_conciliacoes` só cresce; desfazer marca `desfeita_em`; uma conciliação válida por transação e por alvo+período |
| Histórico de alterações e automações | `bank_eventos` (conectou, sincronizou, vinculou, conciliou, desfez, regra criada/desativada/reativada, revogou, desconectou, dados apagados) — sem valores, sem tokens (check recusa chaves como `access_token`) |
| Consentimento | data, escopos (só `transactions`, `liabilities`, `balance`), validade; revogação registrada |
| Revogação e desconexão | pessoa: `bank_desconectar` para a sync na hora; servidor revoga na Plaid e `finalizar_desconexao` apaga token e cursor e desliga regras; revogação pelo banco apaga o token na hora |
| Multimoeda | moeda ISO por conta e transação; regra com moeda obrigatória; desconhecida = `null` |
| Integridade referencial | FKs compostas, cascatas, checks (cartão não tem saldo de dinheiro; vínculo completo ou vazio; removida tem motivo) |
| Sem duplicação | índices únicos + webhooks por hash + uma conexão viva por instituição (protege as vagas do Trial) |
| Retenção mínima | sem payload bruto, sem localização, sem dados de pagamento, descrição ≤ 140; na desconexão a pessoa escolhe manter o histórico ou apagar contas/transações/passivos/regras/conciliações; token sempre apagado |

### 13.4 Funções
- **Da pessoa** (`authenticated`, `security definer`, `search_path` vazio, conferem `auth.uid()`): `bank_vincular_conta`, `bank_conciliar`, `bank_desfazer_conciliacao`, `bank_criar_regra` (exige `p_autorizo = true`), `bank_ativar_regra`, `bank_desconectar`.
- **Do servidor** (só `service_role`): `registrar_conexao`, `salvar_contas`, `aplicar_lote`, `conciliar_por_regra` (regra ativa e da mesma conta), `registrar_webhook`, `marcar_status`, `finalizar_desconexao`.
- Nenhuma delas grava em `wallet_carteiras`. A conciliação registra as chaves das operações (B1); quem aplica na carteira é o app, com a 0012.

### 13.5 Resultados dos testes (dados fictícios)
| Suite | Resultado |
|---|---|
| `tests/rls/rodar.sh` (migrações 2×, isolamento, sincronização, **bank**) | **113/113** (bank: **70/70**) |
| `tests/rls/api.py` + `tests/rls/bank_api.py` (PostgREST) | **11/11** + **27/27** |
| `tests/rls/ensaio_0013.sh` | **7/7** |
| `tests/rls/ensaio_0012.sh` | **28/28** |
| Unidade (`node tests/*.test.mjs`) | **173/173** (frontend não alterado) |

Provas pedidas: um usuário não consulta os bancos de outro (nem filtrando por id ou user_id conhecido); não altera os dados de outro (nem os próprios direto); o navegador não alcança tokens (schema privado, nenhuma coluna de token/cursor visível, funções do servidor recusadas); anônimo não lê nada; token com assinatura falsa recusado; eventos e lotes repetidos não duplicam; desconexão para a sync, apaga o token, respeita a escolha de reter/apagar e **não muda nenhuma carteira** (conteúdo e versão iguais).

### 13.6 Riscos e dependências
- **0012 em produção** é pré-requisito da B6 (dados reais). Pacote e instruções prontos (1A).
- **Aplicar a 0013 no projeto de teste** (`savia-dev`) é o próximo passo da dona: `0013_antes` → `0013_bank_connect` → `0013_depois`. Produção só com aprovação, depois da 0012.
- **Chave de cifragem** (B3): gerar 32 bytes aleatórios e guardar como secret da Edge Function (`SAVIA_BANK_KEY`) — feito pela dona no painel; nunca no chat, no Git ou no banco.
- **pg_graphql**: as tabelas `bank_*` aparecem também no GraphQL do Supabase, com a mesma RLS (só leitura das próprias linhas). Não usamos GraphQL; pode ser desligado depois, se a dona quiser.
- Funções `security definer` rodam com o dono da migração (`postgres`, padrão do SQL Editor); aplicar sempre pelo SQL Editor, não por outro usuário.
- O ensaio usa um Postgres local que imita o Supabase; a confirmação final é a verificação `0013_depois` no projeto de teste.

## 14. Resultado da B3 (07/12/2026)
Nada publicado: nenhuma função no Supabase, nenhum secret criado, nenhuma chamada à Plaid real. Tudo testado localmente com banco real (Postgres + PostgREST, como no Supabase) e uma **Plaid simulada** com as respostas da documentação.

### 14.1 Arquivos
| Arquivo | Papel |
|---|---|
| `supabase/functions/banco/index.ts` | pedidos da pessoa (exige sessão; CORS só para `SAVIA_ORIGENS`; corpo ≤ 16 KB) |
| `supabase/functions/banco-webhook/index.ts` | avisos da Plaid (sem sessão; assinatura verificada no código; corpo bruto ≤ 64 KB; responde rápido e trabalha em segundo plano) |
| `supabase/functions/_bank/logica.ts` | todas as ações e o roteamento dos webhooks; reaproveita a B1 (`js/integracao/provedores/plaid.js`) e grava pelas funções da B2/0014 |
| `_bank/cripto.ts` | AES-256-GCM com versões de chave e contexto amarrado |
| `_bank/plaid.ts` | cliente Plaid: só Sandbox, lista fechada de endpoints de leitura |
| `_bank/webhook.ts` | verificação ES256 + idade + hash do corpo |
| `_bank/servidor.ts` | configuração (falha fechada) e chamadas ao Supabase |
| `supabase/migrations/0014_bank_servidor.sql` (+ `verificacao/0014_*`, `rollback/0014_reverter.sql`) | ambiente por conexão, limites de uso, 13 funções `bank_srv_*` só para `service_role`, desconexão no servidor, passivos |
| `tests/bank/funcoes.sh` | unidade (7) + ponta a ponta (19) |
| `tests/bank/testar_sandbox.sh` | validação nas funções publicadas no projeto de teste, com a Plaid Sandbox de verdade |

### 14.2 Ações
| Ação (`banco`) | O que faz | Plaid |
|---|---|---|
| `criar_link` | Link novo: `transactions` + `liabilities` (opcional), EUA, webhook | `/link/token/create` |
| `trocar` | troca o `public_token`, cifra o token, registra a conexão, traz contas, transações e cartão | `/item/public_token/exchange`, `/item/get`, `/accounts/get`, `/transactions/sync`, `/liabilities/get` |
| `contas` · `saldos` · `passivos` | contas (cache) · saldo na hora · fatura/mínimo/vencimento/APR | `/accounts/get` · `/accounts/balance/get` · `/liabilities/get` |
| `sincronizar` | incremental pelo cursor | `/transactions/sync` |
| `reconectar` · `reconectado` | Link em update mode (sem produtos, com o token) · confirma e volta a "ativa" | `/link/token/create` · `/item/get` |
| `revogar` | revoga o acesso na Plaid e apaga o token; **mantém o histórico** | `/item/remove` |
| `desconectar` (`apagar: true/false`) | igual a revogar, com escolha de apagar contas/transações/cartões trazidos | `/item/remove` |
| `sandbox_simular` · `sandbox_testar` | só Sandbox: conecta o banco de teste da Plaid; dispara webhook / expira o login | `/sandbox/...` |

Webhooks tratados: `TRANSACTIONS` (`SYNC_UPDATES_AVAILABLE`, `INITIAL/HISTORICAL/DEFAULT_UPDATE`) → sincroniza; `LIABILITIES DEFAULT_UPDATE` → cartões; `ITEM ERROR`, `PENDING_EXPIRATION`, `PENDING_DISCONNECT` → "reconectar"/"indisponível"; `USER_PERMISSION_REVOKED`, `USER_ACCOUNT_REVOKED` → "revogada" e **token apagado na hora**; `LOGIN_REPAIRED` → "ativa"; `NEW_ACCOUNTS_AVAILABLE` → contas.

### 14.3 Segurança → como foi feito
| Requisito | Como |
|---|---|
| Autenticação em toda operação da pessoa | sessão do Supabase conferida no Auth (`/auth/v1/user`); o dono vem da sessão, nunca do corpo |
| Propriedade das conexões | conexão sempre buscada já filtrada pelo dono; de outra pessoa ou inexistente = mesma resposta "não encontrada", **sem nenhuma chamada à Plaid** |
| Criptografia autenticada | AES-256-GCM, IV aleatório de 12 bytes, tag de 128 bits; contexto amarrado (ambiente, provedor, item, pessoa): token copiado para outra linha não decifra |
| Chaves separadas dos dados | chaves só nos secrets das funções (`SAVIA_BANK_CHAVES`); no banco só bytes cifrados + IV + versão |
| Rotação futura | várias versões de chave ao mesmo tempo; cifra com a atual e recifra a antiga no primeiro uso; depois a versão antiga sai dos secrets |
| Assinatura dos webhooks | ES256 obrigatório, chave por `kid` da Plaid (cache, expiração respeitada), `iat` ≤ 5 min, SHA-256 do corpo bruto comparado em tempo constante |
| Eventos repetidos | hash do corpo único no banco; repetido = ignorado; sincronização idempotente pelo cursor; duas sincronizações ao mesmo tempo não duplicam |
| Rate limiting | por pessoa (60/h no total) e por ação/conexão (ex.: sincronizar 12/h, saldos 6/h, conectar 5/h); webhooks 30/h por item; contador atômico no banco |
| Erros seguros | respostas curtas em português, com código só quando a tela precisa agir (`RECONECTAR`, `INDISPONIVEL`, `JA_CONECTADO`); mensagem da Plaid nunca repassada |
| Logs | só função, ação, evento, status, código e duração. Teste confirma: sem tokens, credenciais, valores, descrições, nomes ou ids de pessoa |
| Sandbox × Production | `PLAID_ENV` precisa ser `sandbox` e `SAVIA_BANK_PROJETO` precisa ser `teste`; `production` é **recusado no código** (só a B6 libera, com aprovação); tokens conferidos pelo prefixo (`access-sandbox-`, `public-sandbox-`); cada conexão guarda o ambiente e não é usada em outro; **sem troca automática de ambiente** |
| Só leitura | lista fechada de endpoints: nenhum de Auth, Transfer, ACH, pagamento, Signal ou Identity (teste confirma que nem chegam à rede) |
| Sem acesso órfão | se a gravação falhar depois da troca, o acesso recém-criado é revogado na Plaid; conexão duplicada da mesma instituição também |
| Desconexão segura | para a sincronização na hora; se a Plaid falhar, fica "desconectando" (nunca volta a "ativa") e a pessoa tenta de novo |

### 14.4 Resultados
| Suite | Resultado |
|---|---|
| Funções — unidade (`_bank/unidade.test.ts`) | **7/7** |
| Funções — ponta a ponta (`_bank/integracao.test.ts`, banco + Plaid simulada, pessoas X e Y) | **28/28** (19 da B3 + 6 do complemento + 3 da revisão de 08/12; estáveis em execuções repetidas) |
| Banco (`tests/rls/rodar.sh`, inclui as funções do servidor e a trava) | **127/127** |
| API (`api.py` + `bank_api.py`) | **11/11** + **41/41** |
| Ensaios 0012 · 0013 · 0014 | **28/28** · **7/7** · **8/8** |
| Unidade do app · login (`entrar`) | **173/173** · **16/16** (frontend não alterado) |

### 14.5 Como validar no Sandbox de verdade (você, no projeto de TESTE `savia-dev`)
1. **Banco (SQL Editor do savia-dev):** 0012 (se ainda não estiver lá), depois `0013_antes` → `0013_bank_connect` → `0013_depois`, depois `0014_antes` → `0014_bank_servidor` → `0014_depois`. Todas as linhas `ok = true`.
2. **Plaid** (conta já existe): na área de chaves (*Keys*) do Dashboard, `client_id` e o secret de **Sandbox**. Sandbox é grátis e não usa vaga do Trial; não é preciso pedir Production. Não me mande nenhum dos dois. Detalhes completos em §15.4.
3. **Chave de cifragem:** no seu Terminal, `openssl rand -base64 32`. Copie direto para o secret abaixo; não salve em arquivo nem me mande.
4. **Secrets** (painel do savia-dev → *Edge Functions → Secrets*): `SAVIA_BANK_PROJETO=teste`, `PLAID_ENV=sandbox`, `PLAID_CLIENT_ID`, `PLAID_SECRET`, `SAVIA_BANK_CHAVES=1:<chave>`, `SAVIA_BANK_CHAVE_ATUAL=1`, `SAVIA_ORIGENS=<URL do preview>`.
5. **Publicar** (Terminal, na pasta do projeto, com o CLI ligado ao savia-dev): `supabase functions deploy banco --use-api` e `supabase functions deploy banco-webhook --no-verify-jwt --use-api` (o `--use-api` permite usar o núcleo da B1, que fica fora de `supabase/`).
6. **Testar:** `bash tests/bank/testar_sandbox.sh` com a conta de teste. Ele conecta o banco de teste da Plaid, traz contas/saldos/cartões/transações, dispara webhook, expira o login para testar a reconexão e desconecta apagando os dados. Mostra só status e resumo.

### 14.6 Riscos e dependências
- **Validação real pendente:** a Plaid simulada segue a documentação, mas a confirmação é o roteiro 14.5 no Sandbox. Pontos a observar: `optional_products: ["liabilities"]` no Link e o primeiro `/transactions/sync` logo após conectar (pode vir vazio até o webhook `INITIAL_UPDATE`; está tratado).
- **Publicação com `--use-api`:** necessária para o import da B1 de fora de `supabase/`. Se o CLI do seu computador for antigo, atualizar antes.
- **Webhook que falha no processamento** não é reprocessado pelo reenvio da Plaid (o hash já foi registrado); fica marcado no banco e a próxima sincronização pelo cursor recupera tudo.
- **Retenção do contador de limites:** registros com mais de 1 dia são apagados na própria checagem.
- **0012 em produção** continua bloqueando dados reais (B6). Production segue recusado no código.
- A tela (conectar, estados, reconectar com o Link) é a B4.

## 15. Complemento da B3 — itens 4 a 10 (08/12/2026)
Conferido requisito por requisito. O que a B3 já fazia **não foi refeito**; só o que faltava foi acrescentado (ainda antes de qualquer aplicação da 0014, por isso entrou na própria 0014).

### 15.1 Matriz
| Requisito | Situação | Onde / prova |
|---|---|---|
| **4. Paginação** | já na B3 | `sincronizar` junta todas as páginas (`has_more`), limite de 50 · teste 6 |
| Idempotência | já na B3 | `unique (conexao, id_externo)` + reenvio do mesmo lote = nada muda · testes 6, 8, 13 |
| Controle de cursor | já na B3 | cursor guardado no schema privado; compara-e-troca no banco · teste 6 |
| Sincronizações simultâneas | **complementado** (revisado em 08/12, §15.7) | trava por conexão **com dono** (expira em 2 min se a função cair); quem chega depois recebe "em andamento" e a sincronização em curso faz mais uma volta, relendo o cursor — nenhum aviso se perde · testes 23, 26, 27 |
| Pendentes, confirmadas, modificadas, removidas | já na B3 | pendente → confirmada sem duplicar; removida com motivo · testes 6, 7 |
| Recuperação após falhas | **complementado (testes)** | falha da Plaid no meio da paginação ou falha na gravação: nada gravado, cursor parado, a próxima recupera tudo · testes 21, 22 |
| Última sincronização bem-sucedida | **complementado** | `ultima_sync` agora também é registrada quando não há novidade; falha nunca registra · teste 20 |
| Cursor só avança depois de gravar | já na B3 | lote inteiro e cursor na **mesma transação** do banco (`aplicar_lote`) · testes 21, 22 |
| **5. Saldo não gera despesa** | já na B1/B2 | o servidor nunca grava na carteira; saldo vira só `atualizar_saldo` confirmado pela pessoa (B1) |
| Crédito disponível ≠ dinheiro | já na B1/B2 | colunas separadas, check no banco (cartão não tem saldo de dinheiro) · testes 3 e 30_bank |
| Pagamento de cartão não duplica | já na B1 | conciliação trata como transferência (`conciliacao.js`) |
| Entrada recebida não duplica a prevista | já na B1/B2 | confirma a prevista; um alvo por período no banco · 30_bank |
| Desconhecido não vira zero | já na B1/B2 | `null` preservado; cartão sem passivos mantém o dado anterior · testes 3, 9 |
| Alterações do banco não apagam decisões | **complementado (teste)** | conciliação fica, transação marcada para revisão, carteira intocada · teste 24 |
| **6. Custos** | **documentado + mapa no código** | §15.2; `CUSTO` em `_bank/plaid.ts` |
| **7. Configuração** | **documentado** | §15.4 |
| **8. Checklist de migrações** | **documentado** | §15.5 |
| **9. Citi e Chase** | **complementado** | ação `instituicoes` consulta o catálogo da Plaid (OAuth, transações, cartões) · teste 25; §15.3 |
| **10. BANK_CONNECT atualizado** | feito | esta seção |

### 15.2 Custos (fora do Sandbox, que é sempre grátis)
Conferido em plaid.com/docs/account/billing em 12/2026:
| Chamada | Modelo | Como a Savia controla |
|---|---|---|
| Transactions (`/transactions/sync`) | assinatura mensal **por Item** enquanto houver acesso | sync só por webhook da Plaid ou pedido da pessoa (12/h por conexão); desconectar encerra o acesso |
| Liabilities (`/liabilities/get`) | assinatura mensal por Item | só ao conectar, por webhook `DEFAULT_UPDATE` ou pedido (12/h) |
| Balance (`/accounts/balance/get`) | **por chamada** | só no botão "saldo agora" (6/h por conexão); o saldo do dia a dia vem de graça no `/accounts/get` e no sync |
| `/accounts/get`, `/item/*`, Link, instituições, webhooks | sem custo próprio | — |
| `/transactions/refresh` | por chamada | **não usado** |
| Auth, Identity, Transfer, Signal | — | **não habilitados** (endpoints fora da lista do cliente) |

Estratégia: **abrir a Savia nunca chama a Plaid**. O app lê o que já está no Supabase; a atualização vem dos webhooks e de um "Atualizar" manual com limite. No Trial: até 10 Items; apagar um Item não devolve a vaga.

### 15.3 Cobertura bancária (Citi e Chase primeiro)
- `instituicoes` (e o passo 2b do roteiro) mostra o que o **catálogo** da Plaid declara para Citi e Chase: OAuth, transações, cartões.
- **Sandbox não é garantia.** O Sandbox usa bancos de teste; o catálogo diz o que a instituição *pode* oferecer. Só a conexão real (B6, uma de cada vez, com aprovação) confirma quais dados cada conta entrega (ex.: APR do cartão, saldo em tempo real). Até lá, o que não vier fica manual e **desconhecido, não zero**.
- Ordem na B6: Citi (1 Item) → validar → Chase (1 Item).

### 15.4 Configuração no projeto de TESTE (`savia-dev`)
Nunca me mande os valores. Cada um é colado direto no painel.

**Secrets das Edge Functions** (painel do savia-dev → *Edge Functions → Secrets*), nomes exatos:
| Nome | Valor | Observação |
|---|---|---|
| `SAVIA_BANK_PROJETO` | `teste` | qualquer outra coisa → função fica indisponível (falha fechada) |
| `PLAID_ENV` | `sandbox` | `production` é recusado no código |
| `PLAID_CLIENT_ID` | client_id do Dashboard da Plaid | 24 caracteres |
| `PLAID_SECRET` | secret de **Sandbox** | nunca o de Production aqui |
| `SAVIA_BANK_CHAVES` | `1:<chave>` | `<chave>` = saída de `openssl rand -base64 32` no seu Terminal |
| `SAVIA_BANK_CHAVE_ATUAL` | `1` | |
| `SAVIA_ORIGENS` | URL do preview da branch (ex.: `https://savia-wallet-git-bank-connect-001-….vercel.app`) | pode ter várias, separadas por vírgula |
| `SAVIA_BANK_REDIRECT_URI` | *(opcional nesta etapa)* `https://<preview>/contas/bancos` | só para bancos com OAuth na tela (B4); precisa estar igual em *Allowed redirect URIs* da Plaid |
| `SAVIA_BANK_WEBHOOK_URL` | *(opcional)* | padrão já é `https://<ref do savia-dev>.supabase.co/functions/v1/banco-webhook` |
`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` o próprio Supabase já fornece às funções; não crie nem copie.

**Plaid Dashboard**
- Chaves: `client_id` + secret de Sandbox (área *Keys*).
- Webhook: **não precisa cadastrar** — a função manda a URL em cada Link e a Plaid usa essa. Para conferir: depois do roteiro, *Edge Functions → banco-webhook → Logs* deve mostrar `processado`.
- OAuth (B4): em *API → Allowed redirect URIs*, adicionar exatamente o valor de `SAVIA_BANK_REDIRECT_URI`. Na B3 não é necessário (o roteiro não usa a tela).

**Chave de criptografia**
- Gerar: `openssl rand -base64 32` (32 bytes aleatórios). Colar como `1:<resultado>` em `SAVIA_BANK_CHAVES`.
- Trocar no futuro: adicionar `2:<nova>` (fica `1:<antiga>,2:<nova>`), mudar `SAVIA_BANK_CHAVE_ATUAL` para `2`; cada conexão é recifrada no próximo uso; quando todas estiverem na versão 2, retirar a `1`.
- Perder a chave = tokens ilegíveis → reconectar os bancos. Guarde no seu gerenciador de senhas.

**Publicar no teste** (Terminal, na pasta do projeto):
```
supabase login
supabase link --project-ref <ref do savia-dev>
supabase functions deploy banco --use-api
supabase functions deploy banco-webhook --no-verify-jwt --use-api
bash tests/bank/testar_sandbox.sh
```

### 15.5 Checklist das migrações 0012, 0013 e 0014
Sempre no SQL Editor, uma query por arquivo, nesta ordem. **Teste primeiro; produção só com autorização específica para cada uma.**

| # | Passo | Esperado | Teste (savia-dev) | Produção |
|---|---|---|---|---|
| 0012 | `backup/0012_copia_antes` | `carteiras = copiadas`, `iguais = true`, `copia_exposta = false` | ☐ | ☐ (autorização) |
| | `verificacao/0012_antes` | 6 linhas `ok = true` | ☐ | ☐ |
| | `migrations/0012_sincronizacao` | Success | ☐ | ☐ |
| | `verificacao/0012_depois` | 12 linhas `ok = true` | ☐ | ☐ |
| | duas abas, um gasto em cada (conta de teste) | os dois ficam | ☐ | ☐ |
| 0013 | `verificacao/0013_antes` | 5 linhas `ok = true` (exige 0012) | ☐ | ☐ (autorização) |
| | `migrations/0013_bank_connect` | Success | ☐ | ☐ |
| | `verificacao/0013_depois` | 12 linhas `ok = true` | ☐ | ☐ |
| 0014 | `verificacao/0014_antes` | 3 linhas `ok = true` | ☐ | ☐ (autorização) |
| | `migrations/0014_bank_servidor` | Success | ☐ | ☐ |
| | `verificacao/0014_depois` | 9 linhas `ok = true` (16 funções `bank_srv_*`) | ☐ | ☐ |
Reversão, na ordem inversa e só se necessário: `rollback/0014_reverter` → `rollback/0013_reverter` (só sem conexão real) → `rollback/0012_reverter`. Nenhuma reabre permissões antigas. Ensaios locais: 0012 28/28, 0013 7/7, 0014 8/8.

### 15.7 Revisão: trava vencida e revogação efetiva (08/12/2026)
**Pergunta:** uma sincronização que passe dos 2 minutos da trava pode gravar depois de perdê-la?
**Antes da correção:** transações e cursor já estavam protegidos (o cursor é conferido na gravação, então um lote atrasado era recusado). Mas havia duas brechas: (1) a sincronização atrasada podia **soltar a trava da outra** (a trava não tinha dono) e (2) podia **regravar saldos antigos** por cima dos novos, porque as contas eram salvas antes do lote, fora dessa conferência.
**Correção (0014, ainda não aplicada em nenhum lugar):**
- A trava tem **dono** (identificador aleatório). Renovar, soltar e gravar exigem o mesmo dono e a trava ainda válida.
- A trava é **renovada a cada página** da Plaid; passou do orçamento de tempo (90 s) ou perdeu a trava → para **sem gravar**.
- Contas, transações e cursor são gravados por **uma única função**, numa transação só, que confere a trava com a linha travada. Sem trava válida: nada é gravado.
- Saldo atualizado depois do início da sincronização (ex.: "saldo agora") **não é substituído** pelo saldo mais velho que veio na sincronização.
- Provas: teste 26 (A presa na Plaid perde a trava, B grava, A para sem gravar e sem mexer na trava de B), teste 27 (saldo novo preservado) e 7 verificações no banco (dono antigo não renova, não solta, não grava).

**Revogação efetiva:** depois do `/item/remove`, a função confere com `/item/get` que o mesmo token passou a ser recusado (`ITEM_NOT_FOUND` / `INVALID_ACCESS_TOKEN`). Só então apaga o token local; se a Plaid não confirmar, fica "desconectando" com o token guardado para tentar de novo (teste 28). Quando o próprio banco avisa que a pessoa revogou (`USER_PERMISSION_REVOKED`), a função também pede a remoção na Plaid antes de apagar o token (teste 14).

### 15.6 Antes de qualquer banco real (continua obrigatório)
1. Roteiro do Sandbox real (§14.5) com tudo ✅.
2. 0012 em produção (com autorização).
3. Tela (B4/B5) validada em Sandbox.
4. Aprovação específica para Production (B6), Citi primeiro.

## 16. Resultado da B4 — interface (08/12/2026)
Dentro de **Minhas contas › Bancos**, abaixo da lista de bancos. **Só aparece no preview (Plaid Sandbox) e na demonstração (dados fictícios); em gosavia.com não aparece** até a B6, com aprovação.

| Arquivo | Papel |
|---|---|
| `js/integracao/painel.js` | regras puras: estado da conexão, "atualizado há…", sugestão de ligação, saldo do banco × calculado, soma |
| `js/integracao/servico.js` | lê `bank_*` do Supabase (RLS) e chama a função `banco`; modo demonstração 100% fictício no navegador |
| `js/integracao/plaidLink.js` | carrega o Plaid Link só ao conectar/reconectar; retoma o Link na volta do OAuth (`oauth_state_id`) |
| `js/pages/bancosConectados.js` | seção "Bancos conectados", folhas de ligar, gerenciar e desconectar, marca na lista e bloco de saldo na folha do banco |
| `styles/components.css` (`.bc-*`) | estilos com os tokens da marca Savia |
| `tests/bancoConectado.test.mjs` | 10 testes das regras |

Comportamento:
- **Abrir a página só lê o Supabase.** A Plaid é chamada apenas em Conectar, Atualizar agora, Saldo agora, Reconectar e Desconectar.
- **Conectar** abre o Plaid Link (a senha é digitada na tela do banco/Plaid). No preview também há "Usar o banco de teste da Plaid sem abrir o Link".
- **Ligar sem duplicar:** cada conta do banco pode ser ligada a um banco ou cartão **já cadastrado**. A Savia sugere (mesmo final, mesmo banco, mesmo tipo) e só recomenda quando há um único candidato claro; a pessoa confirma. Item já ligado a outra conta não é oferecido, e o banco recusa duplicidade. Ligar não cria nada, não muda saldo e não apaga nada.
- **Não conectados continuam manuais:** a lista de bancos, o "Atualizar saldo", transferências e extrato seguem iguais.
- **Saldos:** na folha de um banco ligado, "O banco diz" e "Calculado pela Savia" lado a lado, com a diferença. "Usar o saldo do banco" é o mesmo "Atualizar saldo" de sempre (saldo + data + histórico) — **nunca uma despesa**. Saldo não informado aparece como "—" e fica fora da soma, com aviso.
- **Cartões:** dívida segundo o banco e "limite livre (não é dinheiro)"; fora da soma de "nos bancos".
- **Estados:** Conectado · Atualizando · Precisa reconectar (com botão) · Banco fora do ar agora · Desconectando · Acesso encerrado pelo banco · Desconectado; sempre com "atualizado há…".
- **Desconectar:** escolha entre manter o histórico ou apagar os dados do banco; a carteira não muda.
- **Teste:** "Simular login expirado" (só preview/demonstração) para ver a reconexão.

Conferido na demonstração (perfil fictício @ana) em 390 px, 320 px e desktop: conectar, ligar a um banco existente, bloco de saldo, login expirado → reconectar, desconectar.

## 17. Configuração operacional do ambiente de teste (09/12/2026)
Feita pelo navegador, com aprovação da dona para cada passo que exigia. **Produção não foi tocada** (nem gosavia.com, nem o projeto `savia-wallet`, nem variáveis de Production na Vercel).

### 17.1 Plaid
| Item | Situação |
|---|---|
| Equipe | uma só: "Individual account of …" (o nome "Luana Baltar" é a entidade legal da mesma equipe) — usar esta |
| País | Estados Unidos |
| Login / 2FA | conta entra **com o Google** → a Plaid não mostra opções de segurança; a 2FA é a da conta Google (conferir em myaccount.google.com/security) |
| Trial | já aparece ativo ("0/10 connections used"); ninguém pediu nem ativou; Production **não** solicitado |
| Chaves | client_id + secret de Sandbox existem; nunca exibidos |
| Allowed redirect URIs | preenchidos: `https://savia-wallet-git-bank-connect-001-the-pickle-open-edition-01.vercel.app/contas/bancos` e `https://gosavia.com/contas/bancos` — **salvar: pendente (clique da dona)** |
| Perfil público do app | proposto: nome "Savia", site `https://gosavia.com/`, motivo "Savia shows your account balances, transactions and credit card details … Read-only: Savia never moves money." — **salvar: pendente**; ícone 1024×1024 e e-mail @gosavia.com recomendados antes da B6 |
| Webhook | não precisa cadastrar: a função manda a URL em cada Link |

### 17.2 Supabase de teste
- O `savia-dev` antigo tinha sido apagado (nov/2026). A org "Luana Portifolio" é **Pro** (3º projeto seria cobrado), então foi criada a org **Savia Testes (Free, $0)** com o projeto **`savia-dev`** — ref `dfebgmzxwgltkeikfeqx`, us-east-2, Postgres 17. Opções do projeto iguais às da produção (Data API ligada, permissões automáticas no `public` como lá; RLS ligada pelas próprias migrações).
- Migrações aplicadas pelo SQL Editor, carregadas direto do GitHub (commit `b4a4124`), com verificações:

| Passo | Resultado |
|---|---|
| base 0001, 0003, 0005–0010 (0011 fora, como na produção) | Success |
| `backup/0012_copia_antes` | 0 = 0, cópia fora do navegador |
| `0012_antes` → `0012` → `0012_depois` | 6/6 → Success → **12/12** |
| `0013_antes` → `0013` → `0013_depois` | 5/5 → Success → **12/12** (RLS nas 7 tabelas) |
| `0014_antes` → `0014` → `0014_depois` | 3/3 → Success → **9/9** (16 funções `bank_srv_*`, nenhuma para o navegador) |

- Observações do SQL Editor: avisa "operações destrutivas" (são os `drop … if exists` reexecutáveis) e, na 0013, "tabelas sem RLS" porque não enxerga o laço que liga a RLS — rodado como está e confirmado pela verificação depois.
- **Secrets** (nomes; valores nunca exibidos): `SAVIA_BANK_PROJETO=teste`, `PLAID_ENV=sandbox`, `SAVIA_BANK_CHAVE_ATUAL=1`, `SAVIA_ORIGENS=<preview da branch>`, `SAVIA_BANK_CHAVES` (**gerada no próprio navegador com `crypto.getRandomValues`, direto no campo**), `SAVIA_HMAC_SEGREDO` (idem, para a `entrar`). `PLAID_CLIENT_ID` e `PLAID_SECRET`: **pendentes — a dona cola** (a transferência pela área de transferência não funciona no navegador do app).
- **Funções** publicadas pelo editor do painel, a partir de `supabase/pacotes/*.js` (gerados por `scripts/empacotar_funcoes.sh`, um arquivo por função, sem importações): `banco`, `banco-webhook`, `entrar`. As três com **Verify JWT desligado** — `banco` confere a sessão no código, `banco-webhook` confere a assinatura da Plaid, `entrar` é o login (igual à produção).
- **Auth › URL Configuration:** Site URL = preview da branch.

### 17.3 Vercel
- `SUPABASE_URL` e `SUPABASE_ANON_KEY` do `savia-dev` criadas com escopo **Preview · só a branch `bank-connect-001`**. Production, Development e as outras branches continuam sem variáveis (produção usa a configuração fixa do código; outros previews seguem em demonstração).

### 17.4 Pendências para validar no Sandbox real
1. Dona: colar `PLAID_CLIENT_ID` e `PLAID_SECRET` (Sandbox) nos secrets do `savia-dev`; salvar os redirect URIs na Plaid.
2. Criar duas contas de teste no `savia-dev` (a dona define as senhas).
3. Rodar `tests/bank/testar_sandbox.sh` e o fluxo pela interface no preview (Plaid Link, conectar instituição fictícia, contas, saldos, transações, cartões, sincronização, webhook, reconexão, revogação, desconexão, duplicação, isolamento).
4. Resultados entram nesta seção.

### 17.5 Situação após a configuração
Itens 1 e 2 de 17.4 concluídos pela dona (credenciais de Sandbox coladas, redirect URIs salvos, identidade confirmada, usuários de teste criados). Perfis **@teste1** e **@teste2** com carteiras fictícias independentes (copiadas dos perfis de demonstração) criados no `savia-dev`. Validação real na seção 18.

## 18. Validação real no Sandbox da Plaid (09/12/2026)
Feita no **preview** da branch, ligado ao `savia-dev` e à Plaid **Sandbox**. Nenhum banco real, nenhuma vaga do Trial, nada em produção. A dona digitou as senhas (login da Savia e os valores públicos de teste da Plaid); Claude não digitou nenhuma senha. Chamadas às funções feitas com a sessão do próprio @teste1/@teste2 no navegador.

### 18.1 Resultados
| # | Teste | Como | Resultado |
|---|---|---|---|
| 1 | Configuração | 8 secrets presentes; `/api/config` do preview → `preview` + `savia-dev`; redirect URIs salvos | ✅ |
| 2 | Perfis fictícios | @teste1 e @teste2, carteira própria cada | ✅ |
| 3 | Autenticação | login pela função `entrar`; selo "Preview · banco de teste"; sair apaga sessão **e** a cópia local da carteira | ✅ |
| 4 | Plaid Link | "+ Conectar banco" abre o Link em Sandbox com o nome Savia; **Citibank** (OAuth) → página OAuth de teste da Plaid (First Platypus) → volta para a Savia | ✅ conexão "Citibank Online", ambiente `sandbox` |
| 5 | Contas, saldos, transações | 4 contas (corrente, poupança, CD, auto loan) e 28 transações no 1º acesso; 2ª conexão (banco de teste, sem Link) com 14 contas e 50 transações; sinal convertido (Plaid + saiu → Savia − saiu) | ✅ |
| 6 | Cartões e dívidas | 2 cartões com dívida e limite livre ("não é dinheiro"); detalhe do cartão com mínimo, vencimento e 4 APRs; hipoteca, estudantil, HELOC e auto como **empréstimo (dívida)**; investimentos fora da soma | ✅ (ver 18.2 nº 1) |
| 7 | Sincronização | repetir: 28 → 28 (`semMudanca`); duas ao mesmo tempo: 202 `emAndamento` + 200 com 2 voltas | ✅ |
| 7b | Webhooks reais | 9 recebidos com assinatura ES256 válida: INITIAL/HISTORICAL/SYNC_UPDATES → SINCRONIZADO; 3 simultâneos → 2 `EM_ANDAMENTO` + 1 sincroniza; ITEM ERROR → status "reconectar"; LIABILITIES → PASSIVOS | ✅ |
| 8 | Duplicação | conectar o mesmo banco de novo → 409 "Este banco já está conectado." (acesso novo removido na Plaid); "ligar" a conta Plaid ao "Banco Exemplo" → continua 2 contas, total igual | ✅ |
| 8b | Saldo do banco × calculado | "O banco diz $110 / Calculado $420 / diferença não vira gasto"; "Usar o saldo do banco" → saldo 110, **0 movimentos criados** | ✅ |
| 9 | Reconexão | `reset_login` → sincronizar 409 RECONECTAR, status `reconectar` (ITEM_LOGIN_REQUIRED); tela mostra aviso + "Reconectar"; Link em modo atualização abre direto no banco; após o login → `ativa` e sincronização normal; "reconectado" sem passar pelo Link é recusado | ✅ |
| 9b | Revogação | "Desconectar · manter histórico" → status `desconectada`, **token apagado do cofre** (só depois de a Plaid confirmar o fim do acesso), histórico mantido, sem botões "ligar" | ✅ |
| 10 | Isolamento | ver 18.3 | ✅ |
| 11 | Interface | celular 390 px e desktop; capturas em 18.4 | ✅ |
| — | Segurança extra | `bank_privado` inacessível pelo navegador (PGRST106); token cifrado sem texto claro; ação inexistente → 400; conexão de outro id → 404 | ✅ |

### 18.2 Problemas encontrados e corrigidos
1. **Empréstimos pareciam saldo** (hipoteca $56.302 sem "dívida"). Corrigido: empréstimo mostra "dívida"; investimento mostra "fora da soma"; texto do total diz o que entra (commit `3a3f942`).
2. **Contas em ordem aleatória** dentro do banco. Corrigido: corrente → poupança → cartão → empréstimo → investimento, por nome (teste novo, 11/11).
3. **Rótulo "Desconectado · atualização manual" vazava** do selo em telas estreitas. Corrigido no CSS (quebra de linha).
4. Não eram problemas da Savia: no Sandbox **todo banco com OAuth abre a mesma página fictícia "First Platypus"**; a janela de login OAuth abre como **pop-up** atrás do preview (no navegador do app é preciso procurá-la).

### 18.3 Isolamento entre usuários
Com a sessão do **@teste2**, usando os ids reais de conexão, conta e transação do @teste1:

| Tentativa | Resultado |
|---|---|
| Ler as 7 tabelas `bank_*` | 0 linhas em todas |
| Buscar direto pelos ids do @teste1 (conexão, conta, transação, `user_id`) | 0 linhas |
| `update`/`delete`/`insert` em `bank_contas`/`bank_conexoes` | recusado (42501) |
| RPCs da pessoa (`bank_vincular_conta`, `bank_desconectar`) | "conta/conexão não encontrada" |
| RPC do servidor (`bank_srv_conexao`) | recusado (42501) |
| Função `banco` com a conexão do @teste1: sincronizar, saldos, passivos, reconectar, sandbox_testar, revogar, desconectar | 404 em todas, nenhuma chamada à Plaid |
| Tela do @teste2 | só a própria carteira ($900/$600), nenhum banco conectado |
| Depois das tentativas | conexão do @teste1 continua `ativa`, com token e 28 transações |

### 18.4 Capturas (sem nenhum segredo)
Celular: Bancos antes de conectar · Plaid Link Sandbox · escolha do banco · Citi conectado · lista 390 px · "Precisa reconectar" + dívida · Link em modo reconexão · desconectar (manter/apagar) · desconectado com histórico. Isolamento: tela do @teste2. Desktop: ligar sem duplicar · saldo do banco × calculado · depois de "Usar o saldo do banco". Entregues na conversa; não versionadas (dados fictícios, mas imagens de tela não entram no Git).

### 18.5 Pendências para a B5 (não iniciada — depende de aprovação)
1. **Detalhes de empréstimos** (estudantil, hipoteca): a Plaid manda prazos, taxas e parcelas em `liabilities.student`/`mortgage`; hoje só o saldo devedor entra. Avaliar se vira dívida no Goal Engine.
2. **`saldo_em` vem vazio** da Plaid para a maioria dos bancos (`last_updated_datetime` nulo): a Savia mostra "atualizado há…" pela última sincronização e não inventa data. Decidir se "Usar o saldo do banco" grava a hora da sincronização.
3. **Contas de investimento (401k, IRA) e HSA**: hoje informativas e fora da soma; HSA chega como "corrente". Decidir classificação.
4. Conciliação de transações com os movimentos da carteira (regras e sugestões da B2) ainda sem tela.
5. Teste do Link num navegador comum (Chrome/Safari) e no celular de verdade, incluindo retorno OAuth pelo redirect URI.
6. Antes de produção (B6): perfil público do app na Plaid (ícone, e-mail @gosavia.com), migrações 0012–0014 em produção pelo `docs/RELEASE_002.md`, pedido de Production na Plaid — tudo com aprovação da dona.

## 19. Resultado da B5 — Conciliação inteligente (09/12/2026)
Branch `bank-connect-001`, que já inclui a Product Experience 003 (merge de `product-experience-003`; conflito só no CHANGELOG, resolvido mantendo as duas entradas). **Produção intocada. Migração 0015 aplicada só no `savia-dev`, com autorização.**

> O prompt original de "Conciliação Inteligente" não estava no repositório nem nos documentos do projeto. A B5 seguiu a especificação deste documento (§5A, §6, etapa B5) mais as instruções de 09/12 (estados da PE-003, tipos de movimento). Se o prompt original trouxer algo diferente, entra como ajuste.

### 19.1 Princípio
O banco informa, eu decido. Cada movimento vira uma de cinco coisas:

| Situação | O que acontece | Muda a carteira? |
|---|---|---|
| **Feito sozinho** | confirmação do banco de algo que eu já liguei (pendente → confirmada) ou regra que eu autorizei | sim, com Desfazer |
| **Sugestão** | 1 toque ("Confirmar"), "Confirmar as N sugestões", ou "outra coisa" (é um gasto / ignorar) | só ao confirmar |
| **Pergunta** | ambíguo ou pode mudar uma dívida | só com a minha resposta |
| **Esperando o banco** | pendente que não é de nenhum compromisso | não |
| **Já conferido** | lista com Desfazer | — |

### 19.2 Estorno ≠ devolução (revisão pedida em 09/12)
`js/integracao/movimentos.js` distingue:

| Tipo | Como reconhece | Efeito (sempre por operação idempotente) |
|---|---|---|
| Pagamento processando | débito **pendente** igual a uma conta do plano (ou a um pagamento que informei como processando) | `marcar_processando` / `ligar_pendente`: comprometido, o banco ainda tem o dinheiro |
| Pagamento confirmado | confirmada que nasce da pendente ligada (herda, automático) ou débito igual a um "processando" | `confirmar_saida`: processando → pago, **sem descontar de novo** |
| Pagamento de cartão devolvido | sinal na descrição/categoria (returned payment, reversal, NSF) **e** um pagamento meu igual em até 15 dias | `registrar_devolucao` **só com "Sim, foi devolvido"**; a obrigação volta no próximo ciclo (PE-003) |
| Reembolso de compra | crédito do mesmo estabelecimento de uma compra (até 120 dias, valor ≤ compra) | `registrar_reembolso`: reduz o gasto e a dívida do cartão; **não é renda** |
| Estorno comercial | crédito do comerciante sem compra correspondente | pergunta; se confirmado, reembolso (nunca renda) |
| Transação cancelada | confirmada removida pelo banco | pergunta: manter ou desfazer a conferência |
| Pendente removida | pendente que sumiu sem virar confirmada | pergunta: continua processando / foi cancelado / já saiu |
| Transferência revertida | crédito igual a uma transferência minha recente + sinal | `reverter_transferencia` (com confirmação); não é renda |

**Nenhuma dívida é restaurada sozinha.** Remoção e estorno nunca geram devolução. A ponte da PE-003 (`estadoPagamento.aplicarTransacao`) foi corrigida: um crédito só vira devolução se vier classificado como pagamento devolvido **e** confirmado.

### 19.3 Arquitetura
| Peça | Papel |
|---|---|
| `js/integracao/contexto.js` | junta transações (`bank_transacoes`) e carteira (entradas previstas, contas do plano, pagamentos com estado, transferências, conciliações) → decisão por transação (`movimentos.js` primeiro, depois `conciliacao.js` da B1) |
| `js/core/conciliar.js` | aplica a decisão **nos registros que já existem** (`pagos`, `renda[].entradas`, `gastos`, `movs`, `transferencias`, `devolucoes`), tudo ou nada; `state.conciliacoes` guarda as chaves das operações (idempotência entre aparelhos via 0012) e o necessário para desfazer exatamente |
| `js/pages/conferirMovimentos.js` | tela em Bancos + contador na Hoje |
| `operacoes.js` | +6 operações com inversa: `marcar_processando`, `ligar_pendente`, `confirmar_saida`, `registrar_devolucao`, `registrar_reembolso`, `reverter_transferencia` |
| `0015_bank_conciliacao_b5.sql` | tipos novos no histórico; pendente só como "processando"; a confirmada herda a ligação (gatilho, um registro só); a ligação da pendente não bloqueia o alvo do período |

Abrir a página continua **sem chamar a Plaid**: lê `bank_transacoes` (90 dias, RLS).

### 19.4 Testes
| Suite | Resultado |
|---|---|
| `tests/movimentos.test.mjs` (tipos de movimento) | 15/15 |
| `tests/conciliacaoB5.test.mjs` (banco → decisão → carteira → desfazer) | 12/12 |
| `tests/planoFlexivel.test.mjs` (PE-003 + ponte corrigida) | 20/20 |
| Regras do app (todas as `tests/*.test.mjs`) | 232/232 |
| RLS (`rodar.sh`, inclui `31_b5.sql`) | 141/141 |
| Ensaio 0015 | 8/8 |
| Funções (unidade / ponta a ponta) | 7/7 · 28/28 |
| API | 11/11 · 41/41 |
| Interface: `b5` · `pe003` · `hoje` · `pagamentos` · `saldo` · acessibilidade · redesign · fase3–5 · rotas | 17 · 36 · 36 · 32 · 18 · 56 · 29 · 40/31/31 · 44 (370 no total) |

### 19.5 Validação no Sandbox real
Preview da branch + `savia-dev` + Plaid **Sandbox**, com **@teste2**. O login foi feito pela dona; a conexão usou "banco de teste sem abrir o Link", sem senha e sem vaga do Trial.

| Passo | Resultado |
|---|---|
| Migração 0015 no `savia-dev` | antes 3/3 → aplicada → depois 8/8 |
| Conectar First Platypus (Sandbox) e ligar a conta corrente ao "Banco Exemplo" | ✅ 50 movimentos reais do Sandbox em "Conferir movimentos" |
| **Achado 1:** movimentos de contas não ligadas viravam uma pergunta cada (50) | corrigido: ficam de fora, só a contagem ("32 movimentos de contas que não liguei ficam de fora"). Restam 18 da conta ligada |
| **Achado 2:** crédito sem previsão só tinha "ignorar" | corrigido: "É reembolso" (reduz o gasto; nunca vira renda) |
| **Achado 3:** "ignorar" não ia para o histórico do servidor | corrigido: fica como `ignorada` |
| Registrar gasto (Starbucks $4,33) | gasto na conta ligada, histórico no servidor (`gasto`) |
| É reembolso (United Airlines +$500) | gasto −$500 (reembolso), renda intacta, histórico `reembolso_compra` |
| Desfazer o reembolso | sai da carteira; no servidor fica marcado como desfeito (histórico preservado) |
| Hoje | link discreto "15 movimentos do banco para conferir" |

Pendente → processando → confirmada, pagamento devolvido e pendente removida não acontecem com o usuário padrão do Sandbox (não há pendentes nem devoluções). Esses caminhos estão cobertos pelos testes locais: `conciliacaoB5`, `movimentos`, `31_b5.sql` e o gatilho de herança no banco. O Sandbox dinâmico (`user_transactions_dynamic`) pode ser usado depois, sem custo.

### 19.6 Checklist de segurança para a B6 (nada disso feito; cada item pede aprovação)
**Antes de qualquer banco real**
- [ ] 0012 em produção (`docs/RELEASE_002.md`), verificada; sem ela não há proteção contra sobrescrita entre aparelhos, e a B5 depende disso (conciliações e chaves de operação na carteira).
- [ ] 0013, 0014 e 0015 em produção, nesta ordem, cada uma com antes/depois/reversão, e a 0011 continua fora.
- [ ] Merge da PE-003 (PR #26) e da B1–B5 (PR #25) em `main`, só com aprovação; preview de produção conferido.
- [ ] Revisão de segurança independente (outra sessão sem acesso a este trabalho): RLS, funções `security definer`, cofre de tokens, webhooks, CORS (`SAVIA_ORIGENS` = só gosavia.com), logs sem dados sensíveis.
- [ ] Secrets de produção novos (nunca reaproveitar os do `savia-dev`): `SAVIA_BANK_CHAVES` gerada no navegador, `SAVIA_HMAC_SEGREDO`; `PLAID_ENV=production` só depois do pedido aprovado na Plaid.
- [ ] `configPlaid` hoje **recusa** Production no código: a liberação é uma mudança revisada, com `SAVIA_BANK_PROJETO=producao`, nunca automática.
- [ ] Perfil público do app na Plaid (nome Savia, ícone, e-mail @gosavia.com), redirect `https://gosavia.com/contas/bancos`, e Trial: 1 Item por vez (Citi primeiro; vagas não voltam).
- [ ] Seção "Bancos conectados" liberada em gosavia.com só por decisão explícita (hoje só preview/demo).

**Comportamento que precisa continuar verdadeiro (testar de novo com a conta real)**
- [ ] Nada muda na carteira sem confirmação, exceto a herança pendente → confirmada e regras autorizadas (com Desfazer).
- [ ] Nenhuma dívida restaurada por remoção ou estorno; devolução só com "Sim, foi devolvido".
- [ ] Processando nunca desconta duas vezes (saldo atualizado no meio).
- [ ] Isolamento entre usuários (A × B) pela API e pela tela.
- [ ] Revogação confirmada na Plaid ao desconectar.
- [ ] Custos: abrir o app não chama a Plaid; "Saldo agora" é a única chamada paga por uso.

**Evoluções preparadas, não implementadas:** reserva de proteção por conta e simulador de futuro (`ROADMAP.md`, R1 e R2).

Fontes: Plaid Docs — Trial plans e billing (plaid.com/docs/account/billing), produtos do Trial (support.plaid.com, "How do I add new Plaid products"), Transactions e `/transactions/sync`, Transaction states, Balance, Liabilities, Webhook verification, Items/webhooks e update mode, OAuth guide, Institutions API; Apple Developer — FinanceKit.

## 20. B5.1 — Validação final da Conciliação Inteligente (12/12/2026)

Somente `savia-dev` (Savia Testes) e Plaid **Sandbox**. Nenhum banco real, nenhuma vaga do Trial, nada pago, nada em produção, nada em `main`.

### 20.1 Como foi feito
1. Auditoria do código da B1–B5 contra os requisitos (11 seções do pedido).
2. Lacunas corrigidas com testes: `tests/b51.test.mjs` (19), novos casos em `movimentos` (+3) e `integracao` (+1), função `banco` (+1 Deno), interface `tests/ui/b51.test.py` (17).
3. Eventos **reais** da Plaid no Sandbox (§20.4): eles acharam **4 erros** que os testes locais não pegavam (corrigidos).

### 20.2 Matriz de requisitos

Legenda: ✅ já implementado e validado · 🧪 implementado, precisava de testes (feitos agora) · 🔧 corrigido nesta etapa · ⛔ não implementado · 🚧 bloqueado por limitação externa

**1. Automação progressiva**
| Requisito | Estado | Evidência |
|---|---|---|
| Sincronização automática (webhook + cursor) | ✅ | §18; Sandbox real: webhook trouxe pendente→confirmada sem ação manual (§20.4) |
| Regras automáticas só com autorização explícita | 🔧 | Antes: servidor exigia `p_autorizo`, mas não havia tela. Agora: proposta "Fazer isso sozinho daqui pra frente?" com critérios visíveis e botão "Autorizo esta regra"; nunca criada sozinha |
| Regras opcionais, auditáveis, reversíveis, fáceis de desligar | 🔧 | "Regras automáticas": lista, desligar/religar (nova versão em `bank_regras`); conferência guarda `regra`/`versao`; Desfazer em cada uma |
| Confirmação manual para o desconhecido/ambíguo | ✅ | perguntas, "outra coisa", escolha manual (🔧 agora lista qualquer conta/entrada) |
| Critérios: instituição, conta, moeda, descrição, recorrência, valor, data, histórico | 🔧 | proposta só após **2 confirmações** do mesmo compromisso pela **mesma conta**, mesma **moeda**, com **trecho da descrição**; valor com tolerância pela variação vista; janela de ±3 dias |
| Nunca só pelo valor | 🔧 | regra sem descrição não automatiza (`regras.js`); testes `integracao` e `b51` |

**2. Entradas**
| Requisito | Estado | Evidência |
|---|---|---|
| Reconhecer salário / confirmar entrada prevista | ✅🔧 | 🔧 fixo que "entra sozinho" no dia continua esperando o depósito (antes ficava sem candidato) |
| Preservar previsão original e registrar valor real | ✅ | `previsto` × `valor` (teste b51) |
| Entradas parciais | 🔧 | 2ª parte via "mais uma parte" (`somar_entrada`), desfazer volta à 1ª |
| Valor diferente / atrasada | 🔧 | escolha manual "É outra entrada" (qualquer entrada aberta da semana) |
| Múltiplas fontes | ✅ | cada entrada é um alvo próprio |
| Regras recorrentes autorizadas | 🔧 | ver 1 |
| Recálculo da Hoje | ✅ | entradas confirmadas alimentam `rendaEfetiva` (suites hoje/pagamentos/saldo) |
| Não duplicar entradas | ✅ | alvo único por período (carteira e servidor); repetir não reaplica |

**3. Recorrentes e cartões**
| Requisito | Estado | Evidência |
|---|---|---|
| Netflix cadastrada no Amex reconhecida sem 2ª despesa | 🔧 | tipo `assinatura_no_cartao` (só liga; a cobrança já é contada por `cobrancasNoCartao`) — teste b51 |
| Não confundir com pagamento da fatura | 🔧 | crédito com texto de pagamento continua pagamento; 🔧 (Sandbox real) par de pagamento só entre contas diferentes |
| Compra no cartão | ✅ | Sandbox real: +45 na dívida |
| Pagamento de fatura | ✅ | B1/B5 |
| Juros e taxas | 🔧 | tipo `juros_taxas` (despesa + dívida), categoria `juros` — Sandbox real: +18,40 na dívida |
| Estorno comercial / reembolso | ✅🔧 | 🔧 (Sandbox real) "REFUND" com categoria TRANSFER_IN virava pagamento da fatura |
| Pagamento devolvido | ✅🔧 | 🔧 (Sandbox real) "TRANSFER" contém "NSF" e marcava transferências como devolução; 🔧 devolução de pagamento já ligado ao banco era bloqueada |
| Transferência entre contas próprias | ✅ | Sandbox real: "TRANSFER REVERSAL" → `transferencia_revertida` (+200 na conta) |
| Despesa econômica × saída de caixa × redução de dívida | ✅ | gasto/mov de cartão/pagamento separados (B1, ADR-027) |

**4. Primeira conexão de uma carteira existente (crítico)**
| Requisito | Estado | Evidência |
|---|---|---|
| Cenário fictício de carteira usada há meses | 🧪 | `b51`: contas manuais, cartão com dívida, 6 recorrentes (uma no cartão), pagamentos históricos, 2 semanas fechadas, entradas previstas, pagamento processando, devolução |
| Vincular às contas existentes, sem contas duplicadas | ✅ | vínculo explícito (B3); teste: nenhuma conta nova |
| Sem despesas/pagamentos duplicados | 🔧 | tipo `ja_registrado` liga débito a pagamento/gasto já registrado à mão; 2ª passada da mesma sincronização não muda nada |
| Históricos e semanas fechadas preservados | 🔧 | semanas fechadas fora dos alvos + recusa `SEMANA_FECHADA`; teste compara byte a byte |
| Data de início da integração | 🔧 | = criação da conexão (`bank_conexoes.criada_em`) |
| Movimentos anteriores só para consulta | 🔧 | "Antes da conexão · só consulta": sem sugestão, sem operação (pendente ainda em curso é a exceção) |
| Não substituir saldos/dívidas/valores manuais | ✅🔧 | saldo do banco: já mostrava diferença (B4); 🔧 dívida do cartão: "Para revisar: a Savia calcula X; o banco diz Y" — nunca troca sozinha |

**5. Saldos e classificação**
| Requisito | Estado | Evidência |
|---|---|---|
| Saldo do banco separado do calculado | ✅ | B4 + Sandbox |
| Dinheiro comprometido em processando | ✅ | PE-003 "ainda vai sair" |
| Sem dupla contagem ao debitar | ✅ | Sandbox real: processando não mexe no saldo; confirmada desconta uma vez (1000 → 992,82) |
| Data bancária desconhecida não inventada | ✅ | `saldo_em` nulo fica "não informado" |
| Última sincronização correta | ✅ | §18 |
| Investimentos fora do dinheiro operacional | ✅ | §18 |
| HSA como recurso restrito | 🔧 | antes, HSA (depository) entrava como **conta corrente na soma**; agora tipo `outro` + subtipo, "restrito · fora da soma" |
| Empréstimos como dívidas | ✅ | §18 |
| Crédito disponível não é dinheiro | ✅ | "(não é dinheiro)" |
| Juros/parcela/vencimento de empréstimo só se o provedor informar | 🔧 | normalizador lê `liabilities.student` e `.mortgage`; ausente = null; tela diz o que falta completar à mão. Sandbox real: estudantil com parcela 25, vencimento e 5,25% a.a. |
| Preenchimento manual para o que falta | ✅ | Dívidas continua editável |

**6. Segurança das decisões**
| Requisito | Estado | Evidência |
|---|---|---|
| Lote | ✅🧪 | cada item é tudo-ou-nada; um item ruim não impede os outros |
| Conta errada | ✅ | trocar vínculo; Desfazer |
| Conciliação repetida | ✅ | `repetida` sem reaplicar |
| Desfazer depois de mudanças mais novas | 🔧 | recusa `MUDOU_DEPOIS` em vez de apagar a mudança |
| Dois aparelhos | 🧪 | ids determinísticos + `mesclar`: um gasto e um movimento de cartão |
| Falha de rede ao salvar / retry | 🔧 | carteira grava **antes** do histórico; histórico ausente é reenviado ao abrir Bancos; 23505 = adota o registro existente |
| Falha entre servidor e carteira | 🔧 | ordem invertida: nunca há "concluída" no servidor sem a carteira gravada neste aparelho; o inverso (carteira sem histórico) aparece como "histórico pendente" e é reenviado |
| Semanas fechadas | 🔧 | `SEMANA_FECHADA` |

**7. Pendentes e devolvidos — Sandbox**
| Requisito | Estado | Evidência |
|---|---|---|
| Pendente → confirmada | ✅ (real) | usuário dinâmico da Plaid + `/transactions/refresh`: 18 pendentes confirmadas (`id_pendente_origem`), via webhook |
| Pendente removida (sem confirmar) | 🚧 | o Sandbox não cria esse evento sob comando; coberto por testes controlados (B5) |
| Pagamento devolvido | ✅ (real) | `/sandbox/transactions/create` → crédito "RETURNED PAYMENT" → devolução escolhida |
| Reembolso | ✅ (real) | idem |
| Transferência revertida | ✅ (real) | idem |
| Janela de 15 dias | 🔧 | só sugere; fora dela, "Qual pagamento?" (até 90 dias) e, sem limite, a devolução manual da PE-003 |

**8. Interface** — Hoje, Minhas contas, Bancos, Conferir, Dívidas, semanas fechadas: ✅ suites de interface (Chrome/Playwright, 320/390/430/1280 px). Safari e celular real: 🚧 não disponíveis neste ambiente (pedir à dona antes da B6).

**9. Roadmap** — reserva de proteção (R1), simulador (R2), metas de renda mensal/semanal (R3), projeção de quitação com mudanças futuras (R4): ⛔ registrados em `ROADMAP.md`, sem implementar.

### 20.3 Ferramentas só-Sandbox na função `banco`
`sandbox_simular` com `dinamico: true` (Tartan Bank, usuário `user_transactions_dynamic`), `sandbox_transacoes` (até 10, **cenários fixos** — compra, pagamento, devolvido, reembolso, transferencia_revertida, juros —, valor 0–5000, nada de texto livre) e `sandbox_refresh`. Recusadas fora do Sandbox em duas camadas (`logica.ts` e a lista `SO_SANDBOX` em `plaid.ts`). Teste Deno 29. Publicadas no `savia-dev` em 09/12 (banco e banco-webhook, pacote do commit `0f8ff9a`).

### 20.4 Validação real no Sandbox (09–12/12, conta @teste2)
- Conexão Tartan (dinâmica): 7 contas; empréstimo estudantil com dados reais da Plaid; hipoteca **sem** passivo retornado (o Sandbox não informou) — fica para preencher à mão.
- Pendente → confirmada: 18 pares reais (`motivo_remocao = confirmada`).
- 6 transações criadas pela Plaid e classificadas pelo código do app numa **cópia em memória** da carteira de teste (nada gravado; carteira conferida idêntica depois): compra, conta já paga, juros, reembolso, transferência revertida, devolução — efeitos corretos; desfazer tudo volta ao início.
- Cadeia pendente → processando → confirmada (herança automática) com um par real: saldo só muda na confirmada.
- **O que é simulação local:** a carteira de teste em memória; os movimentos e a confirmação são eventos reais da Plaid Sandbox.

### 20.5 Riscos que restam
- Classificação por texto/categoria é heurística: bancos reais escrevem diferente. Mitigação: nada que mude dívida é automático; tudo tem Desfazer.
- Regras automáticas ficam no histórico do servidor como `por = pessoa` (a RPC não recebe a regra); a versão da regra fica na carteira. Mudar exigiria migração nova — não feita.
- Dois aparelhos com decisões **diferentes** para o mesmo movimento: o histórico adota a primeira; a carteira mescla as duas (operações idempotentes). Raro; aparece em "Já conferidos".
- Safari e celular real não testados.

### 20.6 Checklist da B6 (nada executado; cada item pede aprovação)
| Item | Estado | Antes de ligar |
|---|---|---|
| 0012 em produção | último estado conhecido (07/12): **não aplicada**; não consultei produção | a dona roda `verificacao/0012_antes.sql` (só leitura) e aplica `RELEASE_002` |
| 0013, 0014, 0015 | só no `savia-dev` | aplicar em ordem, cada uma com antes/depois/reversão; 0011 continua fora |
| RLS | 141/141 local; API 11/11 + 41/41 | revisão independente antes de produção |
| Tokens | cofre AES-GCM por pessoa/item/ambiente; só no servidor | chaves **novas** em produção (`SAVIA_BANK_CHAVES`, `SAVIA_HMAC_SEGREDO`) |
| Sandbox × produção | `configPlaid` recusa Production; ferramentas `sandbox_*` recusadas fora do Sandbox | liberar Production é mudança revisada, nunca automática |
| Webhooks | verificação JWT/ES256 da Plaid; 9 tipos validados | URL de produção no item; testar com o primeiro item |
| OAuth | redirect do preview validado no Sandbox | registrar `https://gosavia.com/contas/bancos` na Plaid |
| Verificações da Plaid | perfil e pedido de produção: conferir no painel (não mexi) | perfil público do app + aprovação |
| Limites e custos | abrir o app não chama a Plaid; "Saldo agora" é a única chamada paga por uso; `refresh` nunca em produção | Trial: 1 item por vez (vagas não voltam) |
| Rollback | `rollback/0013–0015_reverter.sql`; desligar a seção "Bancos" volta o app ao manual | sem voltar a políticas vulneráveis sem decisão da dona |
| Dados existentes | primeira conexão não aplica nada retroativo; diferenças para revisar | backup/export da carteira antes |
| Ordem dos PRs | **#26 (PE-003) → #25 (B1–B5.1)** | preview de produção conferido entre os dois |
| Primeiro Citibank real | — | só depois de tudo acima, com a dona fazendo o login no banco; um item; acompanhar a primeira sincronização e a conferência |

## 21. B6 — preparação para produção (12/12/2026)
Autorizado: auditoria de produção **só leitura** (B6.1) e correções/testes no `savia-dev` (B6.2). Preparar, sem executar, B6.3–B6.6. **Nenhuma alteração em produção, nenhum merge, nenhum banco real.**

### 21.1 B6.1 — Auditoria de produção (só leitura)
Consulta `supabase/verificacao/auditoria_producao_b6.sql` (transação `read only`, sem dados pessoais), rodada no projeto `savia-wallet` (`zjhgapytrukehawoolwu`, org Luana Portifolio). Telas do painel só consultadas.

| Item | Situação |
|---|---|
| `main` | `fb524d3` (merge do PR #21, 06/12). PRs abertos: #24, #25, #26 (#25 e #26 sem conflito com `main`) |
| gosavia.com | publica exatamente `main` (hash git idêntico em `app.js`, `hoje.js`, `plan.js`, `backend.js`, `config/backend.js`); nenhum arquivo do Bank Connect nem da PE-003 publicado (404) |
| Migrações | 0001, 0003, 0006, 0008, 0009, 0010 aplicadas; **0011 não** (decisão da dona); **0012 não aplicada** (sem `versao`, sem `wallet_salvar_carteira`, sem gatilho); nenhuma tabela `bank_*`, sem `bank_privado`; sem cópia da 0012 |
| Frontend × banco | compatível: o app publicado tenta gravar com versão e cai no modo sem versão quando a função não existe (último a gravar vence entre aparelhos) |
| RLS | 6 tabelas, todas com RLS; `wallet_importacoes` e `wallet_login_tentativas` sem política (só funções acessam); **anônimo sem nenhum privilégio de tabela**; nenhuma função `security definer` sem `search_path` |
| Funções de autenticação | Edge Function `entrar` publicada (há 14 dias); `anon` ainda executa `wallet_email_do_usuario` e `wallet_usuario_livre` (é o que a 0011 fecha — continua bloqueada por decisão da dona; ver risco 21.7) |
| Secrets de produção | só `SAVIA_ORIGENS` e `SAVIA_HMAC_SEGREDO` (+ os do Supabase). **Nenhum da Plaid** |
| Auth | Site URL ainda `https://savia-wallet.vercel.app`; redirects `savia-wallet.vercel.app/**` e `gosavia.com/**` |
| Backups | diários (físicos), 05/12 → 12/12 (7 dias), restauráveis pelo painel; **PITR não contratado** (add-on pago; não mexi) |
| Dados (agregado) | 3 carteiras, 3 perfis, 4 contas no Auth; 1 carteira alterada nos últimos 7 dias |
| Separação | savia-dev em outra organização (Savia Testes, Free); preview do Bank Connect aponta só para o savia-dev; produção sem Plaid, sem tabelas bancárias, sem secrets bancários |
| Aviso do Supabase | manutenção programada 15/12, 09:15–10:15 (pode deixar serviços indisponíveis) |

### 21.2 B6.2 — Correções finais (só `savia-dev`)
**1. Rastreabilidade das regras — migração `0016_bank_b6.sql`** (aplicada no `savia-dev` com autorização da B6: antes 4/4 → depois 11/11)
- `bank_conciliacoes.origem` = `manual` · `regra` · `sincronizacao` (herança pendente → confirmada) · `correcao` (nova decisão depois de desfazer; `corrige_id` aponta a anterior); `desfeita_por`.
- Decisão automática só por `bank_conciliar_por_regra`: **o banco** confere regra (dona, ativa, versão, autorização) e transação (mesma conta, moeda, sentido do dinheiro, valor na tolerância, trecho da descrição, data no período) e grava regra, versão, `regra_autorizada_em`, data e resultado. O navegador não grava em `bank_conciliacoes` (privilégio revogado; só funções).
- Regra exige trecho da descrição também no servidor (nunca só pelo valor).
- No app: regra automática **só depois do aval do servidor**; se o servidor recusar (ou sem rede), vira sugestão comum.

**2. Consistência carteira × histórico — `js/integracao/historico.js`**
- A carteira grava primeiro; o que falta mandar ao servidor fica **marcado na própria carteira** (pendente, desfazer pendente, divergente) — sobrevive a fechar o app, perder a rede, sessão expirada e troca de aparelho.
- Recuperação idempotente ao abrir Bancos e no botão "Tentar agora": `23505` adota o registro; "já desfeita" conta como feita; aceita pelo servidor e recusada pela carteira → desfeita lá ou anotada (`historicoOrfas`).
- Nada aparece como concluído com pendência: aviso "decisões salvas aqui, aguardando o histórico do banco", selo "histórico pendente" e, por item, "desfazer pendente no banco" / "outro aparelho conferiu diferente: revisar".

**3. Ferramentas do Sandbox fora de produção**
- `sandbox_*` saíram de `logica.ts` para `_bank/sandbox.ts`. Duas entradas: `functions/banco/index.ts` (**produção**, não importa as ferramentas) e `functions/banco-teste/index.ts` (só para o `savia-dev`).
- `scripts/empacotar_funcoes.sh` gera `pacotes/banco.js` (produção) e `pacotes/banco-teste.js`, e **falha** se alguma ferramenta de teste aparecer no pacote de produção.
- No servidor, três travas: a ação não existe sem as ferramentas injetadas; com elas, só com `PLAID_ENV=sandbox`; o cliente Plaid de produção não tem nenhum endpoint `/sandbox/*` nem `/transactions/refresh`.

**4. Liberação por pessoa (preparada para a B6.4)**: `bank_privado.liberacoes` (sem acesso pelo navegador), `bank_liberado()` (a pessoa pergunta sobre si) e `bank_srv_liberado()` (a função `banco` confere antes de qualquer chamada à Plaid → 403 `NAO_LIBERADO`). O app só mostra Bancos a quem foi liberado. No `savia-dev`: @teste1 e @teste2.

### 21.3 Testes — por tipo
| Tipo | O quê | Resultado |
|---|---|---|
| Locais (Node, sem rede) | regras do app (inclui `historico.test.mjs`: rede fora, app fechado, sessão expirada, repetição, outro aparelho, concorrência, desfazer após falha parcial, regra sem aval) | 267/267 |
| Locais (Postgres) | RLS + migrações 2× + `32_b6.sql` | 165/165 |
| Locais (ensaios) | 0015 · 0016 (antes → migração → depois → reversão → reaplicação) | 8/8 · 9/9 |
| Integração (Postgres + PostgREST + Plaid simulada) | funções: unidade 8/8, ponta a ponta 31/31 (pacote de produção sem `sandbox_*`; pessoa sem liberação 403 sem tocar na Plaid) | 39/39 |
| Interface (Chrome) | b51 17 · b5 17 · pe003 36 · hoje 36 · pagamentos 32 · saldo 18 · acessibilidade 56 · redesign 29 · fase3 40 · fase4 31 · fase5 31 · rotas 44 | todas ok (acessibilidade e fase3 com relógio fixado em 09/12: as datas dos perfis de demonstração tinham "vencido") |
| Eventos reais do Sandbox | B5.1 (§20.4) | sem mudança |
| **Operações persistidas no `savia-dev`** | 0016 aplicada; liberação de @teste1/@teste2 (e um teste retirando e devolvendo a de @teste2); funções `banco` (pacote de teste) e `banco-webhook` publicadas; com a sessão do @teste2: regra criada (`savia teste conta`), conciliação por regra aceita com rastro completo, repetição adotada, desfeita (`desfeita_por = manual`), regra desligada | — |
| Produção | só leitura | nada alterado |

Validação no `savia-dev` com transações **reais** do Sandbox: regra sem descrição → recusada (22023); sem autorização → recusada; transação errada (crédito) → recusada; aceita → `origem=regra`, regra/versão/autorização/data gravadas; repetir → mesmo registro; desligada → recusada; `update` direto do navegador → 42501. Sem liberação: `criar_link` e `sincronizar` → 403 `NAO_LIBERADO` e a seção some da tela.

### 21.4 B6.3 — PR #26 (PE-003) para publicação independente
- **Correção trazida**: a ponte `estadoPagamento.aplicarTransacao` da PE-003 tratava **qualquer crédito** como devolução. Nenhuma tela do PR #26 chama essa função, mas a regra errada iria para `main`. Agora só registra devolução quando o movimento vier classificado como pagamento devolvido **e** confirmado (mesma regra da B5). Commit `75029cf` na branch `product-experience-003`.
- Mais o ajuste de relógio dos testes de interface (`ffb8578`).
- Arquivos (25, com os dois testes de interface ajustados): núcleo `js/core/{planoManual,devolucoes,estadoPagamento,saldo,plan,ciclo,config}.js`, telas `js/pages/{hoje,hojeFechada,devolucaoFolha,pagamentos}.js`, componentes `arrastar.js`, `ui.js`, `cartoes.js`, `styles/hoje.css`, testes e docs.
- Compatibilidade com produção: **sem migração**; campos novos só no JSON da carteira. Recomendado aplicar a 0012 junto (proteção entre aparelhos).
- Reversão: reverter o merge; ver `RELEASE_003.md`.
- **Aguardando autorização para o merge.**

### 21.5 B6.4 — Plano de execução
`docs/RELEASE_003.md`: ordem (#26 → 0012 → 0013–0016 → secrets → liberar Production no código → funções → #25 → liberar só @luanabaltar → Citibank), secrets por nome, Plaid (perfil, redirect, webhook), SQL da liberação, custos/limites, reversão de cada passo. **Nada executado.**

### 21.6 Plaid — condições atuais (conferidas na documentação pública em 12/12)
- Trial: grátis, produção real, até 10 Items; `/item/remove` não libera vaga; pedir Production pago não volta para o Trial.
- O pacote do Trial inclui Transactions, Balance e Liabilities (e Auth, Identity, Assets, Investments, Statements, que a Savia **não** usa). Transfer e Signal ficam fora.
- O estado do painel da Savia (Trial ativo, 0/10, Production não pedido) é o registrado em §17.1; a sessão do painel tinha expirado e não pedi login. Conferir na hora da B6.5.

### 21.7 Riscos que restam
1. **0012 ausente em produção**: hoje dois aparelhos podem sobrescrever a carteira; é pré-requisito do Bank Connect (decisões e marcas de histórico vivem no JSON).
2. **0011 fora**: anônimo ainda consulta `wallet_email_do_usuario` e `wallet_usuario_livre` (descobrir se um @ existe e o e-mail dele). Decisão já tomada pela dona de manter; registrar como risco aberto antes de abrir o app a mais pessoas.
3. **Sem PITR**: a recuperação é pelo backup diário (até ~24 h de perda) + a cópia da 0012 dentro do banco. Para a B6.5, exportar a carteira antes.
4. Site URL do Auth ainda no domínio de transição (os links funcionam pela lista de redirects).
5. Regra validada pelo servidor confere a faixa do período (até 31 dias + janela), não a data exata esperada (que só a carteira conhece).
6. Divergência entre aparelhos é mostrada para revisar, não resolvida sozinha.
7. Safari e celular real continuam sem teste.

## 22. B6.3 — Primeira publicação controlada (12/12/2026)
Autorizado: cópia de segurança, 0012 (condicionada às verificações), merge do PR #26, testes não destrutivos, solução de privacidade só no `savia-dev`. **Nada bancário em produção.** Fora da janela de manutenção do Supabase (15/12).

### 22.1 Proteção dos dados (produção `savia-wallet`, `zjhgapytrukehawoolwu`)
| Passo | Resultado |
|---|---|
| Projeto confirmado pelo painel (nome + ref) | ✅ |
| `main` = `fb524d3` e gosavia.com = `main` (hashes) | ✅ |
| Backup diário disponível | 12/12 08:44 UTC (e os 7 anteriores) |
| Cópia dentro do banco (`supabase/backup/0012_copia_antes.sql`, schema `savia_copias`, sem acesso pela API) | 3 carteiras = 3 copiadas, impressão igual, cópia não exposta |
| Indicadores (`verificacao/carteiras_indicadores.sql`, só contagens e md5) | 3 carteiras · 3 perfis · impressão `e0c0e545…` · 30.877 bytes · 53 chaves · última gravação 10/12 |

### 22.2 Migração 0012 em produção
| Passo | Resultado |
|---|---|
| Compatibilidade com o frontend publicado | confirmada: `main` já grava com versão e cai no modo antigo se a função faltar; aparelho aberto com versão antiga recebe um conflito na 1ª gravação, junta e grava (ensaio 28/28) |
| `verificacao/0012_antes.sql` | 6/6 |
| `migrations/0012_sincronizacao.sql` | Success (aviso de "operação destrutiva" = `drop trigger if exists`, reexecutável) |
| `verificacao/0012_depois.sql` | 12/12 |
| Indicadores depois | **idênticos** aos de antes (nada perdido); todas as versões = 1 |
| `verificacao/0012_teste_versao.sql` (subtransação desfeita) | grava com a versão atual (v→2) ✅ · aparelho com versão velha recusado e recebe a atual ✅ · pessoa só vê a própria carteira ✅ · anônimo não lê ✅ · teste desfeito, dados e versões iguais ✅ |

### 22.3 PR #26 (PE-003) publicado
- Conteúdo conferido: inclui a correção da ponte de devolução (`75029cf`). Preview da Vercel ok.
- **Merge** em `main`: `cea5042` (merge commit). Vercel: "Deployment has completed".
- gosavia.com publica a nova `main` (hashes idênticos de `hoje.js`, `devolucoes.js`, `estadoPagamento.js`, `devolucaoFolha.js`, `app.js`); nada do Bank Connect publicado (404).
- Abertura pública do app: tela de login normal; único erro no console = renovação de uma sessão expirada deste navegador (400 em `/auth/v1/token`), comportamento esperado.
- Regressão na `main` nova: regras 146/146; interface pe003 36 · hoje 36 · pagamentos 32 · saldo 18 · acessibilidade 56 · redesign 29 · fase3 40 · fase4 31 · fase5 31 · rotas 44 — tudo ok.
- **Validação na carteira real**: depende do login da dona (eu não digito senha). Roteiro em 22.5. Nenhum lançamento fictício foi criado em carteira real.

### 22.4 Privacidade — 0011 revista (só `savia-dev`; produção **não** alterada)
**Diagnóstico:** login por @ e por e-mail, cadastro (disponibilidade do @) e recuperação de senha já passam pela Edge Function `entrar` (servidor), publicada em produção. As consultas abertas `wallet_email_do_usuario` e `wallet_usuario_livre` só eram usadas pelo caminho antigo do navegador, acionado **apenas** se a função não existisse (`LOGIN_TRANSICAO = true`).
**Solução** (branch `seguranca-0011`): a 0011 original (fecha as duas consultas para anônimo e logado; servidor continua) + `LOGIN_TRANSICAO = false` (o navegador nunca mais tenta o caminho antigo; função ausente = "indisponível"). Convites (`wallet_completar_perfil`) e a busca de @ para conectar (`wallet_buscar_usuario`, só logados, sem e-mail) não mudam.
| Teste | Resultado |
|---|---|
| Local, Auth oficial + PostgREST + função `entrar` (`tests/e2e/auth.test.py`): banco de hoje → 0010 → 0011 | 33/33 (anônimo e logado não descobrem e-mail; login @ e e-mail; recuperação com a mesma resposta com ou sem conta; disponibilidade pela função com limite; busca para conectar; logs limpos) |
| Interface do login (`tests/e2e/ui_auth.test.py`) com a transição encerrada | 15/15 |
| `verificacao/0011_antes` · `0011_depois` · reversão (local) | 3/3 · 8/8 · volta ao estado anterior |
| **savia-dev**: antes 3/3 → 0011 → depois 8/8 | ✅ |
| savia-dev, como visitante: **antes** `wallet_email_do_usuario('teste1')` devolvia o e-mail (200); **depois** 401 nas duas consultas; logado também 401 | ✅ |
| savia-dev, função `entrar`: disponibilidade (@ existente → ocupado; novo → livre), senha errada e @ inexistente → mesma resposta (401 "Usuário ou senha incorretos.") | ✅ |
| Login com senha certa no savia-dev | pendente: precisa da dona digitar a senha de @teste1 (opcional) |
**Para produção (B6.4, com autorização):** publicar `seguranca-0011` (app) **e** aplicar `0011` no mesmo momento; reversão = `rollback/0011_reverter.sql` + voltar o commit.

### 22.5 Recuperação, se algo aparecer
- Carteira com problema por causa da 0012: `rollback/0012_reverter.sql` (tira versão; dados ficam; o app volta sozinho ao modo antigo). Conteúdo danificado: `backup/0012_restaurar.sql` (cópia de 12/12, antes da 0012) ou o backup diário do painel. Depois de alguns dias estável: `backup/0012_apagar_copia.sql` (decisão da dona).
- PE-003 com problema: reverter o merge `cea5042` na `main` (a Vercel publica de novo). Os dados novos ficam no JSON.
- **Conferir na carteira real (dona, sem lançar nada de teste):** Hoje abre; "Precisa de atenção" recolhida com contagem e urgentes; Organizar → mover uma conta para o próximo ciclo → Desfazer; um pagamento já pago aparece igual; semanas fechadas iguais; saldos e dívidas iguais aos de antes; abrir em dois aparelhos, mudar algo em cada um → as duas mudanças ficam.

### 22.6 Pendências para a B6.4
1. Autorizar a publicação da `seguranca-0011` + 0011 em produção (privacidade).
2. 0013–0016, funções bancárias, secrets, Production na Plaid — nada feito.
3. Safari e iPhone reais.
4. Site URL do Auth ainda no domínio de transição.


## 23. B6.4 — Privacidade em produção e infraestrutura bancária (12/12/2026)

### 23.1 Etapa A — privacidade (feita)
- Antes: carteiras 3/3, impressão `e0c0e545…`, 30877 bytes, 53 chaves, última gravação 10/12; `entrar` em produção respondendo (200).
- Nenhum outro caminho usa as consultas antigas (só o desvio de 404 do `backend.js`, agora desligado; `entrar` usa `wallet_usuario_livre` como servidor).
- savia-dev com 0011: login de @teste1 por @ e por e-mail feito pela dona; consultas antigas → 401.
- Ordem usada (sem janela sem login): 1) PR #27 na `main` (o app deixa de depender das consultas antigas) → Vercel ok, arquivos do gosavia.com = `main`; 2) `0011_antes` 3/3 → 0011 → `0011_depois` 8/8.
- Depois, como visitante no gosavia.com: `wallet_email_do_usuario`, `wallet_usuario_livre`, `wallet_email_para_login` e `wallet_buscar_usuario` → 401, sem e-mail na resposta; `entrar` (disponível) → 200. Logado: sem permissão (conferido por `has_function_privilege` no `0011_depois`).
- Carteiras depois: idênticas às de antes.
- Recuperação, se o login falhar: `rollback/0011_reverter.sql` só com decisão da dona (reabre a consulta pública) + reverter o merge do #27.

- **Validação final (14/12)**: a dona entrou no gosavia.com; com a sessão dela, `wallet_email_do_usuario` (própria e de outra pessoa), `wallet_email_para_login` e `wallet_usuario_livre` → 403 (42501), sem e-mail; `wallet_buscar_usuario` → 200 sem e-mail.
- Carteiras: a da dona foi da versão 1 para a 30 entre 12 e 14/12 pelo uso normal do app (última gravação 14/12 21:04, horário de Nova York); as outras duas não mudaram. Nenhuma gravação veio dos testes.

### 23.2 Etapa D — produção da Plaid no código (preparada, não publicada)
- `PLAID_ENV=production` só com `SAVIA_BANK_PROJETO=producao`; `sandbox` só com `teste`. Qualquer outro par: a função não sobe.
- `banco-teste` (ferramentas do Sandbox) recusa subir fora do Sandbox (`PACOTE_DE_TESTE_FORA_DO_SANDBOX`).
- Em produção: `SAVIA_ORIGENS` só https, sem preview/localhost; `SAVIA_BANK_REDIRECT_URI` obrigatório (`https://gosavia.com/contas/bancos`).
- Liberação continua no servidor (`bank_privado.liberacoes`, vazia = todos bloqueados) e a tela não mostra selo nem simulação em produção.
- Secrets exclusivos de produção (nomes, sem valores): `SAVIA_BANK_PROJETO=producao`, `PLAID_ENV=production`, `PLAID_CLIENT_ID`, `PLAID_SECRET` (de produção), `SAVIA_BANK_CHAVES` (gerada nova, nunca a do savia-dev), `SAVIA_ORIGENS`, `SAVIA_BANK_REDIRECT_URI`, `SAVIA_BANK_CHAVE_ATUAL`; `SAVIA_BANK_WEBHOOK_URL` é opcional (padrão: `<projeto>/functions/v1/banco-webhook`).
- Testes: unidade 9/9, ponta a ponta 31/31, regras 267/267, pacote de produção limpo.

### 23.3 Etapa B — migrações bancárias prontas (NÃO aplicadas)
- `bank-connect-001` atualizada com a `main` (PR #27).
- `tests/rls/ensaio_producao_b64.sh` (**37/37**): base igual à de produção (0001, 0003, 0005–0012, inclusive a 0011) com carteiras fictícias → 0013, 0014, 0015, 0016, cada uma com verificação antes/depois e carteiras conferidas → 0011 e 0012 continuam valendo → ninguém liberado, nenhuma conexão → reversão 0016→0013 (nada do Bank Connect sobra, 0011/0012 intactas, carteiras idênticas) → reaplicação duas vezes.
- `0012_depois.sql`: a linha "0011 continua sem aplicar" valia só até a B6.3; o ensaio ignora só essa linha.
- Combinados: regras 267/267; RLS completo (`rodar.sh`) sem falhas; ensaios 0013 7/7, 0014 8/8, 0015 8/8, 0016 9/9; funções 9 + 31; login local `auth` 33/33, `ui_auth` 15/15, `sessoes` 14/14.
- **Pendência anterior ao #27** (igual na `main` de 12/12): `links.test.py` 90/94. Convite reutilizado, confirmação já usada e convite expirado mostram "Este link não é válido" em vez de "expirou ou já foi usado"; Ajustes com senha atual errada não mostra mensagem. O link continua recusado (segurança igual); é texto/fluxo a corrigir separadamente.
- Produção (14/12, só leitura e cópia): `0013_antes` 5/5. Cópia nova `savia_copias.wallet_carteiras_antes_bank_20261215_0402` (3 = 3, idêntica, não exposta), via `backup/bank_copia_antes.sql` (cada execução cria uma cópia datada; refazer no dia). Restauração só com decisão da dona: `backup/bank_restaurar.sql`.
- Indicadores de 14/12: 3 carteiras, 3 perfis, impressão `1096ac28…`, 34405 bytes, 54 chaves, última gravação 15/12 02:04 UTC.
- Ordem proposta para aplicar (com autorização): nova cópia → indicadores → para cada 0013…0016: antes → migração → depois → indicadores iguais → `bank_privado.liberacoes` vazia. Fora da janela de manutenção do Supabase (15/12, 09:15–10:15). Reversão: `rollback/0016…0013_reverter.sql` na ordem inversa (não tocam nas carteiras).

### 23.4 Etapa C — painel da Plaid (lido em 14/12, nada alterado)
- Conta individual. **Free trial ativo: 0/10 conexões usadas.**
- Chaves de Production do Trial existem (client ID visível no painel; secret mascarado). Não copiadas para nenhum lugar.
- Produtos: **Transactions, Balance e Liabilities = Trial** (também Auth, Identity, Investments, Assets, Statements e add-ons como Trial). Transfer: não elegível.
- Allowed redirect URIs: **nenhuma cadastrada** → antes da primeira conexão OAuth: cadastrar `https://gosavia.com/contas/bancos`.
- Webhooks de conta: nenhum (o Savia manda a URL do webhook em cada Link; não é preciso cadastrar).
- Company profile: nome, entidade, endereço preenchidos; **LEI, contato e e-mail de cobrança vazios**.
- App profile (público, usado para registrar o app nos bancos OAuth): nome atual "Luana Porto Santos Baltar App" (sugestão: "Savia"), site `https://gosavia.com/`, e-mail preenchido; **ícone 1024×1024 e "Reason for data access" vazios**.
- Compliance: "Up to date"; documento "Security practices" listado em Required documents.
- Uso por produto só com acesso completo de produção (não pedido). "Get full access"/"Request access" **não** foram clicados.

### 23.5 Etapa E — Site URL (proposta, nada alterado)
- Hoje: Site URL `https://savia-wallet.vercel.app`; Redirect URLs `https://savia-wallet.vercel.app/**` e `https://gosavia.com/**`. `savia-wallet.vercel.app` serve a mesma versão da `main` (conferido).
- Os modelos de e-mail de produção usam `{{ .ConfirmationURL }}` (o link passa pelo Supabase e volta para o `redirect_to`, se estiver na lista; senão, para a Site URL). Os modelos de `supabase/templates/` (com `{{ .SiteURL }}`) não estão publicados.
- Impacto da troca para `https://gosavia.com`:
  - Cadastro e troca de e-mail: o app já manda `emailRedirectTo` = endereço atual → não muda.
  - Recuperação pela `entrar`: o destino passa pelo `SAVIA_ORIGENS` da função, que já tem gosavia.com (login por @ funciona lá) → não muda.
  - Convite enviado pelo painel do Supabase e qualquer link sem destino válido: passa a cair em gosavia.com (hoje cai em savia-wallet.vercel.app). É o efeito desejado.
  - Links antigos já enviados: continuam funcionando enquanto `https://savia-wallet.vercel.app/**` ficar na lista e o domínio no ar; o token não depende do domínio.
  - Sessão é por domínio: quem abrir um link no domínio novo entra lá (sem perder dados; a carteira vem do servidor).
- Proposta: trocar só a Site URL para `https://gosavia.com`; manter as duas Redirect URLs; não mexer nos modelos. Depois: um teste de recuperação e um convite com contas de teste. Reversão: voltar a Site URL (1 campo).

## 24. B6.4 — Publicação controlada da infraestrutura (17/12/2026)

### 24.1 Migrações 0013–0016 em produção (feito, autorizado)
- Antes: projeto `savia-wallet` (Luana Portifolio, PRODUCTION) conferido; status.supabase.com sem incidente; manutenção de 15/12 já encerrada.
- Arquivos do commit `6992a28` (o mesmo do ensaio 37/37).
- Cópia nova: `savia_copias.wallet_carteiras_antes_bank_20261217_0511` (3 = 3, idêntica, não exposta).
- Indicadores antes: 3 carteiras, 3 perfis, impressão `73618223…`, 34407 bytes, 54 chaves, última gravação 16/12 19:23 UTC; versões 1, 35, 1.
- 0011 em vigor (8/8); 0012 em vigor (11/11; a linha antiga "0011 continua sem aplicar" dá f de propósito).

| Migração | Antes | Aplicação | Depois | Carteiras |
|---|---|---|---|---|
| 0013 estrutura | 5/5 | ok | 11/11 (RLS nas 7) | iguais |
| 0014 servidor | 3/3 | ok | 9/9 (16 funções só do servidor) | iguais |
| 0015 conciliação | 3/3 | ok | 8/8 | iguais |
| 0016 rastreio e liberação | 4/4 | ok | 11/11 | iguais |

- O SQL Editor mostrou "Potential issues detected" (operações destrutivas / tabelas sem RLS). São falsos positivos: o RLS é ligado num laço dinâmico (confirmado depois: 7/7) e os "destrutivos" são `drop … if exists` e `delete` dentro de funções. Usado "Run without RLS"/"Run query" (o arquivo exato do ensaio).
- Conferência final: 0 conexões, 0 contas/transações/passivos, 0 conciliações/regras/eventos, 0 segredos, 0 liberações, nenhuma conta liberada; `bank_privado` sem acesso de anon/authenticated (tokens fora do navegador); `bank_eventos` sem escrita pelo navegador; RLS em 9 tabelas (carteiras, perfis, 7 bank_*); 0011 e 0012 preservadas.
- Indicadores depois: **idênticos** (mesma impressão, versões e última gravação). Nenhuma cópia antiga foi restaurada.

### 24.2 Site URL (feito, autorizado)
- `https://savia-wallet.vercel.app` → **`https://gosavia.com`**. Redirect URLs mantidas: `https://savia-wallet.vercel.app/**` e `https://gosavia.com/**`. Modelos de e-mail não alterados.
- Testes sem enviar e-mail (link de verificação inválido de propósito): destino savia-wallet.vercel.app → continua lá (links antigos aceitos); destino gosavia.com → gosavia.com; destino fora da lista e sem destino → gosavia.com (nova Site URL). As telas mostram "Este link expirou ou já foi usado".
- `entrar` no gosavia.com: 200. Cadastro aberto, com confirmação por e-mail.
- Falta (precisa de caixa de e-mail): recuperação real, cadastro real e convite real com contas de teste — ver 24.5.

### 24.3 Publicação bancária — preparada, NÃO publicada
- PR #25: 42 commits à frente da `main`, 0 atrás → sem conflito.
- Pacotes: `banco.js` e `banco-webhook.js` sem ferramentas do Sandbox; `banco-teste.js` (com as ferramentas) só para o savia-dev e recusa subir fora do Sandbox.
- Travas: `PLAID_ENV=production` só com `SAVIA_BANK_PROJETO=producao`; origens só https sem preview/localhost; redirect `https://gosavia.com/contas/bancos` obrigatório; webhook verificado pela assinatura da Plaid; limites por ação/pessoa/conexão (ex.: trocar 5/h por pessoa, 60/h por pessoa, 30 webhooks/h por item).
- Secrets do projeto de produção (só nomes; valores colados pela dona no painel, nunca no chat/Git/logs): `SAVIA_BANK_PROJETO=producao`, `PLAID_ENV=production`, `PLAID_CLIENT_ID`, `PLAID_SECRET` (de produção), `SAVIA_BANK_CHAVES` (gerada nova no próprio navegador, nunca a do savia-dev), `SAVIA_BANK_CHAVE_ATUAL=1`, `SAVIA_ORIGENS=https://gosavia.com`, `SAVIA_BANK_REDIRECT_URI=https://gosavia.com/contas/bancos`. `SUPABASE_*` vêm do próprio Supabase.
- Liberação só para a dona: `supabase/operacao/liberar_dona.sql` (por @, confere que fica exatamente 1). Interruptor de emergência: `supabase/operacao/bloquear_todos.sql`.

### 24.4 Riscos restantes
- **Vagas do Trial**: não existe teto de Items no servidor. Na Plaid o Item nasce quando o Link termina (antes da troca), e `/item/remove` não devolve vaga. Proposta antes de liberar: teto no `criar_link` em produção (ex.: 3 conexões novas no total, contando as removidas), com uma função de servidor nova (migração 0017) — a decidir.
- Sessões antigas abertas em savia-wallet.vercel.app continuam lá; quem abrir links novos passa a entrar em gosavia.com.
- Pendências de mensagens (24.6), sem efeito na segurança.

### 24.5 Testes que precisam da dona (e-mail de verdade)
1. Recuperação: no gosavia.com, "Esqueci minha senha" com o seu @ → o e-mail chega → o link abre em **gosavia.com** (pode fechar sem trocar a senha).
2. Convite/cadastro: só com um e-mail de teste seu autorizado; confirmar que o link abre em gosavia.com.

### 24.6 Pendências de experiência (registradas, fora desta publicação)
1. Convite reutilizado → mostra "Este link não é válido" (esperado: "expirou ou já foi usado").
2. Confirmação já usada → mesma troca de mensagem.
3. Convite expirado → mesma troca de mensagem.
4. Ajustes → senha atual errada não mostra mensagem.
Origem: `tests/e2e/links.test.py` 90/94, igual desde a `main` de 12/12. O link continua recusado; corrigir depois sem mudar a segurança.

## 25. B6.4 — Controle de conexões (0017), Citibank e plano da publicação final (17/12/2026)

### 25.1 0017 — controle de novas conexões (só savia-dev; NÃO aplicada em produção)
Por quê: no Trial da Plaid cada Item criado em produção gasta 1 das 10 vagas; `/item/remove` não devolve a vaga; o Item nasce quando o Link termina, antes da troca do public_token (documentação e suporte da Plaid). Update mode reabre o mesmo Item e não cria outro.

- **Reserva antes do link_token**: `criar_link` (conexão nova) chama `bank_srv_vaga_reservar` com trava do ambiente (advisory lock). Sem vaga: 409 `SEM_VAGAS`, sem chamar a Plaid. Uma reserva aberta por pessoa: outra aba/sessão recebe 409 `EM_ANDAMENTO`.
- **Validade**: a reserva vale até o link_token vencer. Link fechado sem conexão → app chama `link_saiu` → vaga volta (`cancelada`). link_token que falha → `link_falhou` (não conta).
- **Consumo**: `trocar` gasta a vaga **antes** da troca (o Item já existe); falha depois não devolve. Sem vaga informada: usa a reserva aberta da pessoa; sem nenhuma, reserva e gasta respeitando os limites. Mesma vaga repetida não conta de novo.
- **Contador persistente**: linhas em `bank_privado.vagas` nunca são apagadas; consumida é definitiva (gatilho); registro imutável em `bank_privado.vagas_eventos` (reservada, reserva_negada+motivo, link_criado, cancelada, link_falhou, consumida, conexao_registrada, troca_falhou). Sem tokens.
- **Reserva vencida sem resposta continua contando** (pode ter virado Item); só a dona resolve, depois de conferir o painel.
- **Limites no banco, sem publicar o app**: `bank_privado.cotas` (por ambiente: limite global, padrão por pessoa, número do painel) e `bank_privado.cotas_pessoa` (exceção). Produção nasce **0/0 (bloqueada)**; sandbox 1000/100.
- **Conferência com o painel**: `itens_painel` + `conferido_em`; uso efetivo = maior entre a conta local e o painel (+ o que entrou depois da conferência).
- **Reconectar não usa vaga** (testado).
- App: a vaga vai junto na troca; `link_saiu` ao fechar sem conexão; o pedido pendente do OAuth fica no `localStorage` por até 30 min (o banco pode devolver numa aba nova no celular/Safari), apagado ao terminar.
- Operação (`supabase/operacao/`): `vagas_situacao.sql` (leitura), `vagas_liberar_uma_para_dona.sql`, `vagas_conferir_painel.sql`, `vagas_bloquear_novas.sql`.

Testes: `33_vagas.sql` 29/29; `ensaio_0017.sh` 15/15 (20 sessões simultâneas com limite 1 → 1 reserva; mesma pessoa em 10 abas → 1; reversão e reaplicação; carteiras iguais); RLS completo 194 OK; funções 9 + 35 (novos 32–35); UI b5/b51 17 + 17; `plaidLink.test.mjs` 8/8.
savia-dev: `0017_antes` 4/4 → aplicada → `0017_depois` 14/14; função `banco` (pacote de teste) atualizada; pelo preview: reserva, segunda aba `EM_ANDAMENTO`, `link_saiu` devolve, repetir não tem efeito; registro confere.

### 25.2 Citibank (sem gastar vaga)
- Catálogo da Plaid (pela função do savia-dev, `/institutions/search`): **Citibank Online, `ins_5`, OAuth, Transactions e Liabilities**.
- Tabela de cobertura da Plaid (cópia de 16/12): `ins_5` com **balance = 1, transactions = 1, liabilities = 1**.
- Uma conexão (Item) do Citi traz as contas e cartões do mesmo login que a dona escolher na tela do Citi → uma vaga para todas.
- Falta conferir no painel (precisa do login da dona): página de instituições OAuth (registro do Citi liberado no Trial?) e status atual do Citi.

### 25.3 Pendências registradas (fora desta publicação)
- Mensagens de links (§24.6, 4 casos).
- `tests/b51.test.mjs` 18/19 desde 15/12: o teste fixa "agora" em 15/12 mas parte do cálculo usa a data real (falha também sem as mudanças da 0017). Corrigir o teste depois.

### 25.4 Plano único da publicação final (aguarda autorização)
Cada passo tem verificação; **qualquer item falso interrompe** e segue a recuperação indicada. Nada de credencial no chat/Git/logs.

| # | Passo | Verificação | Interromper se / recuperação |
|---|---|---|---|
| 0 | Preparação | status.supabase.com ok; projeto `savia-wallet`; cópia datada (`bank_copia_antes.sql`) + indicadores; painel Plaid: Trial ativo, X/10 anotado; perfil Savia + redirect salvos | incidente/manutenção, painel ≠ 0/10 sem explicação → parar |
| 1 | 0017 em produção | `0017_antes` 4/4 → aplicar → `0017_depois` 14/14; carteiras idênticas; produção 0/0 | qualquer f → `rollback/0017_reverter.sql` (sem dados ainda) |
| 2 | Secrets (dona cola no painel) | presentes por nome: `SAVIA_BANK_PROJETO=producao`, `PLAID_ENV=production`, `PLAID_CLIENT_ID`, `PLAID_SECRET`, `SAVIA_BANK_CHAVES` (nova, gerada no navegador), `SAVIA_BANK_CHAVE_ATUAL=1`, `SAVIA_ORIGENS=https://gosavia.com`, `SAVIA_BANK_REDIRECT_URI=https://gosavia.com/contas/bancos` | faltando/valor de teste → não publicar |
| 3 | Publicar `banco` e `banco-webhook` (pacotes de produção, Verify JWT desligado) | sobe sem erro de configuração; anônimo → 401; dona ainda não liberada → 403 `NAO_LIBERADO`; webhook sem assinatura ou adulterado → recusado; CORS só gosavia.com | erro de travas (`PRODUCAO_BLOQUEADA`, `ORIGENS_DE_PRODUCAO`…) → corrigir secret; comportamento errado → apagar as duas funções (app continua sem Bank Connect) |
| 4 | Webhook | URL padrão `<projeto>/functions/v1/banco-webhook` vai em cada Link; recusa sem assinatura válida (passo 3); o primeiro real é conferido no passo 8 | — |
| 5 | Merge do PR #25 | Vercel ok; gosavia.com = `main`; sem liberação a seção de bancos não aparece; regressão (regras, UI) | deploy falhou ou tela mudou para quem não está liberado → reverter o merge |
| 6 | Liberar só a dona + limite 1 | `liberar_dona.sql` → 1 liberada (é a dona); `vagas_liberar_uma_para_dona.sql` → 1 | 0 \| 1 \| 1 \| true; `vagas_conferir_painel.sql` com o número do painel | qualquer outro resultado → `bloquear_todos.sql` |
| 7 | Primeira conexão Citibank (a dona entra no Citi; a Savia não vê senha) | Conectar → Citibank → OAuth → contas escolhidas → volta para /contas/bancos; vaga consumida = 1; conexão ativa; contas listadas; segunda tentativa → `SEM_VAGAS`; painel 1/10 | retorno do OAuth falhou: **não tentar de novo às cegas** — conferir o painel (se 1/10, o Item existe; recuperar sem nova vaga); erro de produto → parar |
| 8 | Depois da conexão | transações, saldos e cartões chegam; webhook `SYNC_UPDATES_AVAILABLE` recebido e assinado; carteiras só mudam pelo que a dona confirmar; token nunca no navegador; logs limpos; isolamento | dado errado/duplicado → `vagas_bloquear_novas.sql` e análise; nada de desconectar para "liberar vaga" (não libera) |

## 26. B6.4 — Confirmação pelo servidor, pendências e checklist final (17/12/2026)

### 26.1 Confirmação pelo servidor (0017, só savia-dev)
- O aviso do navegador ("fechei o Link") **sozinho nunca devolve vaga**. O servidor pergunta à Plaid (`/link/token/get`, com o link_token guardado **cifrado** na vaga + hash):
  - sessão com conexão (public_token) → o servidor conclui a conexão (gasta a vaga), mesmo com a aba fechada;
  - sessão terminada sem conexão → vaga volta;
  - sem resposta ou sem dados → **vaga continua reservada** (conta) até a dona conferir o painel.
- Ao abrir a página de bancos (sem Link em andamento), o app pede `conferir_vagas`: aba fechada, internet caída ou OAuth interrompido são resolvidos pelo servidor.
- Webhook `LINK` (`ITEM_ADD_RESULT`, `SESSION_FINISHED`), assinado: conclui pelo servidor ou devolve a vaga quando a sessão terminou sem sucesso; link desconhecido é ignorado; sem assinatura, recusado.
- **Nunca Multi-Item Link** (`enable_multi_item_link` padrão false na Plaid e nunca enviado): no máximo 1 Item por sessão.
- Documentação da Plaid: por padrão `/link/token/get` só garante dados completos de eventos para Hosted Link; para outras sessões depende de liberação ("Link events") pela Plaid. **No Sandbox (17/12) a Plaid devolveu a sessão de um Link comum fechado sem conexão** e a vaga voltou pelo servidor (`reservada > link_criado > cancelada:LINK_SAIU`). Em produção pode não devolver: então a vaga fica reservada (lado seguro).
- `/link/token/get` entrou na lista de endpoints permitidos (sem custo).
- Testes: funções 9 + **40** (36–40 novos: aviso do navegador não basta; Plaid fora do ar não devolve; aba fechada → servidor conclui; navegador "mentindo" → servidor conclui; webhook LINK; nunca Multi-Item; link_token só cifrado). 0017 no savia-dev 15/15; função de teste atualizada.

### 26.2 Pendências corrigidas
- `b51`: defeito real — entrada confirmada pela conciliação usava a hora da conferência; agora usa a **data do depósito** (`confirmar(..., ts)`; manual continua "agora"). 19/19.
- Mensagens de link: o Supabase real responde `403 otp_expired` ("Email link is invalid or has expired") para link vencido, usado ou inexistente (conferido no savia-dev e no gosavia.com) → "Este link expirou ou já foi usado". A leitura também aceita as variações de versões locais (401/404/410/422). Senha atual errada: aceita `current_password_mismatch`, `current_password_invalid`, `invalid_credentials` e a mensagem. Produção: "Secure password change" e "Require current password" **ligados**. `tests/linkmsg.test.mjs` 10/10.
- Não foi possível rodar `links.test.py` de novo: o binário local do Supabase Auth vem do GitHub `supabase/auth`, bloqueado nesta sessão.

### 26.3 Safari / iPhone
- WebKit do Playwright não pôde ser baixado (servidores bloqueados nesta sessão). Validado: retorno do OAuth em aba nova (`plaidLink.test.mjs`), telas em Chromium (b5/b51).
- **Validação real no iPhone (Safari) fica no checklist (item 8)**, antes e durante a primeira conexão.

### 26.4 Primeiro banco — garantias que já existem
- Ligar conta do banco à conta já cadastrada: não cria nada, não muda saldo, não duplica (folha "Ligar").
- Lançamentos manuais preservados; semanas fechadas fora da conciliação; segunda passada não duplica; dívidas e previsões não mudam sozinhas (b51/b5).

## 27. B6.4 — Publicação controlada (17/12/2026, 22:24–23:00 NY) — parado antes do Citibank

| # | Passo | Resultado |
|---|---|---|
| 0 | Plaid | Perfil salvo (Savia, https://gosavia.com, ícone oficial, motivo aprovado). Redirect `https://gosavia.com/contas/bancos` já cadastrado (também o do preview). Trial ativo **0/10**. Transactions, Balance, Liabilities em Trial; Transfer só no Sandbox / "Not eligible" em produção. Citibank Online (ins_5) disponível; acesso OAuth automático no Trial. LEI e cobrança não exigidos ("Up to date") — deixados em branco. Plano não alterado |
| 0 | Supabase | status.supabase.com: "fully operational" |
| 1 | Cópia | `savia_copias.wallet_carteiras_antes_bank_20261218_0328` (3 = 3, idêntica, não exposta) |
| 2 | 0017 | antes 4/4 → aplicada → depois 15/15; carteiras idênticas |
| 3 | Secrets | 5 de configuração (Claude): `SAVIA_BANK_PROJETO`, `PLAID_ENV`, `SAVIA_BANK_CHAVE_ATUAL`, `SAVIA_BANK_ORIGENS`, `SAVIA_BANK_REDIRECT_URI`. 3 secretos (dona): `PLAID_CLIENT_ID`, `PLAID_SECRET`, `SAVIA_BANK_CHAVES`. Conferidos só pelo nome. `SAVIA_ORIGENS` (login) intocado |
| 4 | Funções | `banco` e `banco-webhook` (pacotes de `987ca04`, sem ferramentas do Sandbox), Verify JWT desligado. `banco`: anônimo/sem sessão 401; dona sem liberação 403 `NAO_LIBERADO`; ação inexistente 400 (sobe com todas as travas). `banco-webhook`: sem assinatura 401; assinatura falsa 401 |
| 5 | PR #25 | merge `3a3071b`; Vercel ok |
| 6 | gosavia.com | arquivos = `main`; ambiente production; sem liberação: nada do Bank Connect aparece |
| 7 | Liberação | só @luanabaltar (1 liberada, é a dona); limite global 1, padrão 0, exceção da dona 1; painel conferido 0; uso efetivo 0. Com a liberação, aparece "Conectar banco" só para ela; sem selo nem simulação |

Depois: 0 conexões, 0 vagas, 0 tokens, 0 transações bancárias. Carteiras: a da dona foi da versão 36 para 37 às 22:48 porque abrir o gosavia.com logado atualizou o cache de câmbio (`mercado`, função de 01/12, a cada 12 h); nenhuma outra chave mudou (saldos, dívidas, pagamentos, entradas intactos).

Mudança no caminho: as funções bancárias passaram a usar `SAVIA_BANK_ORIGENS` (obrigatória em produção) porque o `SAVIA_ORIGENS` do login ainda inclui o domínio antigo; commit `987ca04`.

**Próximo (só com a dona):** primeira conexão Citibank no iPhone (checklist F do RELEASE_003). Depois: conferência de saldos, cartões, transações, lançamentos existentes e conciliação na Hoje. Sem novas funcionalidades até estabilizar.

## 28. Bank Connect 002 — Correções depois da primeira conexão (savia-dev, 18/12/2026)
Branch `bank-connect-002`. Nada publicado em produção; a carteira real, o Citibank e as vagas não foram tocados.

### 28.1 Saldo do banco
- **Origem:** o saldo da conta vem dos `accounts` que a Plaid devolve junto com `/transactions/sync` — é o saldo **guardado** pela Plaid na última atualização do banco, não uma consulta em tempo real (`/accounts/balance/get`, paga por chamada, só em "Saldo agora"). O Citibank não informa `last_updated_datetime`, por isso não havia data.
- **0018:** `bank_contas.saldo_obtido_em` (quando a Savia recebeu) e `saldo_fonte` (`sincronizacao` | `tempo_real`), gravados por `bank_srv_marcar_saldo` logo depois de cada gravação de contas. Linhas antigas usam a última sincronização como hora (nunca inventa data).
- **Tela:** disponível em destaque; atual só quando diferente; "agora / há 3 h / ontem"; "pode estar desatualizado" depois de 24 h ou sem hora nenhuma; desconhecido = "o banco não informou" (nunca zero). Diferença banco × Savia só a partir de US$ 1 ou 1%; nunca vira gasto; com saldo velho, "Usar o saldo do banco" não aparece. Nada restaura sozinho o saldo manual anterior.

### 28.2 Avisos (webhooks) que não se perdem
- **Por que aconteceu, apesar da B3:** a B3 já fazia "mais uma volta" quando um aviso chegava com a trava ocupada (`de_novo`), mas o pedido vivia **só na linha da trava**: (a) depois de 3 voltas, `soltarTudo` apagava um `de_novo` pendente; (b) se a função caísse ou passasse do prazo, a trava vencia e o pedido ia junto; (c) o webhook registrava `EM_ANDAMENTO`, que não dizia se o aviso ficou guardado. Em 17/12 não houve perda (a 2ª volta rodou), mas o caminho existia.
- **Agora:** com trava ocupada, o aviso grava/soma um pedido em `bank_privado.sync_pendentes` (uma linha por conexão). O dono consome o pedido **antes** de cada volta (o que chegar depois cria outro), repete enquanto houver pedido (até 5 voltas) e, se faltar volta ou falhar, o pedido continua gravado (`tentativas` +1). Retomada: próximo aviso, `retomar` ao abrir Bancos (até 3 conexões, só da pessoa) ou "Atualizar agora". Webhook registra `PEDIDO_GUARDADO`.
- **Testes:** concorrência (41: aviso durante sincronização lenta → as duas transações chegam, pedido consumido), falha (42: erro da Plaid guarda o pedido; retomada completa; repetir não faz nada; outra pessoa não retoma), interrupção (43: trava vencida de função morta + pedido → retomado), idempotência (sem duplicar em todos), RLS `34_sync_saldo` (18).

### 28.3 Fuso financeiro
`config.fuso` (IANA) em Ajustes › Fuso horário; sem escolha, o do aparelho; sem nenhum, UTC (avisado). Usado em "hoje" (caixa, estado de pagamento, devoluções), no início de cada conexão (antes: dia UTC — conectar às 23h em NY marcava o dia seguinte) e no que é importado. A data da transação (`data`) e a data autorizada (`data_autorizada`) continuam as do banco; a importação guarda `criada_em` (instante). Trocar o fuso não reescreve semanas fechadas.

### 28.4 Reconhecimento financeiro e salário variável
- `integracao/reconhecer.js` combina texto do banco, categoria, sinal, tipo da conta, contrapartida nas minhas contas e o nome das entradas cadastradas. Padrões em inglês e português, como dados. Exemplos reais da auditoria: payroll com categoria OTHER → salário; Lyft com TRANSPORTATION positivo → renda extra; BANK_FEES positivo → tarifa devolvida (não renda).
- Só refina o que a conciliação comum não resolveu: entradas e contas do plano continuam tendo prioridade.
- **Remessa internacional** (Remitly, Wise, wire internacional…): pergunta o propósito (despesa, conta minha no exterior, pagamento de dívida, família); nunca vira despesa nem transferência interna sozinha, mesmo com contrapartida.
- **Pagamento de cartão / transferência minha sem o outro lado:** pergunta; nunca gasto sozinho.
- **Salário ou repasse diferente do previsto:** sugestão (1 toque) para confirmar a **mesma** entrada com o valor recebido; a previsão original fica (`previsto`); a semana recalcula; uma entrada já usada não é confirmada de novo (nunca outro salário).

### 28.5 Página Bancos
Banco e estado no topo; por conta: nome, ligada a, disponível, hora; atual só quando diferente; detalhes de empréstimo recolhidos; diferença de cartão só quando ≥ US$ 1. Conferir: histórico ("Antes da conexão", "Já conferidos", "Esperando o banco") recolhido.

### 28.6 Publicação (aguarda aprovação) — ver `RELEASE_004.md`.

## 29. Bank Connect 002 em produção e encerramento do Bank Connect 001 (18/12/2026)
Autorizado pela dona em 17/12 às 23:48 (NY). Executado entre 04:45 e 04:55 UTC, na ordem do `RELEASE_004.md`.

| Passo | Resultado |
|---|---|
| Ajuste antes de publicar (`fee248a`) | hora do saldo nunca confunde as duas: "banco: há X" só com a data do próprio banco; sem ela, "recebido há X · sem hora do banco". Salário/renda com reconhecimento médio fica como pergunta (operação só com o sim da pessoa) |
| 1. Integridade + cópia | 3 carteiras, versões 1/1/38; 0 travas; cópia `wallet_carteiras_antes_bank_20261218_0450` 3/3, idêntica, schema não exposto |
| 2. 0018 | antes 4/4 → aplicada → depois 10/10; impressão das carteiras igual; o saldo do Citibank continua 0,00/0,00 com `saldo_em` vazio (nada inventado) |
| 3. Funções | `banco` (produção, sem ferramentas de teste) e `banco-webhook` com o código da 002; Verify JWT desligado nas duas (como antes); `banco` sem sessão → 401 |
| 4. PR #29 | mesclado (`50c5f4a`); gosavia.com serve `fuso.js` e `horaSaldo` |
| 5. PR #28 | atualizado com a `main` e mesclado (este documento) |
| 6. Citibank | `ins_5` ativa, ambiente production, token e cursor presentes, sem erro; não desconectado nem reconectado; conta corrente ••0933 ligada ao banco da carteira |
| 7. Integridade final | 314 transações (21/09–16/12), 0 com id repetido, 0 repetidas por conta/data/valor/descrição; 0 conciliações, 0 regras; carteiras idênticas (nenhum lançamento manual alterado); vagas: 1 consumida, 4 eventos; painel Plaid **1/10** |

**Hora do saldo (validação):** o Citibank não manda `last_updated_datetime`, então a Savia **não sabe** quando o banco atualizou o saldo. A tela mostra "recebido há … · sem hora do banco" (hora da Savia, da última sincronização para linhas antigas) e, depois de 24 h, "pode estar desatualizado". A partir da próxima sincronização a linha passa a ter `saldo_obtido_em`/`saldo_fonte`.

**Primeiro webhook real depois da publicação:** ⏳ monitoramento pendente — o último aviso é de 03:59 UTC (antes da publicação). Conferir quando chegar: `select codigo, resultado, recebido_em from bank_privado.webhooks order by recebido_em desc limit 5;` (esperado `SINCRONIZADO` ou `PEDIDO_GUARDADO`) e `select count(*) from bank_privado.sync_pendentes where tentativas > 0;` (esperado 0). Não bloqueia as próximas etapas.

**Bank Connect 001 encerrado.** Escopo fechado: só o Citibank, só a dona, limite 1, somente leitura. Nada de novos bancos, integrações ou ampliação. Próxima etapa da Savia: página Hoje e organização financeira.
