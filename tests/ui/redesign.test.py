"""Redesign mobile (modo demonstração, dados fictícios). Sobe um servidor estático na porta 8766.
Cobre os fluxos pedidos: ações separadas (+ e Mais), as três folhas de cadastro (salvar, cancelar,
erro perto do campo), próximo passo da Home, atrasos com a mesma contagem na Home e na Hoje,
objetivo de dívidas reaproveitando os cartões, feedback de organização sem mexer no progresso,
demais telas e larguras de 320 px a desktop sem rolagem horizontal.
Uso: python3 tests/ui/redesign.test.py"""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
MOCK = "savia-wallet-mock"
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

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

            print("\n== 1. Ações separadas e cadastros ==")
            c = await contexto(b); pg = await entrar(c, "ana")
            abas = await pg.evaluate("[...document.querySelectorAll('#nav ul > li')].map(l=>l.innerText.trim())")
            check(abas == ["Hoje", "Planejar", "Contas", "Evoluir"] and await pg.locator("#plus").count() == 0, f"barra com 4 abas (PE-004), sem '+' {abas}")
            check(await pg.locator(".perfil-topo").count() == 1, "perfil no topo leva a Ajustes")
            await ir(pg, "contas")
            antes = await mock(pg)
            await pg.click("#add-banco"); check(await pg.locator("#folha-titulo").inner_text() == "Adicionar banco", "Adicionar banco abre o cadastro do banco")
            await pg.click("#cadastro .folha-acoes [data-folha-fechar]"); await pg.wait_for_timeout(300)
            check(await mock(pg) == antes and not await pg.locator("#cadastro").count(), "Cancelar fecha sem mexer nos registros")
            await pg.click("#add-banco"); await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(200)
            check(await pg.locator("#banco[aria-invalid=true]").count() == 1 and "nome do banco" in await pg.locator("#cadastro").inner_text(), "erro aparece perto do campo")
            await pg.fill("#banco", "Banco Teste"); await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(400)
            check("já está na carteira" in await pg.locator("body").inner_text(), "salvar confirma com mensagem curta (e o gatinho)")
            await ir(pg, "contas/gastos"); await pg.click("#add-gasto")
            check(await pg.locator("#folha-titulo").inner_text() == "Registrar gasto", "Registrar gasto abre o formulário de despesa")
            await pg.fill("#cadastro #valor", "12,50"); await pg.fill("#cadastro #desc", "PADARIA-X"); await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(600)
            check("PADARIA-X" in await pg.locator("main").inner_text(), "gasto salvo aparece na lista")
            await ir(pg, "contas/pagar"); await pg.click(".gc-add")
            check(await pg.locator("#folha-titulo").inner_text() == "Nova conta", "Nova conta abre o cadastro")
            check(await pg.locator("input[name=freq]").count() == 0, "outras frequências escondidas até escolher 'Outra'")
            await pg.click("label:has(input[name=rec][value=outra])"); await pg.wait_for_timeout(200)
            check(await pg.locator("input[name=freq]").count() > 0, "'Outra' revela as frequências")
            await pg.keyboard.press("Escape")
            await ir(pg, "ajustes/contas"); await pg.evaluate("(()=>{const d=document.querySelector('details[data-gc-cat]'); if(d && !d.open) d.querySelector('summary').click();})()"); await pg.wait_for_timeout(300)
            btn = pg.locator("[data-cadastro=pagar][data-cat]").first; cat = await btn.get_attribute("data-cat")
            await btn.click(); await pg.wait_for_timeout(300)
            check(await pg.locator("#cadastro").is_visible() and await pg.locator("input[name=categoria]:checked").get_attribute("value") == cat, f"Ajustes → Adicionar em categoria: formulário visível com '{cat}' pré-selecionada")
            await pg.keyboard.press("Escape")

            print("\n== 2. Evoluir (ex-Home) e Hoje ==")
            await ir(pg, "evoluir")
            check(await pg.locator(".objetivo-card .estrela").count() == 1, "Evoluir começa pelo objetivo principal (★)")
            await pg.click("#passo-acao"); await pg.wait_for_timeout(500)
            check(await pg.evaluate("location.pathname") == "/hoje/atrasadas" and await pg.evaluate("document.activeElement.id") == "tit-atrasadas" and await pg.locator("#sec-atrasadas").get_attribute("open") is not None, "'Revisar contas atrasadas' abre Hoje com as atrasadas abertas")
            t = (await pg.locator("main").inner_text()).lower()  # títulos podem vir em maiúsculas (CSS)
            check(t.index("resta" if "resta do pagamento" in t else "previsto") < t.index("para pagar") < t.index("pendências anteriores") < t.index("próximos ciclos") < t.index("como a savia calculou") < t.index("fechar semana") and "falta cobrir" not in t, "Hoje: resumo, para pagar, pendências, próximos ciclos, cálculo e fechar no fim")
            check("Apagar os incêndios" not in await pg.content(), "'Apagar os incêndios' saiu")
            await c.close()
            # Mesmo cenário com uma conta que passou da semana anterior sem pagar
            c = await contexto(b)
            pg = await entrar(c, "ana", "()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); const iso=(x)=>x.toISOString().slice(0,10); const t=new Date(); t.setDate(t.getDate()-21); d.dados.ana.config.inicio=iso(t); localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}")
            await ir(pg, "evoluir")
            m = re.search(r"(\d+) contas? precisa", await pg.locator(".passo-card").inner_text())
            await ir(pg, "hoje/atrasadas")
            h = re.match(r"(\d+)", await pg.locator("#sec-atrasadas summary .secao-qtd").inner_text())
            check(m and h and m.group(1) == h.group(1), f"atrasos: Home e Hoje com a mesma contagem ({m and m.group(1)} e {h and h.group(1)})")
            await c.close()

            print("\n== 3. Objetivos e Dívidas ==")
            c = await contexto(b); pg = await entrar(c, "ana"); await ir(pg, "evoluir")
            prog = await pg.locator(".jornada-card [role=progressbar]").get_attribute("aria-valuenow")
            await ir(pg, "contas"); await pg.click("#add-banco"); await pg.fill("#banco", "Outro banco"); await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(300)
            await ir(pg, "contas"); await ir(pg, "evoluir")
            check(await pg.locator(".jornada-card [role=progressbar]").get_attribute("aria-valuenow") == prog and await pg.locator("svg.scene.feliz").count() == 1, "organizar dá feedback (gatinho) sem mexer no progresso")
            await ir(pg, "ajustes/objetivo"); await pg.locator("[data-ob-menu]").first.click(); await pg.locator("[data-ob-editar]").first.click(); await pg.wait_for_timeout(300)
            check(len(await pg.locator(".vinculos input[name=vinc]").all()) >= 2, "Quitar minhas dívidas reaproveita os cartões cadastrados")
            await ir(pg, "dividas"); t = await pg.locator("main").inner_text()
            check(t.index("Falta quitar") < t.index("Meu plano") < t.index("Meu próximo passo") and "previsão" in t and "Entender meu plano" in t, "Dívidas: falta quitar, abas, próximo passo e quitação como previsão")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()
            c = await contexto(b)
            pg = await entrar(c, "bruno", "()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); d.dados.bruno.config.objetivos=[]; localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}")
            await ir(pg, "evoluir")
            check(await pg.locator(".opcao-ob b").all_inner_texts() == ["Colocar minhas contas em dia", "Quitar minhas dívidas", "Guardar dinheiro"], "primeiro uso em linguagem simples")
            await c.close()

            print("\n== 4. Demais telas e moedas ==")
            c = await contexto(b); pg = await entrar(c, "carla")
            check("USD " in await pg.locator("main").inner_text(), "duas moedas: valores com código (USD)")
            await ir(pg, "dividir"); t = await pg.locator("main").inner_text()
            check(t.index("Você deve") < t.index("Te devem") < t.index("Acertos") and "A receber" in t, "Dividir: você deve | te devem e as abas Acertos, Contas, A receber")
            await ir(pg, "planejar"); await pg.fill("#nome", "Presente"); await pg.fill("#valor", "300"); await pg.click("#pedido button[type=submit]"); await pg.wait_for_timeout(2500)
            t = await pg.locator(".pl-res").inner_text() if await pg.locator(".pl-res").count() else ""
            check(any(x in t for x in ["Cabe no seu plano", "Melhor esperar um pouco", "Vamos proteger suas contas", "Ainda preciso de algumas informações"]) and "Ver os detalhes" in t, "Planejar uma compra: resposta em um dos quatro estados, com os detalhes à mão")
            await ir(pg, "ajustes")
            grupos = [g.capitalize() for g in await pg.locator(".grupo-menu h2").all_text_contents()]
            check(await pg.locator(".sec-head .passo").count() == 0 and grupos == ["Meu dinheiro", "Minha jornada", "Meu aplicativo"] and await pg.locator("main input, main select, main textarea").count() == 0, f"Ajustes é um menu (sem campos), em grupos {grupos}")
            await c.close()

            print("\n== Larguras ==")
            for w, hh in [(320, 640), (430, 900), (1280, 900)]:
                c = await contexto(b, w, hh); pg = await entrar(c, "ana"); ruins = []
                for pag in ["home", "hoje", "contas", "contas/gastos", "contas/pagar", "dividas", "dividir", "extra", "planejar", "ajustes", "home/caminho"]:
                    await ir(pg, pag)
                    if await pg.evaluate("document.documentElement.scrollWidth") > w + 1: ruins.append(pag)
                check(not ruins and not pg.erros, f"{w}px: sem rolagem horizontal {ruins} e sem erros {pg.erros[:1]}")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
