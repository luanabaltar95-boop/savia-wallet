# Arquitetura

Site estático: HTML + JavaScript com módulos nativos, **sem build e sem framework**. Publicado na Vercel; dados no Supabase.

## Pastas
| Pasta | O que tem |
|---|---|
| `js/app.js` | rotas por hash, contexto (`ctx`), salvar/sincronizar |
| `js/config/` | marca, seed vazio (nada pessoal), chaves públicas do Supabase |
| `js/core/` | regras de negócio: calendário/ciclo, plano da semana (`plan.js`), caixa e saldos, dívidas, jornada, câmbio, importação, sincronização |
| `js/goals/` | **Goal Engine**: `tipos.js` (catálogo), `modelo.js` (dados, migração), `necessidades.js` (fonte única), `engine.js` (avaliação), `estrategia.js` (conceitos e ordem de distribuição), `recursos.js` (dinheiro do período), `recomendacoes.js` (guia) |
| `js/pages/` | uma página por arquivo; só desenha e liga eventos |
| `js/components/` | peças de tela reutilizadas (`ui.js`, `objetivos.js`, `weekNav.js`, `scene.js`, ícones) |
| `styles/` | `tokens.css` (design system), `global.css`, `components.css`, `pagamentos.css`, `objetivos.css` |
| `supabase/migrations/` | tabelas, RLS e funções (sem dados pessoais) |
| `supabase/rollback/` | como desfazer cada migração de segurança + foto das permissões |
| `supabase/functions/entrar/` | Edge Function de login seguro (`logica.ts` testável, `index.ts` servidor) |
| `tests/` | regras (`goals.test.mjs`), ambientes (`ambiente.test.mjs`), RLS (`rls/`) — ver `TESTING.md` |
| `api/` | Vercel Function `config.js` (ambiente e Supabase por variável) |
| `js/demo/` | perfis fictícios do modo demonstração |
| `docs/` | esta documentação |

## Fluxo de dados
```
Entidades (state.config: entradas, contas, cartões, dívidas, futuras, objetivos; bancos; pagos)
   │ getSeed (lê as entidades originais; não copia)
   ▼
seed ──▶ plan.buildWeek + allocate  (UM plano: obrigações → objetivos → livre)
   │            │
   │            ├──▶ goals/recursos.js  (quanto entra, obrigações, sobra, livre)
   │            └──▶ Hoje (lista desta sexta)
   ▼
goals/engine.avaliar (etapas, progresso, previsão, faltando; saldo por prioridade)
   │
   ├──▶ goals/recomendacoes (guia com origem dos números)
   └──▶ Home (caminho, etapa da vez, dinheiro desta semana) · Ajustes (Meus objetivos)
goals/modelo.guardarPorSemana ──▶ plan (itens Guardar; pausados/alcançados ficam fora)
```
Nada do Goal Engine é gravado além da definição do objetivo e do histórico semanal: progresso, saldos e previsões são recalculados sempre que os dados mudam.
- `state` é um único objeto por usuário, salvo no navegador e sincronizado em `wallet_carteiras.dados` com **versão** (Evolução 002, fase S — ADR-019). Sem a 0012 no banco, o app grava como antes (a cópia mais nova vence).
- `seed` = partes editáveis (`state.config.*`) por cima do seed vazio.
- O Goal Engine **não desenha nada**; as telas só leem o resultado.

## Dependências entre módulos (resumo)
- `plan.js` → `goals/modelo.js` (itens Guardar). `modelo.js` não importa `plan.js` (evita ciclo).
- `goals/engine.js` → `core/jornada.js` (etapas de dívidas) → `plan.js`, `debts.js`.
- `goals/recomendacoes.js` → `engine.js`, `caixa.js`, `plan.js`.
- `core/objetivo.js` é só compatibilidade (primeiro objetivo em dinheiro).

## Integration Hub (futuro — só arquitetura)
Camada no **servidor** (funções do Supabase + tabelas com RLS) entre provedores externos e o Financial Core:
`Provedor → Conector (tokens só no servidor) → Normalizador da categoria → Reconciliação → entidades do Core (com origem) → Goal Engine/Plano/Home`.
Camada comum: provedores, conexões, consentimentos, contas externas (id externo ↔ id interno), execuções de sincronização, reconciliações, log de eventos. Cada categoria (bancos, cartões, investimentos, crédito, pontos, benefícios) tem modelo e regras próprios. Detalhes em `INTEGRATIONS.md`.

