# Regras de negócio

## Ciclo e semana
- O período é rotulado pelo dia de pagamento (ex.: 21–27 nov termina na sexta 27).
- Ciclos: semanal, quinzenal, duas vezes no mês, mensal (dia fixo, dia útil, último dia útil; opção "antes" move para a sexta anterior), manual.

## Distribuição do dinheiro de cada pagamento (`js/goals/estrategia.js`)
Conceitos separados (cada item do plano cai em um):
| Conceito | O que é | Exemplos |
|---|---|---|
| Essenciais | vida do dia a dia | mercado, transporte, pets |
| Atrasados | contas que já venceram | conta de luz atrasada |
| Obrigações | contas com data neste período | aluguel, internet, parcela |
| Mínimos | pagamento mínimo de cartão | mínimo do cartão |
| Compromissos | futuras já assumidas, com data (protegidas) | estadia paga em partes até uma data |
| Reservas | guardar para contas que vêm | contas do mês, prazos |
| Objetivos | Guardar de cada objetivo, por prioridade | reserva, viagem |
| Pedidos | gastos planejados **opcionais** | presente, ocasião, desejo |
| Livre | o que sobra | vai para o destino da estratégia |

**Estratégia atual — "Equilibrada"** (única por enquanto; não é regra universal):
essenciais → atrasados → obrigações e mínimos (por data) → compromissos → reservas → objetivos → pedidos → livre vai para a dívida de juros mais altos.
Outras estratégias (quitação acelerada, reserva primeiro, objetivo específico, personalizada) estão no ROADMAP; cada uma é só outra ordem e outro destino do livre no mesmo arquivo.
- Exemplo: entra $500, conta de $300, dois objetivos de $500 → sobram $200; o 1º recebe $200, o 2º $0 e o app avisa.
- Objetivo pausado/arquivado não entra; alcançado para de guardar; perto do fim guarda só o que falta.
- "Só valor inteiro" (`semParcial`): não entra parcial; passa para o próximo período. O que faltou de contas/mínimos/pedidos passa para o próximo período.

### O que são "pedidos"
Vêm do módulo **Planejar**: a pessoa pede dinheiro para uma data ou ocasião (um presente, um passeio) e o app divide o valor pelos pagamentos até lá. Existem para separar o que é **desejado** do que é **obrigatório**: por isso ficam por último. Um pedido marcado como protegido (Futuras com data, ex.: hospedagem paga em partes) vira **compromisso** e entra antes das reservas.

## Sem contar o mesmo dinheiro duas vezes
- O plano usa só o **dinheiro que entra no período**. O saldo das contas aparece separado, só como informação (não é somado ao que entra).
- "Já paguei" mostra o que foi marcado; não é descontado de novo (os itens pagos já estão no plano).
- Guardar marcado como pago sai da conta corrente e entra na conta do objetivo (registro `para`); o objetivo conta o saldo dessa conta → entra uma vez.
- Dois objetivos na mesma conta: o saldo vai primeiro ao de maior prioridade.
- Objetivo guardando na **conta corrente**: o saldo também é dinheiro das contas → marcado como **estimativa** e o app recomenda uma conta só para guardar.
- Risco que continua: se a pessoa transfere à mão uma reserva de contas para a conta do objetivo, o objetivo conta esse dinheiro. Recomendação: uma conta por finalidade.

## Várias moedas
- Moeda de referência = `config.moeda` (padrão USD). Tudo no plano e nos objetivos está nela.
- Conta em outra moeda guarda `valorMoeda` + `moeda`; o valor de referência = `valorMoeda ÷ taxa`.
- Cada taxa tem **origem e data**: `pagamento` (aprendida de um pagamento real, com taxas do banco), `manual` (digitada) ou `mercado` (cotação do dia, open.er-api.com, no máximo a cada 12h). A conta convertida carrega a cotação usada.
- Sem taxa: a conta é marcada `semCotacao`, o valor não é inventado e o app avisa "falta a cotação".
- Objetivo "moedas" mostra a origem e a data de cada taxa e avisa quando tem mais de 30 dias.
- Limite: contas bancárias não têm moeda própria (todas na moeda de referência) — ROADMAP.
- Exibição: carteira com mais de uma moeda mostra o código em todos os valores (USD 12, BRL 50), porque "$" sozinho é ambíguo. Nenhum campo tem símbolo fixo no código.

