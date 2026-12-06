# Savia — experiência do produto (Product Experience 002)

Documento vivo. Vale para qualquer pessoa ou assistente que mexa na interface. Regras visuais e componentes: `DESIGN_SYSTEM.md`.

## Princípios permanentes de UX

1. **Uma pergunta por vez, só o necessário.** Formulário mostra o essencial; o resto fica em "Mais opções" e abre sozinho quando já tem algo preenchido.
2. **Resumo primeiro, edição depois.** Editar uma conta abre o resumo; cada linha leva direto ao campo.
3. **Nada de formulário permanente na tela.** Páginas de lista e menus não carregam campos; campos só aparecem numa folha (bottom sheet) ou numa tela de ajuste aberta de propósito.
4. **Um lugar para cada coisa.** A mesma lista de contas a pagar (gerenciador compartilhado) aparece em Contas e em Ajustes; o mesmo editor serve para criar e editar.
5. **Números honestos.** Recebido ≠ previsto; desconhecido não vira zero; estimativa tem selo. Nenhuma mudança visual altera regra financeira em silêncio.
6. **Próximo passo claro.** Cada tela tem uma ação principal (verde) e no máximo poucas secundárias (texto verde).
7. **Toque fácil.** Alvos ≥ 44 px, linha inteira tocável, arrastar só de propósito (segurar), teclado sempre como alternativa.
8. **Linguagem curta, em primeira pessoa.** "Minhas contas", "Como a Savia calculou", "Nova conta".
9. **Mobile primeiro**, validado em 320, 375, 390, 430 px, tablet, desktop e com texto ampliado.

## Fases e entrega

Entrega por fases, cada uma com preview em modo demonstração e aprovação da dona antes de seguir. Sem merge na `main` e sem publicação sem aprovação.

