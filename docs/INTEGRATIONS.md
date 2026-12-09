# Integration Hub — integrações externas

> **Bancos dos EUA:** proposta concreta com a Plaid em `BANK_CONNECT.md` (ainda não implementada).
>
> **Status: só arquitetura.** Nenhuma integração existe, nenhum fornecedor foi escolhido ou contratado e nenhuma credencial foi pedida. Os nomes de instituições, bureaus e programas abaixo são **exemplos de interesse**, não integrações disponíveis, aprovadas ou confirmadas. A disponibilidade de cada API, o custo e as regras de cada país precisam ser verificados quando a etapa começar.

## 1. Objetivo
Permitir que, no futuro, contas, cartões, saúde de crédito e pontos/milhas cheguem de fontes externas **para as mesmas entidades** que a pessoa já cadastra à mão hoje (o Financial Core), sem reconstruir o Goal Engine, o plano nem as telas.

Regra de ouro: **integração alimenta entidade; não cria módulo paralelo.** Um cartão é um registro só, seja ele digitado, importado de extrato ou sincronizado.

## 2. Mercados e generalidade
- Mercados iniciais: **Estados Unidos** e **Brasil**. A arquitetura fica aberta a outros países.
- Nada fixo no código: país, moeda, idioma, banco, bureau e regras de crédito são **dados** (catálogos e atributos), não constantes.
- Uma mesma pessoa pode ter, ao mesmo tempo, contas, cartões, dívidas e programas em países diferentes. Cada entidade guarda o seu `pais` e a sua `moeda`.

## 3. Categorias
| # | Categoria (central em Ajustes) | Alimenta |
|---|---|---|
| 1 | Bancos e contas | contas bancárias, saldos, transações |
| 2 | Cartões de crédito | cartões, limites, faturas, transações, mínimos, juros |
| 3 | Investimentos | ativos (para patrimônio) |
| 4 | Saúde de crédito | relatórios de crédito (score, utilização, atrasos…) |
| 5 | Pontos e milhas | programas, saldos, expiração, transferências |
| 6 | Viagens e benefícios | benefícios de cartão, créditos anuais, salas VIP |
| 7 | Outros serviços | definido caso a caso |

### Exemplos de interesse (não são integrações disponíveis)
- **Bancos e cartões — EUA:** Capital One, Chase, Bank of America, Citi, American Express, outras.
- **Bancos e cartões — Brasil:** Nubank, Itaú, Bradesco, Banco Inter, Banco do Brasil, Santander, outras instituições participantes do Open Finance.
- **Crédito:** Credit Karma (EUA), Serasa (Brasil), outros bureaus e provedores autorizados. **Não presumir** que oferecem API pública ou acesso comercial aos dados das pessoas.
- **Pontos e viagens:** American Express Membership Rewards, Chase Ultimate Rewards, Capital One Miles, Livelo, Esfera, Smiles, LATAM Pass, Azul Fidelidade, Marriott Bonvoy, outros.

## 4. Camada de provedores (comum a todas as categorias)
Centraliza o que é igual em qualquer integração: conectar, consentir, autenticar, sincronizar, registrar e desconectar. **Não** obriga todos os serviços a usar o mesmo modelo financeiro: cada categoria tem o seu normalizador.

```
Provedor externo ──(API oficial / provedor autorizado)──▶ Conector (servidor)
      │                                                     │ tokens só aqui
      ▼                                                     ▼
 Consentimento ◀── pessoa autoriza escopos           Execução de sincronização
                                                            │ dados brutos (temporários)
                                                            ▼
                                             Normalizador da categoria
                                                            │ entidade + origem
                                                            ▼
                                   Reconciliação com o que já existe (vincular, não duplicar)
                                                            │
                                                            ▼
                         Financial Core (contas, cartões, transações, relatórios, programas)
                                                            │
                                     Goal Engine · Plano · Home · Recomendações
```

### Conceitos
| Conceito | O que representa |
|---|---|
| **Provedor** | quem fornece os dados (agregador, instituição, bureau, programa). Catálogo: `id`, nome, categorias, países, capacidades (`contas`, `saldos`, `transacoes`, `faturas`, `score`, `pontos`…), tipo de acesso (API oficial, Open Finance, importação de arquivo), status no catálogo (`em_avaliacao`, `piloto`, `disponivel`, `descontinuado`). |
| **Instituição** | o banco/emissor/programa em si (pode ser atendido por mais de um provedor). |
| **Conexão** | o vínculo de **uma pessoa (ou workspace)** com um provedor: status (`pendente`, `ativa`, `expirada`, `erro`, `revogada`), última e próxima sincronização, erro atual. |
| **Consentimento** | o que a pessoa autorizou: escopos, finalidade, data, validade, como revogar. Uma conexão sem consentimento válido não sincroniza. |
| **Conta externa** | cada conta/cartão/programa que o provedor devolve, com **identificador externo** e o **identificador interno** da entidade do Financial Core a que foi vinculada. |
| **Execução de sincronização** | registro de cada rodada: início, fim, resultado, quantos itens novos/alterados/ignorados, erros. |
| **Reconciliação** | decisões de vínculo e divergências (ex.: cartão sincronizado = cartão digitado; saldo do banco ≠ saldo calculado) e quem decidiu (pessoa ou regra). |
| **Origem do dado** | cada valor guarda de onde veio: `manual`, `importacao`, `integracao` (+ provedor e data). |

