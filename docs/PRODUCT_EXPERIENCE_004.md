# PRODUCT EXPERIENCE 004 — Savia Simplificada (proposta para aprovação)

Branch `product-experience-004`. **Entrega inicial (§18 do pedido):** diagnóstico, mapa, propostas visuais, modelo da reserva, estratégia de dados, plano e riscos. Nada do app mudou; só um protótipo isolado com dados fictícios (`prototipos/pe004/`), o modelo da reserva (`prototipos/pe004/modelo.js`, 12 testes) e a folha de estilos da proposta (`styles/pe004.css`, só tokens). Sem merge, sem produção.

Preview: `https://savia-wallet-git-product-experience-004-the-pickle-open-edition-01.vercel.app/prototipos/pe004/` (telas: `?tela=hoje|gestos|planejar|contas|banco|evoluir|fechada|pagar|pagar-falta|ja-paguei|processando|recorrente`). Capturas: `docs/pe004/`.

---

## 1. Diagnóstico da arquitetura atual

**Navegação.** `Home | Hoje | Contas | Mais` (`js/components/nav.js`). "Mais" abre módulos ligados (Planejar uma compra, Dívidas, Dividir) e Ajustes. Rotas limpas em `js/core/rotas.js` (History API, `#` antigos convertidos), reescritas no `vercel.json`.

**O que se repete ou confunde (achados):**

| # | Achado | Onde | Efeito |
|---|---|---|---|
| A1 | Entidades financeiras cadastradas em **Ajustes** (ganhos, bancos, contas a pagar, cartões, dívidas, parcelamentos, objetivos) e também em Contas/Hoje | `pages/ajustes.js` (TELAS), `contas.js`, `hoje.js` | dois caminhos para a mesma coisa; a pessoa não sabe onde editar |
| A2 | **Home e Hoje** disputam o papel de "página inicial"; a jornada (mascote) fica na Home, o dinheiro no Hoje | `home.js`, `hoje.js` | a primeira tela não responde "quanto posso usar" |
| A3 | "**Planejar**" hoje é só "planejar uma compra"; o planejamento dos ciclos está espalhado em Hoje (Organizar, Próximos ciclos, Pendências anteriores) | `planejar.js`, `hoje.js` | o Hoje mistura operação do dia com futuro; página longa (979 linhas) |
| A4 | O número grande do Hoje é **"Dinheiro previsto"** (renda prevista), não dinheiro real | `hoje.js` | sensação de que há dinheiro que ainda não chegou |
| A5 | **"Já paguei" grava o pagamento no ciclo atual** (`state.pagos[iso]` da semana aberta), seja qual for a data informada | `hoje.js` (folha `#pay-sheet`, `pagarFora`) | caso AT&T: conta paga semanas antes desconta do dinheiro desta semana |
| A6 | Pagamento **processando** já existe (`core/estadoPagamento.js`, `saldo.saindoDaConta`), mas não há **reserva por banco** nem um "disponível" por conta que junte saldo, processando, automáticos e reserva | `core/saldo.js`, `caixa.js` | dinheiro "aparece" na conta e é gasto de novo antes do débito |
| A7 | Conferir/atualizar saldo de banco em **três lugares** (Ajustes › Bancos, Contas › banco, Bancos conectados) | `bancosAjustes.js`, `contas.js`/`conta.js`, `bancosConectados.js` | formulários parecidos, mensagens diferentes |
| A8 | Conta recorrente tem **um valor só**; mudança temporária (ex.: só janeiro) exige editar a série toda ou criar outra conta | `core/config.js` (mensais: valor, freq, desde, ate), `cadastros.js` ("Novo contrato") | risco de alterar meses que não deviam mudar |
| A9 | "Atrasada" e "Precisa de atenção" misturam **venceu** com **vence antes do próximo pagamento**; não há "vence hoje/amanhã" | `core/atrasos.js`, `hoje.js` | alertas antecipados e textos longos |
| A10 | Semana fechada é a mesma tela do Hoje em modo leitura, com "Reabrir" em destaque e "foi devolvido?" em cada linha | `hojeFechada.js` | pouco legível como extrato |
| A11 | Valor em dólar de conta em outra moeda só por cotação global; não dá para ajustar a conta (a folha de pagamento já tem o campo do valor original) | `core/cambio.js`, `hoje.js` (`#pg-orig`) | condomínio em pesos com valor errado até pagar |

