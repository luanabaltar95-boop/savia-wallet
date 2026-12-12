"""Interface do login seguro no navegador (Playwright + Chrome) contra a pilha local:
gateway (tests/e2e/gateway.py) + Auth oficial + PostgREST + função "entrar".
O supabase-js vem do npm (UMD) em vez do esm.sh. Tudo fictício.
Uso: SBJS=/caminho/node_modules/@supabase/supabase-js/dist/umd/supabase.js python3 tests/e2e/ui_auth.test.py"""
import asyncio, os, subprocess
from playwright.async_api import async_playwright
UMD = os.environ.get("SBJS", "/tmp/sbjs/umd-global.js")  # UMD do npm + ";window.supabase = supabase;"
URL = "http://127.0.0.1:8765/"
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def pagina(b, w=390):
    pg = await b.new_page(viewport={"width": w, "height": 844})
    erros, rede = [], []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.on("request", lambda r: rede.append(r.url))
    await pg.add_init_script(path=UMD)
    await pg.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript",
        body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await pg.goto(URL); await pg.wait_for_timeout(1500)
    return pg, erros, rede

async def entrar(pg, login, senha):
    await pg.fill("#lg-user", login); await pg.fill("#lg-pass", senha)
    await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
def preparar():
    """Sobe a pilha (até 0011), cria @ana fictícia e o gateway na porta 8765."""
    import json, time, urllib.request
    subprocess.call(["pkill", "-f", "gateway.py"]); subprocess.call(["pkill", "-f", "http.server 8765"])
    subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0011"], stdout=subprocess.DEVNULL)
    req = urllib.request.Request("http://127.0.0.1:9999/signup", method="POST", headers={"Content-Type": "application/json"},
        data=json.dumps({"email": "ana@teste.local", "password": "senhaTeste123", "data": {"usuario": "ana"}}).encode())
    urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req).read()
    subprocess.Popen(["python3", f"{RAIZ}/tests/e2e/gateway.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(2)

async def main():
    preparar()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        pg, erros, rede = await pagina(b)
        faixa = await pg.locator(".faixa-ambiente").inner_text() if await pg.locator(".faixa-ambiente").count() else ""
        check("Preview" in faixa, f"ambiente detectado: preview com banco de teste ({faixa})")
        await entrar(pg, "@ana", "errada!!")
        m1 = await pg.locator("#lg-msg").inner_text()
        await entrar(pg, "@naoexiste", "errada!!")
        m2 = await pg.locator("#lg-msg").inner_text()
        await entrar(pg, "naoexiste@teste.local", "errada!!")
        m3 = await pg.locator("#lg-msg").inner_text()
        check(m1 == m2 == m3 and "incorretos" in m1, f"mesma mensagem para senha errada, @ e e-mail inexistentes ({m1})")
        await pg.screenshot(path="/tmp/shots/a1-login-erro.png")
        await entrar(pg, "@ana", "senhaTeste123")
        check(await pg.locator("#lg-user").count() == 0, "entra com @ pela interface")
        check(not any("wallet_email" in u or "rpc/wallet_usuario_livre" in u for u in rede), "o navegador não consulta @→e-mail")
        await pg.goto(URL + "#ajustes/conexoes"); await pg.wait_for_timeout(1500)  # PX-002: Conexões é uma tela de Ajustes
        if await pg.locator("#cx-encontravel").count():
            cb = pg.locator("#cx-encontravel")
            check(await cb.count() == 1, "opção de privacidade do @ em Conexões")
            await cb.uncheck(); await pg.wait_for_timeout(1200)
            await pg.locator("main").screenshot(path="/tmp/shots/a3-privacidade.png")
            v = subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", "select encontravel from wallet_perfis where usuario='ana'"], text=True).strip()
            check(v == "f", "desmarcar salva no banco")
        else:
            check(False, "tela Conexões não apareceu (módulo dividir desligado?)")
        check(not erros, f"sem erros na página {erros[:2]}")
        await pg.close()
        # e-mail + recuperar + cadastro
        pg, erros, rede = await pagina(b)
        await entrar(pg, "ana@teste.local", "senhaTeste123")
        check(await pg.locator("#lg-user").count() == 0, "entra com e-mail pela interface")
        await pg.close()
        pg, erros, rede = await pagina(b)
        await pg.click("[data-modo=esqueci]"); await pg.wait_for_timeout(400)
        await pg.fill("#lg-user", "@ana"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
        a = await pg.locator("#lg-msg").inner_text()
        await pg.fill("#lg-user", "@ninguem_aqui"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
        b2 = await pg.locator("#lg-msg").inner_text()
        check(a == b2 and "Se existir" in a, f"esqueci a senha: mesma mensagem neutra ({a[:50]}…)")
        await pg.screenshot(path="/tmp/shots/a2-esqueci.png")
        await pg.close()
        # cadastro: @ já usado e @ novo
        pg, erros, rede = await pagina(b)
        await pg.click("[data-modo=criar]"); await pg.wait_for_timeout(400)
        await pg.fill("#lg-user", "ana"); await pg.fill("input[name=email]", "outra@teste.local"); await pg.fill("#lg-pass", "senhaTeste123"); await pg.fill("input[name=senha2]", "senhaTeste123")
        await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
        check("já existe" in await pg.locator("#lg-msg").inner_text(), "cadastro: @ em uso avisado (pela função, com limite)")
        await pg.fill("#lg-user", "bruno_novo"); await pg.fill("input[name=email]", "bruno@teste.local")
        await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(3000)
        criado = subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", "select count(*) from wallet_perfis where usuario='bruno_novo'"], text=True).strip()
        check(criado == "1" and await pg.locator("#lg-user").count() == 0, "cadastro novo entra e cria o perfil")
        check(not any("rpc/wallet_usuario_livre" in u for u in rede), "cadastro não consulta @ direto no banco")
        await pg.close()
        # Transição: falha da função NUNCA usa o login antigo
        for nome, acao in [("função com erro 500", lambda r: r.fulfill(status=500, body="{}")), ("função fora do ar (rede)", lambda r: r.abort())]:
            pg, erros, rede = await pagina(b)
            await pg.route("**/functions/v1/entrar", acao)
            await entrar(pg, "@ana", "senhaTeste123")
            m = await pg.locator("#lg-msg").inner_text()
            check("Não consegui entrar agora" in m and not any("wallet_email_do_usuario" in u for u in rede), f"{nome}: mensagem de indisponível e nada do login antigo")
            await pg.close()
        # Função sumiu (404) com a transição ENCERRADA (B6.3): indisponível, e o navegador
        # nunca consulta @ → e-mail nem @ livre (as consultas antigas nem são tentadas)
        pg, erros, rede = await pagina(b)
        await pg.route("**/functions/v1/entrar", lambda r: r.fulfill(status=404, body="{}"))
        await entrar(pg, "@ana", "senhaTeste123")
        m = await pg.locator("#lg-msg").inner_text()
        check("Não consegui entrar agora" in m and not any("wallet_email_do_usuario" in u or "wallet_usuario_livre" in u for u in rede), "404 com a transição encerrada: indisponível, sem caminho antigo")
        await pg.close()
        await b.close()
    print(f"\n{ok} ok, {falhas} falharam")

asyncio.run(main())
