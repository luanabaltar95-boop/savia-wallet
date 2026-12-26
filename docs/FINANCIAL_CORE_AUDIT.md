# Auditoria do Financial Core da Savia

**Data:** 25/12/2026 · **Base auditada:** `main` em `85a96ba` (PE-004.5, a versão publicada em gosavia.com).

**Escopo:** só investigação e documentação.
- Nenhum código de produção foi alterado.
- Nenhum dado real foi lido para virar evidência.
- Nada foi publicado.
- Todas as reproduções usam **dados fictícios**, em `tests/auditoria/financial_core.repro.mjs`. Para rodar: `node tests/auditoria/financial_core.repro.mjs`.

**Como ler este documento:** cada conclusão leva um marcador.

| Marcador | Significado |
|---|---|
| **[F]** | Fato verificado no código ou numa reprodução, com o arquivo e a função indicados. |
| **[H]** | Hipótese: provável pelo código, mas ainda não reproduzida. |
| **[R]** | Recomendação. Fica separada dos fatos, na seção 14. |

Os números entre parênteses, como `(R5-4a)`, apontam para o passo da reprodução que mostra o problema.

**Uma nota sobre dados pessoais:** este arquivo fica versionado no Git. Por isso:
- os nomes das pessoas viraram "Extra R" e "Extra J", e as contas Wise viraram "Wise R" e "Wise J";
- o Citibank aparece como "Banco C" nas reproduções;
- quando um sintoma foi visto na carteira real, ele aparece sem nenhum valor.

---

## Resumo executivo

A Savia já tem muitas peças certas:
- conta de destino por entrada;
- estado "processando";
- devoluções rastreáveis;
- conciliação idempotente;
- Disponível calculado por banco;
- reserva por banco;
- integração com a Plaid somente leitura, sem gravar na carteira.

O problema não é falta de funcionalidade. O problema é que **existem três "verdades" de dinheiro que não conversam entre si**:

1. **Dinheiro do ciclo**, ou "Resta do pagamento".
   - Vem de `caixa.dinheiroDaSemana` e `plan.allocate`.
   - É um número consolidado, feito de entradas previstas e recebidas menos pagamentos marcados.
   - Não olha banco nenhum, gastos, saldo real nem o que sobrou do ciclo anterior.
2. **Saldo calculado da Savia**.
   - Vem de `saldo.saldoAtual`.
   - É o último saldo conferido mais os movimentos registrados depois dele.
   - É o número que aparecem em **Contas** e em **Evoluir**.
3. **Disponível nos bancos**.
   - Vem de `protecao.disponivelParaUsar`.
   - Pega o saldo mais novo entre o do banco conectado e o da Savia e desconta o que está processando, os débitos automáticos e a reserva.
   - Só aparece na **Hoje** e no detalhe de cada banco em Contas.

Por causa disso, a mesma conta mostra números diferentes em páginas diferentes. Esse é o sintoma relatado (R5-4a). Além disso, **três falhas de integridade contam o mesmo dinheiro duas vezes**. Todas foram reproduzidas:

- **F1 — Pagamento processando e banco já debitado.** Quando o banco já debitou (pela Plaid ou porque você atualizou o saldo à mão) e o pagamento continua "processando" na Savia, o valor é descontado duas vezes do Disponível (R5-4a, R5-4b).
- **F2 — Saída confirmada à mão depois de atualizar o saldo.** Se você confirma na Hoje que o pagamento saiu *depois* de ter atualizado o saldo, o desconto duplo fica **permanente** no saldo calculado (R5-5).
- **F3 — Entrada variável confirmada depois de atualizar o saldo.** Se você confirma uma entrada variável *depois* de atualizar o saldo daquele banco, ela é somada duas vezes (R3).

Outras lacunas confirmadas:
- **Gastos** não reduzem o "Resta" do ciclo (R8).
- O total da Hoje **compensa a falta de um banco com a sobra de outro** (R6).
- Contas bancárias **não têm moeda** (R3).
- Uma transferência que você já registrou não é reconhecida quando o banco conectado mostra a outra ponta (R7).

---

## 1. Arquitetura financeira atual