**O que funciona e será reaproveitado (sem reconstruir o Financial Core):** motor de ciclos e alocação (`core/plan.js`: `buildWeek`, `allocate`, `projetar`), estados de pagamento e devoluções, conciliação bancária e reconhecimento (`integracao/*`), câmbio, fuso financeiro, persistência versionada e sincronização (`core/store.js`, `sync.js`), RLS e testes existentes, mascote (`components/scene.js`), ícones (`components/icones.js`), tokens (`styles/tokens.css`).

## 2. Mapa da nova navegação

```
Hoje ─────── Planejar ────────── Contas ──────────────── Evoluir
 disponível   ciclos (vários)     Bancos (página única)   jardim / mascote
 ações rápidas  Organizar          Cartões                 objetivos
 urgentes      Planejar compra    Contas a pagar          plano de quitação
 atenção ▸     semanas fechadas   Meus ganhos             conquistas
 próximo $                         Empréstimos             liberdade financeira (em breve)
                                   Dividir · Movimentações
Perfil (canto superior direito) → Ajustes: perfil, segurança, moedas, fuso, preferências, meus dados, conexões com pessoas
```

**Rotas antigas preservadas** (redirecionamento sem quebrar favoritos): `/home` → `/hoje` (jornada → `/evoluir`), `/home/caminho` → `/evoluir`, `/dividas` → `/contas/emprestimos` (e plano em `/evoluir`), `/dividir` → `/contas/dividir`, `/planejar` (compra) → `/planejar/compra`, `/ajustes/ganhos|bancos|contas|cartoes|dividas|parcelamentos` → equivalentes em `/contas/...`, `/objetivos` → `/evoluir/objetivos`. Teste de compatibilidade em `tests/ui/rotas.test.py`.

## 3. Proposta visual das quatro páginas (capturas em `docs/pe004/`)

- **Hoje** — 1) Disponível para usar (número grande) com barra Livre / Ainda vai sair / Protegido; 2) Nos bancos; 3) Dinheiro protegido; aviso curto de conta com saldo velho (fora da soma); 4) ações rápidas Entrada · Gasto · Pagamento; 5) **Para resolver agora** (atrasada, vence hoje, vence amanhã); **Precisa de atenção** recolhido; 6) Próximo recebimento (previsto, nunca somado); 7) link para o planejamento. Desktop: duas colunas, navegação lateral.
- **Planejar** — ciclos empilhados respeitando frequência e dia de recebimento; cada um com período, estado, previsto, recebido, pago, falta pagar e **Sobra/Falta**; o atual aberto, os outros recolhidos. "Organizar" e "Planejar uma compra" no topo.
- **Contas** — grade de cartões compactos (Bancos, Cartões, Contas a pagar, Meus ganhos, Empréstimos, Dividir, Movimentações) e resumo mensal das contas a pagar (fixas, variáveis, minha parte em contas divididas, terminam em breve).
- **Evoluir** — cena do mascote (mesma da Home atual), objetivos com progresso, plano de quitação, conquistas, "Liberdade financeira — em breve".

## 4. Semana fechada (extrato)
Resumo compacto (Recebi · Paguei · Resultado, "não é saldo no banco"); pagamentos por padrão, ícone por categoria, nome com quebra controlada (2 linhas), data, valor à direita sem quebrar; selos Processando / Devolvido (riscado + "voltou US$ X"); "Passaram para outro ciclo" recolhido; "Corrigir (fica registrado)" e "Reabrir semana" em **Mais ações**.

## 5. Fluxo de pagamentos
Folha única com três escolhas:
- **Paguei agora** → conta de origem + impacto: "Depois deste pagamento, você terá US$ X disponíveis." Sem saldo: "Esse pagamento pode deixar sua conta sem saldo." + "Registrar mesmo assim" / "Escolher outra conta". Sem julgamento.
- **Já tinha pago** → data do pagamento → **ciclo da data** (não o atual); procura a transação do banco e oferece ligar ("É este?") em vez de duplicar. Se o ciclo já fechou: correção explícita e registrada, nunca silenciosa.
- **Ainda vai sair do banco** → processando; o valor fica protegido naquela conta até o débito.

