# CLAUDE.md — regras do projeto Savia Wallet

Leia antes de mudar qualquer coisa. A documentação completa está em `docs/` e vale também para outros assistentes (ex.: ChatGPT).

## Produto
- Hub de finanças pessoais **universal, modular e guiado por objetivos**. A primeira usuária é o caso de teste, não o modelo.
- **Regra permanente:** nenhuma funcionalidade só para um caso pessoal. A necessidade de uma pessoa vira solução reutilizável.
- Mercados iniciais EUA e Brasil; **nada fixo no código** (país, moeda, idioma, banco, bureau, ciclo de pagamento). Isso é dado.
- **Fonte única:** cada entidade (conta, cartão, dívida, entrada, objetivo) existe uma vez; módulos e integrações a reutilizam.
- Números honestos: confirmado, projeção, estimativa ou falta dado. Nunca inventar valores, taxas, datas ou scores.

## Código
- HTML + ES modules nativos, **sem build e sem framework**. Não adicionar dependências sem necessidade.
- Organização: `js/pages` (uma página por arquivo), `js/components`, `js/core` (regras), `js/goals` (Goal Engine), `styles/` (tokens e estilos globais), `tests/`, `docs/`.
- Incremental e organizado; estilos globais e componentes padronizados (botão verde "+ Adicionar", bottom sheets, `.num` para números).
- Textos do app curtos, em primeira pessoa ("Minhas contas", "Guardo por semana").
- Mobile primeiro; testar em 320–430px e desktop.

## Dados e segurança
- **Nunca** pedir, aceitar ou colocar no código a chave `service_role`/secreta do Supabase ou a senha do banco. No frontend só a chave publishable/anon.
- **Nunca** versionar dados pessoais. Arquivos `*PRIVADO*` e exports de carteira ficam fora do Git.
- Migrações: reexecutáveis, sem apagar dados. Testar com `tests/rls/rodar.sh` antes de propor; a aplicação em produção é feita pela dona do projeto.
- Isolamento entre usuários se prova com teste (`docs/SECURITY.md`), não só com RLS ligada.
- Login: sempre pela Edge Function `entrar`; nunca expor @ → e-mail no navegador; mensagens e tempos iguais para conta que existe ou não; nada de senha, e-mail ou token em log.
- Banco real só no domínio oficial (`PRODUCAO_HOSTS`); fora dele, na dúvida, demo. **No domínio oficial nunca há demo**: falha → tela de indisponível.
- Publicação em etapas: `docs/RELEASE_001.md`. Em falha, não voltar para permissões vulneráveis sem decisão da dona.
- Integrações externas: ver `docs/INTEGRATIONS.md` (só leitura, consentimento, tokens só no servidor, sem senha bancária, sem scraping). **Nenhuma está implementada.**

## Fluxo de trabalho
- Mudanças grandes em **branch separada**; preview em modo demonstração (`docs/ENVIRONMENTS.md`). **Sem merge na `main` nem publicação sem aprovação.**
- Testes antes de entregar (`docs/TESTING.md`): `node tests/goals.test.mjs`, `node tests/ambiente.test.mjs`, RLS quando mexer no banco.
- Atualizar `docs/` (CHANGELOG sempre; ARCHITECTURE para decisões, com ADR curto).
- Commits terminam com as linhas de coautoria da sessão.