**Stack:**
- Frontend: ES modules sem build. O estado da carteira é um único objeto JSON (`state`).
- Persistência: no navegador (`core/store.js`) e no Supabase (`wallet_carteiras.dados`, `core/sync.js`), com versão e mesclagem de 3 vias (`core/mesclar.js`).
- O motor financeiro roda **no navegador**. O servidor só guarda a carteira e os dados bancários. **[F]** Nenhuma Edge Function grava em `wallet_carteiras`: `supabase/functions/_bank/integracao.test.ts:340-352` confere que a carteira não muda.

| Domínio | Onde está guardado (`state…`) | Arquivos e funções principais |
|---|---|---|
| Bancos e contas | `bancos[]` `{id, banco, tipo, saldo, saldoEm, reserva}`; legado `saldoConta` | `core/contasCorrentes.js` `contasCorrentes`, `contaPrincipal`; `core/bancos.js` `salvarSaldo`; `core/gastos.js` `bancosDe`, `CONTA` |
| Cartões | `config.cartoes[]`, `movs[]` (compras, pagamentos, devoluções) | `core/config.js` `saldoAtual(cartao)`; `core/debts.js` |
| Entradas recorrentes | `config.entradas[]` `{tipo fixo\|variavel, valor, dia, conta, divisao[]}`; `renda[iso].entradas{}` | `core/entradas.js` `entradasDaSemana`, `confirmar`; `core/plan.js` `rendaEfetiva` |
| Entradas extras | `renda[iso].avulsas[]`; calculadoras (`fontes`, Lyft); `recebimentos[]` | `core/entradas.js` `addAvulsa`; `core/extra.js`, `core/lyft.js`, `core/receber.js` |
| Gastos | `gastos[]` `{data, valor, conta, ts}` | `core/gastos.js`; `pages/gastos.js` |
| Contas recorrentes | `config.mensais`, `semanais`, `parcelas`, `pontuais` | `core/contasPagar.js`; `core/plan.js` `buildWeek` |
| Transferências | `transferencias[]` `{de, para, saiu, chegou}` | `core/saldo.js` `transferir`, `movimentos` |
| Contas compartilhadas | `config.compartilhadas`, `pessoas`, `compart`, `pagDivisao`, `dividasP`, `juntas` | `core/divisao.js`, `core/juntas.js` |
| Dívidas | `config.outras[]`, `parcelas[].divida` | `core/debts.js`, `core/jornada.js` |
| Planejamento | `ordem`, `adiados`, `incluidos`, `antecipados`, `pedidos` | `core/plan.js` `buildWeek`, `allocate`; `core/ciclo.js`; `core/pedidos.js` |
| Ciclos | `config.ciclo`; `fechadas{iso: ts}` | `core/calendar.js` `semanaAberta`, `pagamentoSeguinte` |
| Reservas | `config.reservasPrazo[]`, `pagos[..].reserva`, `bancos[].reserva`, grupo `colchao` | `core/plan.js:166`; `core/compromissos.js`; `core/protecao.js` |
| Processando | `pagos[iso][id]` com `agendado:true, processando:true` | `core/estadoPagamento.js`; `core/saldo.js` `saindoDaConta` |
| Devolvidos | `devolucoes[]` | `core/devolucoes.js` `registrarDevolucao`, `movimentosDevolucao` |
| Conciliação | `conciliacoes[]`, `revisoesBanco` | `integracao/contexto.js`, `movimentos.js`, `conciliacao.js`, `reconhecer.js`; `core/conciliar.js` |
| Plaid | Tabelas `bank_*` (0013–0018) | `supabase/functions/_bank/logica.ts`; `integracao/painel.js` `montar` |
| Sincronização | `wallet_carteiras.versao` (0012) | `core/sync.js`, `core/mesclar.js` |

## 2. Diagrama do fluxo de dinheiro (como é hoje)

