# Savia — guia de marca (Brand Identity 001.1)

**Nome:** Savia (a marca deixou de ser "Savia Wallet").
**Logo:** flor modular + **savia.** em minúsculas, ponto em verde mais claro.
**Slogan:** *Sua vida, florescendo.* — assinatura institucional, não parte obrigatória do logo.
**Domínio oficial:** https://gosavia.com (ver `DOMAIN_MIGRATION.md`).
**Conceito:** crescimento, equilíbrio, cuidado, evolução; um pequeno passo de cada vez.
**Personalidade:** acolhedora, inteligente, leve, moderna, motivadora, afetiva, confiável, divertida sem infantilizar. Segurança financeira sem cara de banco.

## Arquivos (`assets/brand/`)
São recortes **raster** da arte aprovada. Não redesenhar sem aprovação.

| Arquivo | Uso |
|---|---|
| `savia-logo-horizontal.png` | Cabeçalho (Home, primeiro uso), carregamento, página indisponível, 404, e-mails. Sem slogan. Altura 28–36 px. |
| `savia-logo-institucional.png` | Login, cadastro, convite, nova senha, links de e-mail, página pública. Com slogan (fundo transparente). |
| `savia-logo-vertical.png` | Versão vertical sem slogan. |
| `savia-simbolo.png` | Só a flor (redes sociais). |
| `favicon.ico`, `icon-32.png` | Favicon (só a flor). |
| `icon-192.png`, `icon-512.png` | PWA (`purpose: any`). |
| `icon-maskable-512.png` | PWA maskable: flor sobre verde-floresta cheio, dentro da área segura. |
| `apple-touch-icon.png` | iPhone (180 px, fundo cheio: o iOS pinta de preto o que é transparente). |

Como foram feitos (sem desenhar nada novo):
- horizontal = símbolo + o "savia." recortado do logo vertical, lado a lado;
- tamanhos menores = redução do `icon-512.png`;
- maskable e Apple = o mesmo ícone sobre um quadrado verde-floresta (#456C43, a cor da borda do ícone);
- institucional = o arquivo enviado com o fundo creme tornado transparente.

**Pendências para aprovação:** um pequeno traço solto abaixo do ícone no arquivo original (aparece no símbolo e no icon-512); versão vetorial (SVG) fiel, se for desejada. Nenhum SVG com raster embutido.

## Regras
- O slogan aparece só no logo institucional, uma vez por tela. Nunca na navegação, cabeçalho, favicon, ícone instalado ou telas operacionais.
- Sem estrelas, moedas, cifrões ou símbolos bancários no logo. A estrela antiga **saiu da identidade**; as estrelas funcionais (objetivo principal ★) continuam.
- A referência a blocos de montar é só estética: nada de marcas, logotipos ou elementos proprietários.
- Nomes internos (chaves de armazenamento `savia-wallet:*`, repositório, tabelas, projeto Vercel/Supabase) **não mudam**: trocar quebraria dados e sessões.

## Paleta
Tokens em `styles/tokens.css` (fonte única; nada de cor solta).

| Token | Cor | Uso | Contraste |
|---|---|---|---|
| `--brand-forest` (= `--green`) | #3D633D | identidade, botão principal, navegação ativa | 6,4:1 no creme; texto branco 6,9:1 |
| `--brand-sprout` | #A6BE60 | crescimento, conquistas, detalhes | 1,9:1 — **nunca texto** |
| `--brand-sun` | #F8CF5C | celebração, pequenos destaques | 1,4:1 — **nunca texto** |
| `--brand-vanilla` | #FFF0D0 | áreas de acolhimento | fundo |
| `--brand-cream` (= `--bg`) | #FAF6EB | fundo do app | — |
| `--brand-ink` (= `--ink`) | #355633 | texto | 7,7:1 no creme |
| `--surface` | #FFFFFF | cartões | — |

Cores semânticas preservadas (erros, atrasadas, avisos, sincronização, dado incompleto): `--terra*`, `--amber*`, `--coral*`, `--lilac*`.

## Tipografia
- **Marca e títulos acolhedores** (Home "Olá", títulos do login e do primeiro uso, 404): Nunito 800 (`--f-brand`).
- **Interface financeira:** a mesma do PX-002 (`--f-ui`: SF Pro / Inter), tamanhos e números tabulares (`.num`) inalterados.
- A Home pode ser emocional; páginas operacionais continuam práticas.

## Mascotes (futuro — ver `ROADMAP.md`)
A flor é a identidade da Savia; os mascotes são companheiros de cada pessoa. O gatinho atual continua. Direção futura: personagens **originais** com nostalgia de jogos de aventura e criaturas colecionáveis dos anos 2000 (sem reproduzir personagens, sprites ou cenários de terceiros). O mascote nunca sofre por dívida ou atraso.
