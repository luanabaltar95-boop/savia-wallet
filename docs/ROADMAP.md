# Roadmap

## Feito — Evolução 001
- Seleção de vários objetivos e principal; onboarding em 2 passos que pede só o que falta.
- Goal Engine central (`js/goals/`) com dívidas, dinheiro, contínuos e personalizado.
- Fonte única: necessidades por objetivo; o que já existe não é perguntado.
- Home por objetivo, com "Meu caminho" (todos em ordem) e alternância.
- Recomendações com origem dos números; histórico semanal e tendência.
- Um "Guardar" por objetivo no plano; saldo dividido por prioridade.
- Migração da carteira atual sem apagar campos antigos.

## Feito — Evolução 001.1
- Ambientes: preview nunca usa o banco real; demo com 6 perfis fictícios; restaurar.
- Planejamento unificado com conceitos separados e estratégia "Equilibrada" (`estrategia.js`).
- Segurança: testes de RLS (SQL e API) e migração `0009` (pendente de aplicar).
- Jornada: estados das etapas (alcançada, atual, futura, sem previsão), mascote pela fração real, sem progresso mínimo artificial.
- Cotação marcada quando falta; objetivo guardando em conta corrente marcado como estimativa.

## Estratégias de distribuição (futuro)
Escolha em Ajustes; cada uma = ordem das categorias + destino do livre (`js/goals/estrategia.js`):
- **Quitação acelerada:** objetivos só com o mínimo combinado; livre todo para a dívida mais cara.
- **Reserva de emergência primeiro:** reserva antes de qualquer extra para dívida, até X meses.
- **Equilibrada (atual).**
- **Objetivo específico:** um objetivo recebe antes dos outros até uma data.
- **Personalizada:** a pessoa ordena as categorias e escolhe o destino do livre.

## Generalizar (o que ainda segue o modelo da primeira usuária)
| Tema | Hoje | Generalizar para |
|---|---|---|
| Recebimento | ciclos semanal, quinzenal, 2×/mês, mensal, manual | diário e irregular (renda sem data); plano por período e não por "semana" |
| Textos | "Fechar semana", "Plano da semana", "Guardo por semana" | rótulos pelo ciclo ("período", "mês") |
| Ritmo dos objetivos | valor por semana × semanas do período | valor por período ou por mês |
| Padrão sem configurar | semanal na sexta, USD | perguntar sempre; padrão pelo país/idioma |
| Moeda | contas bancárias sem moeda própria | conta com moeda, saldo convertido com origem/data |
| Reserva | sugestão de 3 meses de contas | meses escolhidos pela pessoa |
| Divisão | conta dividida = 50/50 entre 2 pessoas | percentuais e mais pessoas |
| Família | conexões 1 a 1 | workspace familiar com papéis |
| Piso | "piso da semana" e "semanas no piso" no placar | meta de renda do período, opcional |
| Ordem de pagamento | estratégia única | estratégias acima |
| Nomes internos | id `citibank` da conta principal, `lyft` no Extra Money | ids neutros com migração |
| Jornada de dívidas | etapas fixas por tipo (atrasados → futuras → em dia → cartões → parcelas → outras) | ordem pela estratégia escolhida |

## Requisitos permanentes do futuro Financial Core
O Financial Core (não iniciado) será desenhado para: Banking & Open Finance (bancos dos EUA e do Brasil), Credit Karma e Serasa (onde houver acesso oficial), Travel & Rewards, **independência de fornecedores** (camada de provedores, nada preso a um agregador), **sincronização automática**, **cadastro manual e importação de extratos** sempre disponíveis, **reconciliação** de registros, **consentimento e segurança** (só leitura, tokens no servidor) e **fonte única** de informações financeiras. Ver `INTEGRATIONS.md`.