### Requisitos
- Todo dado sincronizado tem **origem e data**; a interface usa as etiquetas que já existem (confirmado / projeção / estimativa / falta dado) e mostra "sincronizado em …".
- **Somente leitura** no início. Nenhuma integração faz pagamento, transferência ou alteração na instituição.
- Sincronizar **não apaga** o que a pessoa digitou: diverge → vira item de reconciliação.
- Desconectar para a sincronização e mantém o histórico já trazido, a menos que a pessoa peça exclusão (então apaga os dados da integração conforme a política de retenção).

## 5. Entidades compartilhadas (exemplo: um cartão)
Um cartão é **uma** entidade, ligada a:

```
Instituição ─┐
Conta da pessoa (dono/workspace) ─┤
                                   ├── Cartão ──┬── Limite e utilização (calculada)
Conexão/Conta externa (opcional) ──┘            ├── Faturas ── Transações
                                                ├── Dívida (saldo, juros, mínimo) → Goal Engine "Quitar minhas dívidas"
                                                ├── Programa de pontos (saldo em PONTOS, não em dinheiro)
                                                ├── Benefícios de viagem / créditos anuais
                                                └── Objetivos (reduzir utilização, quitar, viajar)
```
Cada módulo **lê** o mesmo cartão conforme a permissão: o Goal Engine usa saldo/juros/mínimo; Saúde de crédito usa limite e utilização; Pontos usa o programa vinculado. Ninguém cria um "cartão do módulo X".

## 6. Banking & Open Finance
- **EUA:** acesso por APIs oficiais das instituições ou por agregadores autorizados. A regulação de acesso a dados financeiros pelo consumidor (regra de "direitos sobre dados financeiros pessoais" do CFPB) deve ser verificada na época da implementação — o cronograma e a situação jurídica podem mudar.
- **Brasil:** Open Finance regulado pelo Banco Central. Receber dados exige ser instituição participante autorizada **ou** usar um parceiro autorizado; o consentimento segue o fluxo padronizado do Open Finance (com prazo e escopos).
- **Critérios para escolher provedor (futuro):** cobertura das instituições de interesse nos dois países, custo por conexão/chamada, consentimento e revogação, segurança e certificações, qualidade dos dados (saldos, faturas, juros), limites de uso, suporte a ambiente de teste (sandbox) e requisitos regulatórios.
- **Já existe hoje (caminho manual):** cadastro manual e importação de extrato CSV/OFX (`js/core/importar.js`), que confere antes de aplicar e não importa duas vezes. Continua sendo a alternativa quando não houver integração.

## 7. Credit Health & Credit Monitoring
### Modelo (por relatório, nunca misturado)
Cada leitura de crédito é um **relatório** separado com:
`pais`, `provedor/bureau`, `modelo de pontuação` (ex.: nome e versão do modelo), `escala` (mínimo e máximo), `score`, `data de atualização`, `origem` (`manual`, `importado`, `integracao`) e, quando houver: utilização de crédito, histórico de pagamentos, contas em atraso, contas em cobrança, consultas, idade do histórico, alertas.
Histórico de pontuação = sequência de relatórios **do mesmo país + bureau + modelo**.

### Regras
- **Nunca** combinar pontuações de países, bureaus ou modelos diferentes numa métrica única. Cada série é mostrada com a sua escala.
- **Nunca** inventar score, apresentar estimativa como score oficial ou prometer aumento de pontuação.
- O que a Savia calcula com o Financial Core (ex.: **utilização = saldo ÷ limite** dos cartões cadastrados, atrasos pelos pagamentos marcados) aparece como **"calculado pela Savia com os meus dados"**, separado do que o bureau informa.
- Sem integração oficial: cadastro manual do score (com bureau, modelo, escala e data) ou importação de relatório autorizado pela pessoa.
- Recomendações usam fatos do Financial Core ("o Cartão X está com 80% do limite usado") e nunca prometem efeito no score.

### Objetivos futuros (Goal Engine)
Novos tipos que reaproveitam as mesmas entidades: **Melhorar minha saúde de crédito**, **Reduzir a utilização dos cartões** (etapas por faixa de utilização calculada), **Regularizar dívidas em atraso** (usa os atrasados que já existem), **Construir histórico de crédito**, **Preparar-me para um financiamento** (checklist: atrasos zerados, utilização, reserva, documentos).

