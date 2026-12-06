"""Product Experience 002 — Fase 5 (modo demonstração, só dados fictícios). Porta 8766.
Dinheiro extra fora da navegação (Mais, personalização, onboarding) sem perder dados; Personalizar menu com
toggles e ordem por arraste/teclado; Parcelamentos com contagem pela data; Moedas e câmbio em lista com origem;
Segurança com uma tela por formulário; textos novos; colunas no desktop.
Uso: python3 tests/ui/fase5.test.py"""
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
      s.config.parcelas = [{ id: "parc-carro", nome: "Financiamento do carro", valor: 320, dia: 10, desde: "2025-06-10", ate: "2028-05-10", total: 11520, grupo: "minimos" }, { id: "parc-sofa", nome: "Sofá parcelado", valor: 85, dia: 20, desde: "2026-09-20", ate: "2027-02-20", grupo: "minimos" }];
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

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c, "ana"); await preparar(pg)

            print("\n== Dinheiro extra fora da navegação ==")
            await ir(pg, "home"); await pg.click("#mais"); await pg.wait_for_timeout(200)
            mais = await pg.locator("#menu-mais").inner_text()
            check("Dinheiro extra" not in mais and "Planejar uma compra" in mais, "não aparece no menu Mais")
            await pg.keyboard.press("Escape")
            await ir(pg, "ajustes/menu")
            check("Dinheiro extra" not in await pg.locator("main").inner_text(), "não aparece em Personalizar menu nem na ordem")
            mods = await pg.evaluate("async () => (await import('/js/core/modulos.js')).MODULOS.map(m => m.id)")
            check("extra" not in mods, "nem nas perguntas do primeiro uso (mesma lista de módulos)")
            await ir(pg, "hoje")
            check(await pg.locator("#av-abrir").count() == 1, "entradas extras continuam em Hoje → Outra entrada")

            print("\n== Personalizar menu ==")
            await ir(pg, "ajustes/menu")
            t = await pg.locator("main").inner_text()
            check("Deixe visível só o que você usa." in t and "Desativar não apaga seus dados." in t, "textos de ajuda")
            check(await pg.locator(".mm-linha .ml-ico").count() >= 6 and await pg.locator(".mm-linha input[role=switch]").count() >= 6, "cada função com ícone, nome, descrição e alavanca")
            await pg.locator("label[for=mod-planejar]").click(); await pg.wait_for_timeout(400)
            await ir(pg, "home"); await pg.click("#mais"); await pg.wait_for_timeout(200)
            check("Planejar uma compra" not in await pg.locator("#menu-mais").inner_text(), "desligar tira do Mais")
            await pg.keyboard.press("Escape")
            await ir(pg, "ajustes/menu"); await pg.locator("label[for=mod-dividir]").click(); await pg.wait_for_timeout(300)
            d = await dados(pg)
            check(d["config"]["modulos"]["dividir"] is False and len(d.get("pessoas", [])) == 2 and len(d["config"].get("compartilhadas", [])) == 2, "desligar Dividir não apaga pessoas nem contas divididas")
            await pg.locator("label[for=mod-dividir]").click(); await pg.wait_for_timeout(300)
            await ir(pg, "ajustes/menu"); await pg.locator("label[for=mod-planejar]").click(); await pg.wait_for_timeout(400)
            antes = await pg.locator(".mm-o-nome").all_inner_texts()
            await pg.locator(".mm-o [data-alca]").first.focus(); await pg.keyboard.press("ArrowDown"); await pg.wait_for_timeout(400)
            depois = await pg.locator(".mm-o-nome").all_inner_texts()
            check(depois[0] == antes[1] and depois[1] == antes[0] and await pg.evaluate("document.activeElement.dataset.alca") is not None, "↓ na alça muda a ordem e mantém o foco")
            await ir(pg, "home"); await pg.click("#mais"); await pg.wait_for_timeout(200)
            primeiro = (await pg.locator("#menu-mais .menu-item b").all_inner_texts())[0]
            check(primeiro.split()[0] == depois[0].split()[0], f"a ordem nova vale no Mais ({primeiro})")
            await pg.keyboard.press("Escape")
            alca = pg.locator(".mm-o [data-alca]")
            await ir(pg, "ajustes/menu")
            n0 = await pg.locator(".mm-o-nome").all_inner_texts()
            await pg.evaluate("document.querySelector('#mm-ordem-lista').scrollIntoView({block: 'center'})"); await pg.wait_for_timeout(200)
            box1 = await pg.locator(".mm-o").nth(0).bounding_box(); box3 = await pg.locator(".mm-o").nth(2).bounding_box()
            h = await pg.locator(".mm-o [data-alca]").nth(0).bounding_box()
            await pg.mouse.move(h["x"] + h["width"] / 2, h["y"] + h["height"] / 2); await pg.mouse.down()
            for k in range(1, 12): await pg.mouse.move(h["x"] + 5, h["y"] + (box3["y"] + box3["height"] - h["y"]) * k / 11); await pg.wait_for_timeout(20)
            await pg.mouse.up(); await pg.wait_for_timeout(500)
            n1 = await pg.locator(".mm-o-nome").all_inner_texts()
            check(n1 != n0 and n1[0] == n0[1], f"arrastar com o mouse reordena ({n1})")

            print("\n== Parcelamentos, câmbio e segurança ==")
            await ir(pg, "ajustes/financiamentos")
            t = await pg.locator("main").inner_text()
            check("Parcelas por mês" in t and "pela data" in t and "termina mai/2028" in t, "parcelamentos: total do mês, parcela N de M pela data e quando termina")
            await ir(pg, "ajustes/cambio")
            t = await pg.locator("main").inner_text()
            check("Moeda principal" in t and await pg.locator("#cb-base").count() == 0, "moeda principal sem formulário aberto")
            await pg.click("#cb-mudar"); await pg.wait_for_timeout(200)
            check(await pg.locator("#cb-base").count() == 1, "Mudar abre a troca da moeda principal")
            await ir(pg, "ajustes/seguranca")
            check(await pg.locator("main input[type=password]").count() == 0 and "Trocar senha" in await pg.locator("main").inner_text(), "Segurança é um menu (nenhum formulário sensível aberto)")
            await pg.click("a[href='/ajustes/senha']"); await pg.wait_for_timeout(300)
            check(await pg.locator("#form-perfil").count() == 1 and await pg.locator("#form-email").count() == 0 and "Segurança" in await pg.locator("#aj-voltar").inner_text(), "senha em tela própria, voltando para Segurança")
            await ir(pg, "ajustes/email")
            check(await pg.locator("#form-email").count() == 1 and await pg.locator("#form-perfil").count() == 0, "e-mail em tela própria")
            await pg.click("#form-email button[type=submit]"); await pg.wait_for_timeout(200)
            check("e-mail válido" in await pg.locator("#pe-msg").inner_text(), "erro do e-mail perto do campo (mecanismo preservado)")

            print("\n== Como pago (Cartão e Automático) ==")
            await ir(pg, "contas/pagar"); await pg.click(".gc-add"); await pg.wait_for_timeout(300)
            await pg.fill("#cadastro #nome", "TESTE-STREAMING"); await pg.fill("#cadastro #valor", "19.3")
            await pg.click("label:has(input[name=rec][value=mensal])"); await pg.wait_for_timeout(200)
            await pg.click("label:has(input[name=forma][value=cartao])"); await pg.wait_for_timeout(300)
            check(await pg.locator("input[name=forma][value=cartao]").is_checked() and await pg.locator("#cadastro #cobraEm").count() == 1, "tocar em Cartão fica em Cartão e mostra a escolha do cartão")
            await pg.click("label:has(input[name=forma][value=auto])"); await pg.wait_for_timeout(300)
            check(await pg.locator("input[name=forma][value=auto]").is_checked() and await pg.locator("#cadastro #debito").count() == 1, "tocar em Automático fica em Automático e mostra o banco")
            await pg.click("label:has(input[name=forma][value=cartao])"); await pg.wait_for_timeout(300)
            cartao_id = await pg.locator("#cadastro #cobraEm option").nth(1).get_attribute("value") if await pg.locator("#cadastro #cobraEm option").count() > 1 else await pg.locator("#cadastro #cobraEm").input_value()
            await pg.select_option("#cadastro #cobraEm", cartao_id)
            await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(400)
            mens = [x for x in (await dados(pg))["config"].get("mensais", []) if x.get("nome") == "TESTE-STREAMING"]
            check(len(mens) == 1 and mens[0].get("cobraEm") == cartao_id and not mens[0].get("debito"), f"salva cobrada no cartão escolhido ({mens[0].get('cobraEm') if mens else '-'})")

            print("\n== Textos ==")
            await ir(pg, "hoje"); await pg.locator("[data-abrir]").first.click(); await pg.wait_for_timeout(300)
            check("Registrar pagamento" not in await pg.locator("body").inner_text(), "sem 'Registrar pagamento' nos detalhes")
            await pg.keyboard.press("Escape")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== Desktop ==")
            c = await contexto(b, 1280, 900); pg = await entrar(c, "ana"); await preparar(pg)
            await ir(pg, "home")
            r1 = await pg.locator(".home-resumo").bounding_box(); r2 = await pg.locator(".jornada-card").bounding_box()
            check(r2["x"] > r1["x"] + r1["width"] - 1 and abs(r2["y"] - r1["y"]) < 2, "Home em duas colunas (jornada à direita)")
            await ir(pg, "hoje")
            e1 = await pg.locator(".entra-card").bounding_box(); e2 = await pg.locator(".plano-card").bounding_box()
            check(e2["x"] > e1["x"] + e1["width"] - 1, "Hoje em duas colunas (lista à direita)")
            await c.close()
            c = await contexto(b, 390, 844); pg = await entrar(c, "ana"); await preparar(pg); await ir(pg, "home")
            r1 = await pg.locator(".home-resumo").bounding_box(); r2 = await pg.locator(".jornada-card").bounding_box()
            check(r2["y"] > r1["y"], "no celular, uma coluna")
            await c.close()

            print("\n== Larguras ==")
            for w, hh in [(320, 640), (375, 812), (430, 932), (768, 1024), (1280, 900)]:
                c = await contexto(b, w, hh); pg = await entrar(c, "ana"); await preparar(pg); ruins = []
                for pag in ["ajustes/menu", "ajustes/financiamentos", "ajustes/cambio", "ajustes/seguranca", "ajustes/senha", "home", "hoje", "dividas"]:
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
