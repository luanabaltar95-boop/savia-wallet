# Modelo de dados

## Supabase
| Tabela | Conteúdo | Acesso (RLS) |
|---|---|---|
| `wallet_perfis` | usuário ↔ nome de usuário | só o dono |
| `wallet_carteiras` | `dados jsonb` = state inteiro; `versao bigint` (0012) sobe a cada gravação | só o dono |
| `wallet_conexoes` | pedidos de conexão por @ | as duas pontas |
| `wallet_compartilhados` | contas divididas entre usuários | dono e convidado (dono/com não mudam — 0009) |
| `wallet_login_tentativas` | tentativas de login (chaves HMAC; `ok` null = reservada) — 0010 | só o servidor |

`wallet_perfis.encontravel` (0010): se quem não tem conexão aceita comigo pode me achar pelo @. Funções só do servidor: `wallet_email_para_login`, `wallet_login_tentar`, `wallet_login_concluir` (e, depois da 0011, `wallet_email_do_usuario`, `wallet_usuario_livre`). Para a pessoa logada: `wallet_completar_perfil` (cadastro incompleto) e `wallet_salvar_carteira(dados, base)` (0012: grava só se a versão do banco for a `base`; senão devolve a atual, sem gravar). Gatilho `wallet_novo_usuario` em `auth.users`.

## `state` (um por usuário)
- `config` — partes editáveis: `semanais`, `mensais`, `parcelas`, `pontuais`, `cartoes`, `outras`, `pedidos`, `categorias`, `ciclo`, `metas` (piso), `entradas`, `modulos`, `moeda`, **`objetivos`**, legado `objetivo` e `colchaoSemanal`.
- `renda[semana]`, `pagos[semana][item]`, `bancos[]`, `transferencias[]`, `ajustesSaldo[]`, `cotacoes`, `fechadas`, `movs`, `updatedAt`.

## Objetivo (`config.objetivos[]`)
```js
{
  id, dono,                 // dono = usuário que criou (workspace futuro)
  tipo,                     // dividas|organizar|economizar|reserva|compra|patrimonio|moedas|familia|documentos|personalizado
  nome, descricao,
  prioridade, principal,    // 1 = primeiro; um principal só
  inicio, ate,              // ISO
  valorInicial, alvo, conta, semanal,
  status,                   // ativo|pausado|arquivado
  etapas: [{ id, nome, feito }],          // personalizado sem valor
  historico: { "2026-11-27": { p, prev } } // progresso e previsão por semana
}
```
Valor atual, progresso, etapas calculadas, previsão e o que falta **não são gravados**: o Goal Engine calcula a partir dos dados (fonte única).

## Migração
Carteira sem `config.objetivos`: dívidas cadastradas → objetivo `dividas` (principal); `config.objetivo` com valor/nome ou `colchaoSemanal > 0` → objetivo `reserva`/`compra`. Gravado na primeira abertura da Home; campos antigos mantidos.

## Futuro: Integration Hub (não implementado)
Proposta; nomes provisórios. Ver `INTEGRATIONS.md`.

### Bloco de origem (em qualquer entidade do Core)
```js
origem: { fonte: "manual" | "importacao" | "integracao", provedor, conexao, idExterno, sincronizadoEm }
```

### Pré-requisitos nas entidades atuais
- Conta bancária: + `pais`, `moeda`, `instituicao`.
- Cartão: + `pais`, `moeda`, `instituicao`, `programa` (id do programa de pontos), `beneficios[]`.
- Transação como entidade própria (hoje: gastos, pagamentos marcados e extrato importado).

### Tabelas de integração (servidor, RLS por dono/workspace)
| Tabela | Campos principais |
|---|---|
| `int_provedores` (catálogo) | id, nome, categorias[], paises[], capacidades[], tipo_acesso, status_catalogo |
| `int_instituicoes` (catálogo) | id, nome, pais, tipos (banco, emissor, programa), provedores[] |
| `int_conexoes` | id, dono/workspace, provedor, status, ultima_sync, proxima_sync, erro, criado_em |
| `int_consentimentos` | id, conexao, escopos[], finalidade, concedido_em, expira_em, revogado_em |
| `int_contas_externas` | id, conexao, id_externo, tipo, entidade_interna (tipo + id), vinculado_por |
| `int_sincronizacoes` | id, conexao, inicio, fim, resultado, novos, alterados, ignorados, erros |
| `int_reconciliacoes` | id, conexao, entidade, divergencia, decisao, decidido_por, em |
| `int_eventos` | id, dono, tipo (conectou, consentiu, sincronizou, falhou, revogou), em — sem dados sensíveis |
| segredos | tokens criptografados, acessíveis só às funções do servidor |

