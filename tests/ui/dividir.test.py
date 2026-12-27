"""DIV-002.1 — Dividir: Grupos | Pessoas | Atividades, grupo, pessoa, cadastro rápido, detalhes, edição,
excluir com desfazer, acerto, voltar e rolagem. Modo demonstração, dados fictícios. Porta 8793.
Capturas em /tmp/dividir/ (390 px e 320/375/430/desktop). Uso: python3 tests/ui/dividir.test.py"""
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
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, reduced_motion="reduce")
    await c.clock.set_fixed_time("2026-12-26T10:00:00")
    def resp(body, ct): return lambda r: r.fulfill(content_type=ct, body=body)
    await c.route("https://esm.sh/**", resp("export const createClient=()=>({});", "application/javascript"))
    await c.route("https://fonts.googleapis.com/**", resp("", "text/css"))
    await c.route("https://open.er-api.com/**", resp('{"result":"success","rates":{"USD":1,"BRL":5}}', "application/json"))
    return c

async def entrar(c, u="ana"):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"history.pushState({{interno:true}},'','/{h}?mock'); dispatchEvent(new CustomEvent('savia:rota'))"); await pg.wait_for_timeout(600)
async def dados(pg):
    await pg.wait_for_timeout(1200)
    return await pg.evaluate("(() => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); return M.dados[M.sessao]; })()")
async def foto(pg, nome, sel=None, full=False):
    os.makedirs(CAP, exist_ok=True)
    await pg.evaluate("document.querySelectorAll('.toast').forEach(t => t.remove())")
    if sel: await pg.locator(sel).first.screenshot(path=f"{CAP}/{nome}.png")
    else: await pg.screenshot(path=f"{CAP}/{nome}.png", full_page=full)
caminho = lambda pg: pg.evaluate("location.pathname")
txt = lambda pg, sel: pg.locator(sel).first.inner_text()
pessoa = lambda d, nome: [p for p in d.get("pessoas", []) if p["nome"] == nome]
despesa = lambda d, nome: [x for x in d.get("despesasGrupo", []) if x["nome"] == nome]
sublinhados = "[...document.querySelectorAll('main a, main button')].filter(e => getComputedStyle(e).textDecorationLine.includes('underline') && !e.closest('p')).map(e => e.textContent.trim())"

async def novo_contato(pg, nome):
    await ir(pg, "dividir/pessoas"); await pg.click("#dvc-abrir"); await pg.wait_for_timeout(250)
    await pg.fill("#dvc-nome", nome); await pg.click("#dv-contato button[type=submit]"); await pg.wait_for_timeout(600)