## Ordem dos pagamentos da semana (`goals/estrategia.js`, `core/plan.js`)
1. **Já comprometido** (sai de qualquer jeito): pagamento marcado (inclusive com data futura = **agendado**) e **débito automático**. Conta o valor que saiu (um pagamento acima do mínimo conta inteiro). Se passa do que entra, o app mostra a falta.
2. Despesas essenciais da semana.
3. **O que não pode atrasar:** mínimos de cartão (atrasar tira crédito e pode bloquear o cartão) e contas marcadas **"Não pode atrasar"** (ex.: aluguel). Vêm antes das outras contas atrasadas.
4. Outras atrasadas → contas do período → futuras → reservas → objetivos → pedidos.
- **A pessoa manda:** pode mudar a ordem de cada semana (⋯ → Pagar primeiro / Subir / Descer) e passar uma conta para a próxima (vai inteira, como falta). O comprometido fica sempre no topo e não pode ser adiado. "Voltar à ordem sugerida" desfaz.
- **Hoje:** no topo, "Dinheiro que entra na semana" (total; "Previsto para dd/mm" antes da data, "Recebido" depois de confirmado; "Ver entradas" abre a composição, as ações e o orçamento: para o plano, já entrou, já saiu, disponível agora). Depois uma lista só, **"Contas desta semana"**: o que vence no período e está no plano, as atrasadas que o plano cobre ou que eu incluí, o que está pago/agendado e os gastos da semana. **Atrasadas** e **Vai para a próxima semana** ficam recolhidas.
- **Incluir nesta semana** (atrasada fora do plano): entra inteira **depois** do plano, sem tirar dinheiro de outra conta; se não couber, aviso âmbar "Faltam $X para cobrir as contas selecionadas nesta semana". Mantém vencimento e atraso; incluir é planejamento, não pagamento (sem pagamento marcado, segue para a próxima). Dá para tirar do plano ou devolver à próxima. Vale só para a semana em que foi feito.
- **Agendado:** pagamento com data futura fica "Agendada" até eu confirmar que saiu (caixa na linha ou ⋯ → Confirmar / Cancelar agendamento); conta uma vez, como comprometido.
- **Parcial:** a linha mostra quanto está no plano ("no plano $X de $Y") e o resto vai para a próxima semana.
- **Cartão (ou conta que não pode atrasar) sem dinheiro:** alerta "Faltam $X para não atrasar <cartão>" e "Montar novo plano": a pessoa marca o que passa para a próxima até liberar o valor, ou escolhe deixar o cartão atrasar (o risco continua avisado na linha).
- **Cartão e conta "não pode atrasar" nunca somem:** só saem da lista quando o pagamento é marcado; "o dinheiro cobria" não prova que foi pago. Outras contas cobertas e não marcadas seguem a regra de sempre (contam como pagas), mas "Fechar semana" mostra quais ficaram sem marcar.
- **Pagar cartão** (folha): qualquer valor, agora ou agendado. Entra na semana do dinheiro que paga (o último dia de pagamento até a data); se há mínimo em aberto desse cartão nessa semana, o pagamento é dele.
- Título do período na Hoje: "dinheiro de dd/mm · contas de dd/mm a dd/mm".

## Contas atrasadas (`core/atrasos.js`)
Atrasada = venceu e não foi paga no pagamento em aberto: as cadastradas em atraso **e** as que passaram de um pagamento anterior sem pagar. Home e Hoje usam a mesma função sobre o mesmo período, então a contagem é a mesma; a Hoje mostra o recorte ("até dd/mm"). A etapa "Colocar as contas em dia" continua cumprida quando as cadastradas em atraso são pagas (regra de sempre); o "tudo em dia" cobre as que passaram.

## Futuras que não podem atrasar
Uma futura (pagamento em partes até uma data) marcada com `naoAtrasa` é tratada como inadiável: o plano a paga antes das atrasadas, junto com cartões e contas marcadas.

## Compromissos com prazo integral (`core/compromissos.js`)
- Conta que precisa estar paga **por inteiro** até uma data (marcada "não pode atrasar", menos cartão). Caso real: reserva de hospedagem que cancela.
- As partes se juntam pelas **ligações dos registros**, nunca pelo nome: futura = id base (`<id>`, `<id>@<semana>` carregada, `<id>~r` resto); conta a pagar = cada ocorrência + o resto dela. Duas contas com o mesmo nome continuam separadas.
- Valores: total · já pago · agendado · **reservado** (separado, não é pagamento) · no plano desta semana · falta. `falta = total − pago − agendado − reservado − no plano`.
- Prazo antes do próximo dinheiro e falta > 0 → **Prioridade da semana**: "Nome · Pagar por inteiro até 17 dez" + "Faltam USD X no plano" + Revisar plano.
- Pagar ou reservar **parte** de conta que não pode atrasar: o resto continua **na mesma semana** (não passa do prazo) e herda a posição da conta na minha ordem.
- Pagar depois de reservar: a reserva vira pagamento sem sair dinheiro de novo.
- **Revisar plano** mostra antes de aplicar quais contas e valores mudam (comprometido → despesas da semana → prioridades por prazo → resto). Conflito = outra conta com prazo nesta semana (cartão ou "não pode atrasar") que perde dinheiro, com vencimento, mínimo, juros/multa quando cadastrados e "estimado". Se mesmo assim faltar, a conta continua visível com o valor que falta. Também dá para escolher à mão o que passa para a próxima, ou deixar o cartão atrasar.

## Conta cobrada no cartão
- Conta recorrente com "Como pago: Cobrar no cartão → X" (`cobraEm`) não sai do caixa na data: entra na fatura do cartão (`config.cobrancasNoCartao`, calculado, a partir do vínculo e do saldo informado). O caixa só sente quando a fatura (mínimo ou "Pagar cartão") é paga. Nunca reduz o saldo duas vezes.