## 8. Travel & Rewards Partners
### Modelo
- **Programa** (ex.: de cartão, de companhia aérea, de hotel): `pais`, `unidade` própria (`pontos`, `milhas`, nome da moeda do programa), saldo **na unidade**, categoria/nível, data de atualização, origem.
- **Movimentos**: acúmulo, resgate, transferência, expiração (com datas).
- **Expirações**: quantidade e data.
- **Parceiros de transferência**: programa de origem → destino, proporção, taxas, condições, prazo.
- **Benefícios**: créditos anuais de cartão (valor, período, usado/não usado), acesso a salas VIP, seguros, outros — ligados ao cartão.
- **Avaliação monetária** (opcional): valor estimado por mil pontos com **fonte e data**, sempre marcada como **estimativa**.

### Regras
- Pontos e milhas têm **unidade própria**. **Não** entram em saldo bancário, dinheiro disponível, recursos do período nem patrimônio líquido pelo valor nominal.
- Qualquer valor em dinheiro de pontos é **estimativa** identificada (com fonte e data) e aparece separado do patrimônio.
- Comparar "pagar em dinheiro × resgatar pontos" mostra as duas opções lado a lado, com a estimativa explícita; a decisão é da pessoa.
- Objetivos de viagem usam o Goal Engine: dinheiro (objetivo de compra) e pontos (meta em pontos, na unidade do programa) como trilhas separadas.

## 9. Segurança e privacidade
| Requisito | Como |
|---|---|
| Consentimento explícito | tela própria por conexão: o que será lido, para quê, por quanto tempo; registro do consentimento |
| APIs oficiais ou mecanismos autorizados | só provedores do catálogo aprovados; **sem scraping** de áreas logadas e **sem pedir senha bancária** |
| Senhas bancárias | **nunca** armazenadas nem digitadas na Savia; autenticação acontece no provedor/instituição |
| Tokens técnicos | só no servidor (funções do Supabase), criptografados (ex.: cofre de segredos do banco); **nunca** no navegador, no `state` da carteira ou nos logs |
| Minimização | buscar só os escopos necessários; dados brutos temporários; guardar o normalizado |
| Isolamento | tabelas de integração com RLS por dono/workspace, testadas como em `tests/rls` (A não vê/altera/apaga conexões de B) |
| Revogar e desconectar | botão na central; revoga no provedor quando possível; para a sincronização na hora |
| Retenção e exclusão | política por categoria; exclusão a pedido apaga dados da integração e tokens |
| Registro de eventos | log de segurança (conectou, consentiu, sincronizou, falhou, revogou), sem dados sensíveis |
| Regulação por país | requisitos de cada país (ex.: proteção de dados no Brasil, regras de dados financeiros e de crédito nos EUA) avaliados antes de cada integração |
| Somente leitura | nenhuma escrita na instituição na primeira geração |

## 10. Experiência: central de integrações (Ajustes)
- Organizada pelas 7 categorias.
- Mostra **só o que estiver implementado e validado**. Integração em avaliação não aparece como disponível (no máximo "em breve", se fizer sentido para o produto).
- Para cada conexão: status, última sincronização, permissões concedidas, atualizar agora, reconectar, revogar, desconectar.
- Itens de reconciliação aparecem onde a pessoa já trabalha (ex.: "o banco diz $X, eu calculei $Y" em Minhas contas).

## 11. Encaixe na arquitetura atual
- **Hoje:** a carteira é um JSON por pessoa (`wallet_carteiras.dados`), lido e escrito pelo navegador com RLS.
- **Integrações precisam de servidor:** tokens e sincronização não podem morar no navegador. Plano: funções no servidor (Supabase Edge Functions) + tabelas próprias com RLS:
  - catálogos (sem dados pessoais): provedores, instituições, programas;
  - por pessoa/workspace: conexões, consentimentos, contas externas (id externo ↔ id interno), execuções de sincronização, reconciliações, log de eventos;
  - segredos: tokens criptografados, acessíveis só às funções do servidor.
- **Entrada no Financial Core:** o normalizador escreve nas mesmas entidades que existem hoje (bancos, cartões, transações/movimentos) com o bloco `origem`; o navegador continua lendo do mesmo lugar. Quando a carteira sair do JSON para tabelas (ROADMAP: workspace), as integrações passam a escrever nas tabelas.
- **Pré-requisitos no Core** (antes da primeira integração): conta bancária e cartão com `pais` e `moeda`; cartão ligado a instituição; bloco `origem` nas entidades; transações como entidade (hoje existem gastos e pagamentos marcados); workspace por dono.

## 12. Fases sugeridas
| Fase | Entrega | Integração real? |
|---|---|---|
| I0 (hoje) | manual + importação CSV/OFX | não |
| I1 | pré-requisitos do Core (país/moeda/instituição/origem), cadastro manual de score e de programas de pontos | não |
| I2 | tabelas de integração + RLS + testes; central em Ajustes vazia ou só com importação | não |
| I3 | avaliação de provedores (EUA e Brasil) com sandbox; decisão documentada | não (sandbox) |
| I4 | piloto de leitura de contas/cartões em um país, com consentimento e revogação | sim, só leitura |
| I5 | crédito e pontos onde houver acesso oficial | conforme viabilidade |
