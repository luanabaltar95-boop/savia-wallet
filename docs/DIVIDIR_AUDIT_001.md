# SAVIA DIVIDIR 001 — Auditoria

Data: 26/12/2026 · Versão auditada: `main` em `9de28a3` (PR #35 publicado) e, para o Financial Core, a branch do PR #34 (`financial-core-001-3`, `7ee16d4`).
Escopo: só investigação, testes com dados fictícios e documentação. Nada do app, do motor financeiro, do banco ou dos dados reais foi alterado.

Legenda usada no documento:
- **[F] Fato verificado**: lido no código ou reproduzido em teste (com o arquivo e a função, ou o cenário).
- **[H] Hipótese**: provável, mas não reproduzida.
- **[R] Recomendação**.

Reprodução:
- `node tests/auditoria/dividir_001.repro.mjs [--fc <worktree do PR #34>]`: cenários de cálculo e de integração (JSON).
- `python3 tests/auditoria/dividir_001_telas.py`: navegação e capturas no modo demonstração (`/tmp/dividir-audit/`).
- Para o PR #34: `node tests/fc001_3.test.mjs` na própria branch (cenário de $200 dividido).

---

## Matriz

| Funcionalidade | Existe | Parcial | Ausente | Problema | Complexidade |
|---|:-:|:-:|:-:|---|---|
| Contatos sem conta (agenda) | ✓ | | | Remover contato deixa dívidas e pagamentos órfãos, e ele continua nos grupos | Baixa |
| Vincular contato a um @ | | ✓ | | Ao vincular, as dívidas perdem total, quem pagou, divisão e data; o envio não é idempotente | Média |
| Convidar por e-mail | | | ✓ | E-mail é só guardado; vínculo exige conexão por @ | Alta (servidor) |
| Carteira com uma pessoa (+ Despesa, Acertar) | ✓ | | | Não há edição; só apagar | Média |
| Contas divididas recorrentes | ✓ | | | Acumulam dívida toda semana/mês até hoje, pagas ou não; só existe "meio a meio, eu paguei" | Média |
| Conta "Só uma vez" | ✓ | | | Vira dívida; não aparece na aba Contas onde foi criada | Baixa |
| Grupos (criar, renomear, participantes) | ✓ | | | Só locais; não aparecem para os outros participantes | Alta (banco + RLS) |
| Ícone, imagem ou cor do grupo | | | ✓ | Só a inicial do nome | Baixa |
| Arquivar, restaurar e encerrar grupo | | | ✓ | Só apagar (definitivo, leva despesas e acertos) | Média |
| Moeda por grupo/despesa | | ✓ | | Só "Nova conta dividida" tem moeda; despesas de grupo e de contato usam a moeda da carteira | Média |
| Editar despesa | | ✓ | | Só contas recorrentes têm edição; dívidas, despesas de grupo e pagamentos só apagam | Média |
| Igual entre todos / entre selecionados | ✓ | | | — | — |
| Valores individuais | ✓ | | | — | — |
| Porcentagem / cotas | | | ✓ | — | Baixa (motor) |
| Uma pessoa paga tudo por outra | ✓ | | | Contato: "um deve tudo"; grupo: dividir só com a outra pessoa | — |
| Vários pagadores na mesma despesa | | | ✓ | `pagou` é um id só | Média |
| Despesa da qual eu não participo | ✓ | | | Só em grupo | — |
| Simplificação de dívidas | ✓ | | | Sempre ligada (não opcional) | — |
| Acerto parcial | ✓ | | | — | — |
| Saldo consolidado por pessoa | | | ✓ | Resumo ignora grupos; pode dizer "Te devem" quando, somando tudo, eu devo | Média |
| Histórico/atividades e alterações | | | ✓ | Não há registro de quem mudou o quê | Média |
| Integração com banco/orçamento | | ✓ | | Na versão publicada, Dividir não mexe em saldo, orçamento nem Hoje | Alta |
| Colaboração em tempo real | | ✓ | | Só contato vinculado (tabela `wallet_compartilhados`); grupos não | Alta |
| Categoria, banco/cartão, observação, comprovante | | | ✓ | — | Média |

---

## 1. Arquitetura atual

### 1.1 Arquivos
| Camada | Arquivo | Papel |
|---|---|---|
| Página | `js/pages/dividir.js` (489 linhas) | Roteia `/dividir`, abas Acertos/Contas/A receber, folhas (pagar, despesa, conta, contato, nova conta), resumo |
| Página | `js/pages/dividirCarteira.js` | Carteira com uma pessoa (`/dividir/p-<id>` e `/dividir/u-<userId>`), folha "+ Despesa" |
| Página | `js/pages/dividirGrupo.js` | Lista "Minhas carteiras", página do grupo (`/dividir/g-<id>`), folhas e ações do grupo |
| Página | `js/pages/receber.js` | Aba "A receber" (módulo separado, `seed.receber` + `state.recebimentos`) |
| Regras | `js/core/divisao.js` | Contas divididas, ocorrências, livro publicado, cartões de pessoa, extrato, pagamentos |
| Regras | `js/core/despesas.js` | Despesa com uma pessoa (meio a meio, um deve tudo, valores) |
| Regras | `js/core/grupos.js` | Grupos: participantes, partes, saldos, "quem paga quem" |
| Regras | `js/core/contatos.js` | Agenda: validar, criar, editar contato |
| Regras | `js/core/rede.js` + `js/core/backend.js` | Conexões e itens compartilhados no Supabase |
| Regras | `js/core/receber.js` | A receber: quanto falta, recebido por semana |
| Banco | `supabase/migrations/0006_conexoes.sql`, `0008_divisao.sql`, `0009_seguranca_conexoes.sql` | `wallet_conexoes`, `wallet_compartilhados`, RLS |

### 1.2 Modelos de dados [F]
| Onde | Entidade | Campos principais | Vive em |
|---|---|---|---|
| `state.pessoas` | Contato | `id, nome, email?, userId?, inicio` | Carteira (JSON em `wallet_carteiras`) |
| `config.semanais[].compartilhado` | Conta semanal dividida | `valor, pessoa?` | Carteira |
| `config.compartilhadas` | Conta dividida mensal/trimestral/semanal | `nome, valor, freq, pessoa, desde, moeda?` | Carteira |
| `state.compart` | "Paguei sozinha" por ocorrência | `{semana|m:AAAA-MM: {contaId: "sozinha"}}` | Carteira |
| `state.dividasP` | Dívida/despesa com contato sem vínculo | `pessoa, tipo (me_deve/eu_devo), nome, valor, data, total?, pagou?, divisao?, minha?` | Carteira |
| `state.pagDivisao` | Acerto com contato sem vínculo | `pessoa, dir (recebi/paguei), valor, data` | Carteira |
| `state.grupos` | Grupo | `id, nome, participantes[], criado` | Carteira |
| `state.despesasGrupo` | Despesa de grupo | `grupo, nome, total, data, pagou, entre[], partes?` | Carteira |
| `state.acertosGrupo` | Acerto de grupo | `grupo, de, para, valor, data` | Carteira |
| `seed.receber` / `state.recebimentos` | A receber | `nome, valor, previsto` / `receberId, valor, data` | Carteira |
| `wallet_conexoes` | Conexão entre usuários | `de, para, status (pendente/aceita)` | Supabase |
| `wallet_compartilhados` | Item compartilhado | `dono, com, tipo (conta/me_deve/eu_devo/divisao), nome, valor, freq, pagamentos[], dados` | Supabase |

### 1.3 O que compartilha estrutura e o que é independente [F]
- **Mesma estrutura (o "extrato da pessoa", `divisao.extrato`):**
  - contas divididas recorrentes;
  - dívidas/despesas com contato (`dividasP`, ou `me_deve`/`eu_devo` no Supabase);
  - acertos individuais (`pagDivisao`, ou `pagamentos[]` do item);
  - o "livro" publicado para um contato vinculado (`tipo: divisao`).
  - O resumo "Você deve / Te devem" e a lista de Acertos somam só isso.
- **Independentes:**
  - **Grupos** (`grupos`, `despesasGrupo`, `acertosGrupo`): saldo próprio, acertos próprios, sem ligação com o extrato da pessoa.
  - **A receber** (`receber`/`recebimentos`): outro módulo, ligado ao plano (o recebido entra na renda da semana e no saldo da conta principal).
- **Três caminhos para lançar "alguém me deve":**
  1. "Nova conta dividida › Só uma vez";
  2. "+ Despesa" na carteira da pessoa;
  3. "+ Despesa" num grupo.
  - Os dois primeiros caem no mesmo lugar; o terceiro, não.
  - Fora do Dividir há ainda "A receber" e, no PR #34, o gasto com `minhaParte`.

## 2. Diagrama de entidades

```mermaid
erDiagram
  CARTEIRA ||--o{ PESSOA : "state.pessoas"
  CARTEIRA ||--o{ GRUPO : "state.grupos"
  GRUPO }o--o{ PESSOA : "participantes[]"
  GRUPO ||--o{ DESPESA_GRUPO : "despesasGrupo.grupo"
  GRUPO ||--o{ ACERTO_GRUPO : "acertosGrupo.grupo"
  PESSOA ||--o{ DIVIDA_P : "dividasP.pessoa (sem vínculo)"
  PESSOA ||--o{ PAG_DIVISAO : "pagDivisao.pessoa (sem vínculo)"
  PESSOA ||--o{ CONTA_DIVIDIDA : "compartilhadas.pessoa"
  PESSOA |o--o| USUARIO : "userId (vínculo)"
  USUARIO ||--o{ CONEXAO : "wallet_conexoes"
  USUARIO ||--o{ COMPARTILHADO : "wallet_compartilhados (dono/com)"
  COMPARTILHADO ||--o{ PAGAMENTO : "pagamentos[] (jsonb)"
  CARTEIRA ||--o{ RECEBER : "config.receber + recebimentos (módulo à parte)"
```

- Contato sem vínculo: dívidas e acertos ficam na carteira (`dividasP`, `pagDivisao`).
- Contato vinculado: ficam em `wallet_compartilhados`.
- Grupo: sempre na carteira, mesmo com participantes vinculados.

## 3. Regras de cálculo [F]

### 3.1 Contato (`despesas.calcularDespesa`)
- Centavos inteiros.
- **Meio a meio:** minha parte = metade arredondada para baixo; a outra pessoa fica com o resto (40,21 → 20,10 + 20,11).
- **Um deve tudo:** quem não pagou fica com tudo.
- **Valores:** eu informo a minha parte, e a outra = total − minha.
- **O que entra no saldo:** só a parte de quem não pagou (`me_deve` ou `eu_devo`).

### 3.2 Contas divididas recorrentes (`divisao.ocorrencias`)
- Para cada semana (ou mês/trimestre) entre `desde` e hoje, a conta gera uma ocorrência. Cada ocorrência vale metade do total, a menos que seja marcada "paguei sozinha".
- **Cenário:** conta semanal de $20 há 8 semanas → 9 ocorrências → saldo de $90 a receber.
- **[F] Limites:**
  - assume sempre "eu paguei";
  - divide sempre em 50/50.

### 3.3 Grupo (`grupos.js`)
- Saldo de cada participante = o que pagou − as suas partes ± acertos (em centavos).
- **Partes iguais:** o centavo que sobra vai para os outros, do fim da lista para o começo. Cenário: 100 ÷ 3 → eu 33,33, B 33,33, C 33,34.
- **Valores:** as partes precisam somar o total.
- **Quem paga quem (`quemPagaQuem`):** guloso, maior devedor com maior credor. Está sempre ligado.
- **Total da carteira:** soma dos totais.
- **Minha parte:** soma das minhas partes.

### 3.4 Cenário obrigatório A/B/C [F]
- O grupo sempre me inclui, então A = eu.

| Participante | Pagou | Sua parte | Saldo líquido |
|---|---:|---:|---:|
| A (eu) | $300 | $150 | **+$150** |
| B | $90 | $150 | **−$60** |
| C | $60 | $150 | **−$90** |

- **Sugestão do sistema:** C → A $90 e B → A $60. Confere com o esperado; só a ordem é outra.
- **Acerto parcial** (B paga $30 a A): sobra B → A $30 e C → A $90. [F]
- **Cancelamento** (apagar a alimentação de B depois do acerto parcial):
  - o acerto de $30 continua;
  - saldos: A +150, B −90, C −60;
  - sugestão: B → A $90 e C → A $60;
  - o resultado é aritmeticamente correto. [F]
- **Edição:** não existe função de edição em `grupos.js` nem em `despesas.js`. Hoje é preciso apagar e lançar de novo. [F]
- **Despesa sem mim** (C paga $60 só para B): B −120 e C −30, e eu continuo +150. [F]
- **Exemplo em que "a parte" é diferente de "o que pagou":** sim, mas a tela só mostra "Minha parte". O "quanto paguei" e o "quanto consumi" de cada participante não aparecem. [F]

## 4. Fluxos de navegação [F]

- **Entrada:** Contas › Dividir (`/dividir`). Também existe a rota antiga `#compartilhado` → `dividir`.
- **Abas:** Acertos (`/dividir/`), Contas (`/dividir/contas`) e A receber (`/dividir/receber`). São links que criam uma entrada no histórico a cada troca.
- **Carteira de uma pessoa:** tocar na pessoa abre `/dividir/p-<id>`. Contato novo abre a carteira dele direto.
- **Grupo:** tocar abre `/dividir/g-<id>`.
- **Cadastros:** são folhas (bottom sheets) sem rota própria:
  - despesa, participante, acerto, nova conta, contato, nova carteira.
- **"← Dividir":**
  - é um link (`pushState`), não "voltar". Entrar num grupo e tocar "← Dividir" soma 2 entradas no histórico;
  - o botão Voltar do navegador depois disso leva de volta para o grupo, num vaivém;
  - medido em `dividir_001_telas.py`: `voltar_empilha_historico: 2`, e o Voltar leva a `/dividir/g-…`.
- **Rolagem:** toda navegação chama `scrollTo(0, 0)` (`app.js`, `navegou`). Ao voltar, a lista não fica onde estava.
- **Títulos repetidos:**
  - o `h1` "Dividir" fica no topo, e logo abaixo "← Dividir";
  - na carteira, o nome aparece de novo no cartão.
- **Endereço com barra no fim:**
  - abrir ou recarregar `/dividir/` (barra no fim) dava 404 do servidor;
  - a correção está no PR #36, não publicado;
  - dentro do app não acontece, porque o clique é interceptado.
- **Safari/PWA [H]:**
  - a navegação é a mesma, via History API;
  - na PWA instalada não há botão de voltar do navegador. O único caminho é "← Dividir", que empilha histórico;
  - o gesto de voltar do iOS (deslizar da borda) passa pelo `popstate` e repete o vaivém acima;
  - não testado em aparelho.
- **Caminhos duplicados [F]:**
  - "Nova conta dividida" aparece em Acertos e em Contas;
  - "+ Despesa" aparece na lista de Acertos e na carteira da pessoa;
  - "Recebi/Paguei" aparece na lista e "Acertar" na carteira, abrindo a mesma folha;
  - a "Só uma vez" criada pela aba Contas não aparece na aba Contas.

## 5. Funcionalidades existentes não usadas pela interface [F]
- `contatos.editarContato`: usada. `divisao.dividaDeUmaVez`: substituída por `calcularDespesa` e não é mais chamada.
- `wallet_compartilhados.tipo = "conta"`: aceito pelo banco desde a 0006, sem uso atual (ficou da primeira versão).
- `wallet_compartilhados` permite `update` de `tipo, nome, valor, freq, dados` pelos dois lados (dono e com). A interface só atualiza `pagamentos` e `dados`, mas o banco já permitiria editar valor e nome de um item compartilhado. É a base técnica para uma "edição colaborativa", que hoje não tem tela.
- `contato.email`: guardado e editável, sem nenhum uso (não convida, não procura conta).
- `G.removerParticipante`: usado (×). `G.renomearGrupo`: usado.

## 6. Problemas de integridade financeira

| # | Problema | Evidência | Nível |
|---|---|---|---|
| I1 | **Resumo de Acertos ignora grupos.** Com uma dívida direta de +$50 e −$100 num grupo, o resumo diz "Te devem $50"; consolidado, eu devo $50. | `repro: grupoVsIndividual` (individual 50, grupo −100); captura 07 (resumo "Te devem $100" × grupo "Você recebe $150") | [F] decisão do ADR-039, mas o efeito na tela é enganoso |
| I2 | **Acerto individual não quita dívida de grupo.** "Recebi $50" zera o individual e o grupo continua −100. | `repro: depoisDeRecebi50` | [F] por desenho; não há saldo por pessoa somando os dois |
| I3 | **Conta recorrente acumula sozinha.** Cada semana desde `desde` vira meia conta a receber, mesmo sem pagamento real; só "paguei sozinha" por ocorrência desfaz. | `repro: recorrente` (9 semanas → $90) | [F] |
| I4 | **Remover contato deixa órfãos.** Dívidas e pagamentos continuam no estado (somem da tela), o contato continua participante dos grupos e a despesa do grupo segue contando (aparece como "alguém"). | `repro: removerContato` | [F] |
| I5 | **Vincular perde detalhe e data.** As dívidas locais vão para o Supabase com `dados: {}` (sem total/quem pagou/divisão/minha parte) e com a data de criação no lugar da data da despesa. O envio é em laço sem checar o que já foi: se falhar no meio, uma nova tentativa duplica as já enviadas. | `dividir.js` vincular (linhas 451–467) | [F] código; duplicação [H] |
| I6 | **Mesma despesa pode ser lançada em dois lugares.** "Só uma vez", carteira da pessoa e grupo não se conhecem; nada avisa duplicidade. | Estrutura (§1.3) | [H] risco de uso |
| I7 | **Item compartilhado editável pelos dois lados no banco.** A política de `update` permite que o "com" mude `valor`/`tipo` de uma dívida criada pelo "dono", sem histórico. | `0006` + `0009` (grant de colunas) | [F] política; não reproduzido em banco |
| I8 | **Apagar grupo é definitivo** e leva despesas e acertos; não há lixeira. | `dividirGrupo.js` rmgrupo | [F] |
| I9 | **Moeda:** despesa de grupo e de contato grava o número na moeda da carteira sem campo de moeda; uma despesa em outra moeda é registrada com o número errado se o usuário digitar o valor estrangeiro. | Formulários (§4) | [F] campos; erro de uso [H] |

## 7. Problemas de experiência do usuário [F, capturas em 390 px]

- **Links sublinhados:** "← Dividir", "renomear", "Participante", "apagar" (um por linha), "Apagar esta carteira", "Editar contato", "Remover …". Contagem na página do grupo: 7 (medido).
- **Valores quebrando linha:**
  - no histórico do grupo, o detalhe ("$300,00 · eu paguei · dividido entre todos (3) · minha parte $100,00") ocupa 3–4 linhas;
  - o "apagar" sublinhado fica embaixo do valor.
- **Hierarquia:**
  - no topo do grupo, três números do mesmo tamanho (Total, Minha parte, Você recebe);
  - o saldo, que é o que importa, não se destaca.
- **Repetições:**
  - `h1` "Dividir" + "← Dividir" + nome no cartão;
  - "Nova conta dividida" e "Novo contato" em duas abas;
  - na lista, "Recebi" e "+ Despesa" ao lado de cada pessoa.
- **Botões:**
  - "+ Despesa" ocupa a largura toda no grupo e no contato;
  - "Acertar" fica pequeno ao lado de cada linha de "quem paga quem";
  - "Nova carteira" fica como botão claro dentro do cartão.
- **Cadastro de despesa de grupo:**
  - 7 campos visíveis: o que foi, total, quem pagou, 3 chips "dividir com", como, quando (9 controles contados);
  - o mínimo para lançar é 4 ações: abrir, nome, valor, Adicionar;
  - o teclado numérico abre no valor; não há sugestão de nome nem valor rápido.
- **Edição:** não existe para despesas de grupo, de contato nem para pagamentos. O caminho é apagar e lançar de novo.
- **Ações por linha:** "apagar" é um link de texto em cada linha; não há deslizar para editar ou excluir.
- **A receber × Te devem:** a aba "A receber" diz "Nada a receber por aqui" enquanto o resumo, logo acima, mostra "Te devem $100". São coisas diferentes com nomes parecidos.
- **Quem pagou × quem deve:** no grupo está claro ("Pessoa C → Eu $90"). Na lista de despesas, o sinal (+/−) mostra o efeito no meu saldo, não o valor da despesa. Funciona, mas não é óbvio.

Capturas (dados fictícios; enviadas na conversa, não versionadas):
- `00_contas` e `01_acertos_vazio`;
- `02_carteira_contato_vazia` e `03_folha_despesa_contato`;
- `04_folha_nova_carteira`;
- `05_folha_despesa_grupo` e `05b_folha_despesa_valores`;
- `06_carteira_grupo` e `07_acertos_com_grupo`;
- `08_aba_contas` e `09_folha_nova_conta_dividida`;
- `10_aba_a_receber`;
- `11_carteira_contato_com_despesa` e `12_folha_acertar`.

## 8. Compatibilidade com o Financial Core

### 8.1 Versão publicada (`main`) [F]
- **Nada no Dividir mexe no dinheiro.** Estas entidades não são lidas por `caixa`, `plan`, `saldo` nem Hoje:
  - `dividasP`, `pagDivisao`, `grupos`, `despesasGrupo`, `acertosGrupo`.
- **A única ligação** é a conta semanal marcada como compartilhada: o plano reserva só a minha metade (`plan.baseItems`).
- **Cenário $200, eu pago, meio a meio** (banco começa em $1.000):

| Situação | Saldo do banco | Saldo com a pessoa |
|---|---:|---:|
| Só a despesa no Dividir | 1.000 (a saída não aparece) | +100 |
| + gasto de $200 lançado à mão em Gastos | 800 | +100 |
| + "Recebi $100" no Dividir | **800** (o reembolso não entra) | 0 |
| + recebimento de $100 por "A receber" | 900 | (não ligado ao Dividir) |

- Na versão publicada o gasto entra inteiro ($200) na categoria; o gasto não tem campo de "minha parte".
- **Inverso** (a outra pessoa paga $100 só meu):
  - saldo com ela −100;
  - nenhum gasto é registrado, então o orçamento não vê o meu consumo.

### 8.2 PR #34 (`financial-core-001-3`) [F, `tests/fc001_3.test.mjs`]
- **O que já funciona:** gasto com `minhaParte`:
  - banco −200;
  - minha despesa 100;
  - 100 a receber (`aReceberDeOutros`);
  - o livre não aumenta.
- **Reembolso:** como entrada avulsa ou crédito conciliado, o dinheiro volta uma vez.
- **Lacuna:** o "a receber" do gasto continua depois do reembolso. Não existe a marca "reembolso confirmado".
- **[F] Não há ligação entre `gasto.minhaParte` (PR #34) e as dívidas do Dividir.** O mesmo jantar lançado nos dois cria dois "a receber" independentes (risco I6).

### 8.3 Distinções pedidas

| Distinção | Hoje | Onde deveria morar |
|---|---|---|
| Saída bancária $200 | só se o gasto for lançado em Gastos | Gasto/conciliação (Financial Core) |
| Minha despesa $100 | só no PR #34 (`minhaParte`) | Orçamento (Financial Core) |
| Direito de receber $100 | Dividir **ou** `aReceberDeOutros` (PR #34), sem ligação | Uma fonte só |
| Reembolso $100 | "Recebi" no Dividir (não mexe no banco) **ou** entrada/conciliação (mexe), sem ligação | Acerto ligado à entrada/conciliação |

- **[H] Conciliação bancária:** uma transferência recebida da outra pessoa (ex.: Zelle) seria conciliada como entrada comum. Nada a liga ao acerto do Dividir.

## 9. Sincronização e colaboração [F]

| Pergunta | Contato vinculado (`wallet_compartilhados`) | Contato sem vínculo | Grupo |
|---|---|---|---|
| Onde fica | Supabase | Minha carteira | Minha carteira |
| Quem vê | Eu e a pessoa (RLS `auth.uid() in (dono, com)`) | Só eu | Só eu |
| Quem adiciona | Os dois (cada um cria itens seus; precisa de conexão aceita) | Só eu | Só eu |
| Quem edita | Os dois podem atualizar `nome, valor, tipo, freq, pagamentos, dados` (política) | Só eu | Só eu |
| Quem apaga | Só o dono do item | Só eu | Só eu |
| Conflitos | Último que grava vence, por item; `pagamentos` é um array regravado inteiro (dois acertos ao mesmo tempo podem se sobrescrever) [H] | Mesclagem da carteira por id (`mesclar.js`) | Mesclagem por id |
| Histórico de alterações | Não há | Não há | Não há |
| Pessoa cria conta depois | Vincular manda as dívidas locais (perde detalhe, §6 I5) | — | Grupo não é compartilhado |

- **Colaborativo de fato:** só dívidas, acertos e o "livro" das contas recorrentes com contatos vinculados.
- **Só na minha carteira:** grupos, contatos sem vínculo e A receber.
- **Contatos:** o e-mail do contato não procura contas, por segurança: o navegador nunca resolve @ ↔ e-mail.

## 10. Resultado dos testes

| Cenário | Resultado |
|---|---|
| A/B/C 300/90/60 | ✓ saldos +150/−60/−90; sugestão B→A 60, C→A 90 |
| Acerto parcial | ✓ |
| Cancelamento depois de acerto | ✓ aritmética; acerto permanece |
| Edição | ✗ não existe |
| Despesa sem mim | ✓ |
| Centavos (100 ÷ 3; 40,21 ÷ 2) | ✓ somam o total |
| Grupo × individual | ✗ resumo não consolida (I1, I2) |
| $200 dividido (publicado) | ✗ banco e orçamento não refletem; reembolso pelo Dividir não volta ao banco |
| $200 dividido (PR #34) | ✓ banco/minha parte/a receber; ✗ "a receber" não baixa após reembolso |
| Inverso | ✗ meu consumo não chega ao orçamento |
| Recorrente | ⚠ acumula até hoje sem confirmação |
| Remover contato | ✗ órfãos (I4) |
| Navegação | ⚠ "← Dividir" empilha histórico; rolagem não volta; 7 links sublinhados no grupo |
| Suítes existentes | `tests/*.test.mjs` e `tests/ui/dividir.test.py` (48) passam na `main` |

## 11. Comparativo funcional com o Splitwise

Fonte: central de ajuda e página da App Store do Splitwise (links no fim). Comparação funcional, não visual.

| Tema | Splitwise | Savia hoje |
|---|---|---|
| Grupos e amigos | Grupos e também despesas avulsas com um amigo, sem grupo | Grupos e carteira por contato ✓ |
| Saldo por pessoa | Mostra o total com uma pessoa somando grupos e despesas avulsas | Não consolida (I1) |
| Métodos | Igual, valores exatos, porcentagem e cotas | Igual, valores, um deve tudo; sem % e cotas |
| Vários pagadores | Sim | Não |
| Recorrentes | Semanal, quinzenal, mensal, anual | Semanal, mensal, trimestral (só 50/50) |
| Simplificar dívidas | Configuração do grupo, desligada por padrão; reorganiza quem paga quem mantendo os totais | Sempre ligada |
| Atividades e histórico | Feed de atividades e histórico de edição por despesa; restauração de grupos e despesas apagados | Não há |
| Edição | Editar despesa | Só apagar |
| Pessoas sem conta | Convite por e-mail/telefone; pelo site dá para adicionar só com o nome | Contato só com nome ✓; sem convite |
| Remover participante | Só com saldo zero (ou dívidas pagas) | Só sem despesas |
| Moedas | Várias moedas e conversão | Só em "Nova conta dividida" |
| Extras | Categorias, comentários, comprovantes, exportar CSV | Não há |

- **Oportunidade Savia:** o que o Splitwise não tem é a ligação com o banco, o orçamento e o "livre". A despesa compartilhada pode virar saída bancária + minha parte + a receber + reembolso conciliado (§8.3).

## 12. Recomendações por prioridade e banco de dados

### P0 — integridade (antes do redesenho)
1. **Saldo por pessoa consolidado:** individual + grupos, com o detalhe por origem. O resumo de Acertos usa esse número. [R] (I1, I2)
2. **Remover contato** só com saldo zero, ou oferecer "arquivar". Nunca deixar órfãos. [R] (I4)
3. **Vincular:**
   - levar `total/pagou/divisao/minha/data` em `dados`;
   - tornar o envio idempotente (marcar cada dívida enviada). [R] (I5)
4. **Edição de despesa e de acerto** (grupo e contato):
   - recalcular os saldos;
   - manter os acertos já feitos;
   - registrar a alteração. [R]

### P1 — modelo único e Financial Core
5. **Uma entidade "Despesa compartilhada"** para todos os casos (contato = grupo de 2). Campos:
   - total e moeda;
   - pagadores e participantes, com o método de divisão;
   - partes;
   - data, categoria, banco/cartão, nota;
   - link para o gasto ou a transação.
   - Os três caminhos de hoje passam a gravar nela. [R]
6. **Ligação com o Financial Core (sobre o PR #34):**
   - eu paguei → gasto (saída do banco) com `minhaParte`;
   - a outra pagou → minha parte entra no orçamento, sem saída bancária;
   - acerto recebido → entrada/conciliação, ligada à dívida. Isso fecha a lacuna do `aReceberDeOutros`. [R]
7. **Contas recorrentes:** gerar a ocorrência como despesa com quem pagou, em vez de acumular "a receber" automaticamente. [R] (I3)

### P2 — experiência (base para o redesenho Grupos · Pessoas · Atividades)
8. Botão voltar no cabeçalho com `history.back()` quando a origem é interna, e restaurar a rolagem. [R]
9. Remover links sublinhados:
   - ações por linha em menu ou ao deslizar;
   - "apagar" com desfazer. [R]
10. Histórico compacto por data:
   - uma linha (nome · quem pagou) e o valor à direita;
   - o detalhe ao tocar. [R]
11. "+ Despesa" rápido: valor primeiro, depois quem pagou e com quem, com padrões do grupo. [R]
12. Ícone ou cor do grupo; arquivar e restaurar; moeda do grupo. [R]
13. Porcentagem e cotas; vários pagadores. [R]
14. Simplificar dívidas como opção do grupo, com "ver dívidas originais". [R]

### Banco de dados (nada executado)
- **Sem migração:** P0.2, P0.3, P0.4 (para contatos sem vínculo e grupos locais), P2.8–P2.11.
- **Com migração** (P1 e grupos compartilhados):
  - tabelas `wallet_grupos`, `wallet_grupo_membros`, `wallet_despesas`, `wallet_despesa_partes`, `wallet_acertos` e `wallet_atividades`;
  - RLS por membro do grupo, com teste de isolamento (`docs/SECURITY.md`);
  - convite por e-mail feito no servidor, sem revelar se o e-mail tem conta;
  - restringir a edição de `wallet_compartilhados` por coluna e por autor (I7);
  - trocar `pagamentos jsonb` por linhas, para evitar sobrescrita.

---

## Fontes (benchmark)
- Splitwise — Can I split an expense by percentages? https://splitwise.uservoice.com/knowledgebase/articles/77463-can-i-split-an-expense-by-percentages
- Splitwise — What does the "simplify debts" setting do? https://splitwise.uservoice.com/knowledgebase/articles/107220-what-does-the-simplify-debts-setting-do
- Splitwise — My dashboard balances are different than my group: https://splitwise.uservoice.com/knowledgebase/articles/746853-my-dashboard-balances-are-different-than-my-group
- Splitwise — How do I remove a person from a group? https://splitwise.uservoice.com/knowledgebase/articles/177468-how-do-i-remove-a-person-from-a-group
- Splitwise — Help, my balances are wrong! https://splitwise.uservoice.com/knowledgebase/articles/425486-help-my-balances-are-wrong
- Splitwise na App Store (lista de recursos): https://apps.apple.com/us/app/splitwise/id458023433