## Integration Hub (evoluções futuras — ver `INTEGRATIONS.md`)
| Fase | Entrega |
|---|---|
| I1 | Core pronto: conta e cartão com país, moeda e instituição; bloco `origem`; cadastro manual de score e de programas de pontos |
| I2 | Tabelas de integração com RLS e testes; central de integrações em Ajustes (só o que existir) |
| I3 | Avaliação de provedores EUA/Brasil em sandbox; decisão documentada (cobertura, custo, consentimento, segurança, regulação) |
| I4 | **Banking & Open Finance:** piloto só leitura de contas e cartões em um país |
| I5 | **Credit Health:** onde houver acesso oficial; senão manual/importação de relatório |
| I6 | **Travel & Rewards:** programas de pontos e benefícios onde houver acesso oficial; senão manual |
Nenhum fornecedor escolhido; nada contratado.

## Evolução 002: pagamentos que pensam no risco (em implementação na branch `evolucao-002`, não publicada)
Origem: pedidos da proprietária em 2026-12-01, a partir do uso real. Tudo genérico, para qualquer pessoa e qualquer país.

### Decisões já tomadas pela proprietária
- **Valor inteiro é o padrão** para todas as contas e parcelas. **Exceção: cartões de crédito.** A fatura do cartão aceita pagamento parcial, mas nunca abaixo do mínimo.
- **Débito automático** é um jeito de pagar: tem conta de origem (ex.: conta corrente) e data fixa, e o valor inteiro precisa estar naquela conta no dia.
- **Atraso:** ao marcar "X meses em atraso", o app pergunta **quanto é devido hoje**. A diferença entre o devido e X × valor vira o custo de atraso (multa e juros), que fica **gravado na conta** e passa a valer como estimativa daí em diante.
- **Cartões com moeda própria:** cada cartão tem a sua moeda (ex.: um no Brasil em BRL, outro nos EUA em USD).
- **Cartão com limite garantido por depósito** (ex.: depósito rendendo CDI que vira o limite) em reais.
- **Valor variável** (ex.: condomínio): poder mudar **o valor deste mês** na tela Hoje, sem mudar o cadastro.
- **Ranking de prioridade da pessoa:** a carteira sugere uma ordem, a pessoa pode reordenar ("às vezes atrasar o aluguel pode ser ok") e mover o que vai pagar em cada período.
- **A carteira precisa "pensar":** analisar o que gera mais problema e risco antes de decidir a ordem.
- **A ordem da pessoa manda**, sempre. O risco só é mostrado (quanto custa, o que pode acontecer); o app não insiste nem reordena por conta própria.
- **Cartão garantido:** o limite é igual ao depósito; usar o depósito para pagar a fatura reduz o limite até um novo depósito.
- **Cobrança automática em cartão** (ex.: assinatura de streaming cobrada todo mês num cartão): toda conta ou assinatura pode ser **associada a um cartão ou a uma conta bancária**.
- **Ordem das fases aprovada:** sincronização primeiro (Fase S), depois 2a → 2e.

### Causa do "pagamento quebrado" (código atual)
- `js/core/plan.js`: a conta mensal só entra no plano **na semana do vencimento**. Se a renda daquela semana não cobre, `allocate` paga uma parte e o resto vai para a semana seguinte como **atrasado**. Não há reserva nas semanas anteriores.
- `semParcial` existe, mas vem desligado, não aparece em Financiamentos e parcelamentos nem no mínimo do cartão, e, quando falta dinheiro, joga a conta para **depois** do vencimento.
- Ordem atual (`js/goals/estrategia.js`): essenciais → **atrasados** → contas e mínimos empatados → … Um atraso sem multa passa na frente do mínimo de um cartão que vence agora.

