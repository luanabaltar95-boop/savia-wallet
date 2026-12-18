# Release 003 — Bank Connect em produção (plano B6.4–B6.6)

Cada passo marcado com 🔐 precisa de autorização específica da dona, no momento.
**Executado em 12/12/2026 (B6.3, autorizado):** passo 0 (cópia), 0012 e PR #26 — nessa ordem (0012 antes do PR #26, por decisão da dona). Detalhes: `BANK_CONNECT.md` §22. O resto **não** foi executado.
Estado de produção conferido em 12/12/2026 (B6.1, só leitura): ver `BANK_CONNECT.md` §21.1.
Integração **somente leitura**: nada de Auth (números de conta), Transfer, ACH ou iniciação de pagamento — o cliente Plaid tem lista fechada de endpoints e o Link pede só `transactions` (+ `liabilities` opcional).

## Ordem
| # | Etapa | Quem | Reversão |
|---|---|---|---|
| 0 | ✅ Cópia de segurança: backup diário do dia + `supabase/backup/0012_copia_antes.sql` | feito 12/12 | — |
| 1 | ✅ **0012** em produção (antes 6/6, depois 12/12, dados idênticos) | feito 12/12 | `rollback/0012_reverter.sql` |
| 2 | ✅ **PR #26** (PE-003) → `main` (`cea5042`) → Vercel publicou | feito 12/12 | reverter o merge (§PR #26) |
| 2b | ✅ 12/12 — **Privacidade**: PR #27 publicado (`bfc1433`) e depois 0011 aplicada (antes 3/3, depois 8/8, carteiras idênticas) | dona 🔐 | `rollback/0011_reverter.sql` + voltar o commit |
| 3 | **0013 → 0014 → 0015 → 0016** em produção, cada uma com `verificacao/<n>_antes` → migração → `<n>_depois` | dona 🔐 | ordem inversa: `0016_reverter` → … → `0013_reverter` (só sem conexão real) |
| 4 | Secrets de produção (nomes abaixo) | dona 🔐 (valores direto no painel) | apagar os secrets = função indisponível |
| 5 | Mudança revisada no código: `configPlaid` aceitar `production` (hoje recusa) | Claude prepara, dona aprova 🔐 | voltar o commit |
| 6 | Publicar `banco` (pacote **`banco.js`**, de produção, sem ferramentas de teste) e `banco-webhook` | dona 🔐 | apagar as funções |
| 7 | **PR #25** → `main` (o app só mostra Bancos para quem estiver liberado; sem liberação, nada muda para ninguém) | dona 🔐 | reverter o merge |
| 8 | Liberar **só @luanabaltar** (SQL abaixo) | dona 🔐 | `delete` da linha = some na hora |
| 9 | B6.5: conectar **só o Citibank** (dona faz o login no Plaid Link) | dona 🔐 | Desconectar (revoga na Plaid) |
| 10 | B6.6: validação real; segundo banco só depois da aprovação | dona 🔐 | — |

## Situação (17/12)
- ✅ 0013 → 0016 em produção (BANK_CONNECT §24.1). ✅ Site URL → gosavia.com (§24.2).
- 0017 (controle de vagas) pronta e testada no savia-dev (§25.1).
- Próximo (aguarda autorização): plano único em BANK_CONNECT §25.4 — 0017 em produção → secrets → funções → webhook → merge do PR #25 → liberar só a dona com limite 1 → primeira conexão Citibank → testes.

## Secrets de produção (projeto `savia-wallet`, *Edge Functions → Secrets*)
Nunca reaproveitar os do `savia-dev`; nunca no chat, no Git ou em capturas.
`SAVIA_BANK_PROJETO=producao` · `PLAID_ENV=production` · `PLAID_CLIENT_ID` · `PLAID_SECRET` (de **Production**) ·
`SAVIA_BANK_CHAVES=1:<32 bytes base64>` (gerada no navegador/Terminal, direto no campo) · `SAVIA_BANK_CHAVE_ATUAL=1` ·
`SAVIA_ORIGENS=https://gosavia.com` · `SAVIA_BANK_REDIRECT_URI=https://gosavia.com/contas/bancos`.
(`SAVIA_HMAC_SEGREDO` já existe para a função `entrar`; não mexer.)

