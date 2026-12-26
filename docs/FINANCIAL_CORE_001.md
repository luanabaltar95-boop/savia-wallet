# Financial Core 001 — uma fonte confiável de informações financeiras

Branch `financial-core-001`, a partir de `main` em `85a96ba`. Base: `docs/FINANCIAL_CORE_AUDIT.md`.

**Etapas:**

| Etapa | O que é | Situação |
|---|---|---|
| FC-001.1 | Arquitetura e contrato | Feita (25/12) |
| FC-001.2 | Correção de integridade + F5 | **Feita (25–26/12)**, em PR de rascunho, sem merge e sem publicação |
| FC-001.3 | Validação e diagnóstico das carteiras existentes | Aguarda aprovação |

**Regras desta etapa:**
- Só dados fictícios e ambiente de desenvolvimento.
- Nada do app mudou de comportamento.
- Nenhum dado real, permissão, RLS ou integração foi tocado.
- Nada foi publicado.

---

## FC-001.1 — Preparação

### Mudanças depois do commit auditado
Nenhuma. `git log 85a96ba..origin/main` está vazio. A auditoria (`docs/FINANCIAL_CORE_AUDIT.md` e `tests/auditoria/financial_core.repro.mjs`) entrou nesta branch.

### Testes antes de qualquer mudança (linha de base, 25/12/2026)

| Suíte | Resultado |
|---|---|
| `tests/*.test.mjs` (24 arquivos) | 359 ok, 0 falhas |
| UI hoje · pe003 · pe004_hoje · pe004_nav · saldo · b5 · b51 · fase3 · fase5 · rotas · acessibilidade | 36 · 37 · 106 · 99 · 18 · 17 · 17 · 40 · 31 · 44 · 62, todos ok |
| UI `pagamentos` · `fase4` · `redesign` | 1 falha cada. Dependiam do dia em que rodavam (25/12 é dia de pagamento no cenário) |
| UI `producao_indisponivel` | Não roda neste ambiente: a rede recusa o domínio simulado. Não depende da data |

### Relógio fixado
- Novo `tests/ui/relogio.py`, com a função `fixar_relogio(contexto, quando)`.
- A página começa sempre em **23/12/2026, 15h (Nova York)**, e o tempo continua andando a partir daí. Assim, ids feitos com `Date.now()` não se repetem e recarregar a página não faz o relógio voltar.
- Aplicado em `pagamentos`, `fase4`, `redesign`, `b5`, `b51`, `fase5`, `pe004_nav` e `rotas`.
- `saldo` usa o contexto da `hoje`, que já tinha relógio. `hoje`, `pe003`, `pe004_hoje`, `fase3` e `acessibilidade` já usavam `clock.set_fixed_time`.

| Suíte, depois | Resultado |
|---|---|
| `pagamentos` | **32 ok** (antes 1 falha) |
| `fase4` | **31 ok** (antes 1 falha) |
| `redesign` | **29 ok** (antes 1 falha) |
| `b5` · `b51` · `fase5` · `pe004_nav` · `rotas` · `saldo` · `acessibilidade` | 17 · 17 · 31 · 99 · 44 · 18 · 62, todos ok |

### Testes de regressão: `tests/fc001_regressao.test.mjs`
- Cada caso descreve o comportamento **correto** (o contrato abaixo), com dados fictícios e relógio controlado (`comRelogio`).
- Os casos que o motor atual ainda não cumpre estão marcados `conhecido: "FC-001.2"`:
  - aparecem como `CONHECIDO` e não quebram a suíte;
  - se um deles passar, o teste falha com `DESTRAVADO`, para a marca ser retirada conscientemente;
  - `FC001_ESTRITO=1` faz os conhecidos falharem também.

**Resultado inicial: 15 ok, 22 conhecidos, 0 falhas.**

| Grupo | Casos que já passam | Conhecidos (corrigir na FC-001.2) |
|---|---|---|
| F1, processando | ainda 1.500 → 900 · pendente vinda da integração · conferir 1.500 continua protegido · parcial · devolvido · fora de ordem · conciliação repetida | pendente manual já no disponível da Plaid · banco debitou (transação sem conciliar) · saldo mudou sem prova (incertos) · "Atualizar saldo" com "Sim, já aparece" · dois processando, um debitado |
| F2, confirmar saída | sem conferência no meio: confirma como hoje | pedir resposta · "Sim" · "Não" · "Não tenho certeza" |
| F3, entradas | conciliação com a data do depósito | pedir resposta · "Sim" (200, nunca 400) · "Não" (aguardando) · entrada dividida entre bancos |
| F6, previsão | compatibilidade com ciclos antigos | aguardando no dia · antecipado · atrasado · parcial |
| F7, mesma referência | — | Contas = Hoje |
| F4, falta por banco | aviso antes de registrar | falta depois de registrar, sem compensar entre bancos |
| H1, Plaid sem hora | banco com hora vence · saldo velho fica de fora | saldo sem hora não passa por cima do manual |
| H2, mesclagem | pagamentos diferentes ficam | anterior × processando · evidência do banco × toque |
| Semanas fechadas | registros intactos | — |