## Segurança e multiusuário
- Supabase Auth; RLS em todas as tabelas (`user_id = auth.uid()`); conexões e compartilhados só entre as duas pontas.
- A chave no código é a **publishable/anon** (pública por definição). Chaves secretas e senha do banco nunca entram no repositório.
- Arquivos `*PRIVADO*` ficam no `.gitignore`.
- Isolamento visual ou localStorage **não** é segurança: quem protege é a RLS.
- Próximo passo para família: tabela de workspaces com membros e papéis (ver ROADMAP).

## Decisões (ADR curtas)
- **ADR-033 — Hoje executa, Planejar organiza (PE-004.3, dez/2026).** O resumo da Hoje é o ciclo: `numerosDoCiclo` (`pages/hojeResumo.js`) usa `dinheiroDaSemana` (fonte única do que já saiu, está em curso ou reservado) e destaca o previsto até cair e o que resta depois. "Livre nos bancos" (`core/protecao.js`) é outro número, mostrado numa linha e nunca somado. A linha de conta (`linhaConta`) ganha ações ao deslizar e "segurar para arrastar" (`arrastar.js` com `seletor`), sempre com alternativa nos detalhes. Simulação de ciclos e reorganização longa ficam no Planejar.
- **ADR-032 — Proteção do dinheiro (PE-004.2, dez/2026).** "Disponível para usar" (`core/protecao.js`) é calculado por conta corrente: base mais recente entre banco e Savia, menos o que ainda vai sair (processando/agendado), débitos automáticos da semana e a reserva da conta (`bancos[i].reserva`); o que o banco já reflete (integração pendente sobre o disponível do banco) não é descontado de novo. Saldo desconhecido ou desatualizado (>7 dias) fica fora da soma e aparece como aviso — nunca vira zero. Dinheiro previsto do ciclo não entra no disponível. Pagamento tem três modos (`registroDePagamento`): agora, já tinha pago (`anterior:true`: quita o compromisso com valor 0 no ciclo, não consome a caixa e conta no saldo pela data em que saiu) e ainda vai sair (processando). Datas separadas: `data` (pagamento), `registradoEm` (registro), `saiuEm` (débito).
- **ADR-031 — Navegação PE-004 (dez/2026).** Barra fixa de 4 abas (Hoje, Planejar, Contas, Evoluir); módulos não ganham aba própria: aparecem dentro de Contas/Planejar e continuam com rota. Perfil/Ajustes num botão global (`components/perfil.js`) inserido pelo `app.js` em toda página. `/home` redireciona (Hoje ou Evoluir) para não quebrar links.
- **ADR-030 — Bank Connect 002 (dez/2026).** Pedido de sincronização é dado persistente (`bank_privado.sync_pendentes`), não um bit na trava: consumido antes de cada volta, devolvido em falha, retomado por aviso, página ou "Atualizar". Saldo guarda hora e fonte de recebimento separadas da hora do banco. Fuso financeiro é dado (`config.fuso`, IANA) com padrão do aparelho; só "hoje", início de conexão e importação usam o fuso; datas do banco e semanas fechadas não mudam. Reconhecimento financeiro por sinais combinados (`integracao/reconhecer.js`, padrões como dados) refina só os casos sem previsão correspondente; nunca cria operação de despesa para remessa, pagamento de cartão ou transferência; salário diferente confirma a mesma entrada com o valor recebido.
- **ADR-025 — Funções bancárias: dono pela sessão, ambiente travado, token amarrado ao contexto (Bank Connect B3).** `banco` confere a sessão no Auth e busca toda conexão já filtrada pelo dono; `banco-webhook` só confia na assinatura ES256 da Plaid. Token cifrado com AES-256-GCM e AAD (ambiente, provedor, item, pessoa), chaves versionadas nos secrets. Ambiente é configuração explícita + prefixo do token + coluna da conexão; Production recusado até a B6. As funções do servidor ficam no `public` como `bank_srv_*`, executáveis só por `service_role` (o schema privado não é exposto). Ver `BANK_CONNECT.md` §14.
- **ADR-024 — Dados bancários fora da carteira, navegador só lê (Bank Connect B2).** Tabelas `bank_*` com RLS de leitura das próprias linhas; nenhuma escrita direta pelo navegador; decisões da pessoa por funções que conferem `auth.uid()`; FKs compostas (id, user_id) garantem o mesmo dono em toda a cadeia; token cifrado na Edge Function, só bytes no schema `bank_privado` (sem acesso pela API), chave fora do banco. O servidor nunca grava em `wallet_carteiras`. Ver `BANK_CONNECT.md` §13.
- **ADR-001 — Sem framework.** Manter módulos nativos: deploy simples, sem build. (mantida)
- **ADR-002 — Goal Engine separado da UI** (`js/goals/`). Home, Ajustes e plano consomem o mesmo resultado; cálculo testável em Node.
- **ADR-003 — Objetivos dentro do `state.config.objetivos`.** Mesmo lugar e mesma sincronização do resto da carteira; nada de tabela nova agora. Quando houver carteira familiar, migra para tabela própria com `workspace_id`.
- **ADR-004 — Migração sem apagar.** Carteiras antigas viram objetivos na leitura; `config.objetivo` e `colchaoSemanal` ficam guardados (caminho de volta). `colchaoSemanal` segue a soma do "guardar por semana".
- **ADR-005 — Um item Guardar por objetivo.** O primeiro mantém o id `colchao` para os pagamentos já marcados continuarem valendo.
- **ADR-006 — Saldo dividido por prioridade.** Dois objetivos na mesma conta não contam o mesmo dinheiro.
- **ADR-007 — Planejamento unificado (001.1).** Objetivos entram no plano depois das obrigações (camada 3,5), em ordem de prioridade; não existe plano por objetivo. `goals/recursos.js` só lê esse plano.
- **ADR-009 — Trajetória como componente (001.1).** `components/scene.js` só recebe progresso e etapas `{ok, quando, frac}`; nenhuma regra financeira. Estados: alcançada, atual, futura, sem previsão.
- **ADR-010 — Segurança testada com evidência (001.1).** `tests/rls` roda as migrações num Postgres com a estrutura do Supabase e testa A×B×C por SQL e pela API (PostgREST). Ver `SECURITY.md`.
- **ADR-021 — Pagamentos da semana (Evolução 002: partes de 2a, 2c e 2d).** O plano marca cada item como `travado` (pago/agendado/débito automático: sai inteiro, primeiro), `adiado` (cobertura zero, vai adiante) ou normal; `ordemDaSemana()` aplica a ordem da pessoa depois da sugerida, sempre com o travado no topo. Nova categoria `cartoes` antes de `atrasados`. O carry de cartão ignora a "cobertura" sem pagamento marcado. `allocate()` devolve também `falta` (comprometido acima do que entra). Tudo por semana, nada global: a ordem sugerida continua a mesma para quem não mexe.
- **ADR-020 — Redesign mobile (branch `redesign-mobile`).** Ações com nomes explícitos e uma folha por cadastro (`pages/cadastros.js`), aberta de qualquer tela por `data-cadastro`; o estado da folha vive em `ctx.cadastro`, sobrevive a redesenhos e some ao sair da conta. "+" = adicionar, "Mais" = páginas. Rotas com sub-área (`#contas/pagar`, `#hoje/atrasadas`, `#home/caminho`, `#ajustes/<seção>`) em `ctx.sub`. Atrasos com fonte única (`core/atrasos.js`). Objetivo de dívidas aponta para os registros existentes (`vinculos`), sem copiar. A Home não calcula: só lê Goal Engine e plano. Eventos `toggle` de um desenho anterior são ignorados (`isConnected`), e um erro ao desenhar nunca interrompe a gravação.
- **ADR-019 — Sincronização com versão e junção de alterações (Evolução 002, fase S).** `wallet_carteiras.versao` sobe a cada UPDATE por gatilho (vale também para a versão publicada, que grava direto). O app grava pela RPC `wallet_salvar_carteira(dados, base)`: só grava se a versão do banco ainda for a `base`; senão recebe a carteira atual e junta em três vias (`core/mesclar.js`: listas por id, objetos por campo; mesmo campo mudado nos dois lados → vence o deste aparelho). O aparelho guarda `{versao, base, pendente}` em `savia-wallet:u:<id>:sinc`. Reenvio sozinho ao voltar a internet, ao voltar a aba e a cada 30 s em erro; aba parada busca a versão nova ao voltar. Sair com tudo enviado apaga a cópia da conta; com pendência, guarda e avisa no login. Sem a 0012, cai no upsert antigo.
- **ADR-018 — Uma sessão do app por conta (pré-merge da Release 001).** Abrir uma conta começa por `limparSessao`; a memória só guarda estado do aparelho ou da conta aberta. Gravações levam o número da sessão e só acontecem depois de conferir com o banco. Cópias locais antigas só entram com prova de dono (`core/legado.js`).
- **ADR-017 — Links de e-mail tratados pelo app, não pelo supabase-js (Release 001).** `retornoLink.js` é o primeiro módulo carregado: lê os 3 formatos do Supabase e tira os tokens da URL antes do roteamento; `detectSessionInUrl: false`. Cada link pede um toque e é validado no Supabase. Convite e conta sem @ usam a mesma tela ("Configurar minha conta") e a mesma função do banco do cadastro. A cópia local é guardada pelo id da conta.
- **ADR-016 — 0010 revisada.** Limite de tentativas atômico no banco (trava por chave + reserva), chaves HMAC com segredo da função, perfil criado na transação do usuário (conflito cancela o cadastro; incompleto se completa depois), privacidade só com conexão aceita, todas as funções SECURITY DEFINER com `search_path` vazio.
- **ADR-014 — Domínio oficial nunca mostra demonstração (Release 001).** Configuração errada ou serviço fora do ar → tela de indisponibilidade, sem dados fictícios e sem operações (`js/pages/indisponivel.js`).
- **ADR-029 — Rastro no servidor, liberação por pessoa e pacote de produção sem testes (B6, dez/2026).** O histórico de conciliação é gravado só por funções do banco, que decidem a `origem` (manual, regra, sincronização, correção); decisão por regra é validada no banco (regra + transação) antes de a carteira mudar. A carteira guarda o que falta enviar (persistente, idempotente) e nunca mostra "concluído" com pendência. O Bank Connect só existe para quem está em `bank_privado.liberacoes` (conferido pela função e pela tela). As ferramentas da Plaid Sandbox ficam num módulo que só o pacote de teste importa; o empacotador recusa o pacote de produção se elas aparecerem.
- **ADR-028 — Primeira conexão e segurança da conciliação (B5.1, dez/2026).** A integração começa na criação da conexão: movimentos anteriores ficam só para consulta (nada retroativo). Semana fechada nunca recebe pagamento/entrada pela conciliação (`SEMANA_FECHADA`). Débito do que já registrei à mão (pagamento, gasto) e cobrança de assinatura já contada no cartão só **ligam** (sem segunda despesa). Ordem de gravação: carteira primeiro, histórico do servidor depois (reenviado se faltar; 23505 = adota o existente). Desfazer recusa se o registro mudou depois (`MUDOU_DEPOIS`). Regras: proposta só após 2 confirmações iguais (conta, moeda, descrição), autorização explícita, nunca só pelo valor. Categoria do provedor comparada por palavra inteira. Ferramentas de teste da Plaid só no Sandbox, com cenários fixos.
- **ADR-027 — Conciliação inteligente (B5, dez/2026).** Decisão por transação em duas camadas: `integracao/movimentos.js` (tipos que mexem em estado de pagamento: processando, confirmado, devolvido, reembolso, estorno, cancelada, pendente removida, transferência revertida) antes da conciliação comum da B1. Aplicação só por `core/conciliar.js`, nos registros existentes da carteira, com chaves idempotentes da B1 e desfazer exato; o servidor guarda só o histórico (`bank_conciliacoes`, 0015). Automático só por herança (pendente ligada → confirmada) ou regra autorizada. Nenhuma dívida é restaurada sem confirmação explícita de pagamento devolvido.
- **ADR-026 — Plano flexível, pagamento processando e devolvido (PE-003, dez/2026).** (Número 026 porque 024/025 estão no PR #25.) Sem estado paralelo: mover entre ciclos reaproveita `adiados` em cadeia (o id carregado é `<id>@<ciclo>`), pendência usa `incluidos`, e antecipar uma conta futura grava `antecipados[ciclo]["<id>^<origem>"]` (some do ciclo de origem, vencimento intacto). "Precisa de atenção" é classificação de risco: passar para depois não tira a conta de lá (`adiadoPorMim`). Processando = `pagos[…].agendado: true` + `processando: true`: comprometido no plano, fora do saldo do banco até confirmar (`saiuEm`), em `saldo.saindoDaConta`; sem desconto duplo com saldo atualizado no meio. Devolução = registro próprio `state.devolucoes` (o pagamento original não muda; semana fechada não reabre); a obrigação volta como item `dv:<id>` só com o valor não quitado e o vencimento original; dinheiro só volta ao banco/ciclo com evidência (processava ou "voltou para a conta"); cartão sobe a dívida uma vez (`movs` tipo `devolucao`). Ponte para a B5: `estadoPagamento.aplicarTransacao` (pendente → processando, confirmada → paga, estorno → devolvido) com a chave da transação, no mesmo formato de idempotência de `integracao/operacoes.js`. Desfazer por retrato das decisões (`planoManual.retrato`).
- **ADR-023 — Hoje por ciclo (dez/2026).** A Hoje mostra o dinheiro previsto do ciclo e a distribuição (já pago · planejado · livre), não um total de faltas. `core/ciclo.js classificarCiclo` separa, sem gravar nada: no plano; precisa de atenção (vence antes do próximo pagamento sem cobertura: conta do ciclo, mínimo, não pode atrasar, compromisso por inteiro); próximos ciclos (depois do próximo pagamento, adiadas, opcionais); pendências anteriores (atrasadas). A ordem manual nunca reordena sozinha: o risco aparece com aviso. Ciclo "contas no dia do pagamento" (`calendar.contasDoCiclo`, `state.cicloContas.desde`, gravado pelo app na primeira abertura): do pagamento até a véspera do próximo; antes da data, a regra antiga (dia seguinte até o próximo pagamento), sem dia repetido nem pulado.
- **ADR-022 — Hoje em camadas e compromissos por vínculo.** Disponível só com dinheiro recebido (previsto, recebido, comprometido separados em `caixa.dinheiroDaSemana`). Compromissos com prazo integral agrupados pelos ids de origem (`core/compromissos.js`), não pelo nome; resto de parte paga fica na mesma semana (`<id>~r`). Reservado ≠ pago. Revisar plano é prévia + confirmação. Conta cobrada no cartão é calculada sobre o saldo do cartão (sem gravar movimentos), para não duplicar.
- **ADR-015 — Transição do login por flag (Release 001).** `LOGIN_TRANSICAO` só aceita o caminho antigo quando a função não existe (404); falha nunca reativa o antigo; etapa J remove.
- **ADR-012 — Login pela Edge Function `entrar` (opção B).** @ → e-mail só no servidor; Auth oficial; respostas e tempos iguais; limite por @ e IP com hash; transição em duas migrações (0010 aditiva, 0011 fecha). Ver `SECURITY.md` e `DEPLOY_SEGURANCA.md`.
- **ADR-013 — Banco real só no domínio oficial.** Produção exige `VERCEL_ENV=production` **e** host em `PRODUCAO_HOSTS` (ou função fora do ar no próprio domínio oficial). Qualquer dúvida → demo.
- **ADR-011 — Integrações alimentam entidades, não módulos (Integration Hub).** Tokens e sincronização só no servidor; somente leitura; cada dado com origem; reconciliação em vez de sobrescrever o que a pessoa digitou; nada de scraping nem senha bancária. Pontos e scores ficam fora do dinheiro. Só documentado; nada implementado.
- **ADR-008 — Ambientes por variável (001.1).** `/api/config` (Vercel Function) informa o ambiente; preview sem banco de teste roda em demo com dados fictícios. Ver `ENVIRONMENTS.md`.
