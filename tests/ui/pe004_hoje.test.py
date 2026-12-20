"""PE-004.2 — Hoje (Disponível para usar), reserva por banco, três jeitos de pagar e deslizar.
Modo demonstração com @gabi (dados fictícios). Porta 8769. Capturas em /tmp/pe004hoje.
@gabi: Banco Azul 500 (reserva 50, aluguel 200 processando), Banco Norte 180 (Streaming 15 automático),
Conta Laranja 90 (saldo de 9 dias: fora), Poupança 1200 (guardado) → Disponível 250 + 165 = 415."""
import asyncio, os, subprocess, sys, json
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = "http://127.0.0.1:8769"
CAP = "/tmp/pe004hoje"
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, has_touch=w < 500)
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1600}}'))
    return c

async def entrar(c, u="gabi"):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(BASE + "/?mock"); await pg.wait_for_timeout(900)
    await pg.click("#demo-restaurar") if await pg.locator("#demo-restaurar").count() else None
    await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", "demo1234"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def txt(pg, sel):
    # com mais de uma moeda o app usa o código (USD 1,00); o teste compara no formato curto
    return (await pg.locator(sel).first.inner_text()).replace("USD\u00a0", "$").replace("USD ", "$")
async def disp(pg): return (await txt(pg, "#disp-val")).strip()

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8769"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8769", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1); os.makedirs(CAP, exist_ok=True)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

            print("\n== 1. Topo do Hoje ==")
            c = await contexto(b); pg = await entrar(c)
            check(pg.url.split("?")[0].endswith("/hoje"), "abre no Hoje")
            check(await disp(pg) == "$415,00", f"Disponível para usar = 250 (Azul) + 165 (Norte) ({await disp(pg)})")
            hero = await txt(pg, ".disp-hero")
            check("Nos bancos" in hero and "$680,00" in hero, "Nos bancos = 500 + 180 (só saldos seguros)")
            check("Ainda vai sair" in hero and "$200,00" in hero, "Ainda vai sair: o aluguel processando")
            check("Protegido" in hero and "$65,00" in hero and "reserva" in hero and "automáticos" in hero, "Protegido: reserva 50 + Streaming automático 15")
            check("Conta Laranja" in hero and "desatualizado" in hero, "conta com saldo velho fica fora e avisada (sem falsa segurança)")
            check("Poupança Verde" in hero and "Guardado" in hero, "poupança aparece como guardado, fora do disponível")
            m = await txt(pg, "main")
            check(m.index("Disponível para usar") < m.index("Entrada") < m.index("Próximo recebimento"), "ordem: disponível, ações rápidas, … próximo recebimento")
            prox = await txt(pg, ".prox-receb")
            check("previsto" in prox and "$1.550,00" in prox, "próximo recebimento é previsto e não soma ao disponível")
            check([x.strip() for x in await pg.locator(".acoes-rapidas .acao-r").all_inner_texts()] == ["Entrada", "Gasto", "Pagamento"], "ações rápidas: Entrada, Gasto, Pagamento")
            urg = await txt(pg, ".urg-card")
            check("Condomínio de dezembro" in urg and "Atrasada" in urg, "Para resolver agora mostra a atrasada")
            await pg.screenshot(path=f"{CAP}/01_hoje_390.png", full_page=True)

            print("\n== 2. Deslizar: revela, não executa ==")
            linha = pg.locator(".dz-linha").first
            antes = await pg.evaluate(f"JSON.stringify({MEU}.pagos)")
            await linha.evaluate("l=>l.scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
            bx = await linha.bounding_box()
            y = bx["y"] + bx["height"] / 2
            await pg.mouse.move(bx["x"] + bx["width"] - 90, y); await pg.mouse.down()
            for k in range(1, 9): await pg.mouse.move(bx["x"] + bx["width"] - 90 - k * 25, y + k)
            await pg.mouse.up(); await pg.wait_for_timeout(300)
            check(await linha.evaluate("l=>l.classList.contains('aberta')"), "deslizar para a esquerda revela as ações")
            check(await pg.evaluate(f"JSON.stringify({MEU}.pagos)") == antes, "deslizar não registrou nada")
            await pg.screenshot(path=f"{CAP}/02_deslizar_390.png")
            await pg.mouse.click(5, 5); await pg.wait_for_timeout(200)
            check(not await linha.evaluate("l=>l.classList.contains('aberta')"), "tocar fora fecha")
            # movimento vertical (rolagem) não abre
            await pg.mouse.move(bx["x"] + 150, y); await pg.mouse.down()
            for k in range(1, 9): await pg.mouse.move(bx["x"] + 150 - k * 3, y - k * 20)
            await pg.mouse.up(); await pg.wait_for_timeout(200)
            check(not await linha.evaluate("l=>l.classList.contains('aberta')"), "rolar na vertical não abre as ações")
            # alternativa sem gesto: botão ⋯ pelo teclado
            await linha.locator("[data-dz-abrir]").focus(); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(200)
            check(await linha.evaluate("l=>l.classList.contains('aberta')") and await pg.evaluate("document.activeElement.textContent.trim()") == "Pagar", "⋯ pelo teclado abre e leva o foco para Pagar")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(150)
            check(not await linha.evaluate("l=>l.classList.contains('aberta')"), "Esc fecha")

            print("\n== 3. Pagamento sem saldo suficiente (aviso, não bloqueio) ==")
            await linha.locator("[data-dz-abrir]").click(); await pg.locator("[data-urg-pagar]").first.click(); await pg.wait_for_timeout(500)
            check(await pg.locator("#pay-sheet").count() == 1, "Pagar abre a folha de pagamento")
            modos = await pg.locator("#pay-sheet .pg-modo b").all_inner_texts()
            check(modos == ["Paguei agora", "Já tinha pago", "Ainda vai sair do banco"], f"três opções ({modos})")
            if await pg.locator("#pg-banco").count(): await pg.select_option("#pg-banco", "norte"); await pg.wait_for_timeout(200)
            imp = await txt(pg, "#pg-impacto")
            check("pode deixar o Banco Norte sem saldo" in imp and "$624,37" in imp, f"sem saldo: avisa e diz quanto falta ({imp})")
            check((await txt(pg, "#pg-ok")).strip() == "Registrar mesmo assim", "pode seguir conscientemente")
            await pg.select_option("#pg-banco", "laranja"); await pg.wait_for_timeout(200)
            check("desatualizado" in await txt(pg, "#pg-impacto"), "conta com saldo velho: não promete quanto sobra")
            await pg.screenshot(path=f"{CAP}/03_sem_saldo_390.png")
            await pg.click("#pg-cancel"); await pg.wait_for_timeout(300)

            print("\n== 4. Paguei agora (impacto na conta usada) ==")
            await pg.click("#ar-pagamento"); await pg.wait_for_timeout(300)
            await pg.locator("#esc-sheet [data-esc-pagar]", has_text="Internet").click(); await pg.wait_for_timeout(400)
            await pg.select_option("#pg-banco", "azul"); await pg.wait_for_timeout(200)
            check("Depois deste pagamento, você terá $210,00 disponíveis no Banco Azul" in await txt(pg, "#pg-impacto"), "impacto: 250 − 40 no Banco Azul")
            await pg.screenshot(path=f"{CAP}/04_paguei_agora_390.png")
            await pg.click("#pg-ok"); await pg.wait_for_timeout(700)
            check(await disp(pg) == "$375,00", f"Disponível baixa 40 ({await disp(pg)})")

            print("\n== 5. Já tinha pago (caso AT&T) ==")
            await pg.click("#ar-pagamento"); await pg.wait_for_timeout(300)
            await pg.locator("#esc-sheet [data-esc-pagar]", has_text="Celular").click(); await pg.wait_for_timeout(400)
            await pg.locator("#pay-sheet .pg-modo", has_text="Já tinha pago").click(); await pg.wait_for_timeout(200)
            await pg.fill("#pg-data", "2026-12-02"); await pg.dispatch_event("#pg-data", "change"); await pg.wait_for_timeout(200)
            imp = await txt(pg, "#pay-sheet")
            check("sem tirar do dinheiro deste ciclo" in imp and "Paguei em" in imp, "explica que não sai deste ciclo")
            await pg.screenshot(path=f"{CAP}/05_ja_tinha_pago_390.png")
            await pg.click("#pg-ok"); await pg.wait_for_timeout(700)
            check(await disp(pg) == "$375,00", "Disponível não muda: o dinheiro saiu antes")
            reg = await pg.evaluate(f"(()=>{{const m={MEU}; return Object.values(m.pagos).map(s=>s.celular).filter(Boolean)[0]}})()")
            check(reg and reg.get("anterior") is True and reg.get("data") == "2026-12-02" and reg.get("registradoEm"), "registro: anterior, data do pagamento e data do registro separadas")

            print("\n== 6. Ainda vai sair do banco ==")
            await pg.click("#ar-pagamento"); await pg.wait_for_timeout(300)
            await pg.locator("#esc-sheet [data-esc-pagar]", has_text="Passeador").click(); await pg.wait_for_timeout(400)
            await pg.locator("#pay-sheet .pg-modo", has_text="Ainda vai sair do banco").click(); await pg.wait_for_timeout(200)
            await pg.select_option("#pg-banco", "norte"); await pg.wait_for_timeout(200)
            check("Fica protegido no Banco Norte" in await txt(pg, "#pg-impacto") and await pg.locator("#pg-data").evaluate("e=>e.closest('.field').hidden"), "protege na conta e não pede data")
            await pg.click("#pg-ok"); await pg.wait_for_timeout(700)
            check(await disp(pg) == "$237,51", f"Disponível baixa 137,49 ({await disp(pg)})")
            check("$337,49" in await txt(pg, ".disp-hero"), "Ainda vai sair = 200 + 137,49")

            print("\n== 7. Reserva por banco ==")
            await pg.goto(BASE + "/contas/banco:norte?mock"); await pg.wait_for_timeout(1200)
            prot = await txt(pg, ".prot-card")
            check("Disponível para usar nesta conta" in prot and "Débitos automáticos" in prot, "a conta mostra o disponível dela e o que protege")
            await pg.fill("#rs-norte", "20"); await pg.click(".reserva-form button[type=submit]"); await pg.wait_for_timeout(600)
            check("Reserva de segurança" in await txt(pg, ".prot-card"), "reserva salva aparece na conta")
            await pg.screenshot(path=f"{CAP}/07_reserva_banco_390.png", full_page=True)
            await pg.goto(BASE + "/hoje?mock"); await pg.wait_for_timeout(1200)
            check(await disp(pg) == "$217,51", f"Disponível desconta a reserva nova ({await disp(pg)})")
            await pg.reload(); await pg.wait_for_timeout(1500)
            check(await disp(pg) == "$217,51", "persiste depois de recarregar")
            check(not pg.erros, f"sem erros {pg.erros[:2]}")
            await c.close()

            print("\n== 8. Tamanhos ==")
            for w, h in [(320, 700), (430, 932), (1280, 860)]:
                c = await contexto(b, w, h); pg = await entrar(c)
                sw = await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
                check(not sw, f"{w}px: sem rolagem horizontal")
                quebra = await pg.evaluate("[...document.querySelectorAll('.disp-val, .disp-linhas dd, .dz-val, .prox-receb > b')].some(e=>e.getClientRects().length>1)")
                check(not quebra, f"{w}px: valores sem quebrar linha")
                await pg.screenshot(path=f"{CAP}/08_hoje_{w}.png", full_page=w > 500)
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