---

## H1 — investigação (reproduzida)

**[F]** Na `protecao.baseDaConta`, o saldo do banco usa `em = saldoEm || saldoObtidoEm || ultimaSync` (`pages/hojeResumo.js` `extDoBanco`).
- O Citibank não manda a hora do banco, então `em` é a hora em que a **Savia recebeu** o saldo.
- Uma sincronização sem movimento novo, uma hora depois de um "Atualizar saldo" manual, vence o manual. O pedido de conferir (`confirmar`) só aparece quando a diferença é menor que 1 h.
- Teste: `H1 · conferido à mão às 15h…`, resultado `fonte banco, confirmar false`.

**[F]** A Plaid atualiza o cache de uma a quatro vezes por dia, conforme o banco. O `/accounts/get` (grátis) devolve o saldo da última atualização.
- **"Atualizar agora"** chama `/transactions/sync` + `/accounts/get` (`supabase/functions/_bank/logica.ts` `sincronizar`). **Não força o banco a atualizar** e não custa.
- **"Saldo agora"** usa `/accounts/balance/get`, que é **pago por chamada** (`logica.ts:406`). Não muda nada nesta etapa.

## H2 — investigação (reproduzida)

**[F]** `core/mesclar.js` junta registros campo a campo. Com um pagamento:
1. **"Já tinha pago" num aparelho × "processando" no outro, no mesmo item.** O resultado é `{anterior:true, agendado:true, processando:true}`, um registro **inválido**:
   - `estadoPagamento` diz "processando";
   - `caixa` ignora o registro, por ser `anterior`;
   - `protecao` desconta o valor como "vai sair".
2. **Toque "Saiu da conta" num aparelho × conciliação no outro.** `saiuEm` entra em conflito e vence o aparelho que grava (a hora do toque), não a data do banco. Isso é uma porta para o F2.
3. **Pagamentos diferentes no mesmo ciclo** juntam certo por id.

---

## FC-001.1 — Arquitetura proposta

### Princípio
- Uma camada **lê** os registros que já existem (`pagos`, `renda`, `gastos`, `transferencias`, `devolucoes`, `conferencias`, `bancos`, dados da Plaid) e devolve **uma foto financeira**.
- Toda página lê a mesma foto.
- Nada é gravado pela camada.
- Os registros continuam nos mesmos lugares: conciliação, devoluções, semanas fechadas e sincronização não mudam de formato.

### Reaproveitamento (o que fica, o que muda)

| Peça atual | Decisão | Por quê |
|---|---|---|
| `saldo.movimentos` | **Vira a base** de `financeiro/registros.js`: mesma lista, com as datas do novo modelo e um id estável por movimento | Já junta todos os registros por conta; o erro está só em *quando* cada um conta |
| `saldo.saldoAtual`, `conferir`, `transferir` | Ficam, mas passam a delegar à camada. `conferir` ganha respostas opcionais (`refletidos`) | Mesmas assinaturas para quem já chama |
| `protecao.baseDaConta` | **Não é promovida como está.** A escolha da referência passa a usar os critérios de confiabilidade abaixo (H1) | Hoje usa a hora de recebimento como se fosse a hora do banco |
| `protecao.protecaoDaConta` / `disponivelParaUsar` / `impactoDoPagamento` | Ficam como fachada da camada (mesmos nomes e saídas, mais `incertos`, `faltas`, `qualidade`) | Hoje, Contas e a folha de pagamento já usam |
| `caixa.dinheiroDaSemana` | Fica como o **ciclo** da camada; `recebido` passa a vir da situação da entrada (F6) | Fonte única do resumo da Hoje (ADR-033) |
| `estadoPagamento`, `devolucoes`, `conciliar`, `integracao/*` | Ficam. A camada usa as transações do banco só como **evidência** (mesma tolerância e janela da conciliação) | Já testados; idempotentes |
| `mesclar` | Fica, com uma regra para o registro de pagamento (H2) | A sincronização não é trocada |

### Módulos novos (`js/financeiro/`, ES modules puros)

```
financeiro/
  datas.js        modelo de datas e "quando conta no saldo"
  registros.js    movimentos normalizados por conta (a partir de saldo.movimentos)
  referencias.js  saldo do banco × conferido: confiabilidade e escolha
  conta.js        foto de uma conta: referência, calculado, comprometido, disponível, incertos
  ciclo.js        foto do ciclo (a partir de caixa.dinheiroDaSemana)
  index.js        fotoFinanceira(seed, state, { agora, banco, week }) — com cache por estado
```

### Contrato: `fotoFinanceira(seed, state, { agora, banco, week })`

`banco` é `ctx.bank.dados`, ou nada quando não há conexão.