### Desenho proposto
1. **Jeito de pagar** em cada conta ou parcela: `inteiro` (padrão), `parcial` ou `debito_automatico` (com conta de origem). Cartão: `parcial`, com mínimo obrigatório inteiro.
2. **Reserva antecipada:** cada item `inteiro` ou `debito_automatico` é guardado aos poucos nos pagamentos que caem antes do vencimento, na conta de onde ele sai. No dia, o valor inteiro já está lá. É o "Futuras automáticas" do Próximo, generalizado.
3. **Motor de risco** (nova regra de negócio, em `js/goals/`): para cada item, estima o **custo de atrasar um período**:
   - multa, juros e tarifa de débito recusado;
   - consequência, com peso escolhido: nenhuma, juros, negativação, corte de serviço, perda do bem, despejo;
   - tolerância em dias.

   Ordena pelo maior risco e **explica** ("mínimo do cartão primeiro: atrasar custa cerca de $40 e juros"). Sem dado de custo, fica marcado como estimativa ou falta dado, nunca como confirmado (mesma regra do P1).
4. **Ranking da pessoa:** a lista vem na ordem do motor; a pessoa arrasta para reordenar, e o item fica "fixado por mim". Quando a escolha dela aumenta o risco, o app avisa quanto custa, mas a decisão é dela.
5. **Mover no plano:** em Hoje e Planejar, "adiar para o próximo pagamento", "pagar agora" e "mudar o valor deste mês", sempre com o aviso de risco.
6. **Situação da conta:** em dia, ou X meses em atraso com o valor devido. Cria uma pendência ligada à conta, sem cadastro duplicado, e aprende o custo de atraso.
7. **Cobrada em cartão ou conta:** toda conta ou assinatura tem "como é paga":
   - **dinheiro**, ou **débito automático na conta X**: o valor sai da conta no dia e é guardado antes do vencimento;
   - **cobrança automática no cartão Y**: o valor **não sai do dinheiro do período**. Ele entra na **fatura** do cartão, aumentando a fatura e o uso do limite, e é pago junto com ela. Nunca conta duas vezes (como conta e como fatura).

   Para saber em qual fatura a cobrança cai, o cartão ganha o **dia de fechamento** (opcional). Sem ele, a fatura prevista fica marcada como estimativa.
8. **Cartões:**
   - campo `moeda` em cada cartão, com conversão pela cotação que já existe;
   - tipo `garantido`: o depósito aparece como investimento (com rendimento informado, ex.: % do CDI) e define o limite;
   - o plano mostra duas escolhas: pagar a fatura com o dinheiro do período, ou usar o depósito (o limite cai até um novo depósito).

### Fases sugeridas (cada uma com testes, preview e aprovação)
| Fase | Entrega | Por quê nessa ordem |
|---|---|---|
| S ✅ (branch) | Sincronização robusta: versão, conflito, juntar alterações independentes, reenvio ao reconectar, limpeza ao sair (P4, P5, P10) | Mais dados e mais telas de edição aumentam o risco de perder alterações |
| 2a (parte ✅ branch) | Jeito de pagar + padrão inteiro + reserva antecipada + mínimo inteiro + débito automático em conta + **cobrança automática em cartão** (com dia de fechamento) | Resolve o "pagamento quebrado", o Affirm e as assinaturas no cartão |
| 2b | Números honestos (P1, P2, P3) + valor variável do mês | Mesma regra de origem dos números |
| 2c (cartão ✅ branch) | Motor de risco + situação em atraso com aprendizado do custo | Base para o ranking |
| 2d ✅ (branch) | Ranking da pessoa + mover/adiar no plano | Controle da pessoa sobre a sugestão |

Feito em `evolucao-002-pagamentos`: débito automático em conta, agendado, pagar cartão, cartão nunca some/alerta com novo plano, minha ordem e passar para a próxima. Falta da 2a: padrão inteiro, reserva antecipada e cobrança automática em cartão (assinaturas); da 2c: risco das outras contas e custo do atraso.
| 2e | Cartões com moeda própria + cartão garantido por depósito | Independente das outras fases |

### Migração dos dados existentes
- Itens sem o campo passam a ser tratados como `inteiro`; os cartões, como `parcial` com mínimo inteiro. Nada é apagado.
- Os cadastros da proprietária (ex.: parcelamentos com débito automático na conta corrente) só são ajustados com a autorização dela, depois que as funções existirem.

