# Correção de segurança 0009 (isolada)

Corrige 3 falhas de isolamento da versão publicada, **sem mudar o app**:
1. Quem aceita uma conexão conseguia trocar quem pediu (fabricar conexão com outra pessoa).
2. Um participante de conta dividida conseguia passá-la para uma terceira pessoa.
3. Funções internas executáveis por quem não entrou.

**Aplicar (Supabase → SQL Editor), uma consulta por passo:**
1. Backup das permissões: `supabase/rollback/snapshot_permissoes.sql` → Export CSV.
2. Backup dos dados (recomendado): Table Editor → exportar `wallet_*` em CSV (guardar fora do GitHub).
3. Verificar o estado atual: `supabase/verificacao/0009_antes.sql` → todas as linhas `ok = true`. Se alguma for `false`, **parar**.
4. Aplicar: `supabase/migrations/0009_seguranca_conexoes.sql`.
5. Verificar: `supabase/verificacao/0009_depois.sql` → todas `ok = true`.
6. No app: Conexões e Dividir funcionando.

**Se algo quebrar:** não voltar direto para as permissões antigas. Primeiro liberar só a coluna necessária (nunca `dono`, `com`, `de`, `para`) ou deixar Conexões/Dividir indisponíveis enquanto corrigimos. Último recurso, com decisão da dona: `supabase/rollback/0009_reverter.sql` (reabre as falhas).

**Testado** contra o banco desta versão (até 0008), com o Auth oficial do Supabase local: o app continua funcionando (buscar @, pedir, aceitar, dividir, pagar, ver, apagar), as 3 falhas fecham, rollback e reaplicação funcionam, nenhum dado apagado — `tests/e2e/correcao_0009.test.py` (9/9).
Não mexe em dados. Pode rodar mais de uma vez. Detalhes completos em `docs/DEPLOY_SEGURANCA.md` na branch `evolucao-001`.