**Por conta:**
```js
{
  id, nome, tipo, moeda: null,             // moeda: FC-002 (F9)
  banco: {                                  // saldo informado pelo banco (ou null)
    valor, tipo: "disponivel" | "atual",
    atualizadoEm,                           // hora do BANCO, quando informada; senão null
    recebidoEm,                             // quando a Savia recebeu
    fonte: "sincronizacao" | "tempo_real",
  },
  conferido: { valor, em, id } | null,      // último "Atualizar saldo" manual
  referencia: { de: "banco" | "conferido", valor, em, confianca: "alta" | "media" | "baixa", motivos: [] },
  calculado,                                // referência + movimentos NÃO refletidos nela
  entradas: { confirmadas, previstas },     // nesta conta, no ciclo aberto
  pagamentos: { confirmados, processando: [...], agendados: [...] },
  comprometido,                             // processando/agendados não refletidos + automáticos
  reservado,                                // reserva da conta
  disponivel,                               // estimado: calculado − comprometido − reservado (pode ser < 0)
  falta,                                    // max(0, −disponivel)
  qualidade: "ok" | "estimado" | "desatualizado" | "incompleto" | "desconhecido",
  incertos: [{ tipo: "pagamento" | "entrada", iso, id, valor, pergunta }],
}
```

**Total:**
```js
{
  disponivel,                  // soma do que sobra onde sobra (nunca compensa falta)
  faltas: [{ id, nome, falta }],
  nosBancos,
  comprometido, reservado,
  fora: [...],                 // desconhecido/desatualizado
  qualidade,
}
```

**Ciclo:** `{ previsto, aguardando, recebido, saiu, processando, agendado, reservado, resta, … }`, com a mesma semântica do `dinheiroDaSemana` de hoje, mais a situação das entradas.

**Quem lê:**

| Página | O que lê |
|---|---|
| **Hoje** | Resumo: `ciclo`. Linha do banco: `total.disponivel` + `faltas`. Precisa de atenção: `faltas` e `incertos` |
| **Contas** | `referencia.valor` + origem por conta; detalhe da proteção |
| **Planejar** | `ciclo` (hoje já usa o plano) + `faltas` para avisar |
| **Evoluir** | Objetivos usam `referencia.valor` no lugar de `saldoAtual` (`goals/engine.js`, `recursos.js`, `modelo.js`) |

Os números continuam diferentes onde os conceitos são diferentes (saldo do banco, disponível, resto do ciclo), mas vêm dos mesmos registros.

### Modelo de datas (F2, F3)

Todo movimento passa a ter estas datas. Os campos que já existem são reaproveitados, e tudo é opcional para os registros antigos.

| Data | O que é | Pagamento (`pagos`) | Entrada (`renda[iso].entradas`) |
|---|---|---|---|
| `data` | Dia em que a operação aconteceu | `data` (já existe) | dia da entrada / `x.data` (novo, opcional) |
| `registradoEm` | Quando contei para a Savia | `registradoEm` / `ts` | `registradoEm` (novo) |
| `bancoEm` | Quando o banco confirmou | `saiuEm` (só com evidência ou resposta) | `ts` vindo da conciliação |
| `conciliadoEm` | Quando foi ligado a uma transação | `conciliacoes[].ts` | `conciliacoes[].ts` |
| `refletido` | Resposta por conferência | `refletido: { [cf-id]: "sim" \| "nao" \| "incerto" }` (novo) | idem; para entrada dividida, por conta |

**Regra:** a hora do toque nunca vira a data efetiva. Hoje, `confirmarSaida` usa `Date.now()` e `entradas.confirmar` usa `ts = Date.now()`.

### Quando um movimento está refletido numa referência

Esta é a regra central para F1, F2 e F3, aplicada nesta ordem:

1. **Resposta explícita.** `refletido[ref.id]` igual a "sim" ou "nao" vale.
2. **Evidência do banco.**
   - A referência é do banco e a transação ligada ao movimento (ou uma candidata com a mesma regra da conciliação: conta, ±1 % ou US$ 1, janela de dias) está nos dados entregues.
   - Saldo **disponível**: a pendente ou a confirmada já está refletida.
   - Saldo **atual**: só a confirmada está refletida.
3. **Datas.**
   - Operação **e** registro antes da referência: refletido. É a regra de hoje, mas com a data da operação.
   - Operação antes e registro depois: **incerto**. É exatamente o F2 e o F3.
4. **Senão:** não refletido.

**Incerto nunca muda registro.**
- Fica em `incertos`, com a pergunta para a pessoa.
- Até a resposta, o cálculo é **conservador**:
  - pagamento conta como comprometido, para proteger o dinheiro;
  - entrada **não** soma, para não mostrar dinheiro que pode não existir.
- A qualidade da conta vira "estimado".

**Perguntas (texto curto, em primeira pessoa):**
- "Esse pagamento já aparece no saldo que você informou?" → **Sim, já aparece** · **Não, ainda vai sair** · **Não tenho certeza**
- "Essa entrada já aparece no saldo que você informou?" → as mesmas três.

**API (FC-001.2):**
- `confirmarSaida(state, iso, id, opcoes?)`
  - Com uma conferência entre o registro e agora, sem resposta: `{ perguntar: true, conferencia }`.
  - "sim": `saiuEm` igual ao momento da conferência − 1 ms.
  - "nao": continua processando.
  - "incerto": `conferir: true`.
  - Com um número no 4º argumento (conciliação, data do banco): igual a hoje.