```mermaid
flowchart LR
  subgraph Entrada
    EF[Entrada fixa\nconfirma sozinha às 6h] --> R[renda do ciclo]
    EV[Entrada variável\nconfirmo à mão] --> R
    AV[Avulsa / Lyft / A receber] --> R
  end
  R -->|plan.allocate\nnúmero único| PLANO[Plano do ciclo\n'Resta do pagamento']
  PAG[Pagamento marcado\npagos] --> PLANO
  EF -- conta de destino --> SC[Saldo calculado\nsaldo.saldoAtual]
  EV -- conta de destino --> SC
  PAG -- banco do pagamento --> SC
  GAS[Gastos no débito] --> SC
  TR[Transferências] --> SC
  CONF[Atualizar saldo\nconferir] -- nova base --> SC
  PLAID[(Plaid\nsaldo em cache\n1–4x/dia)] --> DISP
  SC --> DISP[Disponível nos bancos\nprotecao: mais novo de\nbanco × Savia − processando\n− automáticos − reserva]
  PLAID --> CONC[Conferir movimentos\nsugere · eu confirmo]
  CONC --> PAG
  CONC --> EV
  CONC --> GAS
  CONC --> TR
  SC --> CONTAS[Página Contas]
  SC --> EVOLUIR[Evoluir / objetivos]
  DISP --> HOJE[Hoje · linha 'Disponível nos bancos']
  PLANO --> HOJE
  PLANO --> PLANEJAR[Planejar uma compra]
  GAS -. não entra .-> PLANO
```

## 3. Inventário das funcionalidades

| Funcionalidade | Situação | Evidência |
|---|---|---|
| Conta de destino por entrada (e divisão entre contas) | Completa | `entradas.js` `entradasDaSemana` (`conta`, `divisao`) (R3) |
| Valor recebido diferente do previsto | Completa | `entradas.confirmar(…, valor)`; conciliação "salário diferente" (`conciliacao.js` `creditoSemPrevisao`) |
| Recebimento em partes | Completa (pela conciliação) | `conciliar.js:135` `somar_entrada` |
| Processando: compromete e não sai do saldo | Completa | `estadoPagamento.js`; `saldo.saindoDaConta`; `protecao.protecaoDaConta` (R5-2) |
| Vários processando ao mesmo tempo | Completa | (R5 "Dois processando") |
| Devolução de pagamento | Completa | `devolucoes.js` (R5 "Devolvido") |
| Disponível por banco + reserva por banco | Completa no motor, **parcial na tela** | `protecao.js`; a Hoje mostra só o total (`hojeResumo.bancoLinhaHtml`) |
| Aviso de saldo insuficiente | Parcial | Só na folha de pagamento (`impactoDoPagamento`) e no detalhe do banco (`contas.js:225`); não bloqueia nem aparece em "Precisa de atenção" |
| Conciliação idempotente com Desfazer | Completa | `conciliar.js` `aplicarDecisao`, `desfazerConciliacao`; testes B5 e B5.1 |
| Transferência entre contas próprias | Parcial | Manual em `saldo.transferir`; pela conciliação, só quando as **duas pontas** estão conectadas (`conciliacao.js:56`) |
| Multimoeda | Parcial | Contas a pagar têm `moeda`/`valorMoeda` (`cambio.js`); **contas bancárias e transferências não têm** (R3, R7) |
| Saldo do banco × saldo da Savia | Parcial | O mais novo vence em `protecao.baseDaConta`, mas **só na Hoje**; Contas e Evoluir usam só a Savia |
| Gastos no plano do ciclo | Ausente | `caixa.dinheiroDaSemana` não lê `gastos` (R8) |
| Liquidez por banco no plano | Ausente | `plan.allocate(week, renda)` recebe um número único |
| "O que preciso transferir entre bancos?" | Ausente | Não existe cálculo nem tela |
| Dinheiro de terceiros | Ausente | Nenhum campo de titular; `grep terceir/titular` no `js/` volta vazio |
| Foto (snapshot) de semana fechada | Ausente | `fechadas` guarda só a hora; `buildWeek` recalcula o passado a partir da configuração atual |

## 4. Funcionalidades completas

Entradas por conta. Processando e agendado. Devoluções, com a regra de que o dinheiro só "volta" com evidência. Conciliação B5 e B5.1, com estorno diferente de devolução e remessa internacional como pergunta. Sincronização com versão e mesclagem. Plaid somente leitura com webhooks que não se perdem (0018 e `sync_pendentes`). Fuso financeiro. Fechar ciclo. Compromissos com prazo.

Todas têm teste: `tests/*.test.mjs`, 359 checagens, todas passando (seção 12).

## 5. Funcionalidades parcialmente implementadas

- **Disponível por banco.**
  - **[F]** O motor calcula `livre` para cada conta (`protecao.protecaoDaConta`).
  - **[F]** A Hoje só mostra a soma (`disponivelParaUsar.disponivel`), e essa soma inclui contas negativas (R6: 500 = 500 + 300 + (−300)).
