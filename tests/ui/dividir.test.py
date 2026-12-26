"""Dividir: Nova conta dividida e Novo contato direto da página (modo demonstração, dados fictícios). Porta 8793.
1. Ações na página (Acertos e Contas).  2. Contato só na agenda (@, sem e-mail).  3. Contato com e-mail; e-mail
inválido e nome repetido não salvam.  4. Editar contato.  5. Nova conta dividida e nova dívida com o contato.
6. 320 px, 390 px e desktop sem rolagem horizontal. Capturas em /tmp/dividir/.
Uso: python3 tests/ui/dividir.test.py"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8793/?mock"
CAP = "/tmp/dividir"
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
    await c.clock.set_fixed_time("2026-12-11T10:00:00")
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5}}'))
    return c

async def entrar(c, u="ana"):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(600)
async def dados(pg):
    await pg.wait_for_timeout(1500)
    return await pg.evaluate("(() => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); return M.dados[M.sessao]; })()")
async def foto(pg, nome, sel=None):
    os.makedirs(CAP, exist_ok=True)
    if sel: await pg.locator(sel).first.screenshot(path=f"{CAP}/{nome}.png")
    else: await pg.screenshot(path=f"{CAP}/{nome}.png")
contato = lambda d, nome: [p for p in d.get("pessoas", []) if p["nome"].lower() == nome.lower()]

async def novo_contato(pg, nome, email=""):
    await pg.click("#dvc-abrir"); await pg.wait_for_timeout(300)
    await pg.fill("#dvc-nome", nome)
    if email: await pg.fill("#dvc-email", email)
    await pg.click("#dv-contato button[type=submit]"); await pg.wait_for_timeout(500)

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8793"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8793", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c)

            print("\n== 1. Ações na página ==")
            for aba in ["dividir", "dividir/contas"]:
                await ir(pg, aba)
                check(await pg.locator("#dvn-abrir").is_visible() and await pg.locator("#dvc-abrir").is_visible(), f"{aba}: Nova conta dividida e Novo contato")
            await ir(pg, "dividir"); await foto(pg, "01_acertos_390")

            print("\n== 2. Contato só na agenda ==")
            await pg.click("#dvc-abrir"); await pg.wait_for_timeout(300)
            check(await pg.locator("#dv-sh-contato").is_visible() and await pg.evaluate("document.activeElement.id") == "dvc-nome", "folha abre com foco no nome")
            await foto(pg, "02_novo_contato", "#dv-sh-contato")
            await pg.fill("#dvc-nome", "@contato-teste"); await pg.click("#dv-contato button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); ct = contato(d, "@contato-teste")
            check(len(ct) == 1 and not ct[0].get("userId") and "email" not in ct[0], "salvo só na agenda, sem conta e sem e-mail")
            check(await pg.locator("#dv-sh-pessoa").is_visible() and "Só na minha agenda" in await pg.locator("#dv-sh-pessoa").inner_text(), "abre a folha do contato")
            await foto(pg, "03_folha_contato", "#dv-sh-pessoa")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            await pg.locator(".dv-quites2 > summary").click(); await pg.wait_for_timeout(200)
            check("@contato-teste" in await pg.locator(".dv-quites2").inner_text(), "aparece na lista (Em dia)")

            print("\n== 3. Com e-mail; inválido e repetido ==")
            await novo_contato(pg, "Pessoa Dois", "  Dois@Exemplo.COM ")
            d = await dados(pg); ct = contato(d, "Pessoa Dois")
            check(len(ct) == 1 and ct[0].get("email") == "dois@exemplo.com", "e-mail guardado em minúsculas")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            n = len(d.get("pessoas", []))
            await novo_contato(pg, "Pessoa Três", "tres@")
            check(await pg.locator("#dv-sh-contato").is_visible() and len((await dados(pg)).get("pessoas", [])) == n, "e-mail inválido não salva")
            await pg.fill("#dvc-nome", "contato-teste"); await pg.fill("#dvc-email", "")
            await pg.click("#dv-contato button[type=submit]"); await pg.wait_for_timeout(500)
            check(len((await dados(pg)).get("pessoas", [])) == n and "Já tenho" in await pg.locator(".toast").last.inner_text(), "nome repetido (sem @) não duplica")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)

            print("\n== 4. Editar contato ==")
            if await pg.locator(".dv-quites2").get_attribute("open") is None: await pg.locator(".dv-quites2 > summary").click(); await pg.wait_for_timeout(200)
            await pg.locator(".dv-p", has_text="@contato-teste").locator(".dv-p-info").click(); await pg.wait_for_timeout(300)
            await pg.click("[data-dv-ct-edit]"); await pg.wait_for_timeout(300)
            await pg.locator("[data-dv-ct-form] input[name=email]").fill("teste@exemplo.com")
            await pg.click("[data-dv-ct-form] button[type=submit]"); await pg.wait_for_timeout(500)
            check(contato(await dados(pg), "@contato-teste")[0].get("email") == "teste@exemplo.com" and "teste@exemplo.com" in await pg.locator("#dv-sh-pessoa").inner_text(), "e-mail adicionado depois")

            print("\n== 5. Dividir com o contato ==")
            await pg.click("#dv-sh-pessoa [data-dv-abrir^='divida']"); await pg.wait_for_timeout(300)
            await pg.locator("#dv-sh-divida input[name=nome]").fill("TESTE-CINEMA"); await pg.locator("#dv-sh-divida input[name=valor]").fill("30")
            await pg.click("#dv-sh-divida button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); pid = contato(d, "@contato-teste")[0]["id"]
            check(any(x["nome"] == "TESTE-CINEMA" and x["pessoa"] == pid for x in d.get("dividasP", [])), "nova dívida com o contato")
            await ir(pg, "dividir")
            check("Te deve $30,00" in await pg.locator(".dv-p", has_text="@contato-teste").inner_text(), "Acertos: te deve $30,00")
            d = await dados(pg); check(len({x["id"] for x in d["pessoas"]}) == len(d["pessoas"]), "ids de contato únicos")
            await pg.click("#dvn-abrir"); await pg.wait_for_timeout(300)
            check(await pg.locator(f"#dvn-quem option[value='p:{pid}']").count() == 1, "contato aparece em 'Com quem'")
            await pg.fill("#dvn-nome", "TESTE-STREAMING"); await pg.select_option("#dvn-quem", f"p:{pid}"); await pg.fill("#dvn-valor", "20")
            await pg.click("label:has(input[name=quando][value=repete])"); await pg.click("label:has(input[name=freq][value=mensal])"); await pg.click("#dv-nova button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg)
            check(any(x["nome"] == "TESTE-STREAMING" and x["pessoa"] == pid for x in d["config"].get("compartilhadas", [])), "nova conta dividida direto de Acertos")

            print("\n== 5b. Só uma vez ==")
            d0 = await dados(pg); n_sem, n_comp = len(d0["config"].get("semanais", [])), len(d0["config"].get("compartilhadas", []))
            await pg.click("#dvn-abrir"); await pg.wait_for_timeout(300)
            check(await pg.locator("input[name=quando][value=unica]").is_checked() and await pg.locator("#dvn-repete").is_hidden(), "abre em 'Só uma vez' (sem frequência)")
            await pg.fill("#dvn-nome", "TESTE-UBER"); await pg.select_option("#dvn-quem", "novo"); await pg.fill("#dvn-pessoa", "Pessoa Uber"); await pg.fill("#dvn-valor", "40.21"); await pg.wait_for_timeout(100)
            check("$20,10" in await pg.locator("#dvn-minha").inner_text() and "$20,11" in await pg.locator("#dvn-outra").inner_text(), "partes somam o total (20,10 + 20,11)")
            check("me deve $20,11" in await pg.locator("#dvn-saldo").inner_text(), "mostra quanto a outra pessoa me deve")
            await foto(pg, "05_uma_vez", "#dv-sh-nova")
            await pg.click("#dv-nova button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); pu = contato(d, "Pessoa Uber")
            uber = [x for x in d.get("dividasP", []) if x["nome"] == "TESTE-UBER"]
            check(len(pu) == 1 and len(uber) == 1 and uber[0]["tipo"] == "me_deve" and uber[0]["valor"] == 20.11 and uber[0]["pessoa"] == pu[0]["id"], "vira dívida: a pessoa me deve 20,11")
            check(len(d["config"].get("semanais", [])) == n_sem and len(d["config"].get("compartilhadas", [])) == n_comp, "não cria conta que se repete")
            await pg.click("#dvn-abrir"); await pg.wait_for_timeout(300)
            await pg.fill("#dvn-nome", "TESTE-LANCHE"); await pg.select_option("#dvn-quem", "novo"); await pg.fill("#dvn-pessoa", "pessoa uber"); await pg.fill("#dvn-valor", "10")
            await pg.click("label:has(input[name=pagou][value=outra])"); await pg.wait_for_timeout(100)
            check("Eu devo $5,00" in await pg.locator("#dvn-saldo").inner_text(), "a outra pessoa pagou: eu devo a minha parte")
            await pg.click("#dv-nova button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg)
            check(len(contato(d, "Pessoa Uber")) == 1, "mesmo nome reaproveita o contato (sem duplicar)")
            check(any(x["nome"] == "TESTE-LANCHE" and x["tipo"] == "eu_devo" and x["valor"] == 5 for x in d.get("dividasP", [])), "dívida: eu devo 5,00")
            check("Te deve $15,11" in await pg.locator(".dv-p", has_text="Pessoa Uber").inner_text(), "Acertos: te deve $15,11")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== 6. Larguras ==")
            for w, h in [(320, 700), (390, 844), (1280, 900)]:
                c = await contexto(b, w, h); pg = await entrar(c); await ir(pg, "dividir")
                ruim = await pg.evaluate("document.documentElement.scrollWidth") > w + 1
                await pg.click("#dvc-abrir"); await pg.wait_for_timeout(300)
                ruim2 = await pg.evaluate("document.documentElement.scrollWidth") > w + 1
                check(not ruim and not ruim2 and not pg.erros, f"{w}px: sem rolagem horizontal e sem erros {pg.erros[:1]}")
                if w == 320: await foto(pg, "04_contato_320")
                await c.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
