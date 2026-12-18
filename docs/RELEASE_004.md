# Release 004 — Bank Connect 002 em produção (plano)

Autorizado pela dona em 17/12/2026 (23:48 NY) e **executado em 18/12/2026 (04:45–04:55 UTC)** — registro em `BANK_CONNECT.md` §29.
Passos 0–4 ✅ · passo 5 (primeiro aviso real) ⏳ monitoramento pendente.
Princípios: só leitura; a carteira real não muda por causa da publicação; o Citibank continua conectado; nenhuma vaga nova; nenhum produto novo da Plaid.

| # | Etapa | Quem | Verificação | Reversão |
|---|---|---|---|---|
| 0 | Conferir: nenhuma sincronização em curso (`select count(*) from bank_privado.travas where ate > now()` = 0) e cópia datada das carteiras (`supabase/backup/bank_copia_antes.sql`) | Claude, com a dona | 0 travas; cópia com o mesmo nº de linhas | — |
| 1 | **0018** em produção: `verificacao/0018_antes` → migração → `0018_depois` | dona 🔐 | antes 4/4, depois 10/10; impressão das carteiras igual | `rollback/0018_reverter.sql` |
| 2 | Publicar `banco` (pacote de produção) e `banco-webhook` com o código da 002 (Verify JWT desligado, como hoje) | dona 🔐 | chamada sem sessão → 401; `estado` responde; webhook sem assinatura → 401 | republicar o pacote anterior (`3a3071b`) |
| 3 | Merge do PR da `bank-connect-002` → `main` (Vercel publica) | dona 🔐 | gosavia.com confere com a `main`; Bancos abre; Ajustes › Fuso horário aparece | reverter o merge |
| 4 | Conferência na conta da dona (só leitura): saldo do Citibank com hora e fonte; Conferir com salário/remessas classificados; nenhuma operação automática nova | dona + Claude | `wallet_carteiras.versao` só muda se a dona confirmar algo | — |
| 5 | Primeiro aviso real depois da publicação: resultado `SINCRONIZADO` ou `PEDIDO_GUARDADO`; `sync_pendentes` volta a 0 | Claude | 0 pedidos com `tentativas` ≥ 1 depois de 1 h | — |

**Interromper** se: alguma verificação falhar; a impressão das carteiras mudar sem ação da dona; a função responder 5xx; aparecer pedido preso (`tentativas` subindo). Em falha, **não** voltar para permissões antigas sem decisão da dona.

Ordem importa: a função nova chama os RPCs da 0018 com `.catch` (sem a 0018 ela funciona como a 0014), mas a 0018 vem primeiro para o pedido gravado valer desde o primeiro aviso. O app novo lê `saldo_obtido_em`/`saldo_fonte`: sem a 0018 a consulta falharia, por isso o merge vem por último.