- **Saldo banco × Savia.**
  - **[F]** A regra "o mais novo vence" (`baseDaConta`) só é usada em `protecao.js`.
  - **[F]** Contas usa `bancos.saldoBanco`, que é `saldo.saldoAtual` (`pages/contas.js:88`).
  - **[F]** Evoluir usa `saldoAtual` (`goals/engine.js:92-98`, `goals/recursos.js:41`, `goals/modelo.js:95`).
  - Resultado: no mesmo momento, a Contas mostra 1.500 e a Hoje mostra 300 (R5 "Contas × Hoje").
- **Transferências.**
  - **[F]** O par só é achado com as duas contas conectadas, na mesma moeda, com valor exatamente igual (`conciliacao.js:56-57`).
  - **[F]** As transferências que você registra à mão só servem para detectar uma transferência que *voltou* (`movimentos.js:125`), não para evitar duplicar.
- **Multimoeda.**
  - **[F]** Contas a pagar em outra moeda funcionam (`cambio.js`).
  - **[F]** `bancos[]` não tem `moeda` (R3), e o "Total nos bancos" soma tudo como se fosse a moeda principal.
  - **[F]** O `docs/BANK_CONNECT.md` §5B promete "cada conta tem a sua moeda", e isso **não está implementado** para a carteira manual.
- **Aviso de saldo insuficiente.**
  - **[F]** Aparece só antes de registrar ("Risco de devolução…") e não bloqueia, de propósito (`pagamentoFolha.js`).
  - **[F]** Depois de registrado, o risco não aparece na Hoje.

## 6. Funcionalidades que existem mas não estão integradas

- **[F] Reserva por banco** (`bancos[].reserva`). Entra no `livre` (protecao), mas não entra no plano do ciclo (`plan.js`).
- **[F] Débitos automáticos previstos** (`protecao.automaticosDaSemana`). São descontados do Disponível, mas o plano do ciclo só os trata como itens "travados" (`allocate`), sem saber de qual banco saem nem se esse banco tem saldo.
- **[F] Gastos.** Entram no saldo calculado (`saldo.movimentos`) e não entram no ciclo (R8: o Resta continua 1.100 depois de um gasto de 45).
- **[F] Reserva com prazo** (`config.reservasPrazo`).
  - Existe no plano (`plan.js:166`) e na conciliação.
  - **Não há tela para editar** essa reserva: nenhum arquivo em `js/pages` lê `reservasPrazo`.
  - O que foi "guardado" para ela não tem conta de destino.
- **[F] Estado "processando" criado à mão.** Não conversa com a pendente da Plaid. O desconto só é dispensado quando o próprio pagamento veio da integração (`protecao.js` `jaNoBanco` exige `origem.fonte === "integracao"`).

## 7. Funcionalidades ausentes

- Plano por banco: de qual conta sai cada conta do ciclo, se esse banco aguenta e **o que transferir**.
- Moeda por conta bancária e transferência com moeda em cada ponta (Wise multimoeda).
- Data de disponibilidade por recebimento: o fixo é dado como recebido às 6h do dia mesmo sem depósito (`entradas.js` `confirmado = agora >= ts`).
- Dinheiro de terceiros dentro das minhas contas (ex.: valor recebido para repassar).
- Foto das semanas fechadas.
- Uma única função de saldo usada por todas as páginas.

## 8. Regras e cálculos duplicados

| Regra | Implementações | Diferença |
|---|---|---|
| Saldo de um banco | `gastos.saldoDoBanco` / `saldoContaAtual` (só gastos) · `saldo.saldoAtual` (tudo) · `protecao.baseDaConta` (mais novo entre banco e Savia) | Três resultados possíveis para a mesma conta |
| Dinheiro do ciclo por conta | `caixa.caixaDaSemana` (conta o previsto variável não confirmado como "entra": R3 mostra `wj:200` sem confirmar) · `saldo.movimentos` (só o confirmado) | O "entra" por conta difere do saldo |
| O que está comprometido | `caixa.dinheiroDaSemana.agendado` (por ciclo) · `saldo.saindoDaConta` (todos os ciclos, por banco) · `protecao.automaticosDaSemana` | Comprometido do ciclo ≠ comprometido no banco |
| Tolerância de valor | `integracao/movimentos.js`, `conciliacao.js` e `regras.js` (cada um com a sua cópia de `igualValor`/`tolerancia`) | Mesma regra copiada; risco de divergir |
| Conta padrão | `gastos.CONTA = "citibank"` (`gastos.js:39`); `bancos.js:4`; `saldo.base` usa `saldoConta` para esse id | **[F] Id de banco fixo no código**, contra a regra do `CLAUDE.md` ("nada fixo no código") |
| Migração de caso pessoal | `config.js:93` `migrar` procura o item "mãe" por expressão regular | **[F]** Regra de uma usuária dentro do motor universal |

