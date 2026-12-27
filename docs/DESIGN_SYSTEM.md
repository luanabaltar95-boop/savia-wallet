# Design system

Tokens em `styles/tokens.css`. Mobile primeiro.

Atualizado na Product Experience 002 (Fase 1) e na **Brand Identity 001.1** (cores do logo; ver `BRAND_GUIDELINES.md`). Texto com contraste ≥ 4,5:1. Uma só camada de tokens: as cores da marca (`--brand-*`) alimentam os tokens de interface abaixo, sem estilos paralelos.

| Token | Valor | Uso |
|---|---|---|
| `--brand-forest` · `--brand-sprout` · `--brand-sun` · `--brand-vanilla` · `--brand-cream` · `--brand-ink` | `#3D633D` · `#A6BE60` · `#F8CF5C` · `#FFF0D0` · `#FAF6EB` · `#355633` | marca (broto e sol nunca em texto) |
| `--bg` | `#FAF6EB` (creme) | fundo do app |
| `--surface` / `--surface-2` | `#FFFFFF` / `#F1EEE2` | cards / campos, chips, atalhos |
| `--line` | `#E6E1D2` | divisores e bordas |
| `--ink` / `--ink-2` / `--ink-3` | `#355633` / `#5A6B57` / `#5A6B57` | texto principal (7,7:1) / secundário e apoio (5,3:1 no creme; 4,9:1 em surface-2) |
| `--green` / `--green-soft` / `--green-ink` | `#3D633D` / `#ECF1DD` / `#355633` | ação principal, navegação ativa, positivo |
| `--f-brand` | Nunito 800 | só marca e títulos acolhedores (Home, login, primeiro uso) |
| `--lilac` (+ `-soft`, `-ink`) | `#6C5FAE` | reservado, agendado, jornada, foco |
| `--amber` (+ `-soft`, `-ink #7A5420`) | `#A67838` | prioridade, pendência (texto sempre em `--amber-ink`) |
| `--terra` (+ `-soft`, `-ink`) | `#A8533A` | atraso, saída, falta |
| Tipografia | `--t-xs 12,5` · `--t-sm 14` · `--t-md 15,5` · `--t-lg 18` · `--t-xl 28` · `--t-h1 23` | complementar · comum · nomes/títulos de seção · valores secundários · valor principal · título da página |
| Espaços | `--s1 4` · `--s2 8` · `--s3 12` · `--s4 16` · `--s5 24` | |
| Raio | `--r-sm 10` · `--r-md 14` · `--r-lg 16` (cards) · `--r-full` | |
| Sombra | quase nenhuma; cards com borda `--line` | |
| Números | `.num` (`tabular-nums`) | |

Regra: nada de cor de texto escrita direto no CSS; usar os tokens `*-ink`.

## Componentes da Product Experience 002
Estilos em `styles/ds.css` (carregado depois dos demais) e `styles/hoje.css`; HTML em `js/components/ui.js`.

