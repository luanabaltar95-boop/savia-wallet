# Como testar

## 1. Regras (Node 18+, sem instalar nada)
```
node tests/goals.test.mjs      # Goal Engine, planejamento unificado, jornada, migração (23 cenários)
node tests/ambiente.test.mjs   # matriz de ambientes (17 casos)
node tests/saldoConferencia.test.mjs   # atualizar saldo não é despesa (6)
node tests/integracao.test.mjs
node tests/bancoConectado.test.mjs   # Bank Connect B4: regras da interface (10)   # Bank Connect B1: núcleo de integração sem rede (40)
node tests/ciclo.test.mjs   # ciclo, no plano / atenção / próximos / anteriores (10)
node tests/movimentos.test.mjs   # B5: tipos de movimento — estorno não é devolução (15)
node tests/conciliacaoB5.test.mjs   # B5: banco → decisão → carteira → desfazer (12)
node tests/b51.test.mjs   # B5.1: primeira conexão de carteira antiga, assinatura no cartão, juros, entradas parciais, regras (19)
node tests/historico.test.mjs   # B6.2: carteira × histórico do servidor com falhas (rede, app fechado, sessão, outro aparelho, concorrência) (12)
node tests/planoFlexivel.test.mjs   # PE-003: mover entre ciclos, antecipar, substituir, processando, devolvido, Bank Connect (20)
node tests/fc001_regressao.test.mjs   # FC-001: contrato do Financial Core (40; CONHECIDO = falha esperada marcada; FC001_ESTRITO=1 cobra tudo)
node tests/f5_orcamento.test.mjs   # F5: orçamento × gastos (12)
node tests/financeiro.test.mjs   # camada central: vários bancos, saldo desatualizado, páginas, carteira de 26 ciclos (11)
node tests/auditoria/fc001_antes_depois.mjs   # tabela antes × depois (não é suíte)
python3 tests/ui/fc001.test.py   # telas da FC-001 (19)
node tests/auditoria/financial_core.repro.mjs   # reproduções da auditoria (não é suíte: só imprime)
```

**Relógio dos testes de UI:** toda suíte de UI começa num instante fixo. `tests/ui/relogio.py` (`fixar_relogio`, padrão 23/12/2026 15h NY, o tempo continua andando) ou `clock.set_fixed_time` do Playwright. Nenhum teste pode depender do dia em que roda.

## 2. App no navegador (modo demonstração)
```
python3 -m http.server 8765
# abrir http://localhost:8765 → entrar como @ana, @bruno, @carla, @dani, @eva ou @novo (senha demo1234)
```
Sem `/api` o app abre sozinho em demonstração; nada toca o banco real.

## 3. Isolamento entre usuários (RLS) — Postgres local
Precisa de `psql` e um Postgres 15+ local (sem Docker):
```
PGHOST=/tmp PGPORT=5499 PGUSER=postgres bash tests/rls/rodar.sh
```
Cria o banco `savia_rls`, simula o Supabase (`tests/rls/00_supabase_shim.sql`), aplica todas as migrações **duas vezes** (precisam ser reexecutáveis) e roda `tests/rls/10_isolamento.sql` (usuários fictícios A, B e C), `20_sincronizacao.sql` (0012) e `30_bank.sql` (Bank Connect, 70 verificações com dois usuários independentes, anônimo e servidor).

Ensaios de migração (banco separado, parecido com a produção): `bash tests/rls/ensaio_0012.sh` (cópia, antes/depois, app antigo e novo, dois aparelhos, reversão, restauração) e `bash tests/rls/ensaio_0013.sh`. Cada linha imprime `OK` ou `FALHA`.

## 4. Pela API (como o app faz)
Com o banco acima, suba o PostgREST (binário em github.com/PostgREST/postgrest/releases) com `db-anon-role = "anon"`, `jwt-secret` igual ao de `tests/rls/api.py` e rode:
```
python3 tests/rls/api.py
python3 tests/rls/bank_api.py   # Bank Connect: usuários X e Y, tokens, anônimo
```
Gera tokens de A, B e anônimo e tenta ler, alterar, excluir e criar dados do outro pela API REST.

