# Rotas (URLs limpas)

O app continua sendo HTML + ES modules, sem framework. A navegação usa a History API (`pushState`, `replaceState`, `popstate`) em `js/core/rotas.js`; `app.js` desenha a página pelo caminho.

## Mapa
| Endereço | Página (interna) | Título da aba |
|---|---|---|
| `/` | sem sessão: login · com sessão: vai para `/home` | Savia |
| `/login` · `/signup` · `/forgot-password` | telas de acesso (modo entrar / criar / esqueci) | Entrar · Criar usuário · Esqueci minha senha \| Savia |
| `/reset-password` · `/auth/callback` | reservadas para os links de e-mail (hoje os links voltam para `/`) | — |
| `/home` | Home | Savia |
| `/home/caminho` | Minha jornada | Minha jornada \| Savia |
| `/hoje` · `/hoje/atrasadas` | Pagamentos | Pagamentos \| Savia |
| `/contas` · `/contas/bancos` · `/contas/gastos` · `/contas/pagar` | Minhas contas | Minhas contas \| Savia |
| `/dividir` · `/dividas` · `/planejar` | módulos | Dividir · Dívidas · Planejar \| Savia |
| `/objetivos` | Ajustes → Meus objetivos | Meus objetivos \| Savia |
| `/perfil` | Ajustes → Perfil | Perfil \| Savia |
| `/ajustes` | Ajustes | Ajustes \| Savia |
| `/ajustes/ganhos` `bancos` `contas` `cartoes` `dividas` `parcelamentos` `objetivos` `conexoes` `menu` `moedas` `seguranca` `dados` | telas de Ajustes | — |

Nomes internos que mudam no endereço: `ciclo → ganhos`, `financiamentos → parcelamentos`, `objetivo → objetivos`, `cambio → moedas`, `ajustes/perfil → /perfil`. Dinheiro extra (`/extra`) continua funcionando para links antigos, fora do menu.

## Regras
- **Sem hash** para navegar, sem `.html`, sem id de usuário na URL. `?mock` (ambiente de teste) é preservado.
- **Rota protegida sem sessão:** mostra o login e mantém o endereço; depois de entrar, abre a página pedida.
- **Com sessão**, `/`, `/login`, `/signup`… levam para `/home`. Sair leva para `/login`.
- **Inexistente:** fora das rotas do app, a Vercel devolve `404.html` (da Savia); dentro do app, "Página não encontrada".
- **Links internos** (`<a href="/hoje">`) navegam sem recarregar; nova aba, Ctrl/⌘-clique e download seguem o navegador.

## Links antigos (`/#hoje`)
O fragmento não chega ao servidor: a conversão é no navegador (`migrarHash`), com `replaceState` (sem criar histórico): `/#hoje → /hoje`, `/#ajustes/ciclo → /ajustes/ganhos`.
Fragmentos com `=` ou `&` (tokens, códigos, erros dos links de e-mail) **não** são rota: `core/retornoLink.js` lê e limpa antes de tudo, como antes.
Os links de e-mail continuam voltando para a raiz (`origem + "/"`), que já está nas URLs permitidas do Supabase e da função `entrar`. Trocar para `/auth/callback` só depois de incluir esse caminho nelas.

## Vercel
`vercel.json → rewrites` aponta para `/` (não `/index.html`: com `cleanUrls` ele vira redirecionamento e a rota direta dá 404) e lista **só** as rotas do app (nada de "tudo vai para o index"): `/api/*`, `/js/*`, `/styles/*`, `/assets/*` e arquivos continuam servidos como arquivos. `index.html` e `manifest.json` sem cache longo. Os caminhos do `index.html` são absolutos (`/styles/…`, `/js/app.js`) para funcionarem em `/contas/bancos`.

## Testes
- `node tests/rotas.test.mjs` — tradução de rotas, links antigos, fragmentos de autenticação, títulos.
- `python3 tests/ui/rotas.test.py` — servidor com as mesmas reescritas (`tests/servidor.py` lê o `vercel.json`): rotas diretas, atualizar, voltar/avançar, links antigos, protegidas, 404, login/sair, marca.