- `entradas.confirmar(…, opcoes?)`: mesma lógica.
- `saldo.conferir(state, b, valor, { refletidos })`: ao atualizar o saldo, a Savia pergunta antes quais pagamentos processando daquela conta já aparecem.

### F1 — processando × referência
- **Comprometido** = processando e agendados **não refletidos** na referência + automáticos do ciclo.
- Quando o pagamento está refletido (pela evidência ou pela resposta), o comprometido dele é 0. Isso não depende da origem do registro (hoje só a `origem.fonte === "integracao"` era reconhecida).
- O saldo mudou e nenhuma evidência liga a mudança a um pagamento: **não presume**. O pagamento vai para `incertos`, com "O pagamento X já saiu?".

**Cenário obrigatório:**

| Momento | Saldo bancário | Comprometido | Disponível |
|---|---|---|---|
| Registro | 1.500 | 600 | 900 |
| Banco confirma (transação ou resposta) | 900 | 0 | 900 |

### F3 e F6 — entradas
- `entradasDaSemana` ganha `situacao`:

  | Situação | Quando |
  |---|---|
  | `previsto` | Antes do dia |
  | `aguardando` | O dia chegou e nada foi confirmado |
  | `parcial` | Recebido menos que o previsto, confirmado como parte |
  | `recebido` | Confirmado |

- `confirmado` deixa de nascer sozinho às 6h para a entrada fixa.
- A confirmação antecipada passa a valer (hoje, uma entrada fixa confirmada antes do dia era ignorada).
- **Conta conectada:** a conciliação de sempre confirma, com a data do depósito.
- **Conta não conectada:** confirmação manual simples, com a pergunta de "refletido" se houver conferência no meio.
- **Compatibilidade:** `config.fc001Desde`, gravado uma vez (reexecutável: só se ainda não existir). Ciclos antes dessa data continuam com a regra antiga, para os saldos já conferidos não mudarem sozinhos.
  - Proposta: começar no **próximo ciclo** depois da publicação.
- O plano continua usando o **previsto** para distribuir. "Recebido" no resumo e no saldo passa a ser só o confirmado.

### H1 — critérios de confiabilidade da referência

| Situação | Referência | Confiança |
|---|---|---|
| Banco com `atualizadoEm` (hora do banco) | O mais novo entre `atualizadoEm` e o conferido | alta |
| Banco **sem** hora, recebido mais de 24 h depois da última conferência | Banco (a Plaid atualiza pelo menos uma vez por dia) | média |
| Banco **sem** hora, com transação de dia posterior ao da conferência nos dados | Banco | média |
| Banco **sem** hora e nenhuma das duas evidências | **Conferido**, mostrando os dois valores e "confira" | baixa (banco) |
| Recebido há mais de 24 h, ou conferido há mais de 7 dias | Desatualizado: fora do disponível, como hoje | — |

- O tipo do saldo do banco orienta a regra 2 da seção "Quando um movimento está refletido": o disponível já desconta as pendentes.
- Nunca substitui em silêncio um conferido confiável. Nunca restaura sozinho um saldo antigo.
- **Texto de "Atualizar agora"** (proposta): "Busco o que a Plaid já recebeu do banco. O banco atualiza de 1 a 4 vezes por dia: compras de hoje podem ainda não aparecer."
- Sem novas chamadas pagas.

### F4 — falta num banco específico
- O disponível total é a **soma do que sobra onde sobra**. Contas negativas não entram na soma: viram `faltas`.
- Exemplo do pedido (100 + 500 + 300, com 400 saindo do Banco C):
  - "Falta US$ 300 no Banco C para o que vai sair."
  - Disponível nas outras contas: 800.
- **Antes do registro:** o aviso da folha que já existe ("Risco de devolução…").
- **Depois do registro:** o mesmo texto em "Precisa de atenção", com o link para o banco.
- Planejar transferências fica para a FC-002.

### H2 — mesclagem de pagamentos
`mesclar` ganha um tratamento para `pagos.<ciclo>.<item>`:
- os campos de **estado** (`agendado`, `processando`, `anterior`, `reserva`, `saiuEm`, `transacoes`, `origem`) vêm **todos do mesmo lado**;
- vence a evidência do banco (`transacoes`/`origem` da integração); senão, o registro mais novo (`registradoEm`/`ts`); senão, este aparelho;
- os demais campos (valor, juros, nome) continuam campo a campo;
- o conflito é anotado, como já acontece.

Outras garantias:
- **Leitura defensiva:** um registro inválido que já exista (anterior + agendado) aparece como incerto, sem ser reescrito.
- **Ids estáveis:** os de hoje continuam (`pagos[iso][id]`, `cf-…`, `av-…`, `bk:<chave>`). O movimento normalizado ganha `pg:iso:id`, `en:iso:id:conta`, `g:id`, `tr:id:lado`, `dv:id`.
- **Idempotência:** a conciliação continua igual (chave da transação). As respostas de "refletido" são por id da conferência, então repetir não duplica.
- **Versões anteriores do app:** os campos novos são opcionais. Um aparelho antigo que regrave o registro com `{...p}` preserva os campos que não conhece. O risco restante está na seção Riscos.