## Product Experience 002 (redesign global, por fases — ver `SAVIA_UX.md`)
- ✅ Fase 1 — Fundação visual (design system).
- ✅ Fase 2 — Ajustes em menu, gerenciador de contas compartilhado, cadastro/edição rápidos, Hoje compacta (publicada).
- ✅ Fase 3 — Bancos, Gastos, Dívidas, Cartões e Dividir (publicada). Parcelamentos passa para a Fase 5.
- Proposta a aprovar: divisão por porcentagem (50/50, 60/40, personalizada, valor exato) — mexe em `core/divisao.js` e no livro compartilhado.
- ✅ Fase 4 — Home, Objetivos, Jornada, Planejar compras (publicada).
- ✅ Fase 5 (publicada) — Parcelamentos, menu personalizável, retirar "Dinheiro extra" da navegação, linguagem e consistência.
- Próximo: editor em folha para parcelamentos e outras dívidas (seção 14).
- ✅ Fase 6 — Validação completa (preview, aguardando aprovação): todas as baterias passam; axe sem violações.
- Fora do visual, continuam abertas as pendências P1–P8 da Release 001 (P1, P4 e P5 com prioridade; P4+P5 numa arquitetura de sincronização com versão).

## Brand Identity 001.1 (branch `brand-identity-001`, preview)
- ✅ Marca Savia (logo flor, paleta, Nunito na marca), sem "Wallet" e sem a estrela antiga.
- ✅ URLs limpas (`/hoje`, `/contas/bancos`, `/ajustes/ganhos`…) com compatibilidade para `/#rota`.
- ⏳ Domínio gosavia.com: preparado, aguardando aprovação (`DOMAIN_MIGRATION.md`).
- ⏳ Templates de e-mail com a marca nova (aguardando autorização para mexer nos templates).
- Futuro: página pública em `/` ("Sua vida, florescendo." · Começar minha jornada · Entrar); SVG fiel do logo, se aprovado.
- **Mascotes (futuro):** escolher o companheiro (gato, cachorro, raposa, coelho, capivara, tartaruga), aparência e nome; acompanhar a evolução; acessórios ligados a conquistas reais. Personagens originais com nostalgia de jogos de aventura e criaturas colecionáveis dos anos 2000; avaliar pixel art e cel shading. O gatinho atual continua. O mascote nunca sofre por dívidas ou atrasos.

## Evoluções registradas em 09/12/2026 (não implementadas — requisitos e arquitetura)

### R1. Reserva de proteção financeira (por conta bancária)
**Objetivo:** proteger, em cada conta, o dinheiro que já tem destino antes que pareça livre: pagamentos em processamento, débitos automáticos próximos e uma margem mínima de segurança.

**Camadas (sempre separadas na tela e no cálculo):**
| Camada | O que é | Fonte |
|---|---|---|
| Saldo bancário | o que o banco informa (ou o calculado a partir da última conferência) | `saldo.saldoAtual` / Bank Connect (`bank_contas.saldo_atual`) |
| Saldo comprometido | processando + agendados + débitos automáticos que vencem até o próximo pagamento | `saldo.saindoDaConta` (PE-003) + plano (`debito` nos itens) |
| Reserva de proteção | margem mínima escolhida pela pessoa para aquela conta (valor fixo ou % ), opcional | configuração da conta (futuro: `bancos[].protecao`) |
| Dinheiro livre | saldo − comprometido − reserva (nunca negativo na apresentação; o negativo vira aviso) | calculado |

