"""URLs limpas e marca Savia (modo demonstração, dados fictícios). Servidor com as reescritas da Vercel na porta 8766.
1. Marca: título "Savia", favicon e manifest novos; logo institucional (com slogan) só no login; sem "Wallet" nem estrela da marca.
2. Rota protegida sem sessão: mostra o login e, depois de entrar, abre a página pedida.
3. Rotas diretas, atualizar a página, voltar/avançar, títulos da aba.
4. Links antigos (#hoje, #ajustes/ciclo) → /hoje, /ajustes/ganhos. Fragmento de autenticação não vira rota.
5. Página inexistente (404 do servidor e dentro do app). /login com sessão → /home. Sair → /login.
Uso: python3 tests/ui/rotas.test.py"""
import asyncio, os, subprocess, sys, json, urllib.request
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = "http://127.0.0.1:8766"
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h})
    await fixar_relogio(c)  # FC-001.1: sem depender do dia em que o teste roda
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def login(pg, u="ana"):
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)

caminho = lambda pg: pg.evaluate("location.pathname")

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        print("\n== 0. Servidor (mesmas reescritas da Vercel) ==")
        st = lambda p: urllib.request.urlopen(BASE + p).status
        check(all(st(p) == 200 for p in ["/hoje", "/contas/bancos", "/ajustes/ganhos", "/perfil", "/login", "/auth/callback", "/manifest.json", "/assets/brand/icon-192.png", "/favicon.ico"]), "rotas diretas e arquivos respondem 200")
        try: urllib.request.urlopen(BASE + "/nao-existe"); c404 = 200
        except urllib.error.HTTPError as e: c404 = e.code; corpo = e.read().decode()
        check(c404 == 404 and "Página não encontrada" in corpo and "Savia" in corpo, "endereço inexistente: 404 com a página da Savia")
        man = json.loads(urllib.request.urlopen(BASE + "/manifest.json").read())
        check(man["name"] == "Savia" and man["short_name"] == "Savia" and man["id"] == "/" and any(i.get("purpose") == "maskable" for i in man["icons"]) and man["start_url"] == "/home", "manifest: Savia, ícones novos (com maskable), id preservado")

        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b)
            pg = await c.new_page(); pg.erros = []; pg.on("pageerror", lambda e: pg.erros.append(str(e)))

            print("\n== 1. Marca ==")
            await pg.goto(BASE + "/dividir?mock"); await pg.wait_for_timeout(1200)
            html = await pg.content(); txt = await pg.locator("body").inner_text()
            check(await pg.title() == "Entrar | Savia", f"título da aba no login ({await pg.title()})")
            check("Wallet" not in txt and "Wallet" not in await pg.title(), "sem 'Wallet' no login")
            check(await pg.locator(".login .marca-inst").count() == 1 and "Sua vida, florescendo" in (await pg.locator(".marca-inst").get_attribute("alt")), "login com o logo institucional (com slogan)")
            check(txt.count("Sua vida, florescendo") == 0, "slogan não repetido em texto na mesma tela")
            check("icon-192.png\" alt=\"\" width=\"72\"" not in html and await pg.locator("link[rel=icon][href*='assets/brand'], link[rel=icon][href='/favicon.ico']").count() >= 1, "favicon novo; sem o ícone antigo")
            check(await pg.locator("meta[name=theme-color]").get_attribute("content") == "#3d633d", "cor do tema: verde-floresta")
            check(await caminho(pg) == "/dividir", "rota protegida sem sessão: fica no endereço e mostra o login")

            print("\n== 2. Depois de entrar, abre a página pedida ==")
            await login(pg)
            check(await caminho(pg) == "/dividir" and await pg.locator("main[data-pagina^=dividir]").count() == 1, "entrou e abriu Dividir")
            check(await pg.title() == "Dividir | Savia", "título: Dividir | Savia")
            t = await pg.locator("body").inner_text()
            check("Wallet" not in t and "Sua vida, florescendo" not in t, "dentro do app: sem 'Wallet' e sem slogan")

            print("\n== 3. Navegação ==")
            await pg.click("nav a[href='/hoje']"); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/hoje" and await pg.title() == "Hoje | Savia", "toque na aba: /hoje sem recarregar, título Hoje")
            await pg.click("nav a[href='/contas']"); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/contas", "/contas")
            await pg.go_back(); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/hoje" and await pg.locator("main[data-pagina^=hoje]").count() == 1, "voltar: Hoje")
            await pg.go_forward(); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/contas" and await pg.locator("main[data-pagina^=contas]").count() == 1, "avançar: Contas")
            await pg.goto(BASE + "/contas/bancos?mock"); await pg.wait_for_timeout(1800)
            check(await caminho(pg) == "/contas/bancos" and await pg.locator("main[data-pagina='contas/bancos']").count() == 1, "abrir direto /contas/bancos (sessão preservada)")
            await pg.reload(); await pg.wait_for_timeout(1800)
            check(await caminho(pg) == "/contas/bancos" and await pg.locator("main[data-pagina='contas/bancos']").count() == 1, "atualizar a página mantém a rota")
            await pg.goto(BASE + "/ajustes/ganhos?mock"); await pg.wait_for_timeout(1800)
            check(await pg.locator("main[data-pagina='ajustes/ciclo']").count() == 1, "/ajustes/ganhos abre Meus ganhos")
            await pg.goto(BASE + "/ajustes?mock"); await pg.wait_for_timeout(1800)
            hrefs = await pg.eval_on_selector_all("main a[href]", "as => as.map(a => a.getAttribute('href'))")
            check("/ajustes/ganhos" in hrefs and not any(h.startswith("#") for h in hrefs), f"Ajustes: links limpos ({[h for h in hrefs if h.startswith('#')][:3]})")
            await pg.click("main a[href='/ajustes/ganhos']"); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/ajustes/ganhos", "Ajustes → Meus ganhos: /ajustes/ganhos")
            check(await pg.evaluate("location.search") == "?mock", "parâmetro do ambiente de teste preservado")

            print("\n== 4. Links antigos ==")
            for antigo, novo in [("#hoje", "/hoje"), ("#contas", "/contas"), ("#dividir", "/dividir"), ("#dividas", "/dividas"), ("#planejar", "/planejar"), ("#ajustes", "/ajustes"), ("#ajustes/ciclo", "/ajustes/ganhos"), ("#hoje/atrasadas", "/hoje/atrasadas")]:
                await pg.goto(BASE + "/?mock" + antigo); await pg.wait_for_timeout(1500)
                check(await caminho(pg) == novo and await pg.evaluate("location.hash") == "", f"{antigo} → {novo}")
            await pg.goto(BASE + "/?mock#access_token=FAKE&refresh_token=FAKE&type=recovery"); await pg.wait_for_timeout(1500)
            check("access_token" not in pg.url and await caminho(pg) != "/access_token=FAKE", "fragmento de autenticação: tratado pelo fluxo de login, não vira rota")

            print("\n== 5. Inexistente, login com sessão, sair ==")
            pg2 = await c.new_page()
            await pg2.goto(BASE + "/?mock"); await pg2.wait_for_timeout(1800)
            check(await caminho(pg2) == "/hoje" and await pg2.title() == "Hoje | Savia", "raiz com sessão → /hoje (PE-004)")
            await pg2.evaluate("history.pushState(null,'','/xyz?mock'); dispatchEvent(new PopStateEvent('popstate'))"); await pg2.wait_for_timeout(400)
            check("Página não encontrada" in await pg2.locator("main").inner_text() and await pg2.title() == "Página não encontrada | Savia", "rota inexistente dentro do app")
            await pg2.goto(BASE + "/login?mock"); await pg2.wait_for_timeout(1800)
            check(await caminho(pg2) == "/hoje", "/login com sessão → /hoje")
            await pg2.goto(BASE + "/evoluir?mock"); await pg2.wait_for_timeout(1500)
            check(await pg2.locator(".home-head2 .marca-logo, .home-head .marca-logo").count() == 1, "Evoluir: logo horizontal (flor + savia.) no cabeçalho")
            await pg2.goto(BASE + "/ajustes?mock"); await pg2.wait_for_timeout(1800)
            await pg2.click("#sair"); await pg2.wait_for_timeout(1500)
            check(await caminho(pg2) == "/login" and await pg2.locator("#login").count() == 1, "sair → /login")
            await pg2.click("[data-modo=criar]"); await pg2.wait_for_timeout(400)
            check(await caminho(pg2) == "/signup" and await pg2.title() == "Criar usuário | Savia", "Criar usuário → /signup")
            await pg2.go_back(); await pg2.wait_for_timeout(400)
            check(await caminho(pg2) == "/login" and "Entrar" in await pg2.locator(".login h1").inner_text(), "voltar → /login")
            await pg2.click("[data-modo=esqueci]"); await pg2.wait_for_timeout(400)
            check(await caminho(pg2) == "/forgot-password", "Esqueci minha senha → /forgot-password")

            for w in [320, 430, 1280]:
                await pg.set_viewport_size({"width": w, "height": 900}); await pg.goto(BASE + "/home?mock"); await pg.wait_for_timeout(1500)
                check(await pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), f"{w}px: sem rolagem lateral")
            check(not pg.erros and not getattr(pg2, "erros", []), f"sem erros {pg.erros[:2]}")
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas"); sys.exit(1 if falhas else 0)

asyncio.run(main())