### Saúde de crédito
```js
relatorioCredito: { id, pais, provedor, modelo, escala: { min, max }, score, data, origem,
  utilizacao, pagamentosEmDia, atrasos, cobrancas, consultas, idadeHistoricoMeses, alertas[] }
// série = mesmo pais + provedor + modelo. Nunca combinar séries.
```

### Pontos e milhas
```js
programa: { id, nome, pais, unidade, saldo, nivel, atualizadoEm, origem,
  expiracoes: [{ quantidade, data }], movimentos: [{ tipo, quantidade, data }],
  transferencias: [{ destino, proporcao, taxa, condicoes }],
  avaliacao: { valorPorMil, moeda, fonte, data, tipo: "estimativa" } }
beneficio: { id, cartao, tipo, valor, periodo, usado }
```
`saldo` de programa nunca entra em bancos, recursos do período ou patrimônio.

## Objetivo "dividas": `vinculos`
`config.objetivos[].vinculos: [id…]` (opcional) — ids de cartões (`config.cartoes`), dívidas (`config.outras`) e parcelamentos que contam para o objetivo. Ausente = todos. Nada é copiado: o objetivo só aponta para os registros existentes.

## Pagamentos da semana (Evolução 002)
- `debito: <id do banco>` em contas fixas (`config.mensais`), parcelamentos (`config.parcelas`) e cartões (`config.cartoes`, mínimo automático): o banco tira sozinho na data.
- `naoAtrasa: true` em contas fixas, únicas/atrasadas e parcelamentos: tratada como cartão (antes das outras atrasadas, alerta, não some sem pagamento marcado).
- `pagos[<semana>][<item>].data` no futuro = **agendado** (já conta como comprometido).
- `incluidos: { <semana>: { <id>: true } }` — atrasada que eu incluí no plano da semana (entra inteira, sem tirar de outra).
- `pagos[…].agendado: true` — continua agendado até eu confirmar (`false`). Registro antigo sem a marca: agendado enquanto a data não chega.
- `ordem: { <semana>: [id…] }` — minha ordem da semana (só o que não está comprometido).
- `adiados: { <semana>: { <id>: true } }` — passei para a próxima semana.
- `adiados` em cadeia (PE-003): passar para um ciclo posterior marca a conta em cada ciclo do caminho (`<id>`, depois `<id>@<ciclo>`); o vencimento nunca muda.
- `antecipados: { <semana>: { "<id>^<ciclo de origem>": { id, de, em } } }` — conta de um ciclo futuro trazida para este; no ciclo de origem ela não aparece.
- `pagos[…].processando: true` (com `agendado: true`) — informei que paguei, o banco ainda não debitou. `saiuEm` (ms) quando confirmo que saiu; o débito entra no saldo nessa hora. `origem`/`transacoes` quando veio do Bank Connect.
- `devolucoes: [{ id, iso, item, nome, valor, total, motivo, voltou, processando, taxa, banco, cartao, destino, isoDestino, isoRegistro, conta: { grupo, vence, naoAtrasa, semParcial }, data, ts, origem, chave }]` — pagamento devolvido (total ou parte). O pagamento original continua em `pagos`; a obrigação volta como item `dv:<id>` no ciclo `isoDestino`.
- `movs[].tipo: "devolucao"` — pagamento de cartão devolvido (a dívida volta a subir pelo valor).
- `avulsos: [{ id, nome, valor, data, banco, cartao, semana }]` — pagamento de cartão sem mínimo em aberto naquela semana.
- `pagos[…].reserva: true` — dinheiro **reservado** para um compromisso (não é pagamento). Ao pagar, vira `reserva: false` + `pagoEm`.
- Ids de partes: `<id>@<semana>` (carregada de outra semana) e `<id>~r` (resto de parte paga de conta que não pode atrasar, na mesma semana).
- `config.mensais[].cobraEm: <id do cartão>` + `cobraDesde: "AAAA-MM-DD"` — conta recorrente cobrada no cartão (vai para a fatura; não entra no caixa na data).

## No aparelho (por conta)
- `savia-wallet:u:<id>` — cópia da carteira.
- `savia-wallet:u:<id>:sinc` — controle da sincronização (0012): `versao` do banco que o aparelho conhece, `base` (a carteira dessa versão, usada para juntar) e `pendente`.
- `savia-wallet:u:<id>:antes-de-recuperar` — backup da recuperação de cópia antiga (Release 001). Fica de propósito.
Sair com tudo enviado apaga as duas primeiras.
