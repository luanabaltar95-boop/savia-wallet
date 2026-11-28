# Correção de segurança 0009 (isolada)

Corrige 3 falhas de isolamento da versão publicada, **sem mudar o app**:
1. Quem aceita uma conexão conseguia trocar quem pediu (fabricar conexão com outra pessoa).
2. Um participante de conta dividida conseguia passá-la para uma terceira pessoa.
3. Funções internas executáveis por quem não entrou.

**Aplicar (Supabase → SQL Editor):**
1. Backup das permissões: rodar `supabase/rollback/snapshot_permissoes.sql` → Download CSV.
2. Rodar `supabase/migrations/0009_seguranca_conexoes.sql`.
3. Conferir no app: Conexões e Dividir funcionando.

**Voltar atrás:** rodar `supabase/rollback/0009_reverter.sql`.

**Testado** contra o banco desta versão (até 0008), com o Auth oficial do Supabase local: o app continua funcionando (buscar @, pedir, aceitar, dividir, pagar, ver, apagar), as 3 falhas fecham, rollback e reaplicação funcionam, nenhum dado apagado — `tests/e2e/correcao_0009.test.py` (9/9).
Não mexe em dados. Pode rodar mais de uma vez. Detalhes completos em `docs/DEPLOY_SEGURANCA.md` na branch `evolucao-001`.
