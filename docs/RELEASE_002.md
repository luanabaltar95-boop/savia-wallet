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
1. `supabase/backup/0012_copia_antes.sql` (cópia dentro do banco, schema sem acesso pela API) → `carteiras = copiadas`, `iguais = true`, `copia_exposta = false`.
2. `supabase/verificacao/0012_antes.sql` → 6 linhas `ok = true`.
3. `supabase/migrations/0012_sincronizacao.sql`.
4. `supabase/verificacao/0012_depois.sql` → 12 linhas `ok = true`.
5. Conferir que as contagens não mudaram.

O app publicado (gosavia.com) **já tem** o modo com versão e a junção de alterações: não é preciso publicar frontend junto. Ensaio completo: `tests/rls/ensaio_0012.sh` (28/28). Passo a passo detalhado: `BANK_CONNECT.md`, seção 1A.

### Se algo falhar
- Na etapa 3: a migração está numa transação; nada fica pela metade.
- Depois de aplicada: `supabase/rollback/0012_reverter.sql` remove função, gatilho e coluna. Os dados das carteiras ficam. O app novo continua funcionando sem a 0012 (grava como antes).
- Conteúdo danificado (só com decisão da dona): `supabase/backup/0012_restaurar.sql`. Depois de estável: `supabase/backup/0012_apagar_copia.sql`.
- Não há troca de permissões nesta migração; nenhum caminho de volta reabre políticas vulneráveis.

### Testes depois do deploy (conta de teste apenas)
- Duas abas: um gasto em cada → os dois ficam.
- Sem internet (modo avião) → gasto → volta a internet → chega sem recarregar.
- Sair com tudo enviado → nenhuma cópia `savia-wallet:u:<id>` no aparelho.

## Fases 2a–2e
Planejadas em `ROADMAP.md` (Evolução 002). Cada uma entra aqui quando estiver pronta, com testes e preview.