| Componente | Onde | Uso |
|---|---|---|
| `toggle({name,label,checked,desc})` | `ui.js`, `.tgl` | liga/desliga (`role="switch"`), em "Mais opções" e Ajustes |
| `menuLinha({href,icon,nome,info})` | `ui.js`, `.menu-lista` | linha de menu com ícone, nome, informação e › (Ajustes) |
| `.grupo-menu` / `.perfil-linha` / `.sair-link` | `ds.css` | grupos do menu, linha de perfil, sair |
| `.tela-topo` / `.voltar-link` | `ds.css` | topo das telas de ajuste com "‹ Ajustes" |
| `simbolos(lista)` / `SIMBOLOS` | `ui.js`, `.simbolos` | ícones pequenos com nome acessível: dividida, automático, cartão, prioridade, integral, contrato, investimento, dívida |
| `barraPlano(total, partes)` | `ui.js`, `.bp` | barra Pago · Reservado · No plano (+ legenda `.bp-legenda`) |
| `.busca` / `.segmentado` | `ds.css` | busca e abas compactas |
| `.fin-lista` / `.fin-linha` | `ds.css` | linha financeira: ícone · nome e um dado · valor |
| Gerenciador de contas | `components/gerenciadorContas.js`, `.gc` | lista de contas a pagar compartilhada (Contas e Ajustes) |
| Editor de conta | `pages/cadastros.js`, `.cad-resumo` | resumo primeiro (`.res-linha` leva ao campo), "Mais opções" com toggles |
| `.atalhos-rapidos` / `.atalho-r` | `hoje.css` | ações rápidas com ícone e texto curto |
| `.prio-card` | `hoje.css` | prioridade: nome, prazo, tipo, total, barra, Revisar plano |
| `.entra-cols` / `.entra-det` | `hoje.css` | Recebido · Previsto; Entradas e "Como a Savia calculou" recolhidos |
| `.bk-resumo` / `.bk-dist` / `.bk-linha` / `.bk-ava` | `ds.css` | resumo com total, distribuição honesta (só sem saldo negativo ou desconhecido), linha de instituição com iniciais (sem logos inventados) |
| Cartões | `components/cartoes.js`, `.ct-card`, `.ct-uso` | lista com barra de limite, folha com detalhes e atualização rápida; usada em Dívidas e Ajustes |
| `.gs-cats` / `.gs-cat` | `ds.css` | categorias com valor que também filtram (faixa que rola para o lado) |
| `.dv-topo2` / `.dv-p` / `.dv-estado` | `ds.css` | Você deve · Te devem; pessoa com ação na direção certa; estado único de conta dividida |
| Folhas de detalhe | `.sheet` + `.bk-sheet-topo` | ✕, fundo e Esc fecham; o foco volta para quem abriu; ações destrutivas pedem um segundo toque |

## Padrões
- **Navegação:** 4 abas — Home · Hoje · Contas · Mais. Ajustes é um menu; cada item abre sua tela (`#ajustes/<tela>`).
- **Nomes explícitos:** "Adicionar banco" (conta bancária), "Registrar gasto" (despesa que aconteceu), "Nova conta" (futura ou recorrente). Nunca dois "+ Adicionar" com destinos diferentes na mesma tela.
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
- Hoje: cartão verde "Disponível agora" (Recebido · Previsto; Entradas e "Como a Savia calculou" recolhidos) → Prioridade da semana → "Contas desta semana" (aberta, com atalhos no fim) → "Atrasadas" e "Próxima semana" (`details.sec-dobra`, fechadas) → "Fechar semana". Status na linha com texto: Paga, Agendada, Débito automático, Atrasada · incluída no plano.
- Home: objetivo principal (★) → próximo passo (uma ação que abre o lugar certo) → jornada compacta com o próximo marco e "Ver caminho completo" → outros objetivos.

## Componentes centrais (PE-004.5)

Fonte única: `styles/savia-componentes.css` (carregado depois de `ds.css`). As páginas só fazem layout. Antes de criar um estilo novo, use um destes; mesma função = mesmo componente.

