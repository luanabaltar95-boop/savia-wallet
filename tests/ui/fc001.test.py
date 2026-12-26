"""FC-001 — telas da integridade financeira (modo demonstração, dados fictícios, relógio fixo). Porta 8792.
1. Atualizar saldo com pagamento processando: a Savia pergunta quais já aparecem; "Já aparece" confirma
   a saída ANTES da conferência (o pagamento não desconta de novo).
2. "Saiu da conta" na Hoje depois de atualizar o saldo: folha "Esse pagamento já aparece…?"; fechar não muda nada.
3. Falta num banco: depois de registrar, toast e aviso "Faltam … no banco".
4. Regra nova das entradas (fc001): entrada fixa do ciclo não aparece como recebida sozinha.
5. "Atualizar agora" explica o que faz. 320/390 px sem rolagem horizontal; sem erros.
Uso: python3 tests/ui/fc001.test.py"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8792/?mock"
CAP = "/tmp/fc001"
ok = falhas = 0
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, reduced_motion="reduce")
    await fixar_relogio(c)
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def entrar(c, u="ana"):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(800)
async def foto(pg, nome, sel=None):
    os.makedirs(CAP, exist_ok=True)
    if sel: await pg.locator(sel).first.screenshot(path=f"{CAP}/{nome}.png")
    else: await pg.screenshot(path=f"{CAP}/{nome}.png")
pagamento = lambda pg, item: pg.evaluate(f"(()=>{{const m={MEU}; for(const w of Object.values(m.pagos||{{}})) if(w['{item}']) return w['{item}']; return null}})()")
toast = lambda pg: pg.evaluate("(document.querySelector('.toast')||{}).textContent||''")

async def registrar_processando(pg, item):
    await ir(pg, "hoje")
    await pg.evaluate(f"document.querySelector('[data-pago=\"{item}\"]').click()"); await pg.wait_for_timeout(500)
    await pg.locator("#pay-sheet label.pg-modo", has_text="Ainda vai sair do banco").click(); await pg.wait_for_timeout(200)
    await pg.click("#pg-ok"); await pg.wait_for_timeout(700)

async def atualizar_saldo(pg, valor):
    await ir(pg, "contas/bancos")
    await pg.click('[data-banco-menu="corrente"]'); await pg.wait_for_timeout(500)
    await pg.fill("#sd-corrente", str(valor))
    await pg.evaluate("document.querySelector('form[data-saldo=\"corrente\"]').requestSubmit()"); await pg.wait_for_timeout(700)

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8792"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8792", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c)
            fc = await pg.evaluate(f"{MEU}.fc001")
            check(bool(fc and fc.get("desde")), f"regra nova das entradas gravada para o próximo ciclo: {fc}")

            print("\n== 1. Atualizar saldo com pagamento processando ==")
            await registrar_processando(pg, "s1")
            p1 = await pagamento(pg, "s1")
            check(p1 and p1.get("processando") is True, "s1 registrado como processando")
            await atualizar_saldo(pg, 300)
            check(await pg.locator("#conferir-saldo").count() == 1, "pergunta quais pagamentos já aparecem no saldo")
            await foto(pg, "01_conferir_saldo_390", "#conferir-saldo")
            await pg.locator("#conferir-saldo .cs-item").first.locator("label.cs-op", has_text="Já aparece").click()
            await pg.click("#cs-ok"); await pg.wait_for_timeout(700)
            p1 = await pagamento(pg, "s1")
            cf = await pg.evaluate(f"({MEU}.conferencias||[]).slice(-1)[0]")
            check(p1.get("agendado") is False and cf and p1.get("saiuEm", 0) < cf["ts"], "'Já aparece': saiu antes da conferência (não desconta de novo)")
            calc = await pg.evaluate(f"{MEU}.bancos.find(b=>b.id==='corrente').saldo")
            check(abs(calc - 300) < 0.01, f"saldo conferido 300 (veio {calc})")

            print("\n== 2. 'Saiu da conta' depois de atualizar o saldo ==")
            await registrar_processando(pg, "s2")
            await atualizar_saldo(pg, 280)
            if await pg.locator("#conferir-saldo").count():  # deixa para depois (padrão)
                await pg.click("#cs-ok"); await pg.wait_for_timeout(600)
            await ir(pg, "hoje")
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(200)
            alvo = pg.locator('[data-confirmar="s2"]')
            check(await alvo.count() == 1, "s2 aparece em Processando com 'Saiu da conta'")
            await pg.evaluate("document.querySelector('[data-confirmar=\"s2\"]').click()"); await pg.wait_for_timeout(600)
            check(await pg.locator("#pergunta-saldo").count() == 1, "folha 'Esse pagamento já aparece no saldo que você informou?'")
            check("Esse pagamento já aparece" in await pg.locator("#pergunta-saldo").inner_text(), "texto da pergunta")
            await foto(pg, "02_pergunta_390", "#pergunta-saldo")
            antes = await pagamento(pg, "s2")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400)
            check(await pagamento(pg, "s2") == antes, "fechar sem responder não muda nada")
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(200)
            await pg.evaluate("document.querySelector('[data-confirmar=\"s2\"]').click()"); await pg.wait_for_timeout(600)
            await pg.click("#pergunta-saldo [data-ps=sim]"); await pg.wait_for_timeout(600)
            p2 = await pagamento(pg, "s2"); cf = await pg.evaluate(f"({MEU}.conferencias||[]).slice(-1)[0]")
            check(p2.get("agendado") is False and p2.get("saiuEm", 0) < cf["ts"], "'Sim, já aparece': saiu antes da conferência")
            check("já estava no saldo" in await toast(pg), f"toast: {await toast(pg)!r}")

            print("\n== 3. Falta num banco ==")
            await ir(pg, "hoje")
            await pg.evaluate("document.querySelector('[data-pago=\"p1\"]').click()"); await pg.wait_for_timeout(500)
            await pg.fill("#pg-valor", "5000"); await pg.wait_for_timeout(200)
            imp = await pg.locator("#pg-impacto").inner_text()
            check("Risco de devolução" in imp, "antes de registrar: risco de devolução")
            await pg.click("#pg-ok"); await pg.wait_for_timeout(600)
            check("faltam" in (await toast(pg)).lower(), f"depois de registrar, o toast avisa: {await toast(pg)!r}")
            check(await pg.locator(".banco-avisos .ba-falta").count() == 1 and "Faltam" in await pg.locator(".banco-avisos").inner_text(), "aviso 'Faltam … no banco' na Hoje")
            await foto(pg, "03_falta_390", ".banco-avisos")

            print("\n== 4. Regra nova das entradas ==")
            await pg.evaluate(f"""(()=>{{const k=Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k)); const m=JSON.parse(localStorage.getItem(k)); m.fc001={{desde:'2026-01-02',em:1}}; m.renda={{}}; localStorage.setItem(k, JSON.stringify(m)); const M=JSON.parse(localStorage.getItem('savia-wallet-mock')); M.dados[M.sessao].fc001=m.fc001; M.dados[M.sessao].renda={{}}; localStorage.setItem('savia-wallet-mock', JSON.stringify(M));}})()""")
            await pg.reload(); await pg.wait_for_timeout(1500); await ir(pg, "hoje")
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('[data-dobra=\"entradas\"]'))"); await pg.wait_for_timeout(200)
            sts = await pg.evaluate("[...document.querySelectorAll('.rc-st')].map(e=>e.textContent)")
            check(sts and "recebido" not in sts, f"entrada fixa não vira recebida sozinha: {sts}")

            print("\n== 5. Atualizar agora e telas ==")
            fonte = open(os.path.join(RAIZ, "js/pages/bancosConectados.js"), encoding="utf-8").read()
            check("O banco atualiza de 1 a 4 vezes por dia" in fonte, "'Atualizar agora' explica o limite da Plaid")
            for w in (320, 390):
                await pg.set_viewport_size({"width": w, "height": 800}); await ir(pg, "hoje")
                check(await pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"{w}px sem rolagem horizontal (Hoje com avisos)")
                await foto(pg, f"04_hoje_{w}")
            check(not pg.erros, f"sem erros de página {pg.erros[:2]}")
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