## Disponível
- `Disponível agora = recebido − já saiu − agendado − reservado − ajustes`. Entrada futura (fixa antes do dia, variável sem confirmar, avulsa com data futura, previsão sem salário) **não** entra no disponível até ser recebida (`caixa.dinheiroDaSemana`).
- O plano continua distribuindo o previsto da semana; "Ver entradas" mostra a composição (entra na semana, ainda vai entrar, já recebido, já saiu, agendado, reservado, taxas, resultado, ainda no plano).
- Ajuste de conferência negativo (banco com mais dinheiro) conta como entrada; positivo, como saída.

## Semana fechada
- Resultado "Sobrou/Faltou na semana" = o disponível daquele período, com centavos. Duas linhas (Entradas recebidas · Pagamentos) e "Ver cálculo" com reservado, agendado, taxas e câmbio e o que não foi recebido.

## Objetivos (Goal Engine)
- Vários objetivos ativos; **um principal**; ordem = prioridade. Status: ativo, pausado, arquivado (remover = arquivar; nada é apagado).
- **Dívidas ("Quitar minhas dívidas"):** etapas = atrasados → futuras protegidas → tudo em dia → cada cartão em `alvos` → parcelamentos → outras dívidas. Sem cartões/dívidas cadastrados não há etapas.
  - **Vínculos** (`vinculos`): o objetivo reaproveita os cartões, dívidas e parcelamentos já cadastrados. Sem escolha = todos (regra de sempre). Com escolha, as etapas e o "quanto falta" consideram só os vinculados; atrasados e "tudo em dia" entram sempre. O plano de pagamento não muda (mínimos de todos continuam no plano). Só pede o dado que falta dos cartões vinculados (juros, mínimo).
- **Dinheiro (economizar, reserva, compra, patrimônio, personalizado com valor):**
  - atual = saldo da conta do objetivo (confirmado se o saldo foi conferido; senão "falta dado");
  - patrimônio = saldo das contas − cartões − dívidas;
  - reserva sem valor = 3 meses de contas (**estimativa**); marcos em 1/3/6 meses que cabem no alvo, o último é o alvo;
  - outros: marcos de 25/50/75/100%;
  - previsão = semanas até cobrir o que falta no ritmo de "guardo por semana"; com data, mostra quanto precisaria por semana.
- **Contínuos (organizar, moedas, família):** lista de cuidados; progresso = quantos estão em dia agora.
- **Concorrência:** saldo de uma conta vai primeiro ao objetivo de maior prioridade.
- **Histórico:** uma foto por semana (progresso + previsão), até 52 semanas; "previsão adiantou/atrasou N semanas" quando muda ≥ 7 dias.

## Recursos da semana (`goals/recursos.js`)
Entra − essenciais − contas/atrasados − mínimos − futuras − reservas = **sobra para objetivos**; − objetivos − pedidos = **livre**. Também mostra o já pago (confirmado) e o saldo nas contas. Mesmo cálculo do plano da Hoje (não é um segundo planejamento).

## Fonte única
Cada objetivo declara o que precisa (`pagamento`, `bancos`, `contas`, `dividas`, `valor`, `moedas`, `familia`). O onboarding e a Home pedem só o que falta (uma vez, mesmo que vários objetivos precisem) e apontam detalhes incompletos (ex.: cartão sem APR).

## Origem dos números
`confirmado` (dado conferido/marcado) · `projeção` (plano e ritmo) · `estimativa` (valor sugerido pelo app) · `falta dado`. Na tela, só os três últimos levam selo ("previsto", "estimativa", "falta dado"); o confirmado é o padrão.

## Integrações externas (regras para quando existirem)
- Integração alimenta a **mesma entidade** (um cartão é um registro só); não cria cópia por módulo.
- Somente leitura no início; nada de pagamento ou transferência pela Savia.
- Todo dado sincronizado tem origem e data; divergência com o que a pessoa digitou vira **reconciliação**, não sobrescrita.
- Sem consentimento válido não há sincronização; revogar para na hora.
- Nunca guardar ou pedir senha bancária; nunca usar scraping de área logada.
- **Crédito:** cada score com país, bureau, modelo, escala e data; nunca misturar séries; nunca inventar score nem prometer aumento; o que a Savia calcula (ex.: utilização = saldo ÷ limite) aparece como "calculado pela Savia".
- **Pontos e milhas:** unidade própria; nunca somados a saldo, dinheiro disponível ou patrimônio; valor em dinheiro só como estimativa com fonte e data.
- Central de integrações mostra só o que está implementado e validado.

## Entrar, cadastro e privacidade do @
- Entro com @ ou e-mail. Erro é sempre "Usuário ou senha incorretos." (não diz o que existe).
- 5 erros no mesmo @/e-mail ou 30 no mesmo IP em 15 min → espera.
- Esqueci a senha: sempre "Se existir uma conta…"; o link só vai para quem existe.
- O @ é público só para quem entrou e quer conectar; posso desligar ser encontrada por quem não está conectado.