**Regras:**
- A reserva é **contábil**: não bloqueia nada no banco; é uma camada de leitura.
- **Sem dupla contabilização** — cada valor comprometido entra uma vez, pela chave do compromisso (`<item>@<ciclo>`):
  - pagamento processando registrado por mim;
  - a mesma cobrança vista como **pendente** no banco e ligada pela conciliação (B5: `conciliacoes[].alvo` aponta para o mesmo pagamento);
  - o débito automático do plano.
  Se o saldo do banco já é o **disponível** (Plaid `available`, que desconta pendentes), a pendente ligada não é descontada de novo.
- Reserva nunca vira despesa e não entra no plano do ciclo (o plano distribui o dinheiro previsto; a reserva protege o saldo).
- Começa desligada; ligar é decisão da pessoa, por conta.

**Preparado na B5:** a conciliação guarda o elo pendente do banco ↔ pagamento processando (mesma chave), e as camadas de saldo vêm de uma função só (`saldo.saindoDaConta`), para a reserva somar por cima sem recontar.

### R2. Simulador de futuro financeiro
**Objetivo:** responder "quanto preciso aumentar a renda ou reduzir despesas para chegar a um objetivo numa data", com os dados que já estão na carteira.

**Caso de teste (primeira usuária; valores arredondados, fictícios no repositório):** dívida de ~5 dígitos, renda variável, custo de moradia menor a partir de um mês, financiamento do carro terminando no meio do ano, e o desejo de quitar ~2 meses antes. Os valores reais ficam na carteira, nunca no Git.

**Requisitos:**
- Entradas do cenário:
  - data-alvo;
  - objetivo (quitar dívidas, juntar valor);
  - mudanças futuras com data de início (custo que cai, parcela que termina, renda nova);
  - renda variável como média/mínimo.
- Saídas:
  - meta de renda **mensal e semanal**;
  - corte de despesas equivalente;
  - data projetada de quitação;
  - juros economizados em relação ao plano atual;
  - comparação lado a lado entre cenários.
- Honestidade: estimativa marcada como estimativa; APR desconhecido = "falta dado", não zero.
- **Simular não muda nada:** o cenário roda sobre uma cópia; só "Aplicar ao meu plano" grava (com Desfazer).

**Arquitetura:**
- Função pura `simular(seed, state, cenario)` (futuro `js/goals/simulador.js`) que clona o estado, aplica as mudanças com data e reusa `plan.projetar` / `plan.serieAtaque` / Goal Engine.
- Meta de renda por busca binária no piso semanal até a data-alvo fechar.
- Mudanças futuras viram itens com `desde`/`ate` (o plano já entende).
- Nada no servidor.

### R3. Metas adicionais de renda (mensal e semanal) — registrado em 12/12/2026, não implementado
- Meta de renda por semana e por mês, ao lado da meta de quitação; mostra quanto falta e o que muda no plano se a meta for batida.
- Arquitetura: dado em `config.metasRenda[]`; cálculo no Goal Engine (mesma busca do R2); nada no servidor.

### R4. Projeção de quitação com mudanças futuras de custos — registrado em 12/12/2026, não implementado
- "A partir de março o aluguel sobe 100": a projeção de quitação já considera a data.
- Arquitetura: itens com `desde`/`ate` (o plano já entende) + `simular()` do R2.

## Próximo
1. **Futuras automáticas:** distribuir o valor pelas semanas até a data conforme a folga de cada semana; avisar quanto falta e sugerir extra.
2. **Carteira familiar:** tabela `wallet_workspaces` + `wallet_membros (papel: dono|editor|leitor)`; objetivos com `workspace_id`; RLS por membro.
3. **Objetivos fora do JSON:** tabela `wallet_objetivos` quando houver workspace (consultas e histórico maiores).
4. **Patrimônio:** cadastro de investimentos e bens (hoje só saldos e dívidas).
5. **Documentos e contratos:** módulo com upload privado (Supabase Storage + RLS) e vencimentos ligados às contas.
6. **Explicações por IA:** texto sobre os números do Goal Engine, sem gerar valores.
7. Limpeza de nomes legados no estado (`citibank` como id da conta principal, `lyft` como Extra Money) com migração.
