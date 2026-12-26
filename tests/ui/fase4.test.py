"""Product Experience 002 — Fase 4 (modo demonstração, só dados fictícios). Porta 8766.
Home (olá, meu dinheiro sem previsto como disponível, ocultar valores, próxima ação, jornada com
próximo passo e marcos, Meu planejamento recolhido com os nomes novos), Planejar uma compra
(os quatro estados, guardar, remover com confirmação, protegido ≠ coberto) e metas com progresso.
Uso: python3 tests/ui/fase4.test.py"""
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

CENA = """(() => {
      const M = JSON.parse(localStorage.getItem("savia-wallet-mock")); const u = M.sessao; const s = M.dados[u];
      const b = (s.bancos||[])[0]?.id || "";
      s.gastos = [
        { id: "g1", data: "2026-12-05", valor: 42.3, desc: "Mercado do bairro", cat: "alimentacao", conta: b, ts: 1 },
        { id: "g2", data: "2026-12-05", valor: 12.5, desc: "Padaria", cat: "alimentacao", conta: b, ts: 2 },
        { id: "g3", data: "2026-12-06", valor: 30, desc: "Ração", cat: "cachorros", conta: b, ts: 3 },
        { id: "g4", data: "2026-12-08", valor: 18, desc: "Ônibus", cat: "transporte", conta: b, ts: 4 },
      ];
      s.config = s.config || {};
      s.config.cartoes = [
        { id: "cv", nome: "Cartão Verde", saldo: 2400, minimo: 70, apr: 28, limite: 3000, dia: 15, confirmado: true },
        { id: "ca", nome: "Cartão Azul", saldo: 1800, minimo: 55, apr: 30.49, limite: 2000, dia: 22, confirmado: true },
        { id: "cl", nome: "Cartão Lilás", saldo: 900, minimo: 35, apr: 29.49, limite: 1500, dia: 3, confirmado: true },
        { id: "co", nome: "Cartão Antigo", saldo: 0, minimo: 0, apr: 25, limite: 1000, dia: 10, confirmado: true },
      ];
      s.config.alvos = ["cv", "ca", "cl", "co"];
      s.config.cartoesInicio = 6000;
      s.config.outras = [{ id: "emp", nome: "Empréstimo Exemplo", saldo: 3200, parcela: 180, nota: "parcelas mensais" }];
      s.pessoas = [{ id: "pe-l", nome: "Lia", inicio: "2026-11-01" }, { id: "pe-r", nome: "Rui", inicio: "2026-11-01" }];
      s.config.compartilhadas = [{ id: "c-net", nome: "Internet", valor: 60, freq: "mensal", pessoa: "pe-l", desde: "2026-11-01" }, { id: "c-luz", nome: "Luz", valor: 90, freq: "mensal", pessoa: "pe-l", desde: "2026-11-01" }];
      s.config.semanais = [...(s.config.semanais || []).filter(x => x.id !== "u-mer"), { id: "u-mer", nome: "Mercado da casa", valor: 120, grupo: "vida", compartilhado: true, pessoa: "pe-l", desde: "2026-11-20" }];
      s.dividasP = [{ id: "dv-1", pessoa: "pe-r", tipo: "eu_devo", nome: "Jantar", valor: 45, data: "2026-12-01" }];
      s.config.receber = [{ id: "r-dep", nome: "Depósito do apartamento", valor: 4000, previsto: "2027-03-30" }, { id: "r-emp", nome: "Empréstimo para amigo", valor: 300, previsto: "2026-12-20" }];
      s.recebimentos = [{ id: "rc-1", receberId: "r-emp", valor: 100, data: "2026-12-02" }];
      s.updatedAt = Date.now(); M.dados[u] = s; localStorage.setItem("savia-wallet-mock", JSON.stringify(M));
      Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k));
    })"""

async def preparar(pg):
    await pg.evaluate(CENA); await pg.reload(); await pg.wait_for_timeout(1800)

async def dados(pg):
    await pg.wait_for_timeout(1500)  # a gravação no banco (simulado) espera um pouco para juntar mudanças
    return await pg.evaluate("(() => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); return M.dados[M.sessao]; })()")

RICO = """(() => { const M = JSON.parse(localStorage.getItem("savia-wallet-mock")); const s = M.dados[M.sessao]; s.config.entradas = [{ id: "sal", nome: "Salário", tipo: "fixo", valor: 2500, conta: (s.bancos||[])[0].id }]; s.updatedAt = Date.now(); localStorage.setItem("savia-wallet-mock", JSON.stringify(M)); Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k)); })()"""
SEM_ENTRADAS = RICO.replace('[{ id: "sal", nome: "Salário", tipo: "fixo", valor: 2500, conta: (s.bancos||[])[0].id }]', "[]").replace("s.updatedAt", "s.renda = {}; s.updatedAt")

async def aplicar(pg, js):
    await pg.evaluate(js); await pg.reload(); await pg.wait_for_timeout(1800)

