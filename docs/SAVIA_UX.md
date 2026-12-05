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
| 1 — Fundação visual | tokens, tipografia, cores, espaçamentos, componentes | ✅ branch `product-experience-002` |
| 2 — Uso diário | Ajustes em menu, gerenciador de contas, cadastro/edição rápidos, Hoje compacta | ✅ branch `product-experience-002` |
| 3 — Organização financeira | Dividir, Bancos, Cartões, Dívidas, Parcelamentos, Gastos | aguardando aprovação |
| 4 — Motivação | Home, Objetivos, Jornada, Planejar compras | pendente |
| 5 — Simplificação global | menu personalizável, retirar "Dinheiro extra" da navegação, linguagem | pendente |
| 6 — Validação | regressão, visual, acessibilidade, persistência, isolamento | contínua |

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
