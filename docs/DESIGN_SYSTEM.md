# Design system

Tokens em `styles/tokens.css`. Mobile primeiro.

| Token | Valor |
|---|---|
| Fundo | `#F3F0E8` |
| Cards | `#FCFAF5` |
| Verde principal | `#388565` (a ação principal de cada contexto) |
| Texto | `#292720` |
| Terracota | `#B5654A` (saídas, atraso, falta dado) |
| Lilás | `#7467B3` (jornada, previsão) |
| Âmbar suave | `#B97624` / `#F8E9D2` (pendências: atrasadas, falta dado) |
| Margens | 16 · padding de card 16 · espaço entre cards 12 · relacionados 4–8 |
| Raio | cards 20, campos/linhas 12–16, pílulas cheias |
| Números | `font-variant-numeric: tabular-nums` (`.num`) |

## Padrões
- **Navegação:** Home · Hoje · **+** · (atalho) · **Mais**. O "+" só inicia ações de adicionar (Registrar gasto, Adicionar conta a pagar, Adicionar banco, Adicionar cartão); "Mais" abre as páginas.
- **Nomes explícitos:** "Adicionar banco" (conta bancária), "Registrar gasto" (despesa que aconteceu), "Adicionar conta a pagar" (futura ou recorrente). Nunca dois "+ Adicionar" com destinos diferentes na mesma tela.
- **Cadastros em folha** (`pages/cadastros.js`, `.folha`): poucos campos primeiro, o resto em "Mais detalhes"; opções visuais (`escolhas()`) quando há poucas; Cancelar e Salvar fixos no rodapé; erro perto do campo (`.erro-campo`, `aria-invalid`); mensagem curta ao salvar. Cancelar, ✕, fundo ou Esc não mexem em nenhum registro. Abrir de qualquer tela: `data-cadastro="gasto|pagar|banco|cartao"` (+ `data-cat`).
- **Uma ação principal por contexto** (botão verde cheio, `.btn.primary.block`); secundárias em botão claro.
- Ações secundárias em texto verde com ícone (`.txt-acao`).
- Linhas compactas (`.linha-item`: ícone · nome · detalhe · valor · ›) com divisores sutis.
- Filtros com ícone e rótulo (`.filtro`, `aria-pressed`).
- Opções em **bottom sheet** (`.sheet`, `.sheet-acoes`), toque ≥ 44px.
- Etiqueta de origem só quando muda a leitura do valor (`fonteTag`): **previsto**, estimativa, falta dado. Valor realizado/conferido não leva selo. Previsão no texto: `.previsto` ("≈ previsão …").
- Moeda: com uma moeda só, o símbolo; com mais de uma, o código (USD, BRL, ARS) — `prepararSimbolos()`.
- Barra de baixo: 4 abas iguais (Home, Hoje, Contas, Mais), ícone + rótulo, ativa em verde. Sem botão flutuante; "adicionar" fica na área da coisa, com rótulo explícito.
- Reordenar: alça ⠿ (`.pl-alca`) + `ativarArrastar` (ponteiro e teclado); faixa verde `.encaixe` mostra o destino.
- Linha de conta (`planoRow`): nº · nome (até 2 linhas) · ⋯ (só se houver) · valor com o controle de estado logo abaixo (`.pl-ctrl`: caixinha + "Paga"/"A pagar"/"Agendada"). Nada de coluna vazia reservada.
- Caixa de marcar (`input.check`): vazia com contorno; marcada verde com ✓ branco; agendada com contorno lilás tracejado (marcar = confirmar que saiu).
- Cor nunca é a única pista: pendência leva "!" e texto (`.pend`), opção escolhida leva ✓.
- Etapas: `.cam-lista` / `.cam-etapa.ok|atual` com número em círculo.
- Textos curtos, em primeira pessoa ("Guardo por semana", "Meu pagamento").
- Cenário da jornada (`scene.js`): paisagem que clareia com o progresso (começo nublado, sem tempestade); o **gatinho** anda até a etapa atual pela fração real e pula numa conquista de organização (`scene(p, { feliz })`, só animação). Vale para qualquer objetivo.
- Hoje: cartão verde "Dinheiro que entra na semana" (detalhe recolhido) → aviso âmbar de falta → "Contas desta semana" (aberta) → "Atrasadas" e "Vai para a próxima semana" (`details.sec-dobra`, fechadas) → "Fechar semana". Status na linha com texto: Paga, Agendada, Débito automático, Atrasada · incluída no plano.
- Home: objetivo principal (★) → próximo passo (uma ação que abre o lugar certo) → jornada compacta com o próximo marco e "Ver caminho completo" → outros objetivos.
