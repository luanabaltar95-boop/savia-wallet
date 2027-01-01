# Changelog

## 2027-01-01 — Semana pela previsão (branch `semana-pela-previsao`, sem merge)
- **Resumo da Hoje usa o previsto (ADR-042):** "Resta" = recebido + a receber − já pago − em curso. Antes, depois que a primeira entrada caía, o resta contava só o que já tinha caído e as extras lançadas como previsão ficavam de fora ("faltam …" falso). Enquanto há algo a receber o rótulo é "Resta do previsto"; com tudo recebido volta a "Resta do pagamento". "+X a receber" continua visível; "Disponível nos bancos" continua sendo o saldo real.
- **Pagas antes deste ciclo:** conta quitada com "já tinha pago" e data anterior ao início do ciclo sai de "Pagas" e vai para uma dobra própria, recolhida ("Já estavam pagas; não saem do dinheiro deste ciclo."). Não muda números (já não entrava em "Já pago").
- Inclui "Ainda não caiu" para entrada fixa (PR #39).
- Testes: `tests/resumoCiclo.test.mjs` (10; expectativa de "recebido em parte" mudou com a regra, ver ADR-042), `tests/ui/pagas_antes.test.py` (11). Sem migração; nenhum dado real alterado.

## 2026-12-26 — DIV-002.1: Dividir com Grupos · Pessoas · Atividades (branch `savia-dividir-002`, sem merge)
- Novo início: resumo que inclui os grupos (item a item, sem compensar), abas Grupos/Pessoas/Atividades, "Adicionar despesa" único por contexto.
- Cabeçalho de detalhe com seta de voltar (sem "← Dividir"), título com o nome, ⚙; voltar pelo histórico quando a origem é interna, destino seguro em link direto; rolagem restaurada; abas sem empilhar histórico.
- Grupos com ícone; página do grupo com saldo em destaque, Acertar (parcial), Despesas/Saldos/Resumo; histórico por data; deslizar para Editar/Excluir; Excluir com Desfazer; apagar só grupo vazio.
- Cadastro rápido único (grupo e pessoa): valor em destaque, padrões editáveis, prévia, "Mais detalhes" com categoria, banco/cartão e observação (só informação).
- Edição (protótipo) preserva o id e recalcula; pessoa: saldo direto + grupos em comum; remover contato com histórico bloqueado.
- Detalhes em `docs/DIVIDIR_002.md`. Sem migração; nada muda em banco, orçamento ou Hoje.

## 2026-12-26 — Dividir: nova conta dividida e novo contato direto da página (branch `dividir-contatos`, sem merge)
- Acertos e Contas mostram **Nova conta dividida** e **Novo contato** lado a lado.
- **Nova conta dividida › Quando: "Só uma vez" (padrão) ou "Repete".** Só uma vez pergunta quem pagou e vira uma dívida com a parte de quem não pagou (40,21 → 20,10 + 20,11; os centavos não somem); não cria conta que se repete. Em outra moeda, converte pela cotação; sem cotação, não salva.
- "Outra pessoa" com o nome de um contato que já existe reaproveita o contato (antes criava outro).
- **Carteira nossa (estilo Splitwise):** tocar numa pessoa abre `/dividir/p-<id>` (ou `u-<userId>`): saldo ("Você deve para…"/"…te deve"), **+ Despesa** (o que foi, total, quem pagou, meio a meio / um deve tudo / valores, quando) e **Acertar**; lista com total, quem pagou e minha parte. Substitui a folha da pessoa e a "Nova dívida" ("Um deve tudo" faz esse papel). Regras em `js/core/despesas.js` (centavos inteiros); página em `js/pages/dividirCarteira.js`. Para contato vinculado, o detalhe vai em `dados` e aparece invertido do lado dela.
- **Carteiras em grupo (ex.: "Viagem Orlando"):** em Acertos, "Minhas carteiras" + **Nova carteira** (nome, contatos marcados e/ou nomes novos). Página `/dividir/g-<id>`: participantes (entra gente a qualquer hora; sai quem não tem despesa), total, minha parte e meu saldo, **quem paga quem** (mínimo de transferências) com **Acertar**, **+ Despesa** (quem pagou — qualquer participante —, dividir com quem, partes iguais ou valores; marcar só quem pagou = não divide). Regras em `js/core/grupos.js` (centavos inteiros; o centavo que sobra fica com os outros, como na carteira com uma pessoa); página em `js/pages/dividirGrupo.js`. Por enquanto a carteira em grupo fica só na minha carteira (não aparece para os outros participantes) e o saldo dela não soma no saldo da pessoa em Acertos.
- **Contatos (agenda):** nome ou @, e-mail opcional, vínculo opcional com uma conta conectada. Sem vínculo, o contato fica só na minha carteira e as divisões e dívidas são anotadas por aqui (como antes com "Outra pessoa"). Editar nome e e-mail na folha da pessoa.
- Sem duplicar: mesmo nome (com ou sem @), mesmo e-mail ou mesma conta não viram dois contatos. Ids com sorteio (dois registros no mesmo milissegundo não colidem).
- O e-mail **não** procura contas no navegador (regra de segurança: nada de @ ↔ e-mail no front). Vincular por e-mail precisa de uma função no servidor — proposta, não implementada.
- Testes: `tests/contatos.test.mjs` (14), `tests/despesas.test.mjs` (9), `tests/grupos.test.mjs` (12), `tests/ui/dividir.test.py` (48); nenhuma migração.

## 2026-12-23 — PE-004.5: responsividade e componentes do Design System (branch `product-experience-004`, sem merge)
- **Causa dos botões quebrados**: uma regra genérica `.mini { display: grid }` (lista de Receber) também pegava todo `.btn.mini` e empilhava ícone e texto. Renomeada para `.mini-lista`; botões padronizados em linha (inline-flex, ícone fixo à esquerda, altura de toque, sem cortar texto).
- **Causa do "Como a Savia calculou" desmontado**: a seção reaproveitava as classes `.entra-det` e `.calc` de outros componentes. Agora é uma seção do componente novo.
- **Causa de palavras partidas** ("Processa|ndo"): `overflow-wrap: anywhere` em nomes e títulos. Agora quebram só entre palavras (com hifenização em português).
- **Seção expansível única** (`components/secao.js`): Precisa de atenção, Processando, Pagas, Pendências anteriores, Próximos ciclos e Como a Savia calculou com ícone, título, quantidade embaixo, total à direita, seta e animação suave; todas recolhidas, avisos urgentes visíveis.
- **Precisa de atenção**: cada compromisso num bloco creme (nome e valor, vencimento, "Falta reservar"), Priorizar e Já paguei lado a lado, "Ajustar meu plano" na largura toda; "No plano" só quando há valor.
- **Pendências e Próximos ciclos** com a mesma linha financeira do app (ícone, nome, situação, valor) e o selo "No plano" no lugar de ações duplicadas.
- **Barra flutuante** sólida, sem desfoque: "Previsto"/"Ainda resta" + valor à esquerda; contas concluídas e barrinha à direita; respeita a safe area.
- **Responsividade**: cartões com container queries empilham pelo espaço real (telas estreitas e fonte ampliada); testado com nome longo, valor de 98.765,43, pesos e fonte 125% em 320px.
- **Design System** centralizado em `styles/savia-componentes.css` e documentado em `docs/DESIGN_SYSTEM.md`.
- Pagamento agendado não mostra mais mensagem de conquista (é registro, não confirmação).
- Testes: UI `pe004_hoje` 106/106 (seções abertas e fechadas sem sobreposição em 320/375/390/430, botões em linha, barra flutuante, extremos, animação); regressão completa.

## 2026-12-21 — PE-004.4: refinamento visual e de interação da Hoje (branch `product-experience-004`, sem merge)
- **Seletor de ciclo** na largura toda: "25 – 31 dezembro" · "Recebimento · 25 dez", setas nas pontas, mais baixo.
- **Resumo verde-claro** com três indicadores (A receber/Recebido · Já pago · Resta, com ícones), barra do que já foi comprometido (anima), "X de Y contas pagas" e o gatinho com um brotinho que cresce com o progresso. Tocar em Recebido/A receber abre as entradas.
- **Banco** fora do resumo: uma linha "Disponível nos bancos" com aviso discreto "N para conferir" (saldos desatualizados + movimentos do banco) e seta para Contas › Bancos.
- **Barra fixa** em pílula verde: o que resta (ou o previsto), barrinha e contas resolvidas.
- **Sem botão Organizar**: segurar ~500 ms e arrastar na própria lista (alça discreta, vibração quando o aparelho tem, linha elevada, espaço que abre, rolagem perto das bordas, Desfazer). Alternativa sem gesto: detalhes › Mudar a posição / Outro ciclo ou trocar. Antecipar contas futuras: Próximos ciclos › Posso antecipar.
- **Deslizar**: contas abertas → Priorizar · Adiar · Já paguei · Editar; pagas → Detalhes · Devolução · Corrigir. Nada financeiro acontece só pelo gesto: "Já paguei" abre a folha em "Já tinha pago" e exige a data real; Corrigir reabre o registro e calcula o banco sem o antigo.
- **Ícones** por conta (cartão, carro, alimentação, transferência, animais, moradia, serviços; recibo no lugar dos três pontos) e por seção (checklist, check, ampulheta, escudo, relógio, calendário), mesmo tamanho e fundo. Seções secundárias num cartão só, recolhidas, sem "!".
- **Botões** em três estilos globais (`.btn.primary`, `.btn.sec`, `.btn.alt`); sem textos sublinhados. "Priorizar", "Incluir no plano", "Já paguei" com check, "Ajustar meu plano".
- **Gamificação leve**: o círculo anima e a conta sai para Pagas/Processando; o número principal "conta" até o novo valor; mensagens curtas que variam ("Mais uma conta resolvida!"…) com Desfazer; conquista ao resolver todas e ao fechar. Movimento reduzido respeitado.
- Testes: UI `pe004_hoje` 84/84 (antes e depois de cair, sexta com pagamentos seguidos, desfazer, corrigir sem contar duas vezes, devolução, gestos sem atrapalhar a rolagem, segurar e arrastar, semana fechada, 320/375/390/430/desktop, perfil iPhone/Safari em Chromium). Regressão completa ok; acessibilidade 62/62.

## 2026-12-20 (4) — PE-004.3: Hoje simplificada para executar o ciclo (branch `product-experience-004`, sem merge)
- Ordem nova: cabeçalho compacto e ciclo · **um resumo** · **Para pagar** (checklist na primeira tela) · Processando · Pagas, Pendências e Próximos ciclos recolhidos.
- **Resumo dinâmico**: antes de cair, o previsto e a data; depois, o que **resta do pagamento** (recebido − já pago − processando/agendado − reservado). Linha compacta Recebido · Já pago · Processando · Resta e barra de progresso; cada pagamento atualiza na hora. "Já tinha pago" não entra; devolvido volta.
- **Barra fixa** ao rolar com o que resta.
- Banco numa linha só: **Livre nos bancos** (reserva, processando e automáticos já descontados, sem contar duas vezes) e aviso de saldo desatualizado; nunca somado ao ciclo. Antes de pagar: "Risco de devolução" quando a conta ficaria sem saldo.
- **Checklist**: ícone pequeno, nome, valor sem quebra (sem repetir USD), círculo de pagar; deslizar revela Para depois · Devolução · Editar; segurar e arrastar reorganiza; tocar na linha abre as mesmas ações (alternativa sem gesto). Depois de pagar, a linha vai para Pagas ou Processando.
- Saíram: cartão "Disponível para usar", os três botões grandes (agora um "+" compacto), "Para resolver agora", os três pontos e o cartão separado do plano. Risco urgente continua visível no resumo.
- Testes: `resumoCiclo.test.mjs` 9/9 (inclui a sexta-feira com pagamentos seguidos e processando); UI `pe004_hoje` 47/47 (estrutura, sexta-feira, barra fixa, deslizar, segurar, 320/430/desktop). Testes de UI antigos atualizados para a nova estrutura.

## 2026-12-20 (3) — PE-004.2: proteção financeira na Hoje (branch `product-experience-004`, sem merge)
- **Disponível para usar** em destaque, separado de: nos bancos, ainda vai sair, protegido (reserva + débitos automáticos), guardado fora (poupança) e próximo recebimento (previsto). Dinheiro previsto foi para o cartão secundário "Plano do ciclo".
- **Reserva mínima por conta** (Contas › banco › "Deixar sempre nesta conta"), com "Disponível para usar nesta conta".
- Saldo desconhecido ou desatualizado não entra na conta e aparece como aviso (nunca zero); saldo do banco e da Savia: vale o mais recente; empate sem hora → "confira".
- **Pagar** em três opções: Paguei agora · Já tinha pago · Ainda vai sair do banco. Mostra quanto fica na conta escolhida depois do pagamento; sem saldo pede "Registrar mesmo assim".
- **"Já tinha pago"** quita sem tirar do ciclo atual e sem descontar o banco de novo (corrige o caso AT&T). Data do pagamento, do registro e do débito separadas.
- "Para resolver agora" com ações rápidas (Pagar, Mover, Editar) por deslizar ou pelo botão ⋯ (teclado: Enter/Esc); atalhos Entrada · Gasto · Pagamento.
- Perfil de teste **@gabi** (senha demo1234): dois bancos com reserva, pagamento processando, débito automático, conta desatualizada, poupança, conta em pesos atrasada.
- Falhas antigas corrigidas: dependiam da data de hoje (planoFlexivel, hoje, pe003) — testes com relógio fixo.
- Testes: `protecao.test.mjs` 17/17, todos os `tests/*.mjs` (23) ok; UI pe004_hoje 41/41, pe004_nav 99, hoje 36, pe003 37, pagamentos 32, saldo 17, b5 17, b51 17, fase3 40, fase4 31, fase5 31, redesign 29, rotas 44, acessibilidade 58. Carteira real e produção intocadas.

## 2026-12-20 (2) — PE-004.1: navegação nova (branch `product-experience-004`, sem merge)
- Barra fixa **Hoje | Planejar | Contas | Evoluir**; sem o menu "Mais". Perfil (inicial) no canto superior direito de toda página → Ajustes.
- A Home virou **Evoluir** (jornada, objetivos, mascote); a página inicial é o **Hoje**. `/`, `/home` e o login levam ao Hoje; `/home/caminho` → `/evoluir/caminho`. Rotas antigas (`/dividas`, `/dividir`, `/ajustes/ganhos`, `#hash`) continuam.
- **Planejar** é da base: "Meus ciclos" + "Planejar uma compra" (módulo que liga e desliga). **Contas** ganhou atalhos para Cartões e dívidas, Meus ganhos, Parcelamentos e Dividir (o que ficava no "Mais").
- Ajustes › "Personalizar menu" → "O que eu uso" (sem a ordem do menu, que deixou de existir).
- Testes: `tests/ui/pe004_nav.test.py` 99/99 (320, 390, desktop; rotas antigas; perfil não cobre nada; teclado). Atualizados para a nova navegação: rotas 44, redesign 29, fase4 31, fase5 31, saldo 18, acessibilidade 58 (axe). Sem regressão: b5 17, b51 17, fase3 40, pagamentos 32. Falhas que já existiam na `main` (dependem da data de hoje): hoje 2, pe003 1, planoFlexivel 1.

## 2026-12-20 — PE-004 Savia Simplificada: proposta (branch `product-experience-004`)
- `docs/PRODUCT_EXPERIENCE_004.md`: diagnóstico (A1–A11), nova navegação Hoje | Planejar | Contas | Evoluir, propostas visuais, fluxo de pagamentos, modelo da reserva de proteção, estratégia de dados, riscos.
- Protótipo isolado com dados fictícios em `prototipos/pe004/` (estilos só com tokens em `styles/pe004.css`); capturas em `docs/pe004/`.
- `tests/pe004_modelo.test.mjs` 12/12. App inalterado; aguardando aprovação.

## 2026-12-18 (2) — Bank Connect 002 publicado em produção; Bank Connect 001 encerrado
- Cópia `savia_copias.wallet_carteiras_antes_bank_20261218_0450` (3/3, idêntica, não exposta).
- **0018 em produção**: antes 4/4, depois 10/10; carteiras idênticas (versões 1, 1, 38); nenhum saldo virou zero.
- `banco` (pacote de produção, sem ferramentas de teste) e `banco-webhook` publicados; Verify JWT continua desligado; chamada sem sessão → 401.
- PR #29 mesclado (`50c5f4a`); gosavia.com serve a versão nova.
- Citibank validado sem desconectar: conexão ativa, token e cursor presentes, 1 conta, 314 transações, 0 duplicadas, 0 conciliações/regras, carteira intacta, 1 vaga consumida (painel Plaid 1/10).
- Primeiro webhook real depois da publicação: **monitoramento pendente** (nenhum aviso chegou até 04:55 UTC).

## 2026-12-18 — Bank Connect 002: correções depois da primeira conexão (savia-dev, branch `bank-connect-002`)
- **Saldo:** a Plaid manda o saldo guardado da última atualização do banco (`/transactions/sync`); o Citibank não informa a hora (`last_updated_datetime` vazio). 0018 grava quando a Savia recebeu e de onde veio (`saldo_obtido_em`, `saldo_fonte`). A tela separa disponível, atual, calculado e "pode estar desatualizado"; desconhecido continua vazio (nunca zero); saldo velho não oferece "Usar o saldo do banco".
- **Avisos que não se perdem:** aviso com outra sincronização em curso vira pedido gravado (`bank_privado.sync_pendentes`), consumido a cada volta e mantido em falha ou interrupção; retomado no próximo aviso, ao abrir Bancos ou ao atualizar. Resultado do webhook passa a ser `PEDIDO_GUARDADO`.
- **Fuso financeiro** configurável (Ajustes › Fuso horário; padrão: o do aparelho): hoje, início da conexão e importações no dia da pessoa; data do banco preservada; semanas fechadas intactas.
- **Reconhecimento financeiro** (`integracao/reconhecer.js`): salário, renda extra, compra, reembolso, pagamento devolvido, pagamento de cartão, transferência própria, remessa internacional, juros/tarifas, rendimento — por vários sinais, não só categoria ou sinal. Remessa internacional pergunta o propósito.
- **Salário variável:** depósito diferente do previsto sugere confirmar a mesma entrada com o valor recebido (previsão guardada, semana recalcula, nunca outro salário).
- **Bancos** mais simples: banco, disponível, hora do saldo, estado; detalhes recolhidos; diferenças só quando relevantes.
- Testes: integração 44/44 (novos 41–44), RLS 212 + `34_sync_saldo` 18/18, ensaio 0018 11/11, `reconhecer.test.mjs` 35/35, UI b5 17, b51 17, fase3 40, fase5 31, saldo 18, hoje 36, pe003 36, rotas 44. **Nada em produção.**

## 2026-12-17 (3) — B6.4: Bank Connect publicado, liberado só para a dona (limite 1)
- Plaid: perfil Savia salvo; Trial 0/10; Citibank disponível.
- Produção: 0017 aplicada; secrets configurados; `banco` e `banco-webhook` publicados e validados; PR #25 mesclado (`3a3071b`); liberação só de @luanabaltar com 1 conexão. Parado antes da primeira conexão (Citibank).

## 2026-12-17 (2) — B6.4: confirmação pelo servidor e pendências
- 0017 (savia-dev): o aviso do navegador sozinho não devolve vaga; o servidor confere com a Plaid (`/link/token/get`, link_token cifrado) e pelo webhook LINK; conclui conexões de abas fechadas; nunca Multi-Item.
- Entrada conciliada usa a data do depósito (corrige o teste b51 dependente de data).
- Mensagens de link e de senha robustas às variações do Supabase Auth.

## 2026-12-17 — B6.4: 0017 controle de novas conexões (savia-dev) e plano da publicação final
- 0017: vaga reservada antes do link_token, gasta quando o Link conclui, limites global/por pessoa no banco (produção nasce bloqueada), corrida e abas duplicadas protegidas, contador que nunca diminui, registro de tentativas, conferência com o painel. Aplicada e testada **só no savia-dev**.
- App: vaga acompanha a troca; Link fechado devolve a vaga; retorno do OAuth funciona em aba nova (celular/Safari).
- Citibank (`ins_5`): OAuth + Transactions, Balance e Liabilities conferidos sem gastar vaga.
- Plano da publicação final com critérios de interrupção (BANK_CONNECT §25.4).

## 2026-12-17 — B6.4: infraestrutura bancária publicada no banco (sem funções, ninguém liberado)
- **0013–0016 aplicadas em produção**, cada uma com verificação antes/depois (5/11, 3/9, 3/8, 4/11 itens ok); carteiras idênticas; 0 conexões; 0 liberações; RLS em 9 tabelas; 0011/0012 preservadas. Cópia `wallet_carteiras_antes_bank_20261217_0511`.
- **Site URL do Supabase Auth → https://gosavia.com**; redirects dos dois domínios mantidos; modelos de e-mail intactos.
- Perfil público da Savia na Plaid e redirect OAuth (ver BANK_CONNECT §24).
- Funções bancárias **não** publicadas; PR #25 sem merge. Roteiros de liberação só da dona e bloqueio geral em `supabase/operacao/`.

## 2026-12-12 — B6.4: privacidade em produção + produção da Plaid preparada (sem publicar)
- Login validado no savia-dev com a 0011 e a transição desligada (@teste1 por @ e por e-mail, digitados pela dona).
- **PR #27 publicado** (`bfc1433`): `LOGIN_TRANSICAO=false`; gosavia.com confere com a `main`.
- **0011 aplicada em produção** depois da publicação: antes 3/3, depois 8/8. Visitante recebe 401 nas consultas de @ → e-mail; a função `entrar` segue funcionando; carteiras idênticas (mesma impressão, 3/3).
- 14/12: login em produção validado pela dona; com a sessão dela, consultas de e-mail → 403. Etapa B: ensaio das bancárias sobre base igual à produção 37/37 + testes combinados; cópia datada das carteiras em produção. Etapa C: painel da Plaid lido (Trial 0/10). Etapa E: proposta da Site URL. **0013–0016 não aplicadas.**
- Etapa D (só código, nada publicado): Plaid Production atrás de travas — par projeto↔ambiente, pacote de teste só no Sandbox, origens e redirect de produção obrigatórios; tela sem selo nem simulação em produção.

## 2026-12-12 — B6.3: primeira publicação controlada (produção)
- Cópia das carteiras dentro do banco e indicadores de integridade (sem dados pessoais).
- **0012 aplicada em produção**: antes 6/6, depois 12/12, dados idênticos; salvamento com versão e conflito entre aparelhos testados numa transação desfeita.
- **PR #26 (PE-003) publicado** em gosavia.com (`cea5042`), com a correção da ponte de devolução.
- Privacidade (0011 revista): solução na branch `seguranca-0011`, validada no savia-dev (visitante deixa de ver e-mails; login, cadastro e recuperação intactos). **Não aplicada em produção.**

## 2026-12-12 — Bank Connect B6 (preparação; produção só lida)
- B6.1: auditoria de produção somente leitura — gosavia.com = `main`; 0012 **não** aplicada; nada do Bank Connect em produção; backups diários de 7 dias, sem PITR (BANK_CONNECT §21.1).
- B6.2 (só savia-dev): migração 0016 (origem manual/regra/sincronização/correção, regra conferida pelo banco, liberação por pessoa); histórico persistente e idempotente na carteira; ferramentas do Sandbox fora do pacote de produção; testes 267 + 165 + 9 + 39 + interface.
- B6.3: PR #26 recebe a correção da ponte de devolução da B5.
- B6.4: plano de produção em `RELEASE_003.md`. Nada executado.

## 2026-12-12 — Bank Connect B5.1: validação final da conciliação (branch `bank-connect-001`; só savia-dev + Sandbox)
- Primeira conexão de carteira antiga: data de início da integração, "Antes da conexão · só consulta", semanas fechadas protegidas, "já registrado" sem duplicar, diferença de dívida do cartão para revisar.
- Assinatura cobrada no cartão sem 2ª despesa; juros/tarifas; entradas parciais, diferentes e atrasadas; devolução fora da janela de 15 dias.
- Regras automáticas com autorização explícita (proposta após 2 confirmações iguais, com descrição), desligar/religar.
- Segurança: desfazer recusa mudança mais nova; carteira grava antes do histórico; histórico reenviado; HSA restrita; empréstimos com dados do provedor.
- Sandbox real (usuário dinâmico + transações criadas pela Plaid): 4 erros encontrados e corrigidos (NSF em TRANSFER; REFUND no cartão; par de pagamento na mesma conta; devolução de pagamento já ligado).
- Testes: regras 255/255, RLS 141/141, API 52/52, funções 7+29, ensaio 0015 8/8, interface 12 suites (b51 17/17). Matriz em BANK_CONNECT §20.

## 2026-12-09 — Bank Connect B5: conciliação inteligente (branch `bank-connect-001`; 0015 só no savia-dev)
- PE-003 integrada à branch do Bank Connect (PR #26 continua separado para `main`).
- Estorno ≠ devolução: 8 tipos de movimento; nenhuma dívida restaurada sozinha; a ponte da PE-003 só aceita devolução confirmada.
- "Conferir movimentos" em Bancos: sugestões com 1 toque, perguntas quando pode mudar uma dívida, esperando o banco, já conferidos com Desfazer; pendente → processando → confirmado sem desconto duplo; contador discreto na Hoje.
- Migração 0015 (aditiva) aplicada no `savia-dev` com verificações (3/3 → 8/8); ensaio 8/8; RLS 141/141.
- ROADMAP: reserva de proteção financeira e simulador de futuro (requisitos e arquitetura, sem implementar).

## 2026-12-09 — Product Experience 003: planejamento flexível e pagamentos devolvidos (branch `product-experience-003`)
- Hoje: "Precisa de atenção" recolhida por padrão, com a quantidade e os urgentes (vence em até 2 dias) visíveis fechada; passar uma conta para depois não apaga o risco.
- Organizar: tocar numa conta abre "para onde vai" (pagar primeiro, próximo ciclo, ciclos posteriores, trocar por outra, posição); arrastar ~500 ms até "próximo ciclo"; "Fora do plano" com adiadas, pendências e contas dos próximos 2 ciclos para trazer; Desfazer em toda mudança; Restaurar sugestões.
- Pagamento processando ("Ainda processando" ao pagar): comprometido no plano, o banco continua mostrando o dinheiro, "ainda vai sair" no topo; "Saiu da conta" desconta uma vez só.
- Pagamento devolvido (total ou parte), com motivo e destino (neste ciclo, próximo — sugerido —, organizar depois); funciona em semana fechada sem reabrir; desfazer.
- Pronto para a B5 do Bank Connect (pendente/confirmada/estorno com chave idempotente), sem implementar a B5.
- (B6.3) Ponte para o Bank Connect corrigida antes do merge: um crédito só vira devolução quando vier classificado como pagamento devolvido **e** confirmado pela pessoa; reembolso, estorno comercial, transferência revertida e pendente removida nunca restauram a obrigação (mesma regra da B5).
- Testes: 20 de regras + 36 de interface; suites existentes passando (2 testes ajustados à regra nova de atenção).

## 2026-12-09 — Bank Connect: validação real no Sandbox da Plaid (preview + savia-dev; nada em produção)
- Plaid Link real (Citibank via OAuth de teste), contas, saldos, 78 transações, cartões com mínimo/vencimento/APRs, empréstimos, 9 webhooks assinados, sincronização sem duplicar e sob trava, reconexão em modo atualização, desconexão com token apagado após a Plaid confirmar, isolamento @teste1 × @teste2 — tudo aprovado (BANK_CONNECT §18).
- Correções achadas no teste: empréstimos marcados como dívida, investimentos "fora da soma", ordem estável das contas, selo longo quebrando linha.

## 2026-12-09 — Bank Connect: ambiente de teste configurado (nada em produção)
- Novo `savia-dev` (org gratuita "Savia Testes"), migrações base + 0012/0013/0014 aplicadas e validadas (12/12, 12/12, 9/9).
- Secrets de configuração e chaves geradas no navegador; funções `banco`, `banco-webhook` e `entrar` publicadas a partir de `supabase/pacotes/` (`scripts/empacotar_funcoes.sh`).
- Vercel: `SUPABASE_URL`/`SUPABASE_ANON_KEY` só para o preview da branch. Plaid: redirect URIs e perfil do app preparados (salvar pendente).

## 2026-12-08 — Bank Connect 001, etapa B4: interface em Bancos (branch `bank-connect-001`, só preview/demonstração)
- Seção "Bancos conectados" em Minhas contas › Bancos: conectar (Plaid Link), ligar contas do banco a bancos/cartões já cadastrados sem duplicar, estado e última atualização, saldo do banco × calculado, reconectar, desconectar com escolha de reter ou apagar.
- Abrir a página só lê o Supabase; Plaid só sob ação da pessoa. Não aparece em gosavia.com.
- Modo demonstração com dados fictícios; testes das regras (10) e conferência visual em 320/390 px e desktop.

## 2026-12-08 — Bank Connect: trava com dono e revogação confirmada (branch `bank-connect-001`, nada aplicado)
- Trava de sincronização com dono, renovada a cada página; contas + transações + cursor gravados numa só transação que confere a trava. Sincronização que perdeu a trava não grava nada nem solta a de outra; saldo mais novo não é trocado por um mais velho.
- Desconexão só apaga o token depois de confirmar na Plaid que o acesso foi revogado; aviso de revogação pelo banco também remove o acesso na Plaid.
- 0014 ajustada antes de qualquer aplicação. Testes: funções 28/28, banco 127/127.

## 2026-12-08 — Bank Connect 001, complemento da B3 (itens 4–10; branch `bank-connect-001`, nada publicado)
- Trava de sincronização por conexão (sem duplicar, sem perder aviso: quem chega depois pede mais uma volta); última sincronização registrada também sem novidade.
- Ação `instituicoes`: catálogo da Plaid para Citi e Chase (OAuth, transações, cartões).
- Mapa de custos no código (`CUSTO`) e na documentação; abrir a Savia nunca chama a Plaid.
- 0014 ampliada antes de qualquer aplicação (trava e última sincronização: 16 funções `bank_srv_*`).
- Testes de recuperação após falha, decisões da pessoa preservadas, trava e cobertura: funções 25/25.
- BANK_CONNECT §15: matriz dos requisitos, custos, configuração (secrets, OAuth, webhook, chave, publicação) e checklist das migrações 0012–0014.

## 2026-12-07 — Bank Connect 001, etapa B3: funções com a Plaid Sandbox (branch `bank-connect-001`, nada publicado)
- Edge Functions `banco` (criar link, trocar token, contas, saldos, cartões, sincronizar, reconectar, revogar, desconectar, testes de Sandbox) e `banco-webhook` (assinatura ES256, repetidos ignorados, revogação apaga o token).
- Criptografia AES-256-GCM com versões de chave (rotação) e contexto amarrado; limites de uso; logs sem dados sensíveis; Production recusado no código.
- Migração `0014_bank_servidor.sql` (ambiente por conexão, limites, funções só do servidor) com verificação, reversão e ensaio.
- Testes: 7 de unidade + 19 ponta a ponta (banco local + Plaid simulada); roteiro `tests/bank/testar_sandbox.sh` para o Sandbox real.
- Frontend não alterado.

## 2026-12-07 — Bank Connect 001, etapa B2: banco de dados e segurança (branch `bank-connect-001`, nada aplicado no Supabase)
- Migração `0013_bank_connect.sql` (aditiva, reexecutável): 7 tabelas `bank_*` com RLS só leitura, schema privado `bank_privado` para token cifrado, cursor e webhooks; funções da pessoa (vincular, conciliar, desfazer, regras, desconectar) e do servidor (conexão, contas, lote idempotente, webhook, status, finalizar desconexão). Não toca na carteira.
- Verificação antes/depois e reversão da 0013; testes `tests/rls/30_bank.sql` (70), `tests/rls/bank_api.py` (27), `tests/rls/ensaio_0013.sh` (7).
- Pacote seguro da 0012: cópia dentro do banco, restauração e limpeza (`supabase/backup/`), ensaio em banco igual à produção (`tests/rls/ensaio_0012.sh`, 28/28). Não exige publicar frontend.
- Frontend não alterado.

## 2026-12-07 — Bank Connect 001, etapa B1: núcleo de integração sem rede (branch `bank-connect-001`)
- `js/integracao/`: modelo normalizado independente do provedor, conversor da Plaid (sem rede), sincronização idempotente, saldos (banco × calculado, desconhecido ≠ zero), conciliação em três níveis, regras de automação autorizadas pela pessoa, auditoria com desfazer e operações idempotentes.
- `tests/integracao.test.mjs`: 40 testes com dados fictícios. Nada do app foi alterado.
- Verificado (só leitura): a migração 0012 ainda não está aplicada em produção; instruções em `BANK_CONNECT.md` (1A).

## 2026-12-07 — Bank Connect 001: proposta da integração bancária (branch `bank-connect-001`, só documento)
- `docs/BANK_CONNECT.md`: arquitetura com a Plaid (só leitura: Link, Transactions, Balance, Liabilities), tabelas `bank_*`, segurança, conciliação pela pessoa, configurações, testes, custos (Trial: 10 Items) e etapas B0–B7. Nada implementado, nenhum banco conectado.

## 2026-12-06 — Brand Identity 001.1: Savia, logo flor e URLs limpas (publicado)
- **Marca:** "Savia Wallet" → **Savia** em todas as telas, título da aba, manifest (Savia/Savia), metadados e Open Graph. Logo flor (recortes da arte aprovada em `assets/brand/`): institucional com slogan no login, cadastro e links de e-mail; horizontal sem slogan na Home, primeiro uso, carregamento, indisponível e 404. A estrela antiga saiu da identidade (estrelas funcionais continuam).
- **Paleta e tipografia** nos tokens: fundo creme, verde-floresta nas ações e na navegação ativa, texto verde escuro, Nunito só na marca. Cores de alerta preservadas. Contraste conferido (axe 0 violações).
- **URLs limpas** (`core/rotas.js`, History API): `/hoje`, `/contas/bancos`, `/ajustes/ganhos`, `/perfil`, `/login`, `/signup`, `/forgot-password`… Atualizar, voltar/avançar, abrir direto, títulos ("Pagamentos | Savia"), rota protegida que volta depois do login, 404 da Savia. `/#rota` antiga vira `/rota` no navegador; fragmentos de autenticação continuam no fluxo de login. Reescritas explícitas no `vercel.json` (destino `/`: com `cleanUrls`, `/index.html` redireciona e quebrava as rotas diretas); caminhos absolutos no `index.html`.
- **gosavia.com** incluído em `PRODUCAO_HOSTS` (o domínio ainda não está conectado). Links de e-mail continuam voltando para a raiz. Passo a passo em `DOMAIN_MIGRATION.md`.
- **Não mudou:** chaves de armazenamento (`savia-wallet:*`), tabelas, RLS, regras financeiras, dados. Templates de e-mail do Supabase ainda com o nome antigo (aguardando autorização).
- **Corrigido de passagem:** aviso do ambiente de teste no login quebrava em colunas no celular.
- **Testes:** `rotas.test.mjs` (6) e `ui/rotas.test.py` (44) novos; `tests/servidor.py` reproduz as reescritas da Vercel; e2e de login, links, sincronização e dados locais passando.

## 2026-12-06 — Hoje: planejamento positivo por ciclo (publicado)
- **Origem dos USD 4.309,74:** o "Falta cobrir" somava tudo que o plano não alcançava: contas do ciclo sem dinheiro, **todo o acumulado de semanas anteriores** (o motor carrega cada conta não coberta para a semana seguinte, em cascata), restos de pagamentos parciais, contas adiadas e a parte do Airbnb. "Próxima semana" (3.544,89) + Airbnb (764,85) = 4.309,74. O indicador saiu.
- **Topo:** "Dinheiro previsto" do ciclo, barra Já pago · Planejado · Livre, mensagem honesta ("Seu dinheiro previsto já tem destino" / "X ainda sem destino" / "o comprometido passa X do previsto"), entradas recolhidas e o saldo real dos bancos discreto. Os seis cards saíram.
- **Classificação** (`core/ciclo.js`): No plano · Precisa de atenção · Próximos ciclos · Pendências anteriores. Nada é marcado como pago, negociado ou adiado sozinho; datas originais e o estado de atrasada ficam como estão.
- **Airbnb e afins:** aparecem em "Precisa de atenção" com No plano | Falta garantir (somam o total). Reserva parcial não vira pagamento. Se a minha ordem deixou a conta para depois, aparece o aviso (decisão: só avisar, não reordenar).
- **Ciclo:** pagamento de sexta 11 → "Ciclo de 11 a 17 dez"; a conta que vence numa sexta passa a ser paga com o dinheiro daquela sexta. Vale a partir do ciclo aberto na primeira abertura com esta versão (`state.cicloContas.desde`); semanas anteriores e pagamentos registrados não mudam.
- **Testes:** `ciclo.test.mjs` (10: regra do ciclo sem dia repetido/pulado, conta do dia 18, histórico, Airbnb, atrasadas fora do indicador, adiada, mais/menos renda, ordem manual, distribuição); suítes `hoje`, `pagamentos`, `redesign` e `saldo` atualizadas.

## 2026-12-06 — Atualizar saldo não é mais despesa; Hoje mostra o plano separado (branch `ajuste-saldo-simples`, só preview)
- **Bug:** atualizar o saldo de um banco guardava a diferença (calculado − real) como "Taxas e ajustes" na semana aberta, e a Hoje descontava esse valor do disponível. Diferenças de semanas e datas antigas viravam despesa da semana atual (diagnóstico: `DIAGNOSTICO_TAXAS_AJUSTES.md`).
- **Atualizar saldo** só grava o saldo e a data; a conferência fica em `state.conferencias`, como histórico. Nenhum gasto, taxa ou ajuste é criado. Aviso: "Saldo atualizado".
- **Registros antigos** (`ajustesSaldo`) ficam guardados, sem apagar, e deixam de entrar no orçamento (`core/caixa.js`, Hoje e Semana fechada).
- **Taxa real** continua sendo um gasto registrado e sai do saldo do banco uma vez.
- **Hoje:** o topo virou "Meu plano da semana": Recebido, Previsto, Já pago, Contas no plano, Falta cobrir e Nos bancos (mesmo saldo da Home e de Bancos). Destaque: Falta cobrir, ou Sobra no plano. "Como a Savia calculou" mostra o caminho e o saldo do banco como informação, fora da conta.
- Sem migração, sem página nova, sem mudança nos dados de ninguém.
- **Testes:** `saldoConferencia.test.mjs` (6) e `ui/saldo.test.py` (17) novos; `hoje`, `pagamentos` e `redesign` atualizados para o topo novo.

## 2026-12-05 — Cadastro de conta: "Como pago → Cartão" (e Automático) não voltava mais para Manual
- **Bug:** ao tocar em Cartão, o formulário redesenhava antes de existir um cartão escolhido. A forma era deduzida só dos dados salvos (`cobraEm`/`debito`), voltava para Manual e a escolha do cartão nunca aparecia. Acontecia o mesmo com Automático.
- **Correção:** a escolha feita na hora (`forma`) vale mais que os dados antigos (`pages/cadastros.js`, `formaDe`). Ao editar uma conta salva, a forma continua vindo do `cobraEm`/`debito`. O campo `forma` não é gravado.
- **Teste:** `tests/ui/fase5.test.py` agora toca em Cartão e Automático e confere que a conta salva fica cobrada no cartão escolhido (31/31).

## 2026-12-05 — Hoje: o seletor volta a mostrar a semana em que estou
- Desde a UX Hoje v2 o seletor dizia "Contas de 12 a 18 dez" (os dias em que vencem as contas pagas com o pagamento de 11/12), parecendo que a semana atual era a próxima.
- Agora mostra **"Semana de 5 a 11 dez"** e, embaixo, **"pagamento de 11 dez"**, a mesma convenção do resto do app (a semana termina no dia do pagamento; ver o commit c647ee5). Cada conta da lista continua mostrando a própria data de vencimento.
- Só o texto do seletor mudou: a semana aberta, as contas da lista, as entradas e os cálculos são os mesmos.
- Testes `hoje` (o cenário lê a semana pelo novo texto) e `pagamentos` atualizados.

## 2026-12-05 — Product Experience 002, Fase 6: validação (branch `px-002-fase6`, só preview)
- **Validação completa:**
  - unidade 110/110, `entrar` 16/16;
  - RLS 43 OK, API 11/11;
  - login (33, 14, 22, 9), links 94/94, dados no aparelho 29/29, sincronização 17/17, fundação 39/39, login na interface 15/15, produção indisponível 22/22;
  - interface (29, 32, 34, 40, 31, 28) e percurso 31/31.
- **Acessibilidade:** axe-core (WCAG 2.1 AA) em 27 telas e folhas, celular e desktop: 0 violações depois das correções.
  - `--ink-3` #5F6E63 e `--green` #30775B, para contraste ≥ 4,5:1;
  - estrela de "Minha meta" com `role="img"`.
- **Testes:**
  - `fundacao`, `ui_auth` e `links` atualizados para as telas novas de Ajustes e o editor novo;
  - `hoje.test.py` não depende mais do dia em que roda (34/34).
- **Relatório antes × depois** da PX-002 inteira em `SAVIA_UX.md`.

## 2026-12-05 — Product Experience 002, Fase 5 (branch `px-002-fase5`, só preview)
- **Dinheiro extra** saiu do Mais, da personalização e do primeiro uso; entradas extras seguem em Hoje → Outra entrada; nada apagado (rota e lógica de renda variável preservadas).
- **Personalizar menu:** interruptores com ícone e descrição; ordem por arraste (ou ↑/↓ no teclado).
- **Parcelamentos:** total por mês, parcela N de M pela data, quando termina, barra.
- **Moedas e câmbio:** lista com código, cotação, origem (Mercado · Pagamento · Manual) e data; cotação antiga sinalizada.
- **Segurança:** menu; senha e e-mail em telas próprias; privacidade, dados e encerrar sessão.
- **Textos:** Paguei no lugar de Registrar pagamento; Nova conta; Cadastrar meus ganhos.
- **Desktop:** colunas em Home, Hoje, Ajustes e Dívidas.
- Nova suíte `tests/ui/fase5.test.py`.

## 2026-12-05 — Product Experience 002, Fase 4 (branch `px-002-fase4`, só preview)
- **Home:** "Olá"; Meu dinheiro (bancos, entradas recebidas com o previsto nomeado, já paguei) com ocultar valores; próxima ação "Organizar pagamentos"; Minha jornada com Minha meta, Próximo passo, marcos concluídos e outras metas em botões; Meu planejamento recolhido (nada excluído; "Prioridades" e "Próximas contas").
- **Planejar uma compra:** tipos opcionais, nome, valor e moeda, atalhos de data; resposta em quatro estados (Cabe · Melhor esperar · Vamos proteger suas contas · Preciso de informações), cada um com uma ação; detalhes recolhidos; protegido ≠ coberto.
- **Correção:** "cabe/fecha" agora soma o que o plano realmente cobre da compra até a data (antes uma compra impossível podia aparecer como opção).
- **Metas:** cartões com barra de progresso e próximo passo.
- Nova suíte `tests/ui/fase4.test.py`.

## 2026-12-05 — Product Experience 002, Fase 3 (branch `px-002-fase3`, só preview)
- **Bancos:** total, quantidade e distribuição (sem proporção quando há saldo negativo ou a conferir); atalhos Banco · Transferir · Extrato; folha do banco com saldo, última conferência, Atualizar saldo, Transferir, Movimentações, Importar extrato e Editar.
- **Gastos:** resumo do período, categorias que filtram, busca, lista por dia; apagar só nos detalhes, com confirmação.
- **Dívidas:** Falta quitar; abas Meu plano · Cartões · Outras dívidas; próximo passo, prioridade, progresso, previsão e juros; "Entender meu plano".
- **Cartões:** componente único em Dívidas e Ajustes; Devo agora ≠ Fatura informada; quitados separados; atualização rápida de fatura, mínimo e vencimento.
- **10.5:** a tela não diz mais "juros mais altos primeiro" quando a ordem guardada é outra; compara as duas ordens e só troca com confirmação.
- **Dividir:** Você deve | Te devem; abas Acertos · Contas · A receber; uma linha por pessoa com Recebi/Paguei; contas agrupadas por pessoa com um único controle Dividido/Paguei sozinha; nova conta em folha curta mostrando a divisão; A receber separado e fora do disponível.
- Divisão por porcentagem: proposta técnica em `SAVIA_UX.md`, não implementada (mexe na regra compartilhada).
- Nova suíte `tests/ui/fase3.test.py`.

## 2026-12-05 — Product Experience 002, Fases 1 e 2 (branch `product-experience-002`, só preview)
- **Design system:** paleta mais clara e neutra, texto com contraste conferido (tokens `*-ink`), escala tipográfica (`--t-xs … --t-h1`), raios menores, quase sem sombra. Novo `styles/ds.css` com toggle, linha de menu, símbolos, barra do plano, busca, abas compactas e linha financeira.
- **Ajustes vira menu** (Meu dinheiro · Minha jornada · Meu aplicativo, perfil e Sair). Cada item abre sua tela com "‹ Ajustes". Perfil e Segurança são telas próprias. A página inicial passa de 108 campos no DOM para 0.
- **Gerenciador de contas a pagar compartilhado** (`components/gerenciadorContas.js`) em Contas e em Ajustes: busca, abas Contas/Atrasadas/Futuras, categorias recolhíveis com ≈/mês, tocar para editar, organizar por categoria. Ajustes → Contas a pagar: de 2,9 telas para 1.
- **Cadastro de conta mais rápido:** Nome, Valor, Repete (Única/Semanal/Mensal/Outra), Vencimento, Como pago (Manual/Automático/Cartão), Categoria sugerida pelo nome; o resto em "Mais opções" (toggles). Editar abre o resumo e cada linha leva ao campo. Confirmação curta; sem conexão, avisa que ficou guardado no aparelho.
- **Hoje compacta:** Disponível agora + Recebido/Previsto em colunas; "Entradas" e "Como a Savia calculou" separados e recolhidos; Prioridade com prazo, tipo, total e barra Pago · Reservado · No plano · Falta planejar; linhas com ícone da categoria e moeda uma vez no cabeçalho; atalhos Nova conta · Gasto · Pagar cartão; entradas tocáveis na linha inteira.
- **7.10:** compromisso integral que vence antes da próxima entrada não aparece mais em "Próxima semana" (antes "Vai para a próxima semana"); fica como prioridade com quanto falta planejar. Só apresentação: a regra de alocação não mudou (causa em `SAVIA_UX.md`).
- Docs: novo `SAVIA_UX.md`; `DESIGN_SYSTEM.md` e `ROADMAP.md` atualizados. Testes de UI adaptados aos novos textos.

## 2026-12-05 — Hoje mais fácil de usar (branch `ux-hoje-v2`, só preview)
- **Dinheiro da semana:** "Disponível agora" é o maior número e só conta o que já foi recebido (antes contava a entrada prevista). A entrada aparece com data e estado ("Entrada prevista em 11 dez" / "Recebido em 11 dez"). "Ver entradas" mostra previsto, recebido, saiu, agendado, reservado, taxas e o que ainda está no plano.
- **Seletor:** "Contas de 12 a 18 dez" (sem a segunda linha de datas).
- **Prioridade da semana:** compromisso com prazo ou cartão sem dinheiro → "Airbnb (JOA) · Pagar por inteiro até 17 dez · Faltam USD X no plano" + **Revisar plano** (prévia do que muda, conflitos, escolha manual, deixar o cartão atrasar). Substitui o alerta do cartão que repetia o nome.
- **Compromissos agrupados** pelas ligações dos registros: uma linha só (ex.: Airbnb em 3 partes), com total, pago, reservado, no plano e falta nos detalhes. Reservar ≠ pagar. Parte paga/reservada de conta que não pode atrasar deixa o resto na mesma semana.
- **Lista:** pendentes primeiro; nome à esquerda (até 2 linhas) e um dado útil embaixo; sem "⋯" — tocar abre detalhes e ações; a caixinha tem alvo próprio. **Organizar** no cabeçalho mostra as alças (segurar ~500 ms; rolar antes cancela) e "Restaurar ordem sugerida". **Adicionar** reúne Conta avulsa, Registrar gasto e Pagar cartão.
- **Recolhidas:** Pagas, Atrasadas ("Incluir nesta semana" mesmo sem dinheiro / "Já no plano") e Próxima semana, com quantidade e total.
- **Semana fechada:** "Sobrou na semana · USD X" com o gatinho, Entradas recebidas e Pagamentos alinhados, Ver cálculo (reservado, agendado, taxas e câmbio), Ver pagamentos recolhido, Ir para a semana atual.
- **Contas:** conta recorrente pode ser "Cobrar no cartão → X" (lista mostra "Netflix · Amex"); entra na fatura e não sai do caixa duas vezes.
- **Início:** nome do objetivo + % abaixo da trajetória; se faltar dado, diz o que informar.

## 2026-12-04 — Celular: arrastar contas, 4 abas e avanço na Home (branch `ajustes-celular`, só preview)
- **Arrastar para reordenar** (Hoje → Contas desta semana): alça ⠿ nas contas que podem mudar de lugar. Segurar (~180 ms) ou deslizar na alça começa o arraste; a linha flutua e uma faixa verde mostra onde encaixa; perto da borda a página rola. Ao soltar, salva a ordem da semana (`state.ordem[iso]`) e o plano recalcula. Toque curto e rolagem pelo resto da linha não arrastam. Teclado: ↑/↓ na alça. Componente reutilizável `js/components/arrastar.js`.
- Menu ⋯: sai "Subir/Descer uma posição"; ficam "Pagar primeiro", "Passar para a próxima semana" e "Ou levar para a posição" (alternativa sem arrastar).
- **Barra de baixo com 4 abas iguais**: Home, Hoje, Contas (Minhas contas) e Mais; ativa em verde com traço. Sai o "+" flutuante e o atalho extra. As ações ficam onde a coisa mora: Hoje ("Despesa única", "Registrar gasto", "Pagar cartão"), Contas ("Adicionar banco", "Registrar gasto", "Adicionar conta a pagar"), Dívidas ("Pagar cartão", "Adicionar cartão"), entradas na Hoje ("Outra entrada"). Meu menu perde "pôr na barra".
- **Home**: o percentual e a barra do objetivo em vista voltam para o cartão do gatinho, logo abaixo da ilustração e antes de "Próximo marco" ("x% do objetivo"; objetivos contínuos: "x de y em dia"). Mesmo número que move o gatinho.

## 2026-12-04 — Futuras que não podem atrasar (branch `futura-nao-atrasa`, só preview)
- Em Ajustes → Futuras, nova marca "Não pode atrasar" (ex.: reserva que cancela se não pagar até a data).
- Marcada, a futura entra na camada "inadiáveis" (com cartões e contas que não podem atrasar), antes das atrasadas. Sem a marca, nada muda.

## 2026-12-04 — "Disponível agora" sempre visível (branch `disponivel-visivel`, só preview)
- Saiu de dentro de "Ver entradas" e fica no cartão "Dinheiro que entra na semana", logo abaixo do valor e do status, antes de "Ver entradas". Aparece uma vez, no mesmo lugar com o cartão aberto ou fechado.
- Mesmo cálculo (já entrou − já saiu) da semana exibida; "Para o plano", "Já entrou" e "Já saiu" continuam na expansão.

## 2026-12-04 — Linhas de "Contas desta semana" mais compactas (branch `linha-paga`, só preview)
- Estado e ação num controle só, abaixo do valor: "✓ Paga", "○ A pagar", "◌ Agendada" (caixinha 18px + texto, 5px entre eles; o rótulo inteiro é tocável, ≈40px). Desmarcar "Paga" continua desfazendo; marcar "Agendada" confirma.
- O "⋯" fica antes do valor; linha sem menu não reserva mais a coluna. Valores alinhados à direita em todas as linhas.
- Nome da conta: até 2 linhas antes de cortar; conta paga sem riscado, em tom secundário.

## 2026-12-04 — Caixa de "pago" (branch `check-visual`, só preview)
- O ✓ saía do lugar: uma regra antiga da importação de extrato (`.check { display: flex; align-items: flex-start }`) valia para todas as caixas. Agora só vale para rótulos.
- Caixa nova: contorno visível quando vazia; marcada = verde cheio com ✓ branco centralizado (imagem SVG); Agendada = contorno lilás tracejado; foco com anel lilás; área de toque maior.
- Linha paga: só o texto esmaece; o ✓ continua forte.

## 2026-12-03 — Despesa única na semana (branch `hoje-despesa-unica`, só preview)
- Hoje → "Contas desta semana" → "+ Despesa única nesta semana": abre "Adicionar conta a pagar" com "Repete? Não" e a data dentro da semana que está na tela.
- Corrigido: conta única lançada com data já vencida (inclusive antes do começo da carteira) entra como **atrasada no pagamento em aberto**, com a data real guardada; antes caía numa semana passada e ficava invisível.
- "Registrar pagamento" também nas contas de "Atrasadas" e "Vai para a próxima semana" (pago ou agendado): um pagamento programado sempre pode ser registrado; agendado sobe para a lista como comprometido.
- Testes: `tests/ui/hoje.test.py` (32), `tests/contasPagar.test.mjs` (12).

## 2026-12-02 — Hoje simples (branch `hoje-simples`, só preview)
- Topo: "Dinheiro que entra na semana" com total e data ("Previsto para 04/12"); "Ver entradas" abre a composição, "Outra entrada", "Meu pagamento" e o orçamento com rótulos (para o plano, já entrou, já saiu, disponível agora). Saiu o bloco "Com $X eu pago".
- Uma lista só, "Contas desta semana", aberta; "Atrasadas" e "Vai para a próxima semana" recolhidas.
- "Incluir nesta semana" nas atrasadas: entra inteira, sem tirar dinheiro de outra conta; aviso âmbar "Faltam $X para cobrir as contas selecionadas"; tirar do plano / devolver à próxima; escolhas por semana.
- Agendado fica "Agendada" até confirmar (caixa na linha ou ⋯); parcial mostra "no plano $X de $Y" e o resto vai para a próxima.
- Testes: `tests/pagamentos.test.mjs` (15), `tests/ui/hoje.test.py` (28); UI de redesign e pagamentos atualizados.

## 2026-12-02 — Pagamentos da semana (branch `evolucao-002-pagamentos`, só preview)
- **Cartão nunca atrasa em silêncio:** o mínimo do cartão só sai da lista quando o pagamento é marcado (antes, "o dinheiro cobria" contava como pago e o mínimo sumia ao fechar a semana). Mínimos de cartão vêm antes das outras atrasadas.
- **Alerta do cartão:** "Faltam $X para não atrasar <cartão>" + "Montar novo plano": escolho o que passa para a próxima até liberar o valor, ou deixo o cartão atrasar (com o risco avisado).
- **Minha ordem da semana:** ⋯ em cada conta → Pagar primeiro, Subir, Descer, Passar para a próxima; "Voltar à ordem sugerida".
- **Comprometido primeiro:** pagamento marcado com data futura fica **agendado** e já conta; **débito automático** (contas fixas, parcelamentos e mínimo de cartão) sai inteiro na data; se o comprometido passa do que entra, o app avisa.
- **"Não pode atrasar"** em qualquer conta (ex.: aluguel): mesmo tratamento do cartão.
- **"Com $X de dd/mm eu pago":** o topo da Hoje mostra quais contas o dinheiro da semana cobre, na ordem, e quanto sobra ou falta.
- **Pagar cartão** no "+": qualquer valor, agora ou agendado (ex.: $120 para sexta); cobre o mínimo em aberto daquela semana.
- **Fechar semana** mostra o que ficou sem marcar como pago. Título do período: "dinheiro de 04/12 · contas de 05/12 a 11/12".
- Demo: conta atrasada do perfil @ana com grupo de conta a pagar.
- Testes: `tests/pagamentos.test.mjs` (11), `tests/ui/pagamentos.test.py` (28); regressão verde.

## 2026-12-01 — Redesign mobile (branch `redesign-mobile`, só preview em demonstração)
- **Contas e cadastros:** "+" só com ações (Registrar gasto, Adicionar conta a pagar, Adicionar banco, Adicionar cartão); "Mais" abre as páginas. Minhas contas em Bancos, Gastos e Contas a pagar. Banco com ícone, nome e saldo; conferir saldo, editar e copiar dados no detalhe; transferir e importar extrato na área de Bancos. Cadastro do banco com Banco e Tipo primeiro, conta/routing/taxa em "Mais detalhes" (routing com dígito verificador). Conta a pagar começa por nome, valor e vencimento; moeda trocável; "Repete?" revela a frequência; categoria pré-selecionada ao entrar por ela.
- **Corrigido:** em Ajustes, "Adicionar em <categoria>" não mostrava o formulário. Causa: a tela é desenhada duas vezes seguidas e o evento atrasado do primeiro desenho fechava a seção aberta no segundo.
- **Home:** objetivo principal (★) → próximo passo com ação direta → jornada compacta (gatinho maior, próximo marco, "Ver caminho completo") → outros objetivos. "Apagar os incêndios" virou "Colocar as contas em dia"; cenário mais suave; selos só para previsto, estimativa e falta dado.
- **Atrasos:** a Home contava só as contas cadastradas em atraso; a Hoje, também as que passaram de um pagamento anterior sem pagar (por isso 6 × 7). Agora as duas usam `core/atrasos.js` no mesmo período.
- **Hoje:** Atrasadas, Vencem nesta semana, Dinheiro que entra; o que vai para a próxima semana aparece antes de "Fechar semana".
- **Objetivos e Dívidas:** primeiro uso com "Colocar minhas contas em dia", "Quitar minhas dívidas" e "Guardar dinheiro". "Quitar minhas dívidas" oferece os cartões e dívidas já cadastrados (`vinculos`). Organizar dá feedback do gatinho sem mexer no progresso. Dívidas mostra "Quanto falta pagar" e "Por onde começar"; quitação como previsão.
- **Demais telas:** Dividir com "Você precisa pagar" e "Você tem a receber"; "Dinheiro extra" com o total primeiro; "Planejar uma compra" com "Quanto custa" e "Como muda sua semana"; Ajustes sem numeração, com ícones e atalhos. Carteira com mais de uma moeda mostra o código (USD, BRL, ARS); nenhum "$" fixo nos campos.
- **Segurança e dados:** a folha de cadastro some ao sair da conta (antes ficava sobre o login com o rascunho da conta anterior). Sincronização: um erro ao desenhar a tela não interrompe mais a gravação; novas tentativas em 3 s, 10 s e depois a cada 30 s.
- Testes: `tests/ui/redesign.test.py` (29); e2e atualizados para a folha nova; regressão completa verde.

## 2026-12-01 — Evolução 002, fase S: sincronização robusta (branch `evolucao-002`, não publicada)
- **P4 (duas abas ou aparelhos):** cada gravação leva a versão que o aparelho conhecia. Se o banco mudou, o app junta as alterações (listas por id, campos por campo) em vez de sobrescrever, e avisa "Juntei alterações feitas em outro aparelho". Migração `0012_sincronizacao.sql` (coluna `versao`, gatilho e RPC `wallet_salvar_carteira`), com rollback e verificações antes/depois.
- **P5 (sem internet):** envia sozinho ao voltar a internet, ao voltar para a aba e a cada 30 s em erro. A aba parada busca a versão nova quando volta a ficar visível.
- **P10 (sair):** com tudo enviado, a cópia da conta é apagada do aparelho. Com pendência, fica guardada, o login avisa e ela é enviada no próximo login.
- Compatível com a versão publicada (que grava direto: o gatilho sobe a versão e o app novo junta) e com banco sem a 0012 (grava como antes).
- Testes: RLS 43 (11 novos), `mesclar.test.mjs` 12, `sincronizacao.test.py` 17; `fundacao` (38) passa a rodar com a 0012 e verifica o conflito entre aparelhos e a volta sozinha; `dados_locais` (28) atualizado para a limpeza ao sair. Regressão completa verde.
- Plano de aplicação da 0012: `docs/RELEASE_002.md`. Nada aplicado em produção.

## 2026-12-01 — Proposta da Evolução 002 (só documentação)
- `ROADMAP.md`: pagamentos que pensam no risco. Cobre: valor inteiro como padrão (cartões aceitam parcial); débito automático; reserva antes do vencimento; motor de risco; ranking da pessoa; mover no plano; valor variável do mês; atraso com valor devido; cartões com moeda própria e com limite garantido por depósito. Nada implementado.

## 2026-11-29 — Produção: Release 001 publicada (etapa G)
- PR #2 (`evolucao-001` → `main`) mergeado no `fcae0a9`, com a autorização da proprietária. Deploy de produção concluído na Vercel.
- No ar: login pela função `entrar` (login legado mantido até a 0011), links de e-mail (convite, confirmação, recuperação, troca de e-mail), Goal Engine, cópia local pelo id da conta e proteção na troca de conta.
- Sem migração neste deploy; a 0011 não foi aplicada e os modelos de e-mail continuam os padrão. Release **não encerrada**: faltam os testes pós-merge (etapa H).

## 2026-11-28 — Produção: etapa F concluída
- Edge Function `entrar` atualizada com o código do commit `c252bf0` (IP pelo `CF-Connecting-IP`; destino só nas origens da Savia) e testada no Supabase hospedado: 14/14, zero alertas. Logs conferidos pela proprietária.
- Preparação da etapa G registrada no `RELEASE_001.md`: PR #2 sem conflitos, regressão final, rollback compatível e checklist GO/NO-GO. O app novo ainda não foi publicado.

## Release 001 — validação pré-merge (branch `evolucao-001`, não publicada)
- **Cópia local antiga:** alterações não sincronizadas da versão publicada (chave pelo @) voltam para a conta só com prova de dono (`js/core/legado.js`): chave igual à da versão antiga, registros em comum com a carteira do banco e cópia mais nova. A versão do banco substituída fica guardada no aparelho. Sem prova, nada é importado nem apagado.
- **Troca de conta:** `limparSessao` grava o pendente da conta anterior e zera toda a memória dela. Gravações, cotação e publicação de outra conta são descartadas. Nada é gravado antes de a carteira ser conferida com o banco (antes, a carteira vazia podia ser gravada por cima).
- **Links:** a URL limpa é sempre um caminho do próprio site. Os tokens que chegam no `#access_token` são trocados duas vezes na hora, e o que ficou no histórico deixa de valer.
- **Função `entrar`** (publicar de novo): IP por `CF-Connecting-IP`; destino do e-mail de recuperação só nas origens da Savia.
- Roteiro `tests/producao/testar_entrar.sh` (etapa F) e testes `dados_locais.test.py` (28) e `legado.test.mjs` (10). Na pilha local, as Redirect URLs agora seguem o padrão da produção (`/**`).

## Release 001 — links de e-mail (branch `evolucao-001`, não publicada)
- **Convite aceito abria o login comum, com o token na URL.** O supabase-js estava em PKCE e recusava o formato `#access_token` dos convites e da recuperação feita pela função; o token ficava na URL. Agora `js/core/retornoLink.js` lê e limpa a URL antes do roteamento, e `js/core/link.js` valida no Supabase com um toque.
- **Novas telas:**
  - aceitar convite → "Configurar minha conta" (@ + senha) → objetivos → carteira vazia;
  - nova senha;
  - confirmação de cadastro e de troca de e-mail;
  - link expirado, já usado ou inválido;
  - link aberto em outro navegador;
  - aviso quando outra conta está aberta no aparelho.
- Cópia local da carteira passa a ser guardada pelo id da conta, com o dono carimbado. O `@` nunca vem do começo do e-mail.
- Senha: mínimo de 12. Ajustes pede a senha atual e o código de reautenticação quando o Supabase exigir. Também dá para trocar o e-mail em Ajustes. Mensagens claras para senha vazada, igual ou errada.
- Modelos de e-mail em português em `supabase/templates/`, com token_hash no `#`. Opcionais; aplicar só depois do merge.
- Testes: `tests/e2e/links.test.py` (94) e `tests/link.test.mjs` (13). O gateway de teste repassa o cabeçalho de versão da API do Auth, e `subir.sh` ganhou `AUTH_PRODUCAO=1` e `MODELOS=savia`.

## 2026-11-28 — Produção: 0010, função `entrar` e e-mails
- `0010_login_seguro.sql` aplicada e validada pela proprietária (22/22 `ok`).
- Edge Function `entrar` publicada, com `SAVIA_ORIGENS` e `SAVIA_HMAC_SEGREDO` configurados e Verify JWT desligado.
- SMTP pelo Resend (domínio `gosavia.com` verificado). Entrega de convite confirmada; o aceite do convite falhava na versão publicada (correção acima, ainda não publicada).

## 2026-11-28 — Produção: correção de segurança 0009 aplicada
- `0009_seguranca_conexoes.sql` aplicada e validada em produção pela proprietária (branch `seguranca-0009`, commit `bbcee64`). Preview validado.

## Release 001 — 0010 revisada (branch `evolucao-001`, não publicada)
- 0010 numa transação; limite de tentativas atômico (`wallet_login_tentar`/`wallet_login_concluir`) no lugar de verificar e registrar separados; HMAC com `SAVIA_HMAC_SEGREDO`; busca por @ só com conexão aceita para quem desligou "encontrável"; gatilho do perfil sem `when others` (conflito cancela o cadastro, incompleto se completa com `wallet_completar_perfil`); todas as funções SECURITY DEFINER com `search_path` vazio; 0011 também em transação.
- Verificações `0010_antes.sql`/`0010_depois.sql`; rollback da 0010 revisado.
- App: completa o perfil ao entrar; em Conexões, escolher o @ se o do cadastro não estiver disponível.
- Teste novo `tests/e2e/login_0010.test.py` (22).

## Release 001 — correções finais antes da publicação (não publicado)
- Domínio oficial: falha de configuração → tela "temporariamente indisponível" com "Tentar de novo"; nunca demonstração; nada apagado.
- Login: transição por `LOGIN_TRANSICAO` (só 404 usa o antigo; falha da função nunca); limites com três chaves (evita bloqueio malicioso); normalização NFKC; CORS recusa outras origens.
- 0009: verificações `supabase/verificacao/0009_antes.sql` e `0009_depois.sql`; recuperação sem voltar a políticas vulneráveis.
- Testes: sessões (expiração, renovação, logout, revogação, recuperação completa), produção indisponível, transição na interface; pilha local com as permissões padrão do Supabase.
- `docs/RELEASE_001.md`: etapas A–K com objetivo, instruções, esperado, validação, interrupção e recuperação.

## Finalização da Product Foundation (branch `evolucao-001`)
- Domínio oficial `savia-wallet.vercel.app` em `PRODUCAO_HOSTS`; banco real só nesse domínio (ADR-013); 14 testes de ambiente.
- Login seguro (opção B): Edge Function `entrar`, migrações `0010` (aditiva) e `0011` (fecha consultas públicas), rollbacks, privacidade do @ em Conexões, cadastro sem revelar e-mail existente.
- 0009 validada contra a versão publicada e preparada como correção isolada (branch `seguranca-0009`), com backup (`snapshot_permissoes.sql`) e rollback.
- `docs/DEPLOY_SEGURANCA.md` (ordem A→E, backup, aplicar, voltar atrás, configurações do Supabase).
- Testes novos: login de ponta a ponta com o Auth oficial (32), 0009 × app publicado (9), interface do login (12), lógica da função (10).

## Evolução 001.1 — 5.7 Integration Hub (só documentação)
- Novo `docs/INTEGRATIONS.md`: mercados (EUA e Brasil), categorias, camada de provedores, entidades compartilhadas, Banking & Open Finance, Credit Health, Travel & Rewards, segurança, central em Ajustes, encaixe na arquitetura e fases.
- Atualizados PRODUCT_VISION, ARCHITECTURE (ADR-011), DATA_MODEL, BUSINESS_RULES, ROADMAP; novo `CLAUDE.md` na raiz.
- Nenhum código, fornecedor, credencial ou infraestrutura alterados.

## Evolução 001.1 — parte 2 (branch `evolucao-001`)
- Ambientes: `?mock` ignorado em produção; sem resposta de `/api` → demo (exceto `PRODUCAO_HOSTS`); preview com URL de produção → demo; "restaurar dados de teste"; perfis `@dani` (renda variável) e `@eva` (objetivo concluído).
- Segurança: `tests/rls` (SQL + API). Encontradas 3 falhas de isolamento em conexões/compartilhados/funções → `0009_seguranca_conexoes.sql` (não aplicada em produção). Pendente: e-mail exposto no login por @.
- Planejamento: `goals/estrategia.js` separa os conceitos; plano e recursos usam a mesma classificação. Mesmo comportamento da 001.1.
- Moedas: conta sem cotação fica marcada e o app avisa; objetivo "moedas" mostra origem e data das taxas.
- Objetivo na conta corrente: progresso marcado como estimativa.
- Jornada: estados das etapas; mascote pela fração real; barra sem mínimo artificial; Home vazia orientada a objetivos (sai a lista de "5 passos" focada em dívidas).
- Textos: "Ver meu plano", "Dinheiro deste período".
- Testes: 23 regras + 9 ambientes + 30 RLS + 11 API.

## Evolução 001.1 — validação e estabilização (branch `evolucao-001`)
- Ambientes: `api/config.js` + `js/config/ambiente.js`; preview nunca usa o banco de produção; modo demo com perfis fictícios (`js/demo/perfis.js`) e faixa "Teste".
- Planejamento unificado: Guardar dos objetivos passou para depois das obrigações (camada 3,5), por prioridade. **Muda o plano de quem usava o Guardar antes das contas.**
- `goals/recursos.js`: dinheiro da semana (entra, obrigações, sobra para objetivos, livre) na Home e nas recomendações.
- Objetivo alcançado para de guardar; perto do fim guarda só o que falta.
- Contínuos sem porcentagem: "x de n cuidados em dia".
- Classe `.fonte` renomeada para `.origem` (conflito de estilo).
- Testes: 18 cenários.

## Evolução 001 — objetivos (branch `evolucao-001`)
- Novo `js/goals/`: tipos, modelo e migração, necessidades (fonte única), engine e recomendações.
- Onboarding: "O que você deseja alcançar?" (vários, um principal) → "Só o que falta".
- Ajustes → **Meus objetivos**: lista por prioridade, principal, subir/descer, pausar, remover (arquivar), adicionar, editar por tipo, o que falta com atalho, etapas.
- Home: cenário para qualquer objetivo, "Meu caminho" + um chip por objetivo, etapa da vez, recomendações com origem, placar só para dívidas, todas as etapas recolhidas.
- Plano: um item Guardar por objetivo em dinheiro, cada um para a sua conta.
- Removido `components/objetivoCard.js` (substituído pela Home do Goal Engine). `core/objetivo.js` virou camada de compatibilidade.
- Testes: `tests/goals.test.mjs` (12 cenários).
- Docs: esta pasta.

## Antes
- Pagamentos mobile-first (cabeçalho com período, Vai entrar, resumo Disponível, plano em linhas, bottom sheets).
- Minhas contas por categoria editável; Meu objetivo em etapas; Home com a etapa da vez.