## Plaid (painel)
- Perfil público do app: nome **Savia**, site `https://gosavia.com`, ícone 1024×1024, e-mail de suporte @gosavia.com.
- *Allowed redirect URIs*: `https://gosavia.com/contas/bancos` (já incluído em 09/12; conferir).
- Webhook: não precisa cadastrar — a função manda `https://zjhgapytrukehawoolwu.supabase.co/functions/v1/banco-webhook` em cada Link.
- Plano **Trial**: até 10 Items em produção; remover um Item **não** devolve a vaga; pedir Production pago **não tem volta** para o Trial. Ver §21.6.
- Produtos usados: Transactions, Balance (saldo na hora) e Liabilities — todos no pacote do Trial. Nada de Auth/Transfer.

## Liberação só para a dona (passo 8)
```sql
-- SQL Editor do projeto savia-wallet (produção). Só depois dos passos 1–7.
insert into bank_privado.liberacoes (user_id, observacao)
select user_id, 'B6.5 dona' from public.wallet_perfis where usuario = 'luanabaltar'
on conflict (user_id) do nothing;
select count(*) as liberadas from bank_privado.liberacoes;   -- esperado: 1
```
Desligar para todos: `delete from bank_privado.liberacoes;` (a seção some e a função recusa com 403).

## Antes da primeira conexão (B6.5)
1. Exportar a carteira (backup do app) e anotar: saldo de cada banco, dívida de cada cartão, entradas previstas da semana, pagamentos processando.
2. Confirmar que não há regra automática (`bank_regras` vazia) — regras só depois de semanas de uso.
3. A data de início da integração é a da conexão: nada anterior vira gasto.
4. Depois de conectar: ligar contas **existentes** (nunca "conta nova"), conferir "Diferenças para revisar", não usar "Usar o saldo do banco" sem conferir.

## Custos e limites
Abrir o app não chama a Plaid. Sincronização por webhook ou "Atualizar" (12/h por conexão). "Saldo agora" (Balance) 6/h. `/transactions/refresh` e ferramentas `sandbox_*` **não existem** no pacote de produção. Limite geral 60 ações/h por pessoa.

## PR #26 (PE-003) — publicação independente
- Sem migração. Novos campos só no JSON da carteira (`antecipados`, `devolucoes`, `processando`/`saiuEm` nos pagamentos).
- **Recomendado** aplicar a 0012 logo antes ou logo depois: sem ela, um aparelho com versão antiga aberta pode sobrescrever a carteira (último a gravar vence).
- Reversão: reverter o merge. Os dados novos ficam no JSON, mas a versão antiga não os mostra: uma conta devolvida e reagendada sumiria do plano até publicar de novo.


## Checklist final do Bank Connect (17/12 — aguarda aprovação; nada executado em produção)
Cada linha só avança com a anterior ✅. Qualquer ✗ interrompe (recuperação em BANK_CONNECT §25.4).

**A. Antes (sem mudar nada)**
- [ ] status.supabase.com sem incidente (em 17/12 à noite o painel mostrava "We are investigating a technical issue": esperar)
- [ ] Plaid: Trial ativo, **0/10**; Transactions, Balance, Liabilities em Trial; perfil Savia (nome, site, ícone, motivo) e redirect `https://gosavia.com/contas/bancos` salvos; Citibank OAuth disponível
- [ ] Cópia datada das carteiras + indicadores (impressão anotada)

**B. Banco (produção)**
- [ ] 0017: `0017_antes` 4/4 → aplicar → `0017_depois` 15/15; carteiras idênticas; produção 0/0

**C. Funções**
- [ ] Secrets de produção colados pela dona (8 nomes, §25.4) — conferidos só pelo nome
- [ ] `banco` e `banco-webhook` (pacotes de produção, sem Sandbox) publicados; anônimo 401; dona sem liberação 403; webhook sem assinatura recusado

**D. Site**
- [ ] Merge do PR #25 → Vercel ok → gosavia.com = main → nada muda para quem não está liberado

**E. Liberação**
- [ ] Só @luanabaltar liberada (1); limite global 1 e pessoal 1; painel conferido (0)

**F. Primeira conexão — Citibank (só com autorização)**
- [ ] No **iPhone/Safari**: Conectar → Citibank → app/site do Citi → escolher contas e cartões → volta para gosavia.com/contas/bancos (se voltar numa aba nova, a Savia retoma)
- [ ] Vaga consumida 1; painel 1/10; segunda tentativa → "Não há vaga"
- [ ] Ligar cada conta/cartão do Citi ao que já existe (nada novo, saldo igual)
- [ ] Lançamentos manuais intactos; sem despesas duplicadas; dívidas, previsões e semanas fechadas sem mudança automática
- [ ] Webhook de transações recebido e assinado; token nunca no navegador; logs limpos
- [ ] Se algo falhar no retorno do OAuth: **não tentar de novo** — abrir a página (o servidor confere) e conferir o painel