### F5 — gastos e o restante do ciclo (proposta, sem implementar)

**Causa [F]:** `caixa.dinheiroDaSemana` não lê `gastos`. O orçamento da semana (grupo `vida`, ex.: Alimentação) já é coberto pelo plano. Somar todo gasto ao "saiu" contaria duas vezes o que estava no orçamento.

**Proposta:**
1. Cada item de orçamento da semana (`semanais`, grupo `vida`) ganha `categorias: ["alimentacao", …]`. É **dado** editado em Ajustes, não código.
2. Os gastos do ciclo (`gastosDaSemana`) se dividem em:
   - **do orçamento**: categoria ligada a um item `vida`;
   - **de uma reserva**: ligado a uma reserva ou pedido;
   - **fora do plano**: o resto.
3. Por item de orçamento:

   | Conceito | Cálculo |
   |---|---|
   | Planejado | Valor do item no ciclo (o plano já reserva) |
   | Gasto | Soma dos gastos ligados |
   | Restante da categoria | max(0, planejado − gasto) |
   | Excedente | max(0, gasto − planejado) |

4. Uma reserva usada para um gasto consome a reserva, não o restante.
5. **Resta do ciclo** = recebido − saiu − processando/agendado − reservado − **excedentes** − **gastos fora do plano**. Isto é o "ainda não comprometido".
6. Se o item de orçamento também foi marcado como pago (pagos), vale o **maior** entre pago e gasto, nunca a soma.

**Casos de teste (todos fictícios):**

| # | Situação | Resta antes | Resta depois |
|---|---|---|---|
| 1 | Orçamento Alimentação 150; gasto de 40 em alimentação | 1.000 | 1.000 (restante da categoria 110) |
| 2 | Mesmo orçamento; gastos de 180 | 1.000 | 970 (excedente 30) |
| 3 | Zelle de 45 sem categoria de orçamento | 1.000 | 955 |
| 4 | Gasto de 200 ligado a uma reserva de 300 | 1.000 | 1.000 (reserva restante 100) |
| 5 | Alimentação marcada como paga 150 + gastos 120 | 850 | 850 (vale 150) |
| 6 | Gasto no cartão de crédito | igual | igual (vira dívida do cartão, como hoje) |

Aguarda a sua escolha antes de qualquer mudança estrutural (item 9 do pedido).

---

---

## FC-001.2 — o que foi implementado

Aprovada em 25/12/2026, com as decisões:

| Decisão | Escolha |
|---|---|
| Nova regra de recebimentos | Próximo ciclo depois da publicação |
| F5 | Incluído nesta etapa, em módulo e commit separados |
| Dados reais | Não alterar |
| Publicação | Só depois da validação |

Seis commits na branch: camada central (1/4), datas e perguntas (2/4), mesclagem (3/4), telas (4/4) e F5.

### Arquitetura implementada (`js/financeiro/`)

| Arquivo | Responsabilidade |
|---|---|
| `fonteBanco.js` | Dados da Plaid ligados ao estado aberto (`vincularBanco`, `WeakMap` por estado). `app.js` vincula a cada desenho; Hoje, Contas, Planejar e Evoluir leem o mesmo saldo do banco sem passar `ctx`. `extDe` traz também os movimentos da conta, para servirem de evidência |
| `evidencia.js` | Mesma régua da conciliação (US$ 1 ou 1 %, janela de −3/+10 dias). `debitoQueMostra`: a transação ligada vale primeiro; uma transação explica um pagamento só |
| `referencia.js` | Banco × conferido com confiança `alta`/`media`/`baixa` e motivos (H1) |
| `conta.js` | Dinheiro por conta: comprometido só sem evidência (F1), `incertos`, `falta`, `qualidade`; total sem compensar faltas (F4); `saldoDeReferencia` (F7). `core/protecao.js` só reexporta os mesmos nomes |
| `orcamento.js` | F5: orçamento × gastos |
| `index.js` | Ponto de entrada da camada |

Mudanças em `core/`:
- `estadoPagamento.confirmarSaida`: opções sim/não/incerto, pergunta quando há conferência no meio, e o número continua sendo data conhecida.
- `saldo.conferir(…, { refletidos, naoRefletidos, incertos })`; entradas por parte com a hora de cada uma.
- `entradas`: `situacao`, `confirmar` com opções, `regraNova` (`state.fc001.desde`), confirmação antecipada.
- `caixa.dinheiroDaSemana.gastos` (F5).
- `bancos.saldoBanco` passou a ser a referência; o calculado ficou em `saldoCalculado`.
- `mesclar`: estado do pagamento como bloco (H2).
- Objetivos: `goals/*` leem `saldoDeReferencia`.