| Fase | Escopo | Estado |
|---|---|---|
| 1 — Fundação visual | tokens, tipografia, cores, espaçamentos, componentes | ✅ publicada (PR #14) |
| 2 — Uso diário | Ajustes em menu, gerenciador de contas, cadastro/edição rápidos, Hoje compacta | ✅ publicada (PR #14) |
| 3 — Organização financeira | Dividir, Bancos, Cartões, Dívidas, Gastos (Parcelamentos fica para a Fase 5) | ✅ publicada (PR #15) |
| 4 — Motivação | Home, Objetivos, Jornada, Planejar compras | ✅ publicada (PR #16) |
| 5 — Simplificação global | Parcelamentos, menu personalizável, retirar "Dinheiro extra", câmbio, segurança, linguagem, desktop | ✅ publicada (PR #17) |
| 6 — Validação | regressão, visual, acessibilidade, persistência, isolamento | ✅ branch `px-002-fase6` (preview) |

## O que mudou nas Fases 1 e 2

### Ajustes vira menu
- Antes: uma página longa com todas as seções e **108 campos no DOM** (91 visíveis ao abrir Contas a pagar).
- Agora: menu em três grupos (**Meu dinheiro**, **Minha jornada**, **Meu aplicativo**), linha de perfil e "Sair". Cada item abre a sua tela (`#ajustes/<tela>`) com "‹ Ajustes" para voltar. A página inicial de Ajustes não tem nenhum campo.
- Perfil e Segurança viraram telas próprias, com os formulários recolhidos.

### Gerenciador de contas a pagar (compartilhado)
`js/components/gerenciadorContas.js`, usado em **Contas → Contas a pagar** e **Ajustes → Contas a pagar**:
- busca; abas Contas · Atrasadas · Futuras;
- categorias recolhíveis com quantidade e ≈ por mês (categorias vazias somem);
- tocar na conta abre o resumo para editar;
- "Organizar" por categoria (arrastar ou "por dia");
- criar, renomear, mover e remover categorias.

### Cadastro e edição de conta
- Essencial: Nome · Valor + Moeda · Repete (Única/Semanal/Mensal/Outra) · Vencimento (data ou dia do mês) · Como pago (Manual/Automático/Cartão) · Categoria.
- A categoria é **sugerida pelo nome** ("(sugerida)") e sempre editável.
- "Mais opções": Não pode atrasar, Pagar por inteiro, Dividida, Investimento, Reduz dívida, Começa em, Termina em.
- Editar abre o resumo; cada linha leva ao campo certo.
- Confirmação curta ("Pronto! Conta adicionada."). Se estiver sem conexão ou a sincronização falhou, a mensagem avisa "Guardado neste aparelho; sincroniza quando a conexão voltar." (não muda o comportamento de sincronização, só deixa visível — ver P5).

### Hoje compacta
- Topo: **Disponível agora** grande; Recebido e Previsto (com data) em duas colunas; "Entradas" e "Como a Savia calculou" recolhidos e separados.
- **Prioridade da semana**: nome, prazo, tipo (Pagamento integral / Mínimo do cartão), total e uma barra Pago · Reservado · No plano · Falta planejar, com "Revisar plano" e "Detalhes".
- Lista: ícone da categoria · nome e um dado · valor e estado; moeda informada uma vez no cabeçalho ("em USD").
- Organizar: "Segure e arraste. Só nesta semana." e "Restaurar ordem".
- Atalhos rápidos no fim da lista: Nova conta · Gasto · Pagar cartão (substituem o menu "Adicionar").

## 7.10 — Compromisso com prazo aparecendo em "Vai para a próxima semana"

**Causa.** A alocação (`core/plan.js`) leva para a semana seguinte tudo o que não coube no dinheiro desta semana. A lista "Vai para a próxima semana" mostrava esse saldo sem distinguir uma conta que *pode* esperar de um compromisso integral com prazo **antes da próxima entrada**. No cenário de demonstração (reserva com pagamento integral até 17 dez, próxima entrada depois disso), a parte não coberta parecia "adiada", quando na verdade é falta de cobertura.

**Correção (só apresentação).** Um compromisso integral que vence antes da próxima entrada não entra mais em "Próxima semana"; ele aparece como **Prioridade da semana** com "Falta planejar $X" e "Revisar plano". A regra de alocação **não mudou**. Se for preciso mudar a alocação (ex.: reservar automaticamente antes de outras contas), isso será uma proposta técnica separada, com testes, antes de tocar no Financial Core.

**Testes.** Percurso `val.py` ("prioridade: nome, prazo, pagamento integral, total e quanto falta planejar"; Revisar plano reduz o que falta) e `tests/compromissos.test.mjs`.

## Métricas antes × depois (390 px, conta de demonstração @ana)

| Tela | Antes | Depois |
|---|---|---|
| Ajustes — campos no DOM | 108 | **0** |
| Ajustes → Contas a pagar — altura | 2,9 telas, 91 campos visíveis | **1 tela**, 1 campo (busca) |
| Contas → Contas a pagar — palavras | 74 | 25 |
| Hoje — palavras visíveis | 98 | 83 (mesma altura, 1,5 tela) |
| Home | 1,6 tela, 65 palavras | sem mudança (Fase 4) |
| Nova conta — perguntas visíveis | 9 (com 3 sobre débito/parcial/atraso) | 7 essenciais + "Mais opções" |

Metas de usabilidade da especificação (cadastrar em ~15 s, informação em até 2 toques, entender a Home em ~5 s) são **metas, não resultados comprovados**: precisam de teste com tarefas reais.

## O que mudou na Fase 3

### Bancos
- Resumo com **Total nos bancos**, quantidade de contas e uma barra de distribuição por banco.
- A barra **só aparece quando faz sentido**: com saldo negativo ou ainda a conferir, ela não é desenhada e uma frase explica por quê. Saldo a conferir fica fora do total e isso aparece escrito.
- Atalhos **Banco · Transferir · Extrato**.
- Cada banco tem inicial colorida (sem logos inventados), nome, tipo, data da última conferência e saldo.
- Tocar no banco abre uma folha com saldo, última conferência, **Atualizar saldo** e as ações que já existem: Transferir dinheiro, Ver movimentações e dados, Importar extrato, Editar banco. Não há função fictícia.

### Gastos
- Resumo do período, com total, quantidade e o total do mês.
- As categorias com ícone e valor também servem de filtro. Há busca, e a lista vem agrupada por dia.
- "apagar" saiu da lista: tocar no gasto abre os detalhes, e "Apagar gasto" pede confirmação.

### Dívidas e cartões
- **Falta quitar** em tamanho moderado, com Cartões e Outras dívidas separados.
- Abas **Meu plano · Cartões · Outras dívidas**.
- **Meu plano:** próximo passo em linguagem acolhedora, dívida prioritária, progresso real (quanto já reduzi; só aparece quando há referência), previsão marcada como previsão (ou "falta dado" quando faltam juros), juros estimados e **Entender meu plano**, onde ficam os detalhes.
- **Cartões:** um componente só (`components/cartoes.js`), usado em Dívidas e em Ajustes → Cartões.
  - A lista mostra saldo, mínimo, vencimento, juros e uma barra de uso do limite.
  - Os cartões quitados ficam numa seção separada ("Uma dívida a menos!").
  - Tocar abre os detalhes: **Devo agora** e **Fatura informada** com nomes diferentes, pagamentos e compras depois da fatura, limite, juros e pagamento automático.
  - **Atualizar fatura, mínimo ou vencimento** muda só esses campos; Editar cartão abre o formulário completo de sempre.
- **Outras dívidas:** lista compacta, com detalhes ao tocar. Pagamentos de contas ligadas já descontam do saldo e não contam duas vezes.

### 10.5 — "Juros mais altos primeiro" com outra ordem na tela
**Causa.** A ordem dos cartões no plano é a que ficou guardada em `config.alvos`, escolhida antes. Só os cartões novos entram pelos juros (`core/config.js`, `getSeed`). A página antiga escrevia sempre "Juros mais altos primeiro" e "É o que mais cobra juros" sem conferir. As taxas mostradas e as usadas pelo motor são as mesmas; o problema era só o texto.

**Correção.** A estratégia não muda sozinha:
- a tela diz quando a ordem foi escolhida antes e qual cartão mais cobra juros;
- "Entender meu plano" compara as duas ordens (juros estimados e previsão de quitação);
- só se a troca economizar, aparece **Usar juros mais altos primeiro**, que pede confirmação antes de gravar;
- sem os juros de todos os cartões, a comparação não é feita e a tela diz "falta dado".

### Dividir
- Resumo **Você deve | Te devem**, só com acertos entre pessoas. Abas **Acertos · Contas · A receber**.
- **Acertos:** uma linha por pessoa, com inicial, nome e direção ("Te deve $X" / "Você deve $X").
  - A ação muda conforme a direção: **Recebi** ou **Paguei**, além de **Nova dívida**.
  - Histórico, dívidas anotadas, vincular a um @ e remover ficam nos detalhes, com confirmação. Quem está em dia fica recolhido.
- **Contas:** seletor da semana; contas agrupadas por pessoa ("Com Lia · 3 contas").
  - Cada linha tem ícone, nome, minha parte e **um único controle** de estado (Dividido / Paguei sozinha).
  - Tocar mostra valor total, valor original e conversão, frequência, divisão, com quem, quem paga e a semana.
  - Contas que outra pessoa divide comigo aparecem "De @x", só para leitura.
- **Nova conta dividida:** folha curta. O nome da pessoa só aparece em "Outra pessoa", a divisão é mostrada (barra e a parte de cada um) e "A partir de" fica em Mais opções.
- **A receber:** separado dos acertos. Mostra valor, data prevista, progresso ("$0 recebido de $4.000") e o botão **Recebi**; histórico e remover ficam em Detalhes. Diz na tela que **não conta no disponível**.

### Proposta técnica separada (não implementada): divisão por porcentagem
A especificação pede divisão 50/50, 60/40, personalizada ou por valor exato. Hoje a regra é fixa em `core/divisao.js` (`parte = total / 2`), e essa parte é publicada no livro que a outra pessoa vê. Mudar isso mexe numa regra financeira compartilhada entre duas carteiras, então **não foi feito nesta fase**. Proposta:
- campo opcional `minhaParte` (0–1) em cada conta dividida, com padrão 0,5, para que nada mude nos dados existentes;
- `ocorrencias()` passa a usar `total × (1 − minhaParte)` como o que a outra pessoa deve;
- o livro publicado leva a porcentagem, para os dois lados verem o mesmo número;
- valor exato vira uma porcentagem calculada e guardada junto;
- testes em `tests/` com 50/50, 60/40 e valor exato, ida e volta entre os dois livros.

A tela já mostra a divisão de forma visual (50/50) e está pronta para o controle deslizante quando a regra for aprovada.

### Métricas da Fase 3 (390 px, cenário fictício)

| Tela | Antes | Depois |
|---|---|---|
| Dividir | 2,5 telas, 126 palavras, 6 botões apagar/remover | **1 tela**, 27 palavras, 0 |
| Dívidas | 1,8 tela, 189 palavras | 1,4 tela, 91 palavras |
| Gastos | 4 "apagar" visíveis | 0 (apagar nos detalhes, com confirmação) |
| Ajustes → Cartões | 28 campos | **0** (mesma lista de Dívidas) |
| Bancos | 1 tela, sem distribuição | 1 tela, com distribuição e folha de ações |

### Testes da Fase 3
- Nova suíte `tests/ui/fase3.test.py` (40 verificações): Bancos, Gastos, Dívidas (inclui 10.5 e a atualização rápida que não mexe no resto do cartão), Dividir e A receber, além de larguras de 320 a 1280 px.
- As suítes `redesign`, `pagamentos` e o percurso `val.py` (31/31) passam. `hoje` tem só as 5 falhas de data que a `main` também tem. Testes de unidade: 110/110.
- Com texto ampliado (130%), nada sai da tela. A faixa de categorias de Gastos rola para o lado de propósito.

## O que mudou na Fase 4

### Home
- **Cabeçalho:** "Olá, <@>" e "Um passo de cada vez."
- **Meu dinheiro:** três números compactos.
  - Nos bancos: saldo registrado, ou "parte a conferir".
  - Entradas: só o **recebido**; o previsto aparece com o nome de previsto.
  - Já paguei: o que saiu de fato; agendado e reservado aparecem à parte.
  - Nada previsto aparece como disponível.
  - O **olho** oculta os valores; a escolha fica neste aparelho (`localStorage`) e o cálculo não muda.
- **Próxima ação:** "N contas precisam de atenção" → **Organizar pagamentos**. As outras ações (banco, contas, ganhos, registrar pagamento) continuam como antes.
- **Minha jornada:**
  - **Minha meta** (★), o gatinho e o progresso;
  - **Próximo passo** com previsão, o número de marcos concluídos e o último deles;
  - "Ver caminho completo". As etapas não aparecem todas de uma vez.
  - As outras metas ficam em botões pequenos (tocar mostra a meta, com "Voltar para minha meta"); há "Organizar metas" e "Nova meta".
- **Meu planejamento:** começa recolhido, com um resumo ("Livre $X · objetivos $Y" ou "Faltam $X para as contas"). Ao abrir, aparecem as mesmas linhas de antes: nada foi excluído. Nomes novos: "Prioridades (não podem atrasar)" e "Próximas contas".
- Saíram as frases "Objetivo principal", "Próximo marco", "Dinheiro deste período" e "Só este por enquanto".

### Planejar uma compra
- **Pergunta:** "O que você quer comprar?"
  - Tipo opcional, com ícone: Viagem, Compras, Casa, Tecnologia, Presente, Outro.
  - Nome, valor e moeda (outra moeda é convertida pelo câmbio da carteira; sem câmbio, a tela avisa e não chuta).
  - Para quando: **Esta semana · Próximo mês · Escolher data · Sem pressa**.
- **Botão:** "Ver se cabe no meu plano".
- **Quatro respostas, cada uma com uma ação** (`core/pedidos.js` → `avaliarCompra`; nada é gravado antes de escolher):
  - **Cabe no seu plano:** só quando a compra fica toda guardada até a data **e** nenhuma conta ou prioridade fica descoberta nessas semanas. Ação: Guardar para isso.
  - **Melhor esperar um pouco:** não fecha até a data. Mostra a primeira data em que caberia, como **estimativa**, ou diz que não encontrou uma nos próximos ~6 meses. Ação: Planejar para essa data.
  - **Vamos proteger suas contas:** nessas semanas há conta ou prioridade sem cobertura. Diz qual, quanto falta e em que semana, e avisa quando ela já estava descoberta mesmo sem a compra. Ação: Ver minhas contas.
  - **Ainda preciso de algumas informações:** sem entradas cadastradas. Ação: Cadastrar meus ganhos.
- **Sem pressa:** procura a primeira data em que cabe.
- **Ver os detalhes:** quanto custa, as formas de guardar (como antes), as parcelas e o efeito na previsão de quitação dos cartões.
- **Compras planejadas:** lista compacta; remover fica nos detalhes, com confirmação.
- **Já no plano:** compromissos protegidos aparecem com o escudo e a frase "Prioridade: não pode atrasar". A tela explica que protegido não quer dizer coberto.

**Correção encontrada ao testar.** O "não fecha" antigo (`impacto().naoFecha`) só avisava em casos raros. Uma compra de $60.000 em 4 semanas aparecia como possível, com a quitação atrasando 560 dias. Agora "fecha" (`fechaAte`) soma o que o plano realmente cobre da compra, e do que ela carrega de uma semana para outra, até a data. A regra de alocação não mudou: é só a leitura do plano.

### Metas (Ajustes → Meus objetivos)
- Cada meta virou um cartão com barra de progresso e "Próximo passo".
- As etapas ficam em "ver o caminho completo".
- Continuam iguais: principal, ordem, pausa, edição e reaproveitamento dos dados.

### Métricas da Fase 4 (390 px, cenário fictício)

| Tela | Antes | Depois |
|---|---|---|
| Home | 1,6 tela, 65 palavras, 4 valores | 1,6 tela, 92 palavras, 8 valores (o resumo de dinheiro pedido na especificação; o planejamento fica recolhido) |
| Planejar (antes de simular) | 1 tela, formulário | 1,1 tela, com os tipos e os atalhos de data |
| Resposta da simulação | tabela de opções para interpretar | um estado, uma frase e uma ação; tabela em "Ver os detalhes" |

A Home ficou com um pouco mais de texto porque ganhou o resumo de dinheiro com a natureza de cada valor. Se pesar, o próximo ajuste seria encurtar as notas embaixo dos números.

### Testes da Fase 4
- Nova suíte `tests/ui/fase4.test.py` (31 verificações):
  - Home: ordem dos blocos, linguagem, ocultar e mostrar valores (fica guardado), planejamento recolhido com os nomes novos, trocar de meta;
  - Planejar: os quatro estados, guardar com o tipo, valor alto vira "esperar" sem data inventada, sem pressa, remover com confirmação;
  - metas com progresso;
  - larguras de 320 a 1280 px.
- As suítes `redesign`, `pagamentos` e `fase3` passam, assim como o percurso `val.py` e os testes de unidade (110/110).
- Texto ampliado (130%) sem cortes.
- `tests/e2e/fundacao.test.py` (usa o banco local) foi atualizado para "Minha meta", mas não rodou neste ambiente.

## O que mudou na Fase 5

### Dinheiro extra fora da navegação
- Saiu do menu Mais, de Personalizar menu (funções e ordem) e das perguntas do primeiro uso. As três usam `core/modulos.js` e `components/nav.js`.
- **Nada foi apagado:**
  - entradas extras continuam em Hoje → Outra entrada;
  - entradas variáveis, a lógica de renda variável (`core/lyft.js`) e os valores já registrados seguem iguais. Hoje ainda mostra "Dinheiro extra · registrado antes" quando houver;
  - a rota `#extra` continua funcionando para links antigos, só não tem mais atalho;
  - quem tinha o módulo ligado não perde dados (a chave antiga em `config.modulos` só é ignorada).

### Personalizar menu
- Cada função mostra ícone, nome, descrição curta e um **interruptor** (`toggle`).
- Textos: "Deixe visível só o que você usa." e "Desativar não apaga seus dados."
- A ordem no Mais segue o mesmo **arrastar** de Hoje e de Contas a pagar (segurar a alça). Teclado: ↑/↓ na alça, com o foco mantido. As setas de subir e descer saíram.

### Parcelamentos
- Resumo com o total das parcelas por mês e quantos parcelamentos estão ativos.
- Cada linha mostra o valor por mês, o dia, a parcela "N de M **pela data**", quando termina e uma barra.
- A contagem é calendário (primeira e última parcela) e está escrito assim: os pagamentos confirmados continuam em Hoje.
- A edição segue a mesma de antes.

### Moedas e câmbio
- Moeda principal com código e nome; a troca fica atrás de "Mudar" e avisa que os valores guardados não são convertidos sozinhos.
- Cada outra moeda vira uma linha com código, nome, "1 USD = X" e a origem: **Mercado**, **Registrada num pagamento** ou **Manual**, com a data.
- Cotação com mais de 7 dias aparece como "pode estar desatualizada". Tocar abre a cotação manual e "Usar a cotação do mercado".

### Segurança e meus dados
- Segurança virou um menu com Trocar senha, Trocar e-mail, Privacidade e conexões (quem me encontra pelo @), Exportar ou importar meus dados e Encerrar sessão.
- Senha e e-mail têm **telas próprias** (`#ajustes/senha`, `#ajustes/email`): nunca há dois formulários sensíveis abertos ao mesmo tempo.
- Os mecanismos são os mesmos (mesmos formulários, ids e chamadas); a autenticação não mudou.

### Linguagem
- "Registrar pagamento" → **Paguei** (detalhes de um compromisso e a folha de pagamento).
- Na Home: "Marcar o que paguei", "Nova conta" e "Cadastrar meus ganhos".
- No menu: Planejar uma compra → "Ver se cabe no meu plano"; Dividir → "Acertos, contas divididas e a receber".
- Os outros itens da lista da especificação já tinham saído nas Fases 2 a 4 (Você deve / Te devem, Próximo passo, Segure e arraste, "Ver detalhes" em linhas tocáveis, Contas com seletor semanal).

### Desktop (≥ 1024 px)
- Colunas onde ajudam:
  - **Home:** dinheiro, próxima ação e planejamento à esquerda, jornada à direita;
  - **Hoje:** disponível, prioridade, atrasadas e próxima semana à esquerda, a lista à direita;
  - **Ajustes:** grupos lado a lado;
  - **Dívidas:** passo e prioridade | números e explicação.
- As outras telas seguem numa coluna central (não são esticadas). No celular, nada mudou: uma coluna.
- O `<main>` ganhou `data-pagina` para o CSS saber a tela.

### Fora desta fase
- Os **editores compartilhados** (seção 14) já valem para conta, cartão e banco.
- Parcelamentos e outras dívidas ainda usam o formulário em linha de Ajustes. Unificar num editor em folha fica como próximo passo, com testes, porque mexe em vínculos de dívida (abatimento) e débito automático.

### Testes da Fase 5
- Nova suíte `tests/ui/fase5.test.py` (28 verificações):
  - Dinheiro extra fora do Mais, da personalização e do primeiro uso, com "Outra entrada" ainda em Hoje;
  - interruptores e desligar sem apagar dados;
  - ordem por teclado e por arraste com o mouse, e a ordem nova valendo no Mais;
  - parcelamentos, câmbio, segurança em telas separadas (com o erro do e-mail preservado) e textos novos;
  - colunas no desktop e uma coluna no celular;
  - larguras de 320 a 1280 px.
- As suítes `fase3`, `fase4`, `redesign` e `pagamentos` passam, assim como o percurso `val.py` e os testes de unidade (110/110). `hoje` tem só as 5 falhas de data que a `main` também tem.

## Fase 6 — Validação (05/12/2026)

Tudo rodou neste ambiente, com dados fictícios: Postgres 16 local, Auth oficial do Supabase (v2.164 e v2.199), PostgREST, Deno e Chrome.

| Camada | Bateria | Resultado |
|---|---|---|
| Regras (unidade) | `tests/*.test.mjs` (8 arquivos) | **110/110** |
| Função `entrar` | `deno test supabase/functions/entrar/logica.test.ts` | **16/16** |
| Isolamento entre usuários (RLS) | `tests/rls/rodar.sh` (migrações aplicadas duas vezes) | **43 OK, 0 FALHA** |
| Isolamento pela API | `tests/rls/api.py` (PostgREST) | **11/11** |
| Login seguro | `auth`, `sessoes`, `login_0010`, `correcao_0009` | **33/33, 14/14, 22/22, 9/9** |
| Links de e-mail | `links` (três rodadas) | **94/94** |
| Dados no aparelho e troca de conta | `dados_locais` | **29/29** |
| Sincronização com versão | `sincronizacao` | **17/17** |
| Objetivos e onboarding no banco | `fundacao` | **39/39** |
| Login na interface | `ui_auth` | **15/15** |
| Produção indisponível (nunca demo) | `producao_indisponivel` | **22/22** |
| Interface (demonstração) | `redesign`, `pagamentos`, `hoje`, `fase3`, `fase4`, `fase5` | **29, 32, 34, 40, 31, 28: todas sem falhas** |
| Percurso de uso | `val.py` | **31/31** |
| Acessibilidade automática | `tests/ui/acessibilidade.test.py` — axe-core 4 (WCAG 2.0/2.1 A e AA), 27 telas e folhas × celular e desktop | **56/56, 0 violações** |
| Larguras | 320, 375, 390, 430, 768 e 1280 px, mais texto 130% | sem rolagem horizontal nem cortes (a faixa de categorias de Gastos rola de propósito) |

### O que a validação encontrou e foi corrigido nesta fase
- **Contraste:**
  - `--ink-3` (#7D8B80) ficava com 3,1–3,6:1 em textos pequenos (barra de baixo, etapas do caminho, metas). Passou para **#5F6E63**, com ≥ 4,5:1 no fundo, nos cards e em `surface-2`.
  - O verde dos links ("‹ Ajustes") tinha 4,4:1 no fundo. `--green` passou para **#30775B** (4,8:1; 5,4:1 com texto branco nos botões).
- **ARIA:** a estrela de "Minha meta" usava `aria-label` sem papel; ganhou `role="img"`.
- **Testes de ponta a ponta desatualizados:** `fundacao`, `ui_auth` e `links` ainda procuravam as seções antigas de Ajustes (`details[data-sec=…]`) e o "Repete? Sim/Não". Foram atualizados para as telas `#ajustes/<tela>` e para o editor novo. O app não mudou por causa disso.
- **`hoje.test.py` dependia do dia em que rodava** (as 5 falhas "de data" das fases anteriores). Agora o teste põe o vencimento dos cartões dentro e fora da semana mostrada e confere a linha da conta, não um total que muda com o calendário: **34/34**.
- **Ambiente:** a primeira rodada de `auth` falhou com a pilha "fria" (o Postgres acabara de subir); repetida, passou 33/33, igual à `main`. `dados_locais` falhou uma vez por tempo (um aviso passageiro cobria "Sair"); repetido, 29/29.

### Antes da PX-002 × agora (390 px, mesmo cenário fictício)
Antes = versão publicada antes da PX-002 (commit `e504564`). Agora = esta branch.

| Tela | Altura (telas) | Palavras | Campos no DOM | Apagar/remover à vista |
|---|---|---|---|---|
| Home | 1,6 → 1,5 | 63 → 90 | 0 → 0 | 0 → 0 |
| Hoje | 2,0 → 1,8 | 136 → 112 | 6 → 6 | 0 → 0 |
| Contas → Bancos | 1,0 → 1,0 | 31 → 41 | 0 → 0 | 0 → 0 |
| Contas → Gastos | 1,0 → 1,4 | 67 → 64 | 0 → 1 (busca) | **4 → 0** |
| Contas → Contas a pagar | 1,3 → **1,0** | 89 → 25 | 0 → 1 (busca) | 0 → 0 |
| Dívidas | 1,8 → 1,4 | 184 → **92** | 0 → 0 | 0 → 0 |
| Dividir | 2,5 → **1,0** | 126 → **27** | 0 → 0 | **6 → 0** |
| Planejar | 1,1 → 1,3 | 37 → 92 | 3 → 14 (tipos e datas são botões de escolha; perguntas à vista: 5) | 0 → 0 |
| Ajustes | 1,4 → 1,4 | 53 → 42 | **159 → 0** | 0 → 0 |
| Ajustes → Contas a pagar | 3,0 → **1,0** | 119 → 22 | **159 → 1** | 0 → 0 |

**Onde ficou maior, e por quê:**
- **Home:** ganhou o resumo do dinheiro com a natureza de cada valor (pedido na especificação).
- **Gastos:** ganhou resumo, categorias e lista por dia.
- **Planejar:** ganhou os tipos e os atalhos de data. Em troca, a resposta virou uma frase com uma ação, em vez de uma tabela.

As metas de tempo da especificação (cadastrar em ~15 s, entender a Home em ~5 s) continuam **metas, não resultados comprovados**: precisam de teste com pessoas.

### Limites desta validação
- O axe encontra só o que é automático. Ordem de foco, folhas que fecham com Esc e devolvem o foco, e alças de arrastar com teclado foram conferidas pelas baterias de interface, mas não houve teste com leitor de tela de verdade (VoiceOver ou TalkBack).
- Os testes de banco rodam numa cópia local que simula o Supabase. Nada foi executado na produção. A migração 0012 continua pendente (aplicação pela dona) e a 0011 continua bloqueada.

### Pendências que continuam abertas (fora do visual)
- **P1–P8** da auditoria da Release 001, principalmente:
  - **P1:** sobra apresentada como confirmada com dados incompletos;
  - **P4 e P5:** sobrescrita entre aparelhos e sincronização ao voltar a conexão. A arquitetura com versão já está na branch da Evolução 002 (fase S) e depende da 0012.
- **Divisão por porcentagem:** proposta técnica pronta, não implementada (regra compartilhada entre duas carteiras).
- **Editor em folha** para parcelamentos e outras dívidas (seção 14), por causa do abatimento de dívidas e do débito automático.

## Funcionalidades preservadas
Autenticação (login pela Edge Function `entrar`, login legado), Edge Functions, RLS, isolamento entre usuários, Supabase, dados existentes (nenhum campo novo obrigatório; `desde` em contas mensais é opcional e já existia na leitura), regras de alocação, compromissos agrupados, resto `~r`, cobrança no cartão, arrastar para reordenar, semana fechada, modo demonstração.

## Dependências
Nenhuma nova. HTML + ES modules, sem build.

## Riscos identificados
- **Pendências da auditoria da Release 001 continuam abertas** (as melhorias visuais não as resolvem):
  - **P1 (alta)** — sobra apresentada como confirmada com dados incompletos;
  - P2 — "$" fixo em objetivos;
  - P3 — objetivos/contas sem moeda própria;
  - **P4 (alta)** — sobrescrita entre dispositivos (último a gravar vence). Nada nesta fase grava com mais frequência nem cria novo caminho de escrita;
  - **P5** — não sincroniza sozinho ao voltar a conexão. Agora o aviso ao salvar deixa isso visível, mas a sincronização automática continua a ser feita junto com P4;
  - P6, P7, P8 — ver `RELEASE_001.md`.
- Ajustes mudou de lugar das coisas: quem decorou a página longa precisa achar o item no menu (mitigação: nomes iguais aos antigos, rotas antigas `#ajustes/<seção>` continuam funcionando).
- Testes de UI com data fixa: 5 verificações de `tests/ui/hoje.test.py` falham em 05/12 também na `main` (dependem do dia). O teste `producao_indisponivel` precisa de DNS local e falha igual na `main` neste ambiente.

## Testes executados (Fases 1–2)
- Unidade: todos os `tests/*.test.mjs` passam (110 verificações).
- Percurso de uso `val.py`: 31/31.
- UI: `redesign` e `pagamentos` sem falhas; `hoje` só com as 5 falhas de data que a `main` também tem.
- Larguras 320, 375, 390, 430, 768, 1280 e texto ampliado (130%): sem rolagem horizontal nem elementos cortados em Home, Hoje, Ajustes e suas telas, Contas a pagar e Nova conta; sem erros no console.
- Contraste dos tokens de texto conferido (≥ 4,5:1 no fundo e nos cards).

## Brand Identity 001.1 — marca Savia e URLs limpas
Complementa a PX-002, sem mudar a estrutura das telas.
- **Marca:** logo institucional (com o slogan) no login, cadastro, convite e links de e-mail; logo horizontal (sem slogan) no topo da Home, primeiro uso, carregamento e página indisponível. Telas operacionais (Hoje, Contas, Dívidas…) continuam só com o título da página, para não gastar espaço.
- **Cores:** fundo creme, verde-floresta na ação e na navegação ativa, texto verde escuro. Cores de alerta e de atraso não mudaram.
- **Tipografia:** Nunito só na marca e nos títulos acolhedores; números e listas como antes.
- **Endereços:** cada tela tem o seu (`/hoje`, `/contas/bancos`, `/ajustes/ganhos`). Dá para atualizar, voltar, compartilhar e abrir direto; a aba mostra "Pagamentos | Savia". Ver `ROUTING.md`.
- **Corrigido de passagem:** o aviso "Ambiente de teste" do login (só no modo demonstração) quebrava em colunas no celular.