## 5. Login seguro de ponta a ponta (Auth oficial do Supabase, sem Docker)
Binários em uma pasta (`FERR`): `auth` (github.com/supabase/auth/releases, com a pasta `migrations/`), `postgrest`, `deno`. Caixa de e-mail falsa: `pip install aiosmtpd`.
```
python3 tests/e2e/smtp.py &                                        # e-mails de recuperação
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/auth.test.py          # 33 verificações
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/sessoes.test.py       # 14 (token de 5 s)
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/login_0010.test.py    # 22 (concorrência, privacidade, gatilho, HMAC, compatibilidade)
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/correcao_0009.test.py # 0009 × app publicado
deno test supabase/functions/_bank/unidade.test.ts                                          # Bank Connect: cifragem, webhook, travas (7)
bash tests/bank/funcoes.sh   # Bank Connect: ponta a ponta com banco local + Plaid simulada (19); DENO=… POSTGREST=…
deno test supabase/functions/entrar/logica.test.ts                                              # lógica da função (14)
```
`tests/e2e/subir.sh [0009|0010|0011]` sobe a pilha até a migração escolhida.

## 6. Interface do login (navegador)
```
npm install @supabase/supabase-js@2 && (cat node_modules/@supabase/supabase-js/dist/umd/supabase.js; echo ";window.supabase = supabase;") > /tmp/sbjs/umd-global.js
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/ui_auth.test.py      # 15 verificações
```
Sobe a pilha, um gateway que imita o endereço único do Supabase (`tests/e2e/gateway.py`) e abre o app no Chrome.

## 7. Supabase local completo
Ver `docs/ENVIRONMENTS.md` → "Supabase local".

## 8. Produção indisponível (nunca demo no domínio oficial)
```
python3 -m http.server 8765 &
python3 tests/ui/producao_indisponivel.test.py   # 22 verificações
```

## 9. Verificações de permissões (rodar também em produção, só leitura)
`supabase/verificacao/0009_*.sql` e `0010_*.sql` — colunas `item, esperado, atual, ok`.

A pilha local simula as permissões padrão do Supabase hospedado (tudo novo no `public` nasce liberado para `anon`/`authenticated`; quem protege são a RLS e os revokes).

## 10. Links de e-mail (convite, confirmação, recuperação, troca de e-mail)
```
node tests/link.test.mjs    # leitura dos links e regra de senha (13)
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/links.test.py   # 94
```
- Use um Auth recente (testado com o v2.199.0 em `FERR`, com `migrations/`): ele tem "senha atual" e responde como a produção.
- O teste sobe a pilha com `AUTH_PRODUCAO=1`, que configura confirmar e-mail, senha 12+, senha atual, reautenticação e troca de e-mail segura.
- Ele roda três rodadas:
  - `padrao`: os modelos de e-mail do Supabase, que a produção usa hoje;
  - `savia`: os modelos de `supabase/templates`, com token_hash no `#`;
  - `curto`: links que vencem em 4 s.
- Senha vazada: o gateway de teste simula a resposta do HaveIBeenPwned do Supabase para a senha `Vazada-Teste-2026`. O serviço real não é acessível daqui.
- Screenshots em `/tmp/shots/l*.png`, com dados fictícios.

## 11. Integridade dos dados no aparelho e troca de conta
```
node tests/legado.test.mjs   # cópia antiga: só com prova de dono (10)
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/dados_locais.test.py   # 28 (sair com tudo enviado apaga a cópia da conta)
```