Telas:
- `components/perguntaSaldo.js` ("Esse pagamento/entrada já aparece no saldo que você informou?").
- `components/conferirSaldo.js`: ao atualizar o saldo, quais pagamentos em curso já aparecem.
- Hoje: avisos por banco (falta + sugestão de transferência sem executar; incertos com "Já saiu"/"Ainda não"); toast de falta depois de registrar.
- Entradas: "confirmar", "parcial".
- Bancos: texto do "Atualizar agora".
- Planejar: mostra a falta por banco.
- Gastos: quanto resta de cada orçamento.
- Ajustes: "Gastos que usam este orçamento".
- Estilos novos em `styles/savia-componentes.css`.

### Definições e fórmulas (sem sobreposição)

| Conceito | Fórmula | Onde |
|---|---|---|
| **Previsto** | Soma das entradas do ciclo (o que deve entrar) | `entradasDaSemana` / `rendaEfetiva` |
| **Recebido** | Previsto − a receber. A receber = entradas não confirmadas (a partir de `fc001.desde`, inclusive o fixo) | `dinheiroDaSemana.recebido` |
| **Saldo bancário** | Referência da conta: banco (com hora do banco ou com evidência de ser mais novo) ou conferido + movimentos registrados depois | `referenciaDaConta` |
| **Processando** | Pagamentos `agendado:true` da conta que a referência **não** mostra (evidência do banco). Sem evidência: continua aqui e, se o saldo caiu sem explicação, vira incerto | `protecaoDaConta.vaiSair` / `incertos` |
| **Reservado** | Reserva da conta (`bancos[].reserva`) + débitos automáticos do ciclo ainda não registrados (por banco). No ciclo: `pagos[..].reserva` | `protecaoDaConta.reserva`/`auto` · `dinheiroDaSemana.reservado` |
| **Restante do recebimento** | Recebido (ou previsto, antes de cair) − já pago − processando/agendado − reservado − **gastos do ciclo no débito ainda não em "já pago"** | `numerosDoCiclo.resta` |
| **Livre após planejamento** | Previsto − comprometido − planejado (`ciclo.distribuicao`) − **excedentes do orçamento no débito** − **gastos fora do plano no débito** (incluindo a parte de outras pessoas, até voltar) | `livreAposPlanejamento` |
| **Disponível por banco** | Referência − processando − automáticos − reserva (pode ser < 0 = **falta**). O total soma só o que sobra; faltas à parte | `protecaoDaConta.livre` / `disponivelParaUsar` |

Por que não há desconto duplo:
- Um pagamento processando conta como comprometido **ou** como já refletido no saldo, nunca as duas coisas.
- Um gasto no débito dentro do orçamento já estava no "planejado". Ele sai do restante do recebimento, mas **não** do livre.
- Um orçamento marcado como usado e os gastos da mesma categoria: vale o **maior** dos dois.
- Compra no cartão é dívida do cartão; o pagamento da fatura é o que sai do caixa.

### Comparativo antes × depois (`node tests/auditoria/fc001_antes_depois.mjs`)

| # | Cenário | Antes | Depois | Esperado |
|---|---|---|---|---|
| F1 | 1.500 − 600 processando; o banco já debitou e a transação chegou (Plaid 900) | 300 (auditoria R5-4a) | 900 | 900 |
| F1 | Mesmo saldo 900, mas SEM transação que prove o débito | 300, sem aviso | 300 protegido · incerto: "O pagamento de Cartão já saiu do banco?" | proteger e perguntar |
| F1 | 'Atualizar saldo' = 900 com o pagamento processando | 300 | 900 ("Já aparece") | 900 |
| F2 | Conferi 900 e depois toquei 'Saiu da conta' | 300 | 900 (perguntou: true; "Sim") | 900 |
| F3 | Saldo 0 → caiu 200 → atualizei 200 → confirmei a entrada | 400 | 200 ("Sim, já aparece") | 200 |
| F6 | Salário fixo no dia, sem confirmação nem depósito (saldo) | 1100 | 0 (aguardando) | 0 |
| F7 | Banco conectado (1.200, com hora do banco): Contas × Hoje | Contas 1500 · Hoje 1200 | Contas 1200 · Hoje 1200 | iguais |
| F4 | 100 + 500 + 300, pagamento de 400 pelo Banco C | 500 (falta escondida) | 800 · falta 300 no Banco C | falta 300 visível |
| H1 | Conferi 1.500 às 15h; Plaid sem hora às 16h mostra 1.350 | 1350 (banco vencia) | 1500 (savia, confira: true) | conferência |
| F5 | Recebi 1.100 e gastei 45 no débito (fora do plano): restante do recebimento | 1100 | 1055 | 1055 |

### Resultado por correção

