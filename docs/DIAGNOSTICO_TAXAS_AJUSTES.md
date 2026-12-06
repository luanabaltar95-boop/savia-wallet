# Diagnóstico — "Taxas e ajustes" de USD 1.180,41 na Hoje (5 a 11 dez 2026)

Status: **investigação. Nenhuma correção aplicada** e nenhum dado alterado. Aguarda aprovação da dona.

## 1. Origem do valor
A linha "Taxas e ajustes" de "Como a Savia calculou" é a soma dos registros `state.ajustesSaldo` com `iso` igual à semana aberta (`2026-12-11`):

```
js/core/caixa.js · dinheiroDaSemana()
  ajuste     = Σ ajustesSaldo[iso].valor
  disponivel = recebido − saiu − agendado − reservado − ajuste
```

Esses registros **não são taxas cobradas por um banco**. Cada um nasce quando a pessoa **atualiza o saldo de um banco** e o valor digitado é diferente do saldo que a Savia calculou:

```
js/core/saldo.js · conferir(state, banco, real, iso?)
  calc = saldoAtual(banco)          // último saldo conferido + tudo que a Savia registrou depois
  se |calc − real| > 0,004:
     ajustesSaldo += { iso: iso || semanaAberta(), banco, valor: calc − real, data: hoje }
```

Quem chama `conferir`:
- Bancos → folha do banco → **Atualizar saldo** (`pages/contas.js` → `core/bancos.js salvarSaldo`);
- Importar extrato com "Conferir com o saldo final" (`pages/importar.js`).

Os dados ficam na carteira (`state`): no Supabase (`carteiras.dados`), com cópia no aparelho. O número é **guardado uma vez**, no momento da conferência, e não é recalculado depois.

## 2. Registros individuais
**Pendente:** não li a carteira real. A leitura pelo navegador foi bloqueada por segurança, e a regra é não abrir a carteira principal sem autorização. Para listar os registros (id, banco, valor, data e semana), preciso de **uma** destas opções:
- a dona exporta os dados (Ajustes → Segurança → Exportar ou importar meus dados) e anexa o arquivo, que não vai para o Git; ou
- a dona autoriza a leitura, só leitura, de `ajustesSaldo`, `renda['2026-12-11']`, `pagos['2026-12-11']` e do saldo base dos bancos.

**Pista forte, ainda não confirmada:** USD 1.090,00 = Luisa 210 + Extra (Jen) 490 + Extra (Raul) 390. Os USD 1.180,41 podem ser esses 1.090 mais USD 90,41 de outra diferença (veja a reprodução abaixo).

## 3. Reprodução (conta de demonstração, dados fictícios)
1. Lanço "Outra entrada" de $300 com data 04/12 na semana de 11/12. A Savia passa a somar esses $300 ao saldo calculado do banco.
2. Atualizo o saldo do banco com um valor $300 **abaixo** do calculado. É o caso em que o dinheiro já estava no saldo antigo ou ainda não tinha caído.
   - Resultado: um `ajustesSaldo` de **+$300**, lançado em `iso = 2026-12-11`, aparece como "Taxas e ajustes − $300".
3. Mudo a data da entrada para 11/12.
   - O recebido cai para $0, mas o ajuste de $300 **continua lá, congelado**. Disponível agora: **− $300**.

É o mesmo padrão dos prints da dona:
- **antes:** entradas com data 04/12, recebido USD 1.090;
- **depois:** as mesmas entradas com data 11/12, recebido 0, e o ajuste continua descontando.

## 4. Causa raiz (múltiplas)
| # | Classificação | O que acontece |
|---|---|---|
| A | **Erro de classificação financeira** | Toda diferença entre o saldo calculado e o saldo real vira "taxas e câmbio". A diferença pode ser uma entrada registrada que não caiu (ou que já estava no saldo base), um gasto não registrado, um pagamento de cartão feito fora do app, uma data errada ou uma taxa de verdade. O app não pergunta qual é. |
| B | **Erro de associação ao período** | A diferença soma **todo o histórico desde a última conferência** (pode ter semanas), mas é lançada inteira **na semana aberta** e descontada do disponível dela. |
| C | **Valor derivado congelado** | O ajuste é gravado como número fixo. Se depois a pessoa corrige o que causou a diferença (muda a data de uma entrada, registra o gasto), o ajuste não é refeito e passa a ser um erro duplo. |
| D | **Duas fontes de verdade na mesma tela** | "Disponível agora" desconta os ajustes; "Ainda no plano" (alocação de `plan.js`) distribui o previsto e **ignora** os ajustes. Por isso a tela mostra USD 2.155 no plano e, ao mesmo tempo, disponível de − USD 1.215,41. |
| E | **Erro de apresentação** | O rótulo "Taxas e ajustes" e o aviso "Conferido · $X de taxas e câmbio" afirmam uma natureza (taxa) que o app não conhece. |

Descartados como causa: sincronização com o Supabase (o número é o mesmo nos dois lados; não há divergência), a mudança do rótulo da semana (só texto) e juros estimados (`jurosDa` entra no previsto, não no ajuste).

**Ciclo (item 5 do pedido):** a semana "5 a 11 dez" é a semana que termina no pagamento de 11/12. As contas da lista (13 e 17 dez) são as que esse pagamento cobre: `plan.js` → `dueInWeek` → `weekDays(payday)` = do dia 12 ao 18. É a regra definida em c647ee5 (20/11). Não é efeito de ciclos anteriores. O que vem de ciclos anteriores é a diferença acumulada (causa B).