Linhas com **deslizar para revelar** (Planejado: Pagar · Mover · Editar; Processando: Confirmar débito · Devolução; Pago: Editar · Devolução; Devolvido: Reprogramar · Corrigir). O gesto só revela; o toque confirma. Só abre com movimento horizontal claro (|dx| > 40 px e > 1,5 × |dy|), sem conflito com a rolagem; no desktop, passar o mouse ou focar revela; Enter abre pelo teclado. "foi devolvido?" sai das linhas.

**Conta que se repete** (folha "Mudar o quê?"): Somente esta ocorrência · Esta e as próximas · A partir de uma data · Definir último pagamento · Encerrar recorrência · Pular um período; com total, minha parte e divisão.

## 6. Modelo da reserva de proteção (`prototipos/pe004/modelo.js`)
Por conta corrente:

```
base       = o saldo mais recente entre banco (disponível > atual) e manual
             · banco antigo nunca passa por cima de manual mais novo
             · sem hora do banco e diferença < 1 h → pede confirmação
             · desconhecido → null; mais de 24 h → "desatualizado" (fora da soma)
livre      = base − processando ainda não refletido − débitos automáticos até o próximo recebimento − reserva da conta
Disponível = soma do livre das contas correntes com saldo conhecido e recente
```

- Processando que o banco **já descontou do disponível** não sai de novo (marcado pela conciliação: transação pendente correspondente). Sem evidência → conta como não refletido e mostra como estimativa.
- Fora da soma: cartão (limite não é dinheiro), poupança, investimento, HSA/FSA e contas restritas (só se a pessoa marcar como "uso para pagar").
- Reserva por banco: valor mínimo que a pessoa escolhe; proteção do plano, **não bloqueio no banco**.
- Exemplo do pedido verificado em teste: 500 − 200 − 50 = **250**.

Onde entra no código: novo `js/core/protecao.js` (puro) usando `saldo.base`/`saldoAtual`, `estadoPagamento` (processando), `integracao/saldos.js` (saldo do banco e hora) e os automáticos do plano. Os campos novos ficam no banco da carteira (`state.bancos[i].reserva`, `usoParaPagar`), sem migração de banco de dados.

## 7. Estratégia para preservar os dados históricos
- **Nada é reescrito.** `state.pagos`, semanas fechadas, devoluções, conferências e conciliações ficam como estão; as telas novas leem o mesmo dado.
- Campos novos são **opcionais** e com padrão neutro (reserva 0; sem exceções de recorrência). Carteira antiga abre igual.
- "Já tinha pago" grava no **ciclo da data do pagamento** com `registradoEm` separado; se esse ciclo estiver fechado, grava uma **correção** (`state.correcoes[]`: quem, quando, antes/depois) mostrada no extrato.
- Recorrência: exceções por ocorrência (`mensais[i].excecoes: { "2027-01": { valor, minhaParte } | { pular: true } }`) e mudanças futuras (`mensais[i].mudancas: [{ desde, valor, divisao }]`); o valor-base continua; períodos pagos não mudam.
- Valor em dólar por conta em outra moeda: `valorBaseManual` opcional na conta (A11), com prioridade sobre a cotação global só naquela conta.
- Cópia datada da carteira antes de publicar (rotina da B6.4).

## 8. Plano de migração
**Sem migração de banco de dados** prevista: tudo vive no JSON versionado da carteira (`wallet_carteiras.dados`). Se uma etapa precisar de servidor (ex.: correções auditáveis com trilha no banco), ela vem com verificação antes/depois, ensaio, reversão e testes RLS, como a 0018.

