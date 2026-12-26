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
    if not await pg.locator("#dvc-abrir").count(): await ir(pg, "dividir")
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
            url = await pg.evaluate("location.pathname")
            check(url == f"/dividir/p-{ct[0]['id']}" and "só na minha agenda" in await pg.locator(".cn-topo").inner_text(), f"abre a carteira nossa ({url})")
            check("Vocês estão em dia" in await pg.locator(".cn-topo").inner_text() and await pg.locator("#cn-despesa").is_visible(), "carteira vazia: em dia, com + Despesa")
            await foto(pg, "03_carteira_vazia")
            await pg.click(".cn-voltar"); await pg.wait_for_timeout(500)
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
            await pg.locator(".dv-p", has_text="@contato-teste").locator(".dv-p-info").click(); await pg.wait_for_timeout(500)
            check(await pg.locator(".cn-topo").is_visible(), "tocar no nome abre a carteira")
            await pg.click("[data-dv-ct-edit]"); await pg.wait_for_timeout(300)
            await pg.locator("[data-dv-ct-form] input[name=email]").fill("teste@exemplo.com")
            await pg.click("[data-dv-ct-form] button[type=submit]"); await pg.wait_for_timeout(500)
            check(contato(await dados(pg), "@contato-teste")[0].get("email") == "teste@exemplo.com" and "teste@exemplo.com" in await pg.locator("main").inner_text(), "e-mail adicionado depois")

            print("\n== 5. Carteira nossa: despesas ==")
            async def despesa(nome, total, pagou="eu", como="meio", minha=None):
                await pg.click("#cn-despesa"); await pg.wait_for_timeout(300)
                await pg.fill("#cnf-nome", nome); await pg.fill("#cnf-total", total)
                await pg.click(f"#cn-form label:has(input[name=pagou][value={pagou}])"); await pg.click(f"#cn-form label:has(input[name=divisao][value={como}])")
                if minha is not None: await pg.fill("#cnf-minha", minha)
                await pg.wait_for_timeout(100); txt = await pg.locator("#cnf-saldo").inner_text()
                await pg.click("#cn-form button[type=submit]"); await pg.wait_for_timeout(500)
                return txt
            t = await despesa("TESTE-UBER2", "40.21")
            check("me deve $20,11" in t, f"prévia: me deve 20,11 ({t})")
            check("te deve" in (await pg.locator(".cn-saldo").inner_text()).lower() and "$20,11" in await pg.locator(".cn-saldo").inner_text(), "saldo: te deve 20,11")
            await pg.click("#cn-despesa"); await pg.wait_for_timeout(300)
            await pg.click("#cn-form label:has(input[name=divisao][value=exato])"); await pg.wait_for_timeout(100)
            check(await pg.locator("#cnf-minha").is_visible(), "Valores: mostra Minha parte")
            await foto(pg, "06_despesa", "#dv-sh-despesa")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            t = await despesa("TESTE-PASSAGEM", "249", pagou="outra", como="tudo")
            check("Eu devo $249,00" in t, f"prévia: eu devo 249 ({t})")
            s_txt = await pg.locator(".cn-saldo").inner_text()
            check("Você deve" in s_txt and "$228,89" in s_txt, f"saldo: você deve 228,89 ({s_txt.strip()})")
            t = await despesa("TESTE-JANTAR", "40", pagou="eu", como="exato", minha="30")
            check("me deve $10,00" in t, "valores exatos: me deve 10")
            lista = await pg.locator(".cn-movs").inner_text()
            check("TESTE-PASSAGEM" in lista and "pagou · minha parte $249,00" in lista and "Total $40,21 · eu paguei · minha parte $20,10" in lista, "lista mostra total, quem pagou e minha parte")
            d = await dados(pg); pid = contato(d, "@contato-teste")[0]["id"]
            ps = [x for x in d.get("dividasP", []) if x["nome"] == "TESTE-PASSAGEM"]
            check(len(ps) == 1 and ps[0]["tipo"] == "eu_devo" and ps[0]["valor"] == 249 and ps[0]["total"] == 249 and ps[0]["pagou"] == "outra" and ps[0]["pessoa"] == pid, "passagem salva com o detalhe")
            await foto(pg, "07_carteira_390")
            await pg.click("[data-dv-abrir^='pagar']"); await pg.wait_for_timeout(300)
            check(await pg.locator("#dv-sh-pagar input[name=dir][value=paguei]").is_checked(), "Acertar abre em Paguei")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            await ir(pg, "dividir")
            check("Você deve $218,89" in await pg.locator(".dv-p", has_text="@contato-teste").inner_text(), "Acertos: você deve 218,89")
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

            print("\n== 7. Carteira em grupo ==")
            await ir(pg, "dividir")
            check(await pg.locator("#cg-nova").is_visible(), "Acertos: Minhas carteiras com Nova carteira")
            await pg.click("#cg-nova"); await pg.wait_for_timeout(300)
            await pg.fill("#cgn-nome", "TESTE-VIAGEM"); await pg.click("#cg-sh-nova label.cg-chip:has-text('@contato-teste')"); await pg.fill("#cgn-novos", "Pessoa Grupo")
            await foto(pg, "08_nova_carteira", "#cg-sh-nova")
            await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(600)
            d = await dados(pg); g = [x for x in d.get("grupos", []) if x["nome"] == "TESTE-VIAGEM"]
            pa, pg2 = contato(d, "@contato-teste")[0]["id"], contato(d, "Pessoa Grupo")
            check(len(g) == 1 and len(pg2) == 1 and g[0]["participantes"] == [pa, pg2[0]["id"]], "carteira criada com contato existente + pessoa nova")
            gid = g[0]["id"]
            check(await pg.evaluate("location.pathname") == f"/dividir/g-{gid}", "abre a carteira do grupo")
            async def desp_g(nome, total, pagou="eu", sem=()):
                await pg.click("#cg-despesa"); await pg.wait_for_timeout(300)
                await pg.fill("#cgd-nome", nome); await pg.fill("#cgd-total", total); await pg.select_option("#cgd-pagou", pagou)
                for x in sem: await pg.click(f"#cg-form-desp label.cg-chip:has(input[value='{x}'])")
                await pg.wait_for_timeout(100); t = await pg.locator("#cgd-prev").inner_text()
                await pg.click("#cg-form-desp button[type=submit]"); await pg.wait_for_timeout(500)
                return t
            t = await desp_g("TESTE-HOTEL", "300")
            check("Cada um: $100,00" in t, f"prévia igual entre 3 ({t})")
            await foto(pg, "09_grupo_despesa", ".cn-topo")
            t = await desp_g("TESTE-PASSAGEM-G", "249", pagou=pa, sem=(pa, pg2[0]["id"]))
            t = await desp_g("TESTE-LEMBRANCA", "30", sem=(pa, pg2[0]["id"]))
            check("Não divide" in t, "não dividir: só eu")
            res = await pg.locator(".cg-res").inner_text()
            check("$579,00" in res and "$379,00" in res, f"total 579 e minha parte 379 ({' '.join(res.split())})")
            trs = await pg.locator(".cg-trs").inner_text()
            check("Eu → @contato-teste $49,00" in " ".join(trs.split()) and "Pessoa Grupo → @contato-teste $100,00" in " ".join(trs.split()), f"quem paga quem ({' '.join(trs.split())})")
            await pg.click("#cg-addpart"); await pg.wait_for_timeout(300)
            await pg.select_option("#cgp-quem", ""); await pg.fill("#cgp-nome", "Pessoa Quarta"); await pg.click("#cg-form-part button[type=submit]"); await pg.wait_for_timeout(500)
            d = await dados(pg); g = [x for x in d["grupos"] if x["id"] == gid][0]
            check(len(g["participantes"]) == 3 and "Pessoa Quarta" in await pg.locator(".cg-membros").inner_text(), "participante entra depois")
            await pg.locator("[data-cg-rmpart]").last.click(); await pg.wait_for_timeout(400)
            check(len([x for x in (await dados(pg))["grupos"] if x["id"] == gid][0]["participantes"]) == 2, "participante sem despesa sai")
            btn = pg.locator("[data-cg-acertar]").first; await btn.click(); await pg.wait_for_timeout(100); await btn.click(); await pg.wait_for_timeout(500)
            check(len((await dados(pg)).get("acertosGrupo", [])) == 1 and await pg.locator("[data-cg-acertar]").count() == 1, "acerto registrado, sobra 1 transferência")
            await foto(pg, "10_grupo_390")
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
