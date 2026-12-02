"""Pagamentos da semana (modo demonstração, dados fictícios). Servidor estático na porta 8766.
Cartão sem dinheiro: alerta com quanto falta e "Montar novo plano" (escolho o que passa para a
próxima ou deixo o cartão atrasar); minha ordem da semana (⋯ → Pagar primeiro; voltar à sugerida);
"Pagar cartão" agendado para sexta já conta como comprometido; débito automático em Ajustes.
Uso: python3 tests/ui/pagamentos.test.py"""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
MOCK = "savia-wallet-mock"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h})
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def entrar(c, u, preparar=None):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    if preparar: await pg.evaluate(preparar)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(500)
mock = lambda pg: pg.evaluate(f"localStorage.getItem('{MOCK}')")

PREP = "()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); (d.dados.ana.config.entradas||[]).forEach(e=>{ if(e.valor) e.valor=160; }); localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}"
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"

async def main():
    subprocess.call(["pkill", "-f", "http.server 8766"])
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "8766"], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            for w, h in [(390, 844), (1280, 900)]:
                print(f"\n== {w}px ==")
                c = await contexto(b, w, h); pg = await entrar(c, "ana", PREP)
                await ir(pg, "hoje")
                check("contas de" in await pg.locator(".periodo-txt").inner_text(), "período diz de quando é o dinheiro e de quais dias são as contas")
                cd = await pg.locator(".entra-card").inner_text()
                check("$160,00" in cd and "Dinheiro que entra na semana" in cd, "dinheiro que entra no topo")
                al = await pg.locator(".alerta-cartao").inner_text() if await pg.locator(".alerta-cartao").count() else ""
                check("Faltam $55,00 para não atrasar" in al, "cartão sem dinheiro: alerta com quanto falta")
                await pg.click("#novo-plano-cartao")
                check(await pg.locator("#plano-cartao input[name=liberar]").count() >= 2, "novo plano: lista de prioridade para decidir")
                await pg.locator("#plano-cartao label:has-text('Mercado')").click()
                check("Dá para pagar o cartão" in await pg.locator("#pc-msg").inner_text(), "mostra quando o dinheiro liberado basta")
                await pg.click("#plano-cartao button[type=submit]"); await pg.wait_for_timeout(400)
                if await pg.locator(".fica-card").get_attribute("open") is None: await pg.click(".fica-card > summary")
                t = await pg.locator("main").inner_text()
                check(not await pg.locator(".alerta-cartao").count() and "Você mudou a ordem" in t and "passei para a próxima" in t, "novo plano cobre o cartão; o que saiu aparece como 'passei para a próxima'")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                check(await pg.locator(".alerta-cartao").count() == 1, "voltar à ordem sugerida desfaz")
                await pg.click("#novo-plano-cartao"); await pg.click("#pc-atrasar"); await pg.wait_for_timeout(300)
                if await pg.locator(".fica-card").get_attribute("open") is None: await pg.click(".fica-card > summary")
                check("Cartão: atrasar" in await pg.locator(".fica-card").inner_text(), "deixar o cartão atrasar: o risco continua avisado")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                await pg.locator("[data-mover]").last.click(); await pg.click("[data-mv=topo]"); await pg.wait_for_timeout(300)
                check(await pg.evaluate(f"Object.values({MEU}.ordem||{{}}).length") == 1, "⋯ → Pagar primeiro grava a ordem desta semana")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                await pg.click("#plus"); await pg.click("[data-acao=pagarCartao]")
                check(await pg.locator("#folha-titulo").inner_text() == "Pagar cartão", "+ → Pagar cartão")
                await pg.fill("#cadastro #valor", "120"); await pg.fill("#cadastro #data", "2026-12-04"); await pg.locator("#cadastro #data").dispatch_event("change"); await pg.wait_for_timeout(200)
                check("Fica agendado" in await pg.locator("#cadastro").inner_text(), "data futura: fica agendado")
                await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(500)
                t = await pg.locator("main").inner_text()
                check("Agendada" in await pg.locator("#sec-semana").inner_text() and "para 04/12" in t and not await pg.locator(".alerta-cartao").count(), "agendado aparece no topo, cobre o mínimo e já conta como comprometido")
                await ir(pg, "ajustes/financiamentos")
                check(await pg.locator("label:has-text('Débito automático'), label:has-text('Pagamento automático do mínimo')").count() >= 1, "Ajustes: débito automático")
                ruim = await pg.evaluate("document.documentElement.scrollWidth") > w + 1
                check(not ruim and not pg.erros, f"sem rolagem horizontal e sem erros {pg.erros[:1]}")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