| # | Situação | Como |
|---|---|---|
| F1 | ✅ | Evidência do banco (transação confirmada para saldo atual; pendente ou confirmada para saldo disponível); resposta "Já aparece" ao conferir; sem prova, protege e pergunta |
| F2 | ✅ | `confirmarSaida` pergunta quando há conferência entre o registro e agora; a resposta define `saiuEm` |
| F3 | ✅ | `confirmar` faz a mesma pergunta, por conta em entradas divididas; "Não tenho certeza" não soma |
| F4 | ✅ | `faltas` por banco; o total não compensa; aviso antes (folha) e depois (toast + Hoje + Planejar), com sugestão de transferência sem executar |
| F6 | ✅ | `situacao` previsto/aguardando/parcial/recebido; fixo só confirmado a partir de `fc001.desde` |
| F7 | ✅ | Contas (`saldoBanco`), Evoluir (`goals`), Planejar e Hoje usam `referenciaDaConta` |
| H1 | ✅ | Saldo do banco sem hora só vence com evidência (24 h depois, movimento de dia posterior ou registro vindo da integração depois da conferência) |
| H2 | ✅ | O estado do pagamento vem inteiro de um lado; a evidência do banco vence |
| F5 | ✅ | `orcamento.js`; exemplo obrigatório 1.500/1.000/100/400 → gasto 30 mantém 400; gasto 130 → 370 |

### Mudanças de regra (documentadas e justificadas)
1. **Resposta "Não" para entrada** quer dizer "entrou depois do saldo informado": a entrada é recebida e soma uma vez.
   - A FC-001.1 esperava "aguardando" para esse caso. Mas a pergunta só aparece quando *eu* confirmo que recebi, então "aguardando" contradizia a ação.
   - A dúvida continua coberta por "Não tenho certeza", que não soma.
   - Teste ajustado, com o motivo no próprio teste.
2. **H1 + evidência da integração.** O teste antigo `protecao.test.mjs` #2 (pendente vinda do banco) continua valendo sem mudar a expectativa: um registro criado pela integração depois da conferência conta como evidência de dado mais novo.
3. **Total do Disponível = soma do que sobra.** Antes, uma conta negativa era subtraída do total.
4. **Cenários de teste (não expectativas).**
   - Onde a data de corte fica guardada: `state.fc001.desde`, no mesmo padrão de `state.cicloContas`.
   - O cenário da entrada dividida: com a regra nova, em vez de transformar a entrada em "variável", que não tem divisão.

### Testes executados (26/12/2026, relógio controlado)

| Suíte | Resultado |
|---|---|
| Lógica anterior (24 arquivos) | **359 ok**, 0 falhas |
| `fc001_regressao` | **40 ok**: os 22 conhecidos resolvidos + os 15 que já passavam + 3 novos (H2 e "Não tenho certeza") |
| `f5_orcamento` | **12 ok**: exemplo obrigatório, 130, fora do plano, cartão, fatura, dividido, reembolso, alterar/apagar, usado + gasto, compatibilidade |
| `financeiro` | **11 ok**: processando em bancos diferentes, falta em dois bancos, saldos desatualizados, entrada dividida, atrasada, consistência Hoje/Contas/Planejar/Evoluir, **carteira fictícia de 26 ciclos** (saldo = livro-caixa independente, centavo por centavo; ciclos antigos intactos; foto em menos de 50 ms) |
| UI anteriores | hoje 36 · pe004_hoje 106 · pe003 37 · pagamentos 32 · saldo 18 · b5 17 · b51 17 · fase3 40 · fase4 31 · fase5 31 · redesign 29 · rotas 44 · pe004_nav 99 · acessibilidade 62: todas ok |
| UI `fc001` (nova) | **19 ok**: conferir com processando, pergunta do saldo, fechar sem mudar nada, falta por banco, regra nova das entradas, 320/390 px |

**Pendentes:**
- Funções do servidor (Deno) e RLS: o servidor não mudou e não há Deno nem Supabase local aqui.
- `producao_indisponivel`: a rede deste ambiente bloqueia o domínio simulado.
- Safari real.

### Impactos previstos nas carteiras existentes (sem ler nem alterar dados)
- **Ao abrir a nova versão,** grava-se uma vez `state.fc001 = { desde: <próximo ciclo> }`.
  - É o único dado novo, aditivo e reexecutável.
  - Apagar o campo volta à regra antiga.
  - Ciclos até lá, e todas as semanas fechadas, não mudam.
- **A partir de `fc001.desde`:**
  - o salário fixo aparece como "aguardando" até ser confirmado (pela conciliação, quando o depósito chega, ou à mão);
  - gastos no débito passam a reduzir o restante do recebimento.
- **Contas e Evoluir** passam a mostrar o mesmo saldo da Hoje. Onde o banco conectado é mais confiável que a conferência, o número de Contas muda. O "Calculado pela Savia" continua visível em Bancos.
- **Conta conectada sem hora do banco** (o caso do Citibank): se houver um "Atualizar saldo" recente e nenhum sinal de que a Plaid tem dado mais novo, a referência passa a ser o saldo conferido, com "confira".
- **Pagamentos processando que o banco já debitou:** deixam de ser descontados de novo assim que a transação chega nos movimentos.
- **Duplicações antigas** (F2, F3 já gravados) **não são corrigidas**. Elas ficam para o diagnóstico da FC-001.3.

### Migrações
Nenhuma migração SQL. Nenhum registro existente é reescrito. Os campos novos são todos opcionais:
- `fc001`;
- `refletido`;
- `conferir`;
- `tsPartes`;
- `registradoEm` em entradas;
- `categoriaGasto`;
- `minhaParte`.

