# Migração para gosavia.com (Fases E–G)

Situação: **preparado, não conectado.** Nada foi alterado na Vercel, no DNS ou no Supabase. Cada passo abaixo é feito pela dona do projeto, depois da aprovação do preview.

## O que já está no código (branch `brand-identity-001`)
- `PRODUCAO_HOSTS = ["savia-wallet.vercel.app", "gosavia.com"]`: o banco real roda nos dois. `www` não está na lista (vai redirecionar). Preview continua demo / banco de teste.
- Rotas limpas com reescritas explícitas (`ROUTING.md`), caminhos absolutos, manifest com `id: "/"`.
- Links de e-mail continuam voltando para a raiz do site em que a pessoa está.

## 1. Vercel (projeto atual, sem criar outro)
1. Project → Settings → Domains → **Add** `gosavia.com` e `www.gosavia.com`.
2. Em `www.gosavia.com`: **Redirect to** `gosavia.com`, **308/301 permanente**.
3. A Vercel mostra os registros exatos para cada domínio. **Copiar exatamente o que ela pedir**; os valores mudam por projeto e não devem ser adivinhados. Em geral:
   - domínio raiz: registro **A** (ou ALIAS/ANAME, se o provedor tiver);
   - `www`: registro **CNAME**.
4. SSL é emitido pela Vercel automaticamente depois que o DNS propaga. Conferir HTTPS nos dois.
5. Não mexer nos domínios de preview.

## 2. DNS: preservar o e-mail
**Antes de qualquer mudança, exportar ou anotar todos os registros atuais** do provedor DNS.
- **Não trocar os nameservers** para a Vercel: isso apagaria MX, SPF, DKIM e DMARC que não forem recriados.
- Adicionar/alterar **só** os registros do site (raiz e `www`). Manter intactos:
  - **MX** (entrada de e-mail);
  - **TXT SPF** (`v=spf1 …`): se houver mais de um, não criar um segundo; juntar num só;
  - **DKIM** (`*._domainkey`), inclusive o do **Resend**;
  - **DMARC** (`_dmarc`);
  - registros do Resend (por exemplo, MX/TXT de `send.` ou outro subdomínio de envio) e verificações (Google, etc.).
- Se o domínio raiz tiver hoje um A/ALIAS apontando para outro serviço (página de "em breve", etc.), anotar antes de trocar.
- Daqui (ambiente de trabalho do Claude) não foi possível consultar o DNS público: a conferência fica para o painel do provedor.

## 3. Supabase (Authentication → URL Configuration)
- **Site URL:** manter `https://savia-wallet.vercel.app` durante a transição; trocar para `https://gosavia.com` quando o domínio estiver validado (é o endereço que os e-mails usam por padrão).
- **Redirect URLs:** adicionar `https://gosavia.com/**`. Manter `https://savia-wallet.vercel.app/**`. Sem curingas amplos (nada de `https://*.vercel.app/**` ou `**`).
- **SMTP (Resend):** não muda (o remetente é do domínio, não do site). Conferir que os e-mails de teste chegam depois da troca.
- **Templates:** os modelos em `supabase/templates/` ainda dizem "Savia Wallet". **Não foram alterados** (pedido anterior: não mexer nos templates de autenticação). Quando autorizar, a troca é só de texto ("Savia") e do logo horizontal.
- **Edge Function `entrar`** (secret `SAVIA_ORIGENS`, CORS e destino dos links): incluir `https://gosavia.com`:
  `SAVIA_ORIGENS=https://savia-wallet.vercel.app,https://gosavia.com`. Sem isso, o login por @ dá "Origem não autorizada" no domínio novo.
- **Não executar a 0011**, não remover o login legado, nenhuma chave secreta no código ou no chat.

## 4. Sessões e dados no aparelho
O navegador separa os dados por domínio. Em `gosavia.com`:
- não existe a sessão de `savia-wallet.vercel.app` → **é preciso entrar de novo** (nada de token pela URL);
- a cópia local da carteira e as pendências de envio do domínio antigo **não aparecem**. A carteira vem do servidor ao entrar.

Por isso, **antes** de usar o domínio novo:
1. No domínio antigo, abrir a carteira com internet e conferir que não há "pendente de envio" (Ajustes → Meus dados / aviso de sincronização).
2. Fazer um backup: Ajustes → Meus dados → Exportar.
3. Entrar em `gosavia.com` e conferir a carteira (contas, saldos, objetivos).

Proteções que já existem e continuam: a junção em três vias e a regra "carteira vazia nunca sobrescreve a do servidor" (`tests/mesclar.test.mjs`, `tests/e2e/sincronizacao.test.py`, `tests/e2e/dados_locais.test.py`). O domínio antigo continua no ar até a validação.

## 5. PWA
- Não há service worker: não existe cache antigo do app para limpar; o navegador busca `index.html` e `manifest.json` sem cache longo.
- O app instalado a partir de `savia-wallet.vercel.app` **continua sendo daquele domínio** (o `id` do manifest é por origem). Para usar `gosavia.com` como app instalado, instalar de novo a partir de `gosavia.com` e remover o antigo depois de conferir a carteira.
- O ícone/nome do app já instalado pode demorar a atualizar (iPhone: só reinstalando).

## 6. Checklist da publicação (Fase F, com aprovação)
- [ ] Preview aprovado (marca e rotas).
- [ ] Merge do PR e publicação no domínio atual (`savia-wallet.vercel.app`): rotas e marca em produção.
- [ ] Sincronização conferida + backup exportado.
- [ ] Domínios adicionados na Vercel; registros DNS criados exatamente como a Vercel pediu; e-mail preservado.
- [ ] HTTPS nos dois; `www` → `gosavia.com` (301/308).
- [ ] Supabase: Redirect URLs + `SAVIA_ORIGENS`.
- [ ] Em `gosavia.com`: login por @ e por e-mail, cadastro, confirmação, convite, recuperação de senha, sair; carteira igual à do domínio antigo.
- [ ] Site URL do Supabase → `https://gosavia.com`.

## 7. Auditoria e rollback (Fase G)
- **Rollback do código:** reverter o merge (`git revert -m 1 <merge>`) e publicar; os dados não mudam (nenhuma migração, nenhuma chave renomeada).
- **Rollback do domínio:** remover `gosavia.com` do projeto na Vercel ou apontar o DNS de volta; `savia-wallet.vercel.app` continua funcionando.
- **Rollback do Supabase:** voltar a Site URL; as Redirect URLs a mais não atrapalham.
- Só redirecionar `savia-wallet.vercel.app` → `gosavia.com` depois de algumas semanas estável, com a sincronização conferida.