## 9. Problemas de integridade financeira

| # | Problema | Gravidade | Evidência |
|---|---|---|---|
| F1 | Pagamento processando que o banco já debitou é descontado de novo (pela Plaid ou pelo "Atualizar saldo" manual) | **Alta**: o Disponível fica menor do que é; parece que falta dinheiro | `protecao.protecaoDaConta` desconta `saindoDaConta` da base escolhida; `jaNoBanco` só vale para pagamento vindo da integração. (R5-4a: 300 em vez de 900; R5-4b: 300) |
| F2 | "Saiu da conta" tocado depois de "Atualizar saldo" desconta o pagamento depois da base: duplicação **permanente** no saldo calculado | **Alta** | `pages/hoje.js:708, 852` chamam `confirmarSaida(state, iso, id)` sem data (vale `Date.now()`); `saldo.movimentos` usa `saiuEm`. (R5-5: 300 em vez de 900.) Pela conciliação, com a data do banco, fica correto (R5-5') |
| F3 | Entrada variável confirmada à mão depois de "Atualizar saldo" é somada de novo | **Alta**: o saldo fica maior do que é | `entradas.confirmar` grava `ts = Date.now()`; `saldo.movimentos` soma o que tem `ts > base`. (R3: 400 em vez de 200) |
| F4 | A Hoje soma o "livre" de todas as contas: uma conta negativa é escondida pela sobra de outra | Média: pode haver pagamento devolvido com o "total" positivo | `protecao.disponivelParaUsar` `soma((c)=>c.livre)`; `hojeResumo.bancoLinhaHtml` mostra só o total (R6) |
| F5 | Gastos não reduzem o "Resta do pagamento" | Média: o ciclo mostra dinheiro que já foi gasto | `caixa.dinheiroDaSemana` não lê `gastos` (R8: 1.100 → 1.100) |
| F6 | Entrada fixa vira "recebida" às 6h do dia mesmo sem depósito | Média: o saldo calculado sobe antes de o dinheiro cair | `entradas.entradasDaSemana`: `confirmado = x.confirmado !== false && agora >= ts` |
| F7 | Contas, Evoluir e Hoje usam saldos diferentes | Média: confunde e gera decisões diferentes por página | Seção 5 (R5 "Contas × Hoje": 1.500 × 300) |
| F8 | Transferência registrada à mão não é reconhecida quando o banco conectado mostra a outra ponta; a tela oferece "É outra entrada" e "É reembolso" | Média: escolher uma entrada duplica o dinheiro | (R7: o crédito vira `remessa_internacional · confirmar`, sem opção "já registrei esta transferência"); `conferirMovimentos.js:213` |
| F9 | Contas bancárias e transferências sem moeda; o total soma moedas diferentes | Média, para contas Wise multimoeda | (R3, R7); `bancos.js` não tem `moeda` |
| F10 | Semanas fechadas são recalculadas a partir da configuração atual | Média: mudar um valor ou uma reserva muda o que passou de um ciclo para o outro | `plan.buildWeekRaw` não lê `fechadas`; `fechadas` guarda só a hora |
| H1 | Saldo da Plaid "mais novo" que, na verdade, é antigo | **[H]** | O Citibank não manda `last_updated_datetime`; `em` = quando a Savia **recebeu** o saldo (`saldo_obtido_em`). Uma sincronização sem movimento novo pode trazer um saldo velho com hora nova e passar por cima de um "Atualizar saldo" manual mais correto (`baseDaConta`) |
| H2 | Edição do mesmo pagamento em dois aparelhos gera um registro misturado | **[H]** | `mesclar.js` junta objetos campo a campo (ex.: `agendado` de um aparelho e `processando` do outro) |

## 10. Problemas reproduzidos com dados fictícios

Saída de `node tests/auditoria/financial_core.repro.mjs`: **29 passos, 9 problemas**.

**Cenário 5 — $1.500 no Banco C, pagamento de $600 para um cartão:**

| Etapa | Contas (`saldoAtual`) | Hoje (`livre`) | Ciclo (`agendado`) | Correto? |
|---|---|---|---|---|
| Registro como processando | 1.500 | 900 | 600 | ✓ |
| Plaid ainda mostra 1.500 | 1.500 | 900 | 600 | ✓ |
| Banco debitou (Plaid 900), Savia ainda processando | 1.500 | **300** | 600 | ✗ (F1, F7) |
| "Atualizar saldo" manual 900, ainda processando | 900 | **300** | 600 | ✗ (F1) |
| Depois disso, "Saiu da conta" na Hoje | **300** | 300 | — | ✗ (F2) |
| Confirmação pela conciliação, com a data do banco | 900 | 900 | — | ✓ |
| Manual 1.500 com processando | 1.500 | 900 | — | ✓ (não volta para o livre) |
| Devolvido enquanto processava | 1.500 | 1.500 | — | ✓ |
| Dois processando (600 + 250) | 1.500 | 650 | — | ✓ |

Respostas às perguntas da seção 5 do pedido:
- **Os $600 ficam comprometidos na hora?** Sim, no ciclo e no Disponível.
- **A atualização manual devolve o dinheiro ao Disponível?** Não.
- **A Plaid pode sobrescrever?** Sim. O saldo mais novo vira a base, e é isso que causa o F1.
- **A confirmação do banco desconta de novo?** Não pela conciliação. Sim pelo botão manual depois de uma conferência (F2).
- **E se o pagamento for devolvido?** O dinheiro volta ao Disponível.
- **Vários processando ao mesmo tempo?** Funciona: os valores se somam.

**Cenário 6 — Banco C 100, Wise R 500, Wise J 300, pagamento de $400 pelo Banco C:**
- A folha de pagamento avisa "Risco de devolução" (`semSaldo: true`, faltariam 300).
- Depois de registrado, a Hoje mostra **Disponível 500** (900 − 400), sem dizer que falta no Banco C (F4).
- O plano do ciclo não olha banco nenhum.

**Cenários 2 e 3 — entradas por banco:**
- O destino está certo: Operations no Banco C, Extra R na Wise R, Extra J na Wise J.
- Um valor diferente do previsto (280 no lugar de 300) entra certo.
- Confirmar depois de conferir duplica (F3).
- Conta bancária sem moeda (F9).

**Cenário 7 — transferência Wise R → Banco C (500 saem, 495 chegam):**
- O lançamento manual está certo: a taxa de 5 fica implícita na diferença.
- O depósito visto pelo Banco C conectado vira a pergunta "dinheiro do exterior: de onde veio?", sem ligação com a transferência já registrada (F8).

**Cenário 8 — Zelle de $45 fora do plano:**
- O saldo calculado cai para 1.455 ✓.
- O "Resta" do ciclo continua igual (F5).

**Sintomas vistos na carteira real (só observação, sem valores):**
- Contas e Hoje mostravam números diferentes para o mesmo banco (F7).
- O saldo do banco conectado era de muitas horas antes, "sem hora do banco" (H1).
- Gastos registrados não mudavam o "Ainda resta" (F5).
- Uma Zelle para uma conta da própria titular aparecia como "gasto sem conta correspondente". Isso confirma o risco de duplicar se for registrada como gasto e a transferência também tiver sido lançada (F8).

## 11. Limitações técnicas da Plaid (com o que a Savia faz hoje)

- **[F] Frequência.** A Plaid confere transações novas **de uma a quatro vezes por dia**, dependendo do banco, e avisa pelo webhook `SYNC_UPDATES_AVAILABLE`. ([Plaid Transactions](https://plaid.com/docs/transactions/))
  - A Savia trata esse aviso e os outros códigos de transações em `logica.ts` `processarWebhook`.
  - Avisos que chegam durante uma sincronização em curso não se perdem (`sync_pendentes`, 0018).
- **[F] O saldo vem do cache.**
  - `/accounts/get` é grátis, mas devolve o saldo da última atualização. Com Transactions, esse saldo atualiza "cerca de uma vez por dia". ([Plaid Accounts](https://plaid.com/docs/api/accounts/))
  - O saldo em tempo real (`/accounts/balance/get`) é cobrado por chamada. ([Plaid Balance](https://plaid.com/docs/balance/))
  - Na Savia:
    - **"Atualizar agora"** chama `sincronizar`, que usa `/transactions/sync` e `/accounts/get`. **Não força o banco** e não tem custo extra (`logica.ts:440-487`, `salvarContas(…, agora=false)`).
    - **"Saldo agora"** usa `/accounts/balance/get`, a chamada paga (`logica.ts:406`).
    - `/transactions/refresh` está bloqueado fora do Sandbox (`supabase/pacotes/banco.js:65` `SO_SANDBOX`).
- **[F] Hora do saldo.** O Citibank não informa `last_updated_datetime`. A Savia mostra "recebido há X · sem hora do banco" e marca "pode estar desatualizado" depois de 24 h (`protecao.HORAS_BANCO`, 0018).
  - Consequência: a Savia **não sabe** quando o banco atualizou o saldo (H1).
- **[F] Pendente × confirmada.**
  - Uma pendente ligada a um pagamento do plano vira processando.
  - A confirmada herda a ligação automaticamente (`movimentos.js` `pagamento_confirmado` com `por: "heranca"`).
  - Uma pendente que some do banco nunca muda nada sozinha (`estadoPagamento.aposRemocaoPendente`).
- **[F] Saldo disponível já desconta as pendentes,** segundo a documentação da Plaid sobre `available`. Por isso, um pagamento processando lançado à mão que já está pendente no banco é descontado duas vezes (F1).
- **[F] Limites atuais.**
  - Somente leitura, uma conexão (o Citibank), só para a dona.
  - Conciliação só sugere e pede confirmação; nada automático além da herança de uma ligação já confirmada.
  - Contas não conectadas (Wise, Chase) não aparecem: transferências entre elas e o Citibank sempre têm só uma ponta visível.

## 12. Resultados dos testes existentes (rodados em 25/12/2026, Chromium local)

| Suíte | Resultado |
|---|---|
| `tests/*.test.mjs` (24 arquivos) | **359 ok, 0 falhas** |
| UI hoje · pe003 · pe004_hoje · pe004_nav · saldo · b5 · b51 · fase3 · fase5 · rotas · acessibilidade | 36 · 37 · 106 · 99 · 18 · 17 · 17 · 40 · 31 · 44 · 62 → todas passam |
| UI `pagamentos` | 1 falha: "data futura (próximo pagamento): fica agendado" |
| UI `fase4` | 1 falha: "meu dinheiro: bancos, entradas…" |
| UI `redesign` | 1 falha: "gasto salvo aparece na lista" |

Sobre as três falhas de UI:
- **[F]** Elas também acontecem na `main` sem nenhuma mudança.
- **[H]** Dependem da data: os testes não fixam o relógio, e 25/12 é dia de pagamento no cenário.

Testes que não rodaram:
- `supabase/functions/_bank/*.test.ts`: não há Deno neste ambiente.
- RLS (`tests/rls/rodar.sh`): precisa da pilha local do Supabase.
- Os dois rodaram nas etapas B5, B6 e 002 (ver `BANK_CONNECT.md` §20–§29).

## 13. Lacunas de cobertura dos testes

- Nenhum teste combina **"Atualizar saldo" com processando** (F1, F2) nem **confirmar entrada depois de conferir** (F3).
- Nenhum teste compara **as mesmas contas em páginas diferentes** (Contas × Hoje × Evoluir).
- Nenhum teste de **liquidez por banco** com uma conta negativa e outra positiva (F4).
- Nenhum teste de **gasto × Resta do ciclo** (F5).
- Nenhum teste de **semana fechada** depois de mudar a configuração (F10).
- Nenhum teste de **moeda por conta** ou transferência entre moedas (F9).
- Nenhum teste da **conciliação com transferência manual já registrada** (F8).
- Testes de UI com **data real**: três falham conforme o dia (seção 12).

## 14. Recomendações, por prioridade

**P0 — integridade. Corrigir antes de qualquer nova tela.**

1. **[R] Uma data só para "quando saiu".**
   - `confirmarSaida` na Hoje deveria pedir a data, ou usar a data do pagamento, e nunca `Date.now()` quando já existe uma conferência depois dela.
   - Quando há conferência entre o registro e a confirmação, perguntar "o saldo que você digitou já mostrava esse pagamento?". Resolve o F2.
   - Mesma regra para `entradas.confirmar`: a hora da entrada é a do depósito, não a do toque. Resolve o F3.
2. **[R] Conferência que reconhece o processando.**
   - Ao "Atualizar saldo" ou "Usar o saldo do banco" com pagamentos processando naquela conta, perguntar quais já aparecem no banco e confirmar esses com a data certa. Resolve o F1.
   - Isso reaproveita `confirmarSaida` e `saindoDaConta`; não é preciso reconstruir nada.
3. **[R] Uma função de saldo por conta para todas as páginas.**
   - Promover `protecao.baseDaConta` e `protecaoDaConta` a fonte única.
   - Contas, Evoluir e Hoje passam a ler dela.
   - Aposentar `gastos.saldoDoBanco`. Resolve o F7.

**P1 — mostrar a verdade por banco.**

4. **[R]** Na Hoje, nunca compensar uma conta com outra: mostrar "falta X no Banco C" em "Precisa de atenção" quando o `livre` de uma conta for negativo. Os dados já existem (`protecaoDaConta.livre`). Resolve o F4.
5. **[R]** Gastos do ciclo entram no "Resta". É preciso decidir se viram "saiu" ou se descontam do grupo Vida, para não contar duas vezes com o orçamento semanal. Resolve o F5.
6. **[R]** Entrada fixa "prevista" até o depósito quando a conta de destino está conectada, ou até ser confirmada. Resolve o F6.

**P2 — modelo.**

7. **[R]** Moeda em `bancos[]` e nas duas pontas de `transferencias[]` (`saiu`/`moedaSaiu`, `chegou`/`moedaChegou`), usando as cotações de `cambio.js`. Resolve o F9.
8. **[R]** Conciliação: um crédito ou débito que bate com uma transferência manual (valor ±1%, ±4 dias, conta certa) vira "já registrado". Resolve o F8.
9. **[R]** Plano por banco: cada conta do ciclo com o banco de onde sai, para responder "consigo pagar?" e "o que transferir?". É evolução de `allocate`, não substituição.
10. **[R]** Foto da semana ao fechar (itens, coberturas, o que passou para o ciclo seguinte), para que mudanças de configuração não reescrevam o passado. Resolve o F10.
11. **[R]** Tirar do motor os casos pessoais e os ids fixos (`CONTA = "citibank"`, `migrar` "mãe"), com migração de dados reexecutável.
12. **[R]** Fixar o relógio nos três testes de UI que dependem da data.

**Não recomendado:** reconstruir a conciliação, as devoluções, a sincronização ou a integração com a Plaid. Elas estão completas, testadas e isoladas. Os problemas estão na **costura** entre elas: datas de confirmação, a fonte do saldo e o plano consolidado.

## 15. Riscos e dependências de uma evolução do Financial Core

- **Dados existentes.**
  - Os registros de `pagos` com `saiuEm = hora do toque` (F2) e `renda[iso].entradas.ts` (F3) já podem estar duplicados em carteiras reais.
  - Qualquer correção precisa de diagnóstico por carteira, sem reescrever nada sozinha: a dona decide registro por registro.
  - Isso segue as regras "não alterar dados reais sem autorização" e "migrações reexecutáveis".
- **Semanas fechadas.** Introduzir a foto da semana muda o que o motor considera passado. Exige um teste de regressão sobre carteiras fictícias longas (6 meses ou mais).
- **Plaid.**
  - O saldo em cache e a falta de hora do Citibank (H1) limitam qualquer "saldo real".
  - O saldo em tempo real tem custo e exige autorização da dona.
- **Sincronização.** Mudar a forma dos registros (moeda, foto) precisa ser compatível com a mesclagem de 3 vias e com aparelhos que ainda rodam a versão antiga (`mesclar.js`, `legado.js`).
- **Ordem sugerida:** P0 (1–3), depois P1 (4–6), depois P2 (7–12). Cada etapa em uma branch, com testes novos da seção 13 antes do código.

---

*Fontes externas: [Plaid — Introduction to Transactions](https://plaid.com/docs/transactions/), [Plaid — Accounts](https://plaid.com/docs/api/accounts/), [Plaid — Balance](https://plaid.com/docs/balance/).*