Uma versão antiga do app ignora esses campos e preserva os que não conhece ao regravar com `{...p}`.

### Riscos restantes
1. **Aparelho com a versão antiga** depois da publicação: ainda confirma pela hora do toque. A mesclagem prefere a evidência do banco, mas uma confirmação antiga sem banco vale como antes.
2. **Saldo da Plaid sem hora:** o critério de 24 h é conservador, mas não é prova. A tela mostra "confira" com os dois valores.
3. **Evidência por valor e data** (sem ligação explícita): dois pagamentos iguais no mesmo dia podem trocar de transação entre si. O total fica certo; o nome no "incerto" pode ser o outro.
4. **F5:**
   - `minhaParte` ainda não tem campo na tela de gasto (o motor já aceita);
   - a página Gastos mantém o agrupamento antigo de período;
   - um gasto parcial em duas categorias precisa ser lançado como dois gastos.
5. **Ainda fora:** F8 (transferência já registrada × outra ponta no banco), F9 (moeda por conta) e F10 (foto da semana fechada). Ficam para a FC-002.

## Arquivos que a FC-001.2 modificou (plano da FC-001.1)

| Arquivo | Mudança |
|---|---|
| `js/financeiro/*.js` | **Novos**: a camada central |
| `js/core/saldo.js` | `movimentos` usa o modelo de datas; `conferir` aceita `refletidos` |
| `js/core/protecao.js` | Fachada da camada: referência com confiabilidade, refletido por evidência, `incertos`, `faltas`, `qualidade` |
| `js/core/estadoPagamento.js` | `confirmarSaida` com `opcoes` (pergunta, sim, não, incerto) |
| `js/core/entradas.js` | `situacao`, `confirmar` com `opcoes`, `fc001Desde`, confirmação antecipada |
| `js/core/caixa.js` | `recebido` pela situação das entradas |
| `js/core/bancos.js` | `saldoBanco` lê a referência da camada |
| `js/core/mesclar.js` | Estado do pagamento como bloco único (H2) |
| `js/pages/hoje.js`, `hojeResumo.js` | Folha "Esse pagamento já aparece…?", faltas e incertos em "Precisa de atenção", chamadas novas de `confirmarSaida` |
| `js/pages/entradasHoje.js` | Confirmar entrada com a pergunta |
| `js/pages/contas.js`, `bancosConectados.js` | Saldo e origem pela camada; "Usar o saldo do banco" pergunta pelos processando; texto do "Atualizar agora" |
| `js/pages/conferirMovimentos.js` | Chamada nova de `confirmarSaida` (com a data do banco) |
| `js/goals/engine.js`, `recursos.js`, `modelo.js`; `js/pages/home.js` | Evoluir lê a referência da camada |
| `js/core/pedidos.js` / `js/pages/planejar.js` | Lê o ciclo e as faltas da camada |
| `tests/fc001_regressao.test.mjs` | Retirar as marcas `conhecido`; novos `tests/financeiro.test.mjs` e um teste de UI de consistência entre páginas |

**Fora desta etapa:**
- Plaid (servidor), RLS, migrações SQL, contas compartilhadas, identidade visual e navegação.
- F8, F9 e F10 (transferência já registrada, moeda por conta, foto das semanas fechadas), previstos para a FC-002.

## Riscos

1. **Números da carteira real podem mudar ao publicar.**
   - Pela regra de confiabilidade (H1), uma conta pode passar a usar o conferido no lugar do banco.
   - Pela regra F1, o disponível sobe onde havia desconto duplo.
   - Mitigação: diagnóstico somente leitura (FC-001.3) antes, comparando a foto antiga com a nova por conta.
2. **Registros antigos já duplicados** (F2, F3) não são corrigidos sozinhos. O diagnóstico lista; a reparação só acontece com a sua aprovação, histórico e desfazer.
3. **`fc001Desde`**: começar no ciclo aberto mudaria o "recebido" de um ciclo em andamento. Por isso a proposta é o próximo ciclo.
4. **Retorno de `confirmarSaida`**: deixa de ser só booleano. Os 3 pontos que chamam a função sem data (`hoje.js:708`, `hoje.js:852`, `conferirMovimentos.js:354`) precisam mudar juntos. Os 2 da conciliação já passam a data do banco e não mudam.
5. **Aparelho com versão antiga** confirmando pagamentos pela hora do toque depois da publicação. Mitigação: a mesclagem prefere a evidência do banco e a leitura marca como incerto.
6. **Desempenho**: a foto é calculada a cada desenho. Mitigação: cache por estado (como `plan.buildWeek`) e invalidação nos mesmos pontos de hoje.
7. **F5**: ligar categorias a orçamentos depende da sua escolha. Até lá, a FC-001.2 não mexe no "Resta".

## O que aguarda aprovação
- Revisar o PR de rascunho da FC-001.2 (sem merge).
- Autorizar a **FC-001.3**: validação integrada e diagnóstico somente leitura das carteiras existentes (duplicações antigas de F2 e F3, processando já refletidos, conflitos banco × manual, transferências suspeitas), com motivo e confiança. Nenhuma correção automática.