async def simular(pg, nome, valor, quando="mes", cat=None):
    await ir(pg, "planejar")
    if cat: await pg.click(f"label.pl-cat:has(input[value={cat}])")
    await pg.fill("#nome", nome); await pg.fill("#valor", valor)
    await pg.click(f"label:has(input[name=quando][value={quando}])"); await pg.click("#pedido button[type=submit]"); await pg.wait_for_timeout(2500)
    return await pg.locator(".pl-res").inner_text() if await pg.locator(".pl-res").count() else ""

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c, "ana"); await preparar(pg)

            print("\n== Home ==")
            await ir(pg, "evoluir")
            t = await pg.locator("main").inner_text()
            check("Evoluir" in t and "Sua vida, florescendo." in t, "cabeçalho curto e acolhedor (PE-004)")
            hr = await pg.locator(".home-resumo").inner_text()
            check(all(x in hr for x in ["Nos bancos", "Entradas", "Já paguei"]) and "previsto" in hr, "meu dinheiro: bancos, entradas (previsto com nome de previsto) e já paguei")
            check(t.index("Meu dinheiro") < t.index("Organizar pagamentos") < t.index("Minha jornada") < t.index("Meu planejamento"), "ordem: dinheiro, próxima ação, jornada, planejamento")
            check("precisa de atenção" in await pg.locator(".passo-card").inner_text(), "próxima ação diz o que precisa de atenção")
            j = await pg.locator(".jornada-card").inner_text()
            check("Minha meta" in j and "Próximo passo" in j and "Ver caminho completo" in j and "marco concluído" in j, "jornada: minha meta, próximo passo, marcos e caminho completo")
            check(await pg.locator(".jornada-card .cam-etapa").count() == 0, "não mostra todas as etapas na Home")
            check("Só este por enquanto" not in t and "Objetivo principal" not in t and "Próximo marco" not in t, "linguagem nova (sem frases antigas)")
            check(await pg.locator(".plan-card").get_attribute("open") is None and "Livre" in await pg.locator(".plan-card summary").inner_text(), "Meu planejamento começa recolhido, com um resumo")
            await pg.click(".plan-card summary"); await pg.wait_for_timeout(200)
            pl = await pg.locator(".plan-card").inner_text()
            check("Entradas" in pl and "Livre" in pl and "Não podem atrasar (cartões" not in pl and "Reservas para contas que vêm" not in pl, "detalhes do planejamento com os nomes novos")
            v0 = await pg.locator(".hr-c b").first.inner_text()
            await pg.click("#ocultar"); await pg.wait_for_timeout(300)
            check("•" in await pg.locator(".hr-c b").first.inner_text() and await pg.locator("#ocultar").get_attribute("aria-pressed") == "true", "ocultar valores esconde os números")
            await pg.reload(); await pg.wait_for_timeout(1500); await ir(pg, "evoluir")
            check("•" in await pg.locator(".hr-c b").first.inner_text(), "a escolha fica guardada neste aparelho")
            await pg.click("#ocultar"); await pg.wait_for_timeout(300)
            check(await pg.locator(".hr-c b").first.inner_text() == v0, "mostrar de novo traz o mesmo valor")
            await pg.locator(".meta-chip").first.click(); await pg.wait_for_timeout(300)
            check("Voltar para minha meta" in await pg.locator(".jornada-card").inner_text(), "dá para ver outra meta e voltar")

            print("\n== Planejar: os quatro estados ==")
            r = await simular(pg, "Fone", "40")
            check("Vamos proteger suas contas" in r and "Ver minhas contas" in r, "com contas descobertas: proteger, dizendo qual conta")
            await aplicar(pg, RICO)
            r = await simular(pg, "Viagem", "3000", cat="viagem")
            check("Cabe no seu plano" in r and "Guardar para isso" in r, "com dinheiro: cabe, com a ação de guardar")
            await pg.click("[data-aprovar]"); await pg.wait_for_timeout(500)
            ped = [x for x in (await dados(pg)).get("pedidos", []) if x["nome"] == "Viagem"]
            check(len(ped) == 1 and ped[0]["valor"] == 3000 and ped[0].get("cat") == "viagem", "guardar grava a compra (com o tipo)")
            check("Viagem" in await pg.locator("section:has(#pl-minhas)").inner_text(), "aparece em Compras planejadas")
            r = await simular(pg, "Carro", "60000")
            check("Melhor esperar um pouco" in r, "valor alto para a data: melhor esperar")
            check(("deve caber" in r and "estimativa" in r) or "não encontrei uma data" in r, "não inventa data: estimativa marcada ou diz que não achou")
            r = await simular(pg, "Mesa", "200", quando="sempressa")
            check("Cabe no seu plano" in r, "sem pressa: procura a primeira data em que cabe")
            await aplicar(pg, SEM_ENTRADAS)
            r = await simular(pg, "Livro", "30")
            check("Ainda preciso de algumas informações" in r and "Cadastrar meus ganhos" in r, "sem entradas: pede a informação que falta")
            await ir(pg, "planejar")
            await pg.locator("[data-pl-menu]").first.click(); await pg.wait_for_timeout(200)
            await pg.click("[data-remover]"); await pg.wait_for_timeout(200)
            check(len((await dados(pg)).get("pedidos", [])) == 1, "remover pede confirmação")
            await pg.click("[data-remover]"); await pg.wait_for_timeout(400)
            check(len((await dados(pg)).get("pedidos", [])) == 0, "confirmado, a compra sai")
            await pg.fill("#nome", ""); await pg.click("#pedido button[type=submit]"); await pg.wait_for_timeout(200)
            check("Preencha o nome e o valor" in await pg.locator("#msg").inner_text(), "erro perto do formulário")

            print("\n== Metas ==")
            await ir(pg, "ajustes/objetivo")
            check(await pg.locator(".ob-prog").count() >= 1 and await pg.locator(".cam-etapa").count() == 0, "metas como cartões com progresso, sem todas as etapas abertas")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== Larguras ==")
            for w, hh in [(320, 640), (375, 812), (430, 932), (768, 1024), (1280, 900)]:
                c = await contexto(b, w, hh); pg = await entrar(c, "ana"); await preparar(pg); ruins = []
                for pag in ["evoluir", "evoluir/caminho", "planejar", "ajustes/objetivo"]:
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