## 9. Arquivos e módulos afetados (previsão)
| Etapa | Novos | Alterados |
|---|---|---|
| 004.1 | `styles/` componentes globais da proposta, `js/components/linhaDeslizar.js`, `pages/evoluir.js` (casca) | `components/nav.js`, `core/rotas.js`, `app.js`, `vercel.json` (rotas), `pages/ajustes.js` (só app) |
| 004.2 | `core/protecao.js`, `pages/pagamentoFolha.js` | `pages/hoje.js` (dividido: `hojeResumo`, `hojeUrgentes`), `core/estadoPagamento.js`, `integracao/conciliacao.js` (ligar "já tinha pago") |
| 004.3 | `pages/planejarCiclos.js`, `core/recorrencia.js` | `core/config.js` (exceções/mudanças), `core/plan.js` (ler exceções), `core/atrasos.js` (estados de vencimento), `pages/hojeFechada.js` |
| 004.4 | `pages/contasInicio.js`, `pages/banco.js` (página única) | `contas.js`, `bancosConectados.js`, `bancosAjustes.js` (vira redirecionamento), `home.js` (vira Evoluir), `dividas.js` |

## 10. Riscos e dependências
- **Hoje.js grande (979 linhas)**: dividir antes de mudar, com regressão (`tests/ui/hoje.test.py`, `pagamentos.test.py`).
- **Dupla contabilização** ao juntar saldo do banco + processando: depende de a conciliação marcar "já refletido"; sem isso, mostrar como estimativa (nunca descontar duas vezes em silêncio).
- **Mudança de hábito**: o número principal muda de "previsto" para "disponível"; o previsto continua visível em Próximo recebimento e no Planejar.
- **Rotas antigas**: redirecionamentos obrigatórios e testados.
- **Recorrência com exceções** toca o motor (`plan.baseItems`): testes 8–10 e 13 primeiro.
- **Gestos** no Safari/iPhone: alternativa por toque longo/menu e teclado; teste em WebKit pendente (o WebKit do Playwright não baixa neste ambiente — conferir no iPhone).
- **Nenhum dado real** é alterado pela implementação. Os ajustes da dona (ex.: aluguel de janeiro) são feitos por ela nas telas novas.

## 11. Testes
Desta entrega: `tests/pe004_modelo.test.mjs` (12/12) cobre 1 processando atrasado, 2 já descontado, 4 reserva por banco, 5 pagamento acima do disponível, 6 ciclo da data do pagamento, 14 saldo desatualizado, 15 desconhecido, 16 manual mais recente. Capturas 320/390/desktop sem rolagem horizontal. Os 20 testes do pedido entram em cada etapa, com a regressão completa.

## 12. Andamento
- **PE-004.1 (20/12):** aprovado e feito na branch — navegação, perfil no topo, Evoluir, Planejar da base, atalhos em Contas, rotas antigas. Testes no CHANGELOG. Falta nesta etapa: componentes globais do protótipo (`styles/pe004.css`) entram no app junto com as telas novas da 004.2 (para não haver duas versões convivendo).

- **PE-004.2 (20/12):** feito na branch — Disponível para usar (`core/protecao.js`), reserva por conta, três modos de pagamento (`pagamentoFolha.js`), "já tinha pago" fora do ciclo atual, impacto por conta, ações por deslizar (`components/deslizar.js`), perfil @gabi. ADR-032. Testes no CHANGELOG.

- **PE-004.3 (20/12):** a PE-004.2 foi publicada (PR #30). Depois do teste no celular: Hoje simplificada — um resumo (previsto → resta), checklist na primeira tela, Processando/Pagas/Pendências separados, barra fixa, deslizar e segurar. ADR-033.
- **PE-004.4 (21/12):** refinamento visual e de interação da Hoje — resumo verde com 3 indicadores e o gatinho, banco numa linha, sem Organizar (segurar e arrastar), deslizar com ações seguras, ícones e botões padronizados, gamificação leve. ADR-034.
- **PE-004.5 (23/12):** responsividade e Design System — causa dos botões quebrados (`.mini`), seção expansível única, Precisa de atenção em blocos, barra flutuante sólida, container queries. ADR-035.

## 13. Próximo passo
Aprovação da PE-004.5 pelas capturas e pelo preview (Safari do iPhone e PWA instalada). Depois: editar a Hoje (trazer, trocar, mover contas; valor em dólar de conta em outra moeda) e painel de custo fixo/previsões (Evoluir).