## 5. Quando foi introduzido
- `420ad57` (20/11): "Disponível por conta com ajuste ao saldo real". A diferença vira ajuste da semana.
- `986aa0d` (20/11): `conferir()` com `ajustesSaldo` lançado em `semanaAberta()`. Nasce a causa B.
- `6eee53a` (05/12, UX Hoje v2, antes da PX-002): o ajuste passa a ser descontado no número principal, "Disponível agora". Antes ele aparecia como linha secundária ("taxas e câmbio $X"), dentro de "por conta". A Product Experience 002 só tornou o número mais visível; ela não criou o cálculo.

## 6. Outras telas afetadas
- **Hoje:** Disponível agora e Como a Savia calculou.
- **Hoje → Semana fechada:** usa o mesmo `dinheiroDaSemana`.
- **Home:** "Nos bancos" usa o saldo calculado. Depois da conferência, o saldo base vira o real, então fica certo. A Home não desconta o ajuste.
- **Bancos:** o saldo fica certo (é o real digitado). O ajuste só aparece no aviso da hora ("$X de taxas e câmbio").
- Planejamento, Dívidas, Objetivos e Planejar uma compra **não** usam `ajustesSaldo`: a alocação ignora os ajustes (causa D).

## 7. Risco
- A pessoa vê um negativo que não existe e pode tomar decisões erradas (deixar de pagar, achar que perdeu dinheiro).
- O histórico mostra "taxas" que nunca foram cobradas.
- Nenhum dado foi perdido: o saldo do banco ficou igual ao real. O erro está em **como a diferença é interpretada e onde ela é descontada**.

## 8. Cálculo correto esperado
- **Disponível agora** da semana = o dinheiro da semana que já entrou − o que já saiu − o agendado − o reservado. **Não deve descontar** diferenças de conferência de outras épocas.
- **Diferença de conferência** = um acerto do **saldo do banco**, mostrado em Bancos com a data e o período a que pertence. Só vira gasto da semana quando a pessoa diz que é uma taxa ou um gasto daquela semana.

## 9. Proposta de correção (para aprovar)
1. **Parar de descontar `ajustesSaldo` do disponível da semana** (`caixa.js dinheiroDaSemana` e o "por conta"). Nenhum registro é apagado.
2. **Conferência explicada antes de salvar** (folha do banco):
   - mostrar "a Savia calculou X, o banco mostra Y, diferença Z";
   - mostrar o que entrou na conta desde a última conferência (entradas, pagamentos, gastos e transferências) e de que dia;
   - perguntar o que é a diferença: **Taxa ou câmbio** (escolhendo a semana), **Uma entrada que ainda não caiu ou está com data errada** (leva à entrada), **Um gasto que não registrei** (abre o registro de gasto) ou **Só atualizar o saldo**, que é o padrão e não lança nada na semana.
3. **Ajustes antigos:** listar em Bancos → banco → "Diferenças de conferência", com a data, a semana e o valor. A dona decide em cada um entre manter como taxa (na semana certa) ou desfazer. Nada some sozinho.
4. **Textos:** trocar "Taxas e ajustes" e "de taxas e câmbio" por "Diferença na conferência do banco", até a pessoa classificar.

Isso mexe em regra financeira (Financial Core): só implemento depois da aprovação, em branch com preview.

## 10. Testes necessários
- A unidade de `dinheiroDaSemana` não muda com `ajustesSaldo` de nenhuma semana.
- `conferir` com "Só atualizar" não cria `ajustesSaldo`; com "Taxa" cria um, na semana escolhida.
- Entrada lançada com data passada, conferência e depois mudança de data: o disponível acompanha a data e não fica nenhum negativo fantasma (a reprodução da seção 3 vira teste de interface).
- Ajuste antigo existente: aparece em Bancos, pode ser desfeito e **não** é apagado sem confirmação.
- Hoje, Home, Bancos e Semana fechada com os mesmos números (o teste de consistência compara as telas).

## 11. Resolução aprovada (escopo reduzido, 06/12/2026)
A dona aprovou a correção **sem** o sistema de conciliação (itens 2 a 4 da seção 9 ficaram fora: nada de formulário de classificação, telas de revisão ou categorias novas).
- **Atualizar saldo** só pede o saldo atual. Ao salvar: grava o saldo e a data; guarda a conferência em `state.conferencias` (calculado, real, diferença, data), só como histórico. Não cria gasto, taxa, pagamento, movimento nem `ajustesSaldo`. Aviso: "Saldo atualizado".
- **`ajustesSaldo` antigos** continuam no dado, intactos, mas não entram em nenhum cálculo (semana, por conta, semana fechada).
- **Taxa de verdade** = um gasto registrado (ex.: "Taxa do banco"). Sai do saldo do banco uma vez, pelos movimentos.
- **Hoje** passou a mostrar o plano da semana com os números separados: Recebido, Previsto, Já pago, Contas no plano, Falta cobrir e Nos bancos (saldo real, o mesmo da Home e de Bancos). O número em destaque é "Falta cobrir" (quando há) ou "Sobra no plano". Dinheiro previsto não aparece como saldo do banco, e o saldo do banco não entra na conta do plano.
- Testes: `tests/saldoConferencia.test.mjs` (6) e `tests/ui/saldo.test.py` (17).