async def lancar(pg, valor, nome, pagou=None, sem=(), data=None, valores=None):
    await pg.click("[data-dv-add]"); await pg.wait_for_timeout(300)
    await pg.fill("#dv-fd input[name=total]", valor); await pg.fill("#dv-fd input[name=nome]", nome)
    if pagou: await pg.select_option("#dv-fd select[name=pagou]", pagou)
    for p in sem: await pg.click(f"#dv-fd .fd-com label.cg-chip:has(input[value='{p}'])")
    if valores:
        await pg.click("#dv-fd label.fd-seg:has(input[value=valores])")
        for p, v in valores.items(): await pg.fill(f"#dv-fd input[name='parte-{p}']", v)
    if data: await pg.fill("#dv-fd input[name=data]", data)
    await pg.wait_for_timeout(120)
    aviso = await txt(pg, "#dv-fd .fd-aviso") if await pg.locator("#dv-fd .fd-aviso").count() else ""
    await pg.click("#dv-fd button[type=submit]"); await pg.wait_for_timeout(500)
    return aviso

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8793"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8793", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c)

            print("\n== 1. Início: cabeçalho, abas e resumo ==")
            await ir(pg, "dividir")
            check(await pg.locator(".ph-detalhe .ph-voltar").count() == 1 and await txt(pg, ".ph-detalhe h1") == "Dividir", "cabeçalho com seta de voltar e título")
            check(await pg.locator(".cn-voltar").count() == 0 and "← Dividir" not in await txt(pg, "main"), "sem o link roxo '← Dividir'")
            check([x.strip() for x in await pg.locator(".dv-abas a").all_inner_texts()] == ["Grupos", "Pessoas", "Atividades"] and await pg.locator(".dv-abas a.on").inner_text() == "Grupos", "abas Grupos, Pessoas, Atividades (Grupos por padrão)")
            check(await pg.locator(".perfil-topo").count() == 1, "perfil continua no canto")

            print("\n== 2. Contatos e voltar ==")
            for n in ["Pessoa B", "Pessoa C", "Pessoa D"]: await novo_contato(pg, n)
            d = await dados(pg); ids = {n: pessoa(d, n)[0]["id"] for n in ["Pessoa B", "Pessoa C", "Pessoa D"]}
            check(await caminho(pg) == f"/dividir/p-{ids['Pessoa D']}" and await txt(pg, ".ph-detalhe h1") == "Pessoa D", "contato novo abre a página dele com o nome no título")
            n0 = await pg.evaluate("history.length")
            await pg.click(".ph-voltar"); await pg.wait_for_timeout(500)
            check(await caminho(pg) == "/dividir/pessoas" and await pg.evaluate("history.length") == n0, "voltar usa o histórico (não empilha)")

            print("\n== 3. Grupo de viagem ==")
            await ir(pg, "dividir"); await pg.click("#cg-nova"); await pg.wait_for_timeout(300)
            await pg.fill("#cgn-nome", "Viagem Teste"); await pg.click("#cg-sh-nova label.cg-ic-op:has(input[value=praia])")
            await pg.click("#cg-sh-nova label.cg-chip:has-text('Pessoa B')")
            await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(600)
            d = await dados(pg); g = [x for x in d["grupos"] if x["nome"] == "Viagem Teste"][0]; gid = g["id"]
            check(g["icone"] == "praia" and g["participantes"] == [ids["Pessoa B"]], "grupo criado com ícone e participante")
            check(await caminho(pg) == f"/dividir/g-{gid}" and await txt(pg, ".ph-detalhe h1") == "Viagem Teste" and await pg.locator("#cg-ajustes").count() == 1, "página do grupo: título = nome, com ajustes")

            print("\n== 4. Cadastro rápido ==")
            await pg.click("[data-dv-add]"); await pg.wait_for_timeout(300)
            f = "#dv-fd"
            check(await pg.locator(f"{f} select[name=pagou]").input_value() == "eu" and await pg.locator(f"{f} input[name=entre]:checked").count() == 2 and await pg.locator(f"{f} input[name=divisao][value=igual]").is_checked(), "padrões: eu paguei, todos do grupo, igualmente")
            check(await pg.locator(f"{f} input[name=data]").input_value() == "2026-12-26" and "USD" in await txt(pg, f"{f} .fd-meta"), "padrões: hoje e moeda da carteira")
            check(await pg.evaluate("document.activeElement && document.activeElement.name") == "total", "foco no valor")
            check(not await pg.locator(f"{f} .fd-mais").get_attribute("open") and await pg.locator(f"{f} .fd-mais textarea").is_hidden(), "detalhes extras recolhidos")
            await pg.fill(f"{f} input[name=total]", "41"); await pg.fill(f"{f} input[name=nome]", "Uber aeroporto"); await pg.wait_for_timeout(120)
            check("Te devem $20,50" in await txt(pg, f"{f} .fd-aviso") and "$20,50" in await txt(pg, f"{f} .fd-partes"), "prévia ao vivo: partes e quem deve")
            await foto(pg, "05_cadastro_390", "#dv-sh-form")
            await pg.click(f"{f} button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); u = despesa(d, "Uber aeroporto")
            check(len(u) == 1 and u[0]["total"] == 41 and u[0]["pagou"] == "eu" and u[0]["entre"] == ["eu", ids["Pessoa B"]], "despesa simples: só valor e descrição")
            av = await lancar(pg, "249", "Voo", pagou=ids["Pessoa B"], sem=[ids["Pessoa B"]])
            check("Você deve $249,00 para Pessoa B" in av, f"integral: a outra pessoa pagou tudo por mim ({av})")
            await lancar(pg, "9", "Cerveja", pagou=ids["Pessoa B"])
            await lancar(pg, "26", "McDonald's", pagou=ids["Pessoa B"], data="2026-12-21")
            t = await txt(pg, ".cg-topo")
            check("Você deve a Pessoa B" in t and "$246,00" in await txt(pg, ".cg-valor"), f"saldo em destaque: você deve a Pessoa B $246,00")
            mini = " ".join((await txt(pg, ".cg-mini")).split())
            check("Total do grupo $325,00" in mini and "Minha parte $287,00" in mini and "Eu paguei $41,00" in mini, f"total, minha parte e quanto paguei ({mini})")
            dias = await pg.locator(".dv-dia").all_inner_texts()
            check([x.upper() for x in dias] == ["26 DE DEZEMBRO", "21 DE DEZEMBRO"], f"histórico agrupado por data ({dias})")
            voo = " ".join((await pg.locator(".dv-mov", has_text="Voo").inner_text()).split())
            check("$249,00 · Pessoa B pagou" in voo and "você deve" in voo, f"linha: total e quem pagou à esquerda, meu valor e responsabilidade à direita ({voo})")
            check(await pg.evaluate(sublinhados) == [], "sem links sublinhados como botão")
            await foto(pg, "04_grupo_viagem_390", full=True)
            await ir(pg, "dividir")
            check("$246,00" in await txt(pg, ".dv-topo2 .dv-t"), "resumo do início inclui o grupo (não mostra $0,00)")

            print("\n== 5. Detalhes e edição ==")
            await pg.click(".cg-item"); await pg.wait_for_timeout(500)
            await pg.locator(".dv-mov", has_text="Uber aeroporto").locator(".dv-mov-abrir").click(); await pg.wait_for_timeout(300)
            det = await txt(pg, "#dv-sh-det")
            check("$41,00" in det and "Te devem $20,50" in det and "Pessoa B" in det and "Igualmente entre 2" in det, "detalhes: total, efeito, partes e divisão")
            await foto(pg, "06_detalhes_390", "#dv-sh-det")
            await pg.click("#dv-sh-det [data-det-editar]"); await pg.wait_for_timeout(300)
            check(await pg.locator(f"{f} input[name=total]").input_value() == "41.00" and await pg.locator(f"{f} input[name=nome]").input_value() == "Uber aeroporto", "editar abre com os dados")
            await pg.fill(f"{f} input[name=total]", "50"); await pg.wait_for_timeout(100)
            await foto(pg, "07_edicao_390", "#dv-sh-form")
            await pg.click(f"{f} button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); u2 = despesa(d, "Uber aeroporto")
            check(len(u2) == 1 and u2[0]["id"] == u[0]["id"] and u2[0]["total"] == 50 and u2[0].get("editadoEm"), "edição preserva o id")
            check("$241,50" in await txt(pg, ".cg-valor"), "saldo recalculado ($241,50)")

            print("\n== 6. Deslizar, excluir e desfazer ==")
            linha = pg.locator(".dv-mov", has_text="Cerveja").locator(".dz-frente")
            bb = await linha.bounding_box()
            await pg.mouse.move(bb["x"] + bb["width"] - 20, bb["y"] + bb["height"] / 2); await pg.mouse.down()
            await pg.mouse.move(bb["x"] + 40, bb["y"] + bb["height"] / 2, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(300)
            check("aberta" in (await pg.locator(".dv-mov", has_text="Cerveja").get_attribute("class")), "deslizar para a esquerda mostra as ações")
            await foto(pg, "11_deslizar_390", ".dv-hist")
            ordem = [x["id"] for x in (await dados(pg))["despesasGrupo"]]
            cid = despesa(await dados(pg), "Cerveja")[0]["id"]
            await pg.locator(".dv-mov", has_text="Cerveja").locator(".dz-excluir").click(); await pg.wait_for_timeout(400)
            check(not despesa(await dados(pg), "Cerveja") and "Desfazer" in await txt(pg, ".toast"), "excluir avisa com Desfazer")
            await pg.click(".toast-acao"); await pg.wait_for_timeout(500)
            check([x["id"] for x in (await dados(pg))["despesasGrupo"]] == ordem and despesa(await dados(pg), "Cerveja")[0]["id"] == cid, "desfazer volta com o mesmo id e no mesmo lugar")

            print("\n== 7. Acertar ==")
            await pg.click("#cg-acertar"); await pg.wait_for_timeout(300)
            check(await pg.locator("#cgac-valor").input_value() in ("241.5", "241.50") and "Eu → Pessoa B" in await txt(pg, "#cg-sh-acertar"), "acerto já vem com quem paga quem e o valor")
            await pg.fill("#cgac-valor", "100"); await foto(pg, "08_acerto_390", "#cg-sh-acertar")
            await pg.click("#cg-form-acertar button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg)
            check(any(a["valor"] == 100 and a["de"] == "eu" and a["para"] == ids["Pessoa B"] for a in d.get("acertosGrupo", [])) and "$141,50" in await txt(pg, ".cg-valor"), "acerto parcial: saldo cai para $141,50")
            await pg.click("[data-cg-aba=saldos]"); await pg.wait_for_timeout(300)
            sal = " ".join((await txt(pg, ".cg-saldos")).split())
            check("Eu pagou $50,00 · consumiu $291,50" in sal and "Pessoa B pagou $284,00 · consumiu $42,50" in sal, f"Saldos: quanto pagou e consumiu ({sal})")
            await foto(pg, "09_grupo_saldos_390", full=True)
            await pg.click("[data-cg-aba=resumo]"); await pg.wait_for_timeout(300)
            check("Falta eu pagar" in await txt(pg, "#cg-painel") and "Por categoria" in await txt(pg, "#cg-painel"), "Resumo do grupo")
            await pg.click("[data-cg-aba=despesas]"); await pg.wait_for_timeout(200)

            print("\n== 8. Ajustes do grupo ==")
            await pg.click("#cg-ajustes"); await pg.wait_for_timeout(300)
            check(await pg.locator("[data-cg-rmgrupo]").count() == 0 and "não pode ser apagado" in await txt(pg, "#cg-sh-ajustes"), "grupo com histórico não pode ser apagado")
            await pg.fill("#cga-nome", "Viagem LA Teste"); await pg.click("#cg-sh-ajustes label.cg-ic-op:has(input[value=viagem])"); await pg.click("#cg-form-ajustes button[type=submit]"); await pg.wait_for_timeout(400)
            await pg.select_option("#cgp-quem", ids["Pessoa C"]); await pg.click("#cg-form-part button[type=submit]"); await pg.wait_for_timeout(400)
            d = await dados(pg); g = [x for x in d["grupos"] if x["id"] == gid][0]
            check(g["nome"] == "Viagem LA Teste" and g["icone"] == "viagem" and ids["Pessoa C"] in g["participantes"], "renomear, trocar ícone e adicionar participante")
            await pg.locator(f"[data-cg-rmpart='{ids['Pessoa C']}']").click(); await pg.wait_for_timeout(400)
            check(ids["Pessoa C"] not in [x for x in (await dados(pg))["grupos"] if x["id"] == gid][0]["participantes"], "participante sem despesas sai")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

            print("\n== 9. Outros grupos e ordem ==")
            await ir(pg, "dividir"); await pg.click("#cg-nova"); await pg.wait_for_timeout(300)
            await pg.fill("#cgn-nome", "Casa Teste"); await pg.click("#cg-sh-nova label.cg-ic-op:has(input[value=casa])"); await pg.click("#cg-sh-nova label.cg-chip:has-text('Pessoa D')")
            await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(600)
            await lancar(pg, "100", "Mercado")
            await ir(pg, "dividir"); await pg.click("#cg-nova"); await pg.wait_for_timeout(300)
            await pg.fill("#cgn-nome", "Miami Teste"); await pg.click("#cg-sh-nova label.cg-ic-op:has(input[value=viagem])"); await pg.click("#cg-sh-nova label.cg-chip:has-text('Pessoa C')")
            await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(600)
            await lancar(pg, "40", "Jantar Miami")
            await pg.click("#cg-acertar"); await pg.wait_for_timeout(300); await pg.click("#cg-form-acertar button[type=submit]"); await pg.wait_for_timeout(500)
            check("Tudo acertado" in await txt(pg, ".cg-topo"), "grupo quitado mostra Tudo acertado")
            await ir(pg, "dividir")
            nomes = [x.split("\n")[0] for x in await pg.locator(".cg-item .cg-txt").all_inner_texts()]
            check(nomes[-1] == "Miami Teste" and "Tudo acertado" in await pg.locator(".cg-item").last.inner_text(), f"quitados no fim ({nomes})")
            tt = " ".join((await txt(pg, ".dv-topo2")).split())
            check("Você deve $141,50" in tt and "Te devem $50,00" in tt, f"resumo por grupo e pessoa, sem compensar entre eles ({tt})")
            await foto(pg, "01_inicio_grupos_390", full=True)

            print("\n== 10. Pessoa ==")
            await ir(pg, "dividir/pessoas")
            check(await pg.locator(".cg-item", has_text="Pessoa B").count() == 1 and "também em Viagem LA Teste" in await pg.locator(".cg-item", has_text="Pessoa B").inner_text(), "Pessoas: grupos em comum ao lado")
            await foto(pg, "02_pessoas_390", full=True)
            await pg.locator(".cg-item", has_text="Pessoa B").click(); await pg.wait_for_timeout(500)
            check(await txt(pg, ".ph-detalhe h1") == "Pessoa B" and "Viagem LA Teste" in await txt(pg, ".pc-grupos"), "página da pessoa: título e grupos em comum")
            av = await lancar(pg, "60", "Jantar")
            check("Pessoa B te deve $30,00" in av, f"cadastro com pessoa: prévia ({av})")
            dv = [x for x in (await dados(pg)).get("dividasP", []) if x["nome"] == "Jantar"]
            check(len(dv) == 1 and dv[0]["tipo"] == "me_deve" and dv[0]["valor"] == 30 and dv[0]["total"] == 60, "salvo como dívida com o detalhe")
            await pg.locator(".dv-mov", has_text="Jantar").locator(".dv-mov-abrir").click(); await pg.wait_for_timeout(300)
            await pg.click("#dv-sh-det [data-det-editar]"); await pg.wait_for_timeout(300)
            await pg.fill(f"{f} input[name=total]", "60"); await pg.click(f"{f} label.fd-seg:has(input[value=valores])")
            await pg.fill(f"{f} input[name='parte-eu']", "40"); await pg.fill(f"{f} input[name='parte-outra']", "20"); await pg.wait_for_timeout(100)
            await pg.click(f"{f} button[type=submit]"); await pg.wait_for_timeout(500)
            dv2 = [x for x in (await dados(pg)).get("dividasP", []) if x["nome"] == "Jantar"]
            check(len(dv2) == 1 and dv2[0]["id"] == dv[0]["id"] and dv2[0]["valor"] == 20 and dv2[0]["divisao"] == "exato", "editar com pessoa: valores, mesmo id")
            await foto(pg, "10_pessoa_390", full=True)
            await pg.click("[data-dv-abrir^='pcAjustes']"); await pg.wait_for_timeout(300)
            check("Editar contato" in await txt(pg, "#dv-sh-pc"), "ajustes do contato no ⚙")
            await pg.locator("#dv-sh-pc [data-dv-rmpessoa]").click(); await pg.wait_for_timeout(300)
            check(len(pessoa(await dados(pg), "Pessoa B")) == 1 and "Remova esses registros" in await txt(pg, ".toast"), "contato com histórico não é removido")
            await pg.keyboard.press("Escape")

            print("\n== 11. Atividades ==")
            await ir(pg, "dividir/atividades")
            at = await txt(pg, ".dv-hist")
            check(all(x in at for x in ["Uber aeroporto", "Voo", "Mercado", "Jantar", "Acerto"]), "despesas e acertos de grupos e pessoas")
            await foto(pg, "03_atividades_390", full=True)
            await pg.locator(".dv-mov", has_text="Voo").locator(".dv-mov-abrir").click(); await pg.wait_for_timeout(300)
            check("Voo" in await txt(pg, "#dv-sh-det"), "tocar abre os detalhes")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)

            print("\n== 12. Rotas antigas, rolagem e link direto ==")
            for r, tit in [("dividir/contas", "Contas que se repetem"), ("dividir/receber", "A receber")]:
                await ir(pg, r)
                check(await txt(pg, ".ph-detalhe h1") == tit and await pg.locator(".ph-voltar").count() == 1, f"{r}: continua abrindo, com voltar")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            c = await contexto(b, 390, 560); pg = await entrar(c)
            await ir(pg, "dividir")
            # rolagem: dados da sessão anterior não existem aqui (outra sessão), então cria grupos rápidos
            for i in range(6):
                await pg.click("#cg-nova"); await pg.wait_for_timeout(200); await pg.fill("#cgn-nome", f"Grupo {i}"); await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(400)
                await pg.click(".ph-voltar"); await pg.wait_for_timeout(400)
            await pg.evaluate("scrollTo(0, 300)"); await pg.wait_for_timeout(200); y0 = await pg.evaluate("scrollY")
            await pg.locator(".cg-item").nth(5).click(); await pg.wait_for_timeout(500)
            await pg.go_back(); await pg.wait_for_timeout(700)
            y1 = await pg.evaluate("scrollY")
            check(y0 > 100 and abs(y1 - y0) < 30, f"voltar restaura a posição da lista ({y0} → {y1})")
            gid2 = (await pg.locator(".cg-item").first.get_attribute("href")).split("/")[-1]
            pg2 = await c.new_page(); await pg2.goto(f"http://127.0.0.1:8793/dividir/{gid2}?mock"); await pg2.wait_for_timeout(1500)
            n0 = await pg2.evaluate("history.length")
            await pg2.click(".ph-voltar"); await pg2.wait_for_timeout(600)
            check(await caminho(pg2) == "/dividir" and await pg2.evaluate("history.length") == n0, "link direto: voltar vai para Dividir sem empilhar")
            await c.close()

            print("\n== 13. Larguras ==")
            for w, h in [(320, 700), (375, 812), (430, 932), (1280, 900)]:
                c = await contexto(b, w, h); pg = await entrar(c)
                await ir(pg, "dividir")
                await pg.click("#cg-nova"); await pg.wait_for_timeout(250); await pg.fill("#cgn-nome", "Viagem Teste"); await pg.click("#cg-sh-nova label.cg-ic-op:has(input[value=praia])")
                if await pg.locator("#cg-sh-nova label.cg-chip").count(): await pg.locator("#cg-sh-nova label.cg-chip").first.click()
                await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(500)
                await lancar(pg, "249", "Voo de volta para casa com escala")
                await lancar(pg, "41", "Uber")
                largo = lambda: pg.evaluate("document.documentElement.scrollWidth")
                ruim = await largo() > w + 1
                await foto(pg, f"04_grupo_{w}", full=True)
                await pg.click("[data-dv-add]"); await pg.wait_for_timeout(300)
                ruim2 = await largo() > w + 1
                await foto(pg, f"05_cadastro_{w}")
                await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
                await ir(pg, "dividir"); ruim3 = await largo() > w + 1
                await foto(pg, f"01_inicio_{w}", full=True)
                val_quebra = await pg.evaluate("[...document.querySelectorAll('.cg-st b, .dv-t b')].some(e => e.getClientRects().length > 1)")
                check(not (ruim or ruim2 or ruim3) and not val_quebra and not pg.erros, f"{w}px: sem rolagem horizontal, valores sem quebrar, sem erros {pg.erros[:1]}")
                await c.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