## 11b. Sincronização com versão (Evolução 002, fase S)
```
node tests/mesclar.test.mjs   # junção em três vias (12)
PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/sincronizacao.test.py   # 17
```
Duas abas e dois aparelhos, sem internet → volta sozinho, gravação direta da versão publicada durante uma pendência, sair com e sem pendência, e banco sem a 0012. `subir.sh` aceita `PULAR="0011"` para subir até a 0012 sem a 0011 (como a produção). `auth.test.py` e `sessoes.test.py` precisam da caixa falsa: `python3 tests/e2e/smtp.py &`.

## 11a. Bank Connect — banco e funções (Postgres local)
```
PGHOST=/tmp PGPORT=5499 PGUSER=postgres bash tests/rls/rodar.sh          # inclui 30_bank, 31_b5, 32_b6
PGHOST=/tmp PGPORT=5499 PGUSER=postgres bash tests/rls/ensaio_0016.sh    # antes → 0016 → depois → reversão → reaplicação
PGHOST=/tmp PGPORT=5499 PGUSER=postgres DENO=deno POSTGREST=postgrest bash tests/bank/funcoes.sh
bash scripts/empacotar_funcoes.sh   # falha se o pacote de produção tiver ferramenta de teste do Sandbox
python3 tests/ui/b51.test.py        # interface da B5.1 (demonstração)
```
Produção (só leitura): `supabase/verificacao/auditoria_producao_b6.sql` (roda numa transação `read only`).

## 11b2. PE-003 na Hoje (modo demonstração)
```
python3 tests/ui/b5.test.py      # B5: Conferir movimentos em demonstração (17); capturas em /tmp/b5
python3 tests/ui/pe003.test.py   # atenção recolhida, Organizar entre ciclos, processando, devolvido, semana fechada, 320/390/desktop (36); capturas em /tmp/pe003
```

## 11c. Redesign mobile (modo demonstração)
```
python3 tests/ui/redesign.test.py   # 29: ações e cadastros, Home/Hoje e atrasos, objetivos e dívidas, demais telas, 320–1280 px
python3 tests/ui/fase3.test.py      # 40: Bancos, Gastos, Dívidas (10.5, atualização rápida do cartão), Dividir e A receber, 320–1280 px
python3 tests/ui/saldo.test.py      # 17: atualizar saldo, Home/Hoje/Bancos iguais, entrada recalcula, ajuste antigo ignorado
python3 tests/ui/fase4.test.py      # 31: Home (ordem, ocultar valores, planejamento), Planejar (4 estados), metas, 320–1280 px
python3 tests/ui/fase5.test.py      # 28: Dinheiro extra fora do menu, Personalizar menu, Parcelamentos, câmbio, segurança, textos, desktop
python3 tests/ui/acessibilidade.test.py  # 56: axe-core (WCAG 2.1 AA) em 27 telas e folhas, celular e desktop (npm install axe-core@4)
```
Sem pilha local: sobe um servidor estático na porta 8766 e usa os perfis fictícios (`?mock`). Os testes de ponta a ponta usam a folha nova (`#add-gasto`, `#cadastro`).

## 11d. Pagamentos da semana
```
node tests/pagamentos.test.mjs        # 16: cartão nunca some, comprometido primeiro, débito automático, minha ordem, adiar, parcial
node tests/compromissos.test.mjs      # 7: compromisso por vínculo, falta, reservar ≠ pagar, resto na mesma semana, revisar plano, disponível só recebido, conta no cartão
python3 tests/ui/pagamentos.test.py   # 30: prioridade do cartão, revisar plano (prévia e escolha), ordem, pagar cartão agendado, débito automático (390 e 1280 px)
```

## 11e. Hoje simples
```
python3 tests/ui/hoje.test.py   # 28: topo de entradas, lista única, dobras fechadas, incluir com falta exata, desfazer, parcial, agendado, troca de semana, 320–1280 px
```

## 12. Função `entrar` em produção (você roda, do seu computador)
`bash tests/producao/testar_entrar.sh`: credenciais digitadas localmente, nada no histórico. Use só a conta de teste. Detalhes em `RELEASE_001.md`, etapa F.
