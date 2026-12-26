"""PE-004.1 — navegação Hoje | Planejar | Contas | Evoluir, perfil no topo e rotas antigas.
Modo demonstração, dados fictícios. Porta 8768. Capturas em /tmp/pe004nav."""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = "http://127.0.0.1:8768"
CAP = "/tmp/pe004nav"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
    await fixar_relogio(c)  # FC-001.1: sem depender do dia em que o teste roda
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def entrar(c):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(BASE + "/?mock"); await pg.wait_for_timeout(1000)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def abrir(pg, caminho):
    await pg.goto(BASE + caminho + ("&" if "?" in caminho else "?") + "mock"); await pg.wait_for_timeout(1200)

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8768"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8768", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    os.makedirs(CAP, exist_ok=True)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            for w, h in [(320, 700), (390, 844), (1280, 860)]:
                c = await contexto(b, w, h); pg = await entrar(c)
                check(pg.url.split("?")[0].endswith("/hoje"), f"{w}px: depois de entrar abre o Hoje")
                abas = await pg.locator("#nav a").all_inner_texts()
                check([a.strip() for a in abas] == ["Hoje", "Planejar", "Contas", "Evoluir"], f"{w}px: barra Hoje | Planejar | Contas | Evoluir ({abas})")
                check(await pg.locator("#mais").count() == 0, f"{w}px: sem o botão Mais")
                for pagina, titulo in [("hoje", None), ("planejar", "Planejar"), ("contas", "Contas"), ("evoluir", "Evoluir")]:
                    await pg.locator(f"#nav a[href='/{pagina}']").click(); await pg.wait_for_timeout(800)
                    check(pg.url.split("?")[0].endswith("/" + pagina), f"{w}px: aba {pagina} navega")
                    check(await pg.locator(f"#nav a[href='/{pagina}'][aria-current='page']").count() == 1, f"{w}px: aba {pagina} acesa")
                    check(await pg.locator(".perfil-topo").count() == 1, f"{w}px: perfil no topo em {pagina}")
                    if titulo: check(titulo in (await pg.locator("main h1").first.inner_text()), f"{w}px: título de {pagina}")
                    sw = await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                    check(not sw, f"{w}px: {pagina} sem rolagem horizontal")
                    # perfil não cobre o título nem os botões do topo
                    sob = await pg.evaluate("""(()=>{const p=document.querySelector('.perfil-topo').getBoundingClientRect();
                      return [...document.querySelectorAll('main h1, main .periodo-btn, main header a, main header button')].filter(e=>e.offsetParent).some(e=>{const r=e.getBoundingClientRect(); return !(r.right<=p.left||r.left>=p.right||r.bottom<=p.top||r.top>=p.bottom)})})()""")
                    check(not sob, f"{w}px: perfil não cobre nada em {pagina}")
                    await pg.screenshot(path=f"{CAP}/{pagina}_{w}.png")
                await pg.locator(".perfil-topo").click(); await pg.wait_for_timeout(700)
                check(pg.url.split("?")[0].endswith("/ajustes"), f"{w}px: perfil abre Ajustes")
                check(not pg.erros, f"{w}px: sem erros de página {pg.erros[:2]}")
                await c.close()

            # Rotas antigas continuam funcionando
            c = await contexto(b); pg = await entrar(c)
            for antigo, novo in [("/home", "/hoje"), ("/home/caminho", "/evoluir/caminho"), ("/", "/hoje"), ("/dividas", "/dividas"), ("/dividir", "/dividir"),
                                 ("/ajustes/ganhos", "/ajustes/ganhos"), ("/contas/pagar", "/contas/pagar"), ("/objetivos", "/objetivos"), ("/#home", "/hoje"), ("/#contas/bancos", "/contas/bancos")]:
                await abrir(pg, antigo)
                check(pg.url.split("?")[0].replace(BASE, "") == novo, f"rota antiga {antigo} → {novo} (veio {pg.url.split('?')[0].replace(BASE, '')})")
            await abrir(pg, "/contas")
            atalhos = await pg.locator(".contas-mais a").all_inner_texts()
            check("Meus ganhos" in atalhos and "Cartões e dívidas" in atalhos and "Dividir" in atalhos, f"Contas leva ao que era do menu Mais ({atalhos})")
            await abrir(pg, "/dividas")
            check(await pg.locator("#nav a[href='/contas'][aria-current='page']").count() == 1, "Dívidas acende a aba Contas")
            await abrir(pg, "/evoluir")
            check(await pg.locator("main .home-head2, main .home-head").count() >= 1, "Evoluir mostra a jornada")
            # navegação por teclado chega às 4 abas
            await abrir(pg, "/hoje")
            focos = await pg.evaluate("""(()=>[...document.querySelectorAll('#nav a')].map(a=>a.tabIndex>=0))()""")
            check(all(focos), "abas alcançáveis pelo teclado")
            check(not pg.erros, f"sem erros nas rotas antigas {pg.erros[:2]}")
            await c.close(); await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
