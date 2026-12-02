# Release 002 — plano de publicação (rascunho)

Branch `evolucao-002`. **Nada aplicado nem publicado.** Cada etapa precisa de autorização específica da proprietária.
Pré-requisito: Release 001 encerrada (pendentes F/G e I da auditoria pós-publicação).

## Fase S — migração 0012 (sincronização com versão)

### O que muda no banco
- `wallet_carteiras.versao bigint not null default 1` (as linhas existentes ficam com 1).
- Gatilho `wallet_carteira_versao`: soma 1 a cada UPDATE (vale para qualquer cliente).
- Função `wallet_salvar_carteira(p_dados jsonb, p_base bigint)` (security invoker, só `authenticated`).
- Sem apagar nem alterar `dados`. Reexecutável.

### Ordem (quem executa: a proprietária, no SQL Editor do Supabase)
1. Backup e export das tabelas `wallet_*` (como na etapa G da Release 001). Anotar as contagens.
2. `supabase/verificacao/0012_antes.sql` → todas as linhas `ok = true`.
3. `supabase/migrations/0012_sincronizacao.sql`.
4. `supabase/verificacao/0012_depois.sql` → 12 linhas `ok = true`.
5. Conferir que as contagens não mudaram.

A 0012 pode ser aplicada **antes** do deploy do app novo: a versão publicada continua gravando direto e só passa a subir a versão.

### Se algo falhar
- Na etapa 3: a migração está numa transação; nada fica pela metade.
- Depois de aplicada: `supabase/rollback/0012_reverter.sql` remove função, gatilho e coluna. Os dados das carteiras ficam. O app novo continua funcionando sem a 0012 (grava como antes).
- Não há troca de permissões nesta migração; nenhum caminho de volta reabre políticas vulneráveis.

### Testes depois do deploy (conta de teste apenas)
- Duas abas: um gasto em cada → os dois ficam.
- Sem internet (modo avião) → gasto → volta a internet → chega sem recarregar.
- Sair com tudo enviado → nenhuma cópia `savia-wallet:u:<id>` no aparelho.

## Fases 2a–2e
Planejadas em `ROADMAP.md` (Evolução 002). Cada uma entra aqui quando estiver pronta, com testes e preview.
