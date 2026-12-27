# SAVIA DIVIDIR 002 — Redesenho e evolução

Base: `docs/DIVIDIR_AUDIT_001.md`. Referência funcional: Splitwise. A identidade visual é a da Savia.

| Etapa | Escopo | Estado |
|---|---|---|
| **DIV-002.1** | Navegação, redesenho visual, cadastro rápido, detalhes, protótipo da edição | **Feito na branch `savia-dividir-002`** (preview, dados fictícios, sem merge) |
| DIV-002.2 | Edição completa com histórico de alterações, saldo consolidado por pessoa, integridade (I3–I9), arquivar/encerrar, % e cotas, vários pagadores, moeda por despesa | A aprovar |
| DIV-002.3 | Financial Core: banco, cartão, orçamento, reembolso, conciliação | A aprovar (depende do PR #34) |
| DIV-002.4 | Colaboração: grupos compartilhados, convites, permissões, sincronização, isolamento | A aprovar (precisa de migração e RLS) |

## DIV-002.1 — o que mudou

### Navegação
- **Início do Dividir:** três abas, **Grupos** (padrão), **Pessoas** e **Atividades**. As abas antigas Acertos, Contas e A receber saíram da estrutura.
- **Rotas:**
  - `/dividir`, `/dividir/pessoas` e `/dividir/atividades`;
  - `/dividir/g-<id>` (grupo);
  - `/dividir/p-<id>` e `/dividir/u-<userId>` (pessoa).
- **Rotas antigas continuam abrindo**, agora com cabeçalho e voltar:
  - `/dividir/contas` (Contas que se repetem);
  - `/dividir/receber` (A receber).
  - As duas ficam a um toque a partir de Pessoas.
- **Cabeçalho de detalhe** (`components/cabecalho.js`):
  - seta de voltar integrada;
  - título com o nome do grupo ou da pessoa;
  - ⚙ para os ajustes;
  - o perfil continua no canto;
  - saiu o link roxo "← Dividir".
- **Voltar** (`core/rotas.js: voltar`):
  - com origem dentro do app, usa `history.back()`;
  - aberto por link direto, vai para um destino seguro com `replaceState`, sem empilhar histórico.
  - O gesto do iOS e o voltar do navegador passam pelo mesmo `popstate`.
- **Rolagem:** `ir()` guarda `scrollY` no histórico antes de navegar, e o `popstate` restaura a posição (teste: 300 → 300 px).
- **Abas:** trocam com `data-substituir`, sem criar entradas no histórico.

### Grupos
- **Lista compacta:**
  - ícone escolhido (viagem, praia, casa, casal, comida, evento, carro, amigos), ou a inicial;
  - nome e quantidade de participantes;
  - "Você deve / Você recebe" com o valor, ou "Tudo acertado ✓".
  - Grupos quitados ficam no fim; com 4 ou mais em aberto, ficam recolhidos.
- **Página do grupo, nesta ordem:**
  1. cabeçalho (voltar + ⚙);
  2. identidade e participantes;
  3. saldo em destaque ("Você deve a X"), com Acertar;
  4. Total do grupo, Minha parte e Eu paguei;
  5. Despesas, Saldos e Resumo;
  6. um botão **Adicionar despesa**.
- **Saldos:** quanto cada um pagou e consumiu, e o saldo de cada um. "Sugestão para acertar" fica separada das despesas originais.
- **Resumo:** total, consumo, quanto paguei, quanto falta e os gastos por categoria.
- **Ajustes (⚙):**
  - nome e ícone;
  - adicionar e tirar participantes (sai só quem não tem despesas);
  - **apagar só um grupo sem despesas nem acertos.** Arquivar e encerrar ficam para a DIV-002.2.

### Histórico
- Agrupado por data ("26 DE DEZEMBRO").
- **Cada linha:**
  - ícone da categoria (ou um ícone deduzido do nome);
  - descrição;
  - total e quem pagou;
  - à direita, o **meu** valor e a responsabilidade ("você deve", "te devem", "só seu", "não envolve você").
- **Tocar** abre os detalhes. **Deslizar para a esquerda** mostra Editar e Excluir. Usa o componente padrão `components/deslizar.js` (PE-004.2); a alternativa sem gesto são os detalhes.
- **Excluir** pede confirmação nos detalhes. Ao deslizar, exclui direto, e as duas formas oferecem **Desfazer**, que volta com o mesmo id e na mesma posição.

### Cadastro rápido (`components/formDespesa.js`)
- É o mesmo formulário para grupo e para pessoa.
- **No topo:**
  - o contexto (grupo ou pessoa), que pode ser trocado quando se abre do início;
  - o **valor em destaque**, com o foco já nele;
  - a descrição.
- **Padrões, todos editáveis:**
  - pago por: eu;
  - dividir com: todos;
  - divisão: igualmente;
  - data: hoje;
  - moeda: a da carteira.
- **Prévia ao vivo:** as partes de cada um e quem fica devendo.
- **Mais detalhes** (recolhido): categoria, banco ou cartão e observação. São **só informação** e não mexem em saldo de banco nem orçamento.
- **Com pessoa:** "dividir com" escolhe entre eu e a pessoa, só ela ("ela deve tudo") ou só eu ("eu devo tudo", por exemplo uma passagem que ela pagou). A conversão está em `core/despesas.js: despesaDoFormulario`.

### Edição (protótipo)
- **Grupo** (`core/grupos.js: editarDespesaGrupo`):
  - mesmo id e mesma posição;
  - saldos recalculados;
  - acertos mantidos;
  - marca `editadoEm`.
- **Pessoa sem vínculo:** o mesmo, em `state.dividasP`.
- **Ainda não tem:**
  - histórico de alterações com autoria;
  - aviso de diferença depois de um acerto;
  - edição de itens de contato vinculado (Supabase).
  - Tudo isso é DIV-002.2.

### Pessoas
- **Saldo:** é o direto com a pessoa. Ao lado aparecem os **grupos em comum** ("também em Viagem X"), e a página da pessoa leva a cada grupo.
- **Por que não somar:** o consolidado por pessoa (direto + grupos) precisa das obrigações par a par, com origem. Por isso é DIV-002.2, e o aviso na tela diz isso.
- **Página da pessoa:** saldo + Acertar, histórico e "Contas que se repetem" com a pessoa. Os dados do contato, o vínculo e Remover ficam no ⚙.
- **Remover contato:** bloqueado quando há despesas, acertos, contas ou grupos. Isso evita os registros órfãos (I4).

### Resumo do início (corrige a confusão "Você deve $0" com dívida no grupo)
- "Você deve / Te devem" soma, **item a item**, o saldo direto com cada pessoa e o meu saldo em cada grupo.
- Não compensa uma pessoa com outra, nem um grupo com uma pessoa.
- **Exemplo:** devo $141,50 num grupo e recebo $50 em outro → "Você deve $141,50 · Te devem $50,00".

### Uma ação principal por contexto
- "Adicionar despesa" fica fixo acima da navegação, no início, no grupo e na pessoa.
- Em "Contas que se repetem", a ação é "Nova conta que se repete". O "Só uma vez" dessa folha saiu, porque duplicava o cadastro de despesa.
- Links sublinhados usados como botão saíram. O teste confere 0 no grupo e em Dividir.

## Planos (não implementados nesta etapa)

### A receber → Meus ganhos
- **Hoje:** `/dividir/receber` continua funcionando, com voltar, e está em Pessoas › "A receber (fora das divisões)".
- **Proposta:**
  1. mostrar a mesma lista em Ajustes › Meus ganhos (`ajustes/ciclo`) como seção "A receber";
  2. trocar o atalho em Pessoas para esse endereço;
  3. manter `/dividir/receber` como redirecionamento (`ir(..., { substituir: true })`).
- Sem mudança de dados: o módulo `core/receber.js` não muda.

### Contas que se repetem
- **Hoje:** aparecem na página da pessoa e em `/dividir/contas`.
- **DIV-002.2:** cada ocorrência vira uma despesa com "quem pagou" confirmado, no lugar de acumular metade a receber sozinha (I3). Contas dentro de grupos usam o mesmo modelo.

## Arquivos
- **Novos:**
  - `js/pages/dividirInicio.js`;
  - `js/pages/dividirDespesa.js`;
  - `js/components/cabecalho.js`;
  - `js/components/formDespesa.js`.
- **Refeitos:** `js/pages/dividirGrupo.js` e `js/pages/dividirCarteira.js`.
- **Ajustados:**
  - `js/pages/dividir.js` (orquestração);
  - `js/core/grupos.js` (ícone, edição, detalhe, por participante, apagar só vazio);
  - `js/core/despesas.js` (formulário único);
  - `js/core/rotas.js` (voltar, rolagem);
  - `js/app.js` (popstate com rolagem, `data-voltar`, `data-substituir`);
  - `styles/ds.css`.
- **Sem migração.** Os campos novos ficam na carteira (JSON): `grupos[].icone`; `despesasGrupo[].cat/conta/nota/editadoEm`; `dividasP[].cat/conta/nota/editadoEm`.

## Testes
- `tests/grupos.test.mjs` (19) e `tests/despesas.test.mjs` (16): edição, detalhe, por participante, formulário único (ida e volta).
- `tests/ui/dividir.test.py` (56):
  - navegação, cadastro, detalhes, edição, deslizar, desfazer e acerto;
  - ajustes, pessoas, atividades e rotas antigas;
  - rolagem e link direto;
  - larguras de 320, 375, 390 e 430 px e desktop.
- Suítes antigas ajustadas ao novo desenho: `fase3`, `redesign`, `acessibilidade`.
- Resultado em 26/12/2026:
  - todas as `tests/*.test.mjs` passam;
  - na interface: dividir 56 · acessibilidade 70 · b5 17 · b51 17 · fase3 40 · fase5 31 · hoje 36 · pagamentos 32 · pe003 37 · pe004_hoje 106 · pe004_nav 99 · redesign 29 · rotas 44 · saldo 18, todas sem falhas;
  - `fase4` tem 1 falha ("com contas descobertas"), que também acontece na `main` publicada. É dependência de data, já corrigida pelo relógio fixo do PR #34.