| Componente | Marcação / JS | Regras |
|---|---|---|
| **Botões** | `.btn` + `.primary` (verde-escuro, texto branco) · `.sec` (verde-claro, texto verde-escuro) · `.alt` (branco, borda suave, texto verde-escuro); tamanho `.mini` (40px) ou padrão (48px); `.block` ocupa a largura | `inline-flex` em linha, ícone à esquerda com tamanho fixo (18px; 16px no mini), `gap` 8/6px, texto sem quebra. Abaixo de 360px o texto pode ir a duas linhas, nunca é cortado. Nada de texto sublinhado como ação (`.link` só para links de navegação). |
| **Seção expansível** | `secaoHtml()` e `ligarSecoes()` em `js/components/secao.js` → `details.secao` | Ícone 32px com fundo suave · título 16px + quantidade 12.5px empilhados · total à direita, tabular, sem quebra · seta. Divisória entre seções num `.sec-grupo`. Começa recolhida; abre e recolhe com animação de altura (200ms), sem animação com movimento reduzido. Tons: `secao-atencao` (âmbar), `secao-lilas` (processando). |
| **Linha do checklist** | `linhaConta()` (`ui.js`) | ícone 30px · nome 15px (2 linhas no máximo) · valor 15px à direita · círculo 28px. Deslizar: `components/deslizar.js`; segurar e arrastar: `components/arrastar.js`. |
| **Linha financeira** | `linhaFin()` (`ui.js`) → `.lf` | Mesma anatomia sem o círculo: ícone · nome / situação · valor; ações `.btn.mini` ou selo abaixo do nome. Pendências, próximos ciclos, antecipar. |
| **Bloco de compromisso** | `.at-bloco` (Precisa de atenção) | fundo creme, nome + valor, vencimento, "Falta reservar"; duas ações lado a lado (`.atb-acoes.duas`), mesma altura. |
| **Ícones de categoria** | `iconeDaConta()`, `ICO_CAT`, `ICO_SEC` (`components/icones.js`) | mesmo traço (1.75), tamanho fixo, `flex: none`. Seções: checklist, check, ampulheta, escudo, relógio, calendário, calculadora. |
| **Indicadores de status** | `.selo-st` + `.ok` / `.atencao` / `.proc` | pílula 26px, 12px, com ícone opcional. "No plano" = `.selo-st.ok`. |
| **Barra de progresso** | `.barra-prog > i` (genérica), `.cr-barra` (resumo) | 8–10px, cantos cheios; anima a largura; tabular nos números ao lado. |
| **Barra financeira flutuante** | `.barra-fin` (`#resta-fixa`) | fixa no topo, respeita `safe-area-inset-top` (Safari e PWA), fundo verde sólido, sombra discreta, sem desfoque. Esquerda: Previsto / Ainda resta + valor; direita: contas concluídas (2/7) + barrinha. Some no desktop. |

**Tipografia:** número principal 28px (24–26 em espaço estreito) · títulos de seção 16–18px · nomes 15px · complementos 12–13px · valores com `font-variant-numeric: tabular-nums`, peso 600.

**Espaçamento:** tokens `--s1…--s6`; cartões com `var(--s3) var(--s4)`; linhas 50–56px de altura de toque.

**Responsividade (regras que evitam corte e sobreposição):**
- Item flex/grid que contém texto: `min-width: 0`. Valores: `white-space: nowrap; flex: none`. Ícones: tamanho fixo e `flex: none`.
- Nomes e títulos quebram entre palavras (`overflow-wrap: break-word`, hifenização pt-BR); não usar `overflow-wrap: anywhere` em nomes (quebrava "Processa|ndo").
- Cartões com `container-type: inline-size` (resumo, checklist, grupo de seções) empilham pelo espaço real do cartão (`@container (max-width: 230px)`), o que cobre telas estreitas **e** fonte ampliada. Não colocar `container-type` em elementos com filhos `position: fixed`.
- Classes curtas e genéricas (`.mini`, `.calc`, `.sec`) colidem com modificadores: componentes usam prefixo (`.mini-lista`, `.secao-*`, `.lf-*`). Foi uma regra `.mini { display: grid }` que empilhava ícone e texto em todos os `.btn.mini`.

## Dividir (DIV-002.1)
- **Cabeçalho de detalhe** (`components/cabecalho.js`): seta de voltar à esquerda, título com o nome, ações (⚙) à direita; o perfil continua no canto. Nenhum link sublinhado como botão.
- **Ação principal por contexto** (`.dv-fab`): um botão verde fixo acima da navegação ("Adicionar despesa").
- **Lista compacta** (`.cg-item`): ícone/avatar (`.cg-ic`, tons green/lilac/amber/terra/neutro) · nome e linha curta · estado à direita (`.cg-st` deve/recebe/ok) · chevron. Em ≤ 360 px o estado desce para baixo do nome.
- **Histórico por data** (`.dv-dia` + `.dv-mov`): usa a linha de deslizar padrão (`data-dz`); à direita só o valor que importa para mim e uma palavra de responsabilidade.
- **Cadastro rápido** (`.fd`): valor grande, descrição com ícone, linhas Pago por / Dividir com / Divisão, partes, data e moeda em chips, "＋ Mais detalhes".
- Cores: **terracota** (`--terra-ink`) para o que devo; **verde** (`--green-ink`) para o que tenho a receber.
