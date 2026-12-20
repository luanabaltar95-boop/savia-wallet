"""Product Experience 003 na Hoje (modo demonstração, dados fictícios). Servidor estático na porta 8766.
1. Precisa de atenção recolhida: contagem visível, valores escondidos, urgentes visíveis fechada.
2. Organizar: tocar numa conta → escolher o destino (próximo ciclo), desfazer; trazer conta futura;
   substituir; arrastar para "próximo ciclo" (mouse); restaurar sugestões.
3. Pagamento processando → aparece como Processando, fora do livre; confirmar que saiu.
4. Pagamento devolvido (total e parcial), histórico preservado, obrigação volta no próximo ciclo.
5. Devolução numa semana fechada sem reabrir a semana.
6. 320 px, 390 px e desktop: sem rolagem horizontal e sem erros. Capturas em /tmp/pe003/.
Uso: python3 tests/ui/pe003.test.py"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
CAP = "/tmp/pe003"
ok = falhas = 0
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
    # Relógio fixo (sexta, dia de pagamento): o teste não pode depender do dia em que roda
    await c.clock.set_fixed_time("2026-12-11T10:00:00")
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

# Dados fictícios: uma conta que vence amanhã sem dinheiro (urgente) e pouco salário (gera atenção)
PREP = """()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); const a=d.dados.ana.config;
  const am=new Date(); am.setDate(am.getDate()+1);
  a.mensais=(a.mensais||[]).concat([{id:'urg-teste',nome:'Seguro do carro',valor:640,dia:am.getDate(),grupo:'contas'}]);
  (a.entradas||[]).forEach(e=>{ if(e.valor) e.valor=260; });
  localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}"""

async def entrar(c, u="ana"):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    await pg.evaluate(PREP)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(600)
async def foto(pg, nome, sel=None):
    os.makedirs(CAP, exist_ok=True)
    if sel: await pg.locator(sel).first.screenshot(path=f"{CAP}/{nome}.png")
    else: await pg.screenshot(path=f"{CAP}/{nome}.png", full_page=False)
async def toque_desfazer(pg):
    b = pg.locator(".toast .toast-acao")
    if await b.count(): await b.click(); await pg.wait_for_timeout(400); return True
    return False
nomes_plano = lambda pg: pg.evaluate("[...document.querySelectorAll('#sec-semana .ct-lista:not(.org-fora) .ct-nome')].map(x=>x.textContent)")

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

            print("\n== 1. Precisa de atenção recolhida ==")
            c = await contexto(b); pg = await entrar(c); await ir(pg, "hoje")
            at = pg.locator("#sec-atencao")
            check(await at.count() == 1 and await at.get_attribute("open") is None, "fechada por padrão")
            sumario = await pg.locator("#sec-atencao > summary").inner_text()
            check("para revisar" in sumario, "mostra quantos compromissos precisam de revisão")
            check(not await pg.locator("#sec-atencao .at-nums").first.is_visible(), "valores e alertas não ficam expostos")
            await at.evaluate("d=>{d.open=true; d.dispatchEvent(new Event('toggle'))}"); await pg.wait_for_timeout(200)
            urg = "Seguro do carro" in await pg.locator("#sec-atencao .at-itens").inner_text()
            await at.evaluate("d=>{d.open=false; d.dispatchEvent(new Event('toggle'))}"); await pg.wait_for_timeout(200)
            if urg: check("Seguro do carro" in sumario and "amanhã" in sumario, "urgente continua identificável com a seção fechada")
            await foto(pg, "01_atencao_fechada_390", "#sec-atencao")
            # Urgente com data fixa (o relógio do navegador em 11/12: a conta de 12/12 vence amanhã)
            cu = await contexto(b); await cu.clock.set_fixed_time("2026-12-11T10:00:00")
            pu = await entrar(cu); await ir(pu, "hoje")
            su = await pu.locator("#sec-atencao > summary").inner_text() if await pu.locator("#sec-atencao").count() else ""
            check(await pu.locator("#sec-atencao").get_attribute("open") is None and "amanhã" in su and await pu.locator("#sec-atencao.tem-urgente").count() == 1, "urgente identificável com a seção fechada (nome + 'vence amanhã')")
            await foto(pu, "01b_atencao_urgente_fechada_390", "#sec-atencao")
            await cu.close()
            await pg.click("#sec-atencao > summary"); await pg.wait_for_timeout(200)
            check(await pg.locator("#sec-atencao .at-nums").first.is_visible(), "abrir mostra os valores")
            await foto(pg, "02_atencao_aberta_390", "#sec-atencao")

            print("\n== 2. Organizar ==")
            await pg.click("#organizar"); await pg.wait_for_timeout(300)
            antes = await nomes_plano(pg)
            alvo = [n for n in antes if "Mercado" not in n and "Transporte" not in n][0] if [n for n in antes if "Mercado" not in n and "Transporte" not in n] else antes[0]
            await pg.locator("#sec-semana .ct-lista:not(.org-fora) .ct-linha", has_text=alvo).locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
            check(await pg.locator("#mv-sheet").count() == 1, "tocar numa conta no Organizar abre 'para onde vai'")
            await foto(pg, "03_mover_folha_390")
            check("data não muda" in await pg.locator("#mv-sheet").inner_text() or "vencimento muda" in await pg.locator("#mv-sheet").inner_text(), "avisa que o vencimento não muda")
            await pg.locator("#mv-sheet [data-mv^='ciclo:']").first.click(); await pg.wait_for_timeout(400)
            check(alvo not in await nomes_plano(pg), "próximo ciclo: saiu do plano")
            check(await pg.locator(".toast .toast-acao").count() == 1, "aviso com Desfazer")
            await toque_desfazer(pg)
            check(alvo in await nomes_plano(pg), "desfazer volta a conta para o plano")

            fut = pg.locator("#sec-semana .org-fora .ct-linha", has_text="Futura")
            if await fut.count():
                nome_f = await fut.first.locator(".ct-nome").inner_text()
                await fut.first.locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
                await pg.click("#mv-sheet [data-mv=trazer]"); await pg.wait_for_timeout(400)
                check(nome_f in await nomes_plano(pg), "trazer uma conta futura para o ciclo atual")
                ant = await pg.evaluate(f"Object.values({MEU}.antecipados||{{}}).map(m=>Object.values(m)).flat().length")
                check(ant == 1, "antecipação salva (vencimento original guardado no ciclo de origem)")
                await toque_desfazer(pg)
            else:
                check(False, "há contas futuras para trazer")

            await pg.locator("#sec-semana .ct-lista:not(.org-fora) .ct-linha", has_text=alvo).locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
            troca = pg.locator("#mv-sheet details.mv-trocar")
            if await troca.count():
                await troca.locator("summary").click(); await pg.wait_for_timeout(150)
                nova = (await troca.locator("[data-mv^='trocar:'] span").first.inner_text()).strip()
                await troca.locator("[data-mv^='trocar:']").first.click(); await pg.wait_for_timeout(400)
                lista = await nomes_plano(pg)
                check(alvo not in lista and nova in lista, "substituir: a escolhida entra, a outra vai para o próximo ciclo")
                await foto(pg, "04_organizar_depois_troca_390")
                await toque_desfazer(pg)
            else:
                check(False, "há contas para trocar")

            # Arrastar com o mouse até "próximo ciclo"
            linha = pg.locator("#sec-semana .ct-lista:not(.org-fora) .ct-linha", has_text=alvo)
            alca = linha.locator("[data-alca]")
            bb = await alca.bounding_box()
            await pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); await pg.mouse.down()
            await pg.mouse.move(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2 + 20, steps=4); await pg.wait_for_timeout(150)
            dest = pg.locator(".org-dest[data-destino=proximo]")
            await dest.scroll_into_view_if_needed(); await pg.wait_for_timeout(100)
            db = await dest.bounding_box()
            await pg.mouse.move(db["x"] + db["width"] / 2, db["y"] + db["height"] / 2, steps=8); await pg.wait_for_timeout(150)
            await foto(pg, "05_arrastando_para_proximo_390")
            await pg.mouse.up(); await pg.wait_for_timeout(400)
            check(alvo not in await nomes_plano(pg), "arrastar até 'próximo ciclo' move a conta")
            check(await pg.locator("#ordem-sugerida").count() == 1, "Restaurar sugestões disponível")
            await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(400)
            check(alvo in await nomes_plano(pg) and not await pg.evaluate(f"Object.keys({MEU}.adiados||{{}}).some(k=>Object.keys({MEU}.adiados[k]).length)"), "restaurar sugestões limpa minhas decisões")
            await pg.click("#organizar"); await pg.wait_for_timeout(300)

            print("\n== 3. Pagamento processando ==")
            caixas = pg.locator("#sec-semana .ct-lista input[data-pago]")
            linha_p = caixas.first.locator("xpath=ancestor::li[1]")
            nome_p = await linha_p.locator(".ct-nome").inner_text()
            await caixas.first.click(); await pg.wait_for_timeout(300)
            await pg.locator("#pay-sheet label:has-text('Ainda vai sair do banco')").click()
            await foto(pg, "06_pagar_processando_390")
            await pg.click("#pay-sheet button[type=submit]"); await pg.wait_for_timeout(500)
            lt = await pg.locator("#sec-processando .ct-linha", has_text=nome_p).first.inner_text()
            check("Processando" in lt and "processando" in lt, "linha mostra Processando")
            reg = await pg.evaluate(f"(()=>{{const m={MEU}; return Object.values(m.pagos).map(s=>Object.values(s)).flat().find(p=>p.processando)}})()")
            check(reg and reg["agendado"] is True, "registrado como processando (agendado até sair)")
            await pg.click("#calc-card summary, .calc-card summary"); await pg.wait_for_timeout(200)
            calc = await pg.locator(".calc-card").inner_text()
            check("Agendado" in calc or "Processando" in calc, "comprometido no cálculo do ciclo")
            await foto(pg, "07_linha_processando_390", "#sec-processando")

            print("\n== 4. Pagamento devolvido ==")
            await pg.locator("#sec-processando .ct-linha", has_text=nome_p).first.locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
            await pg.click("[data-dt=devolvido]"); await pg.wait_for_timeout(300)
            check(await pg.locator("#dv-sheet").count() == 1, "folha compacta de devolução")
            await pg.locator("#dv-sheet label:has-text('Saldo insuficiente')").click()
            check(await pg.locator("#dv-sheet input[name=dv-destino][value=proximo]").is_checked(), "próximo ciclo sugerido")
            await foto(pg, "08_folha_devolucao_390")
            await pg.click("#dv-sheet button[type=submit]"); await pg.wait_for_timeout(500)
            dv = await pg.evaluate(f"{MEU}.devolucoes")
            check(len(dv) == 1 and dv[0]["motivo"] == "saldo" and dv[0]["processando"], "devolução registrada e ligada ao pagamento original")
            check(await pg.evaluate(f"Object.values({MEU}.pagos).map(s=>Object.values(s)).flat().some(p=>p.processando)"), "o pagamento original fica no histórico")
            await pg.click("#sec-pagas > summary") if await pg.locator("#sec-pagas").count() else None
            txt_all = await pg.locator("main, #app, body").first.inner_text()
            check("Devolvido" in txt_all or "devolvido" in txt_all, "estado Devolvido visível")
            await pg.locator("[data-week='1']").first.click(); await pg.wait_for_timeout(500)
            check(nome_p.replace(" — mínimo", "") in await pg.locator("main, body").first.inner_text(), "a obrigação aparece no próximo ciclo")
            await pg.locator("[data-week='-1']").first.click(); await pg.wait_for_timeout(500)

            # Parcial: paga uma conta e devolve metade
            caixas = pg.locator("#sec-semana .ct-lista input[data-pago]")
            if await caixas.count():
                linha_q = caixas.first.locator("xpath=ancestor::li[1]")
                nome_q = await linha_q.locator(".ct-nome").inner_text()
                await caixas.first.click(); await pg.wait_for_timeout(300)
                await pg.click("#pay-sheet button[type=submit]"); await pg.wait_for_timeout(500)
                if await pg.locator("#sec-pagas").get_attribute("open") is None: await pg.click("#sec-pagas > summary")
                await pg.locator("#sec-pagas .ct-linha", has_text=nome_q).locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
                await pg.click("[data-dt=devolvido]"); await pg.wait_for_timeout(300)
                v = float(await pg.locator("#dv-valor").input_value())
                await pg.fill("#dv-valor", f"{v / 2:.2f}")
                await pg.click("#dv-sheet button[type=submit]"); await pg.wait_for_timeout(500)
                lq = await pg.locator("#sec-pagas .ct-linha", has_text=nome_q).inner_text()
                check("Devolvido em parte" in lq, "devolução parcial")
                await foto(pg, "09_pagas_devolvido_parcial_390", "#sec-pagas")
                await pg.locator("#sec-pagas .ct-linha", has_text=nome_q).locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
                check(await pg.locator("[data-dv-desfazer]").count() == 1, "dá para desfazer a devolução")
                await pg.click("[data-dv-desfazer]"); await pg.wait_for_timeout(400)
                check("Devolvido" not in await pg.locator("#sec-pagas .ct-linha", has_text=nome_q).inner_text(), "desfazer volta a paga")

            print("\n== 5. Semana fechada ==")
            await pg.click("#fechar-semana"); await pg.click("#fechar-semana"); await pg.wait_for_timeout(500)
            await pg.locator("[data-week='-1']").first.click(); await pg.wait_for_timeout(500)
            check(await pg.locator(".fech-card").count() == 1, "semana anterior fechada")
            await pg.click("#fech-pagos > summary"); await pg.wait_for_timeout(200)
            bt = pg.locator("[data-dv-abrir]")
            if await bt.count():
                iso_f = await pg.evaluate(f"Object.keys({MEU}.fechadas||{{}})[0]")
                await bt.first.click(); await pg.wait_for_timeout(300)
                await foto(pg, "10_devolucao_semana_fechada_390")
                await pg.click("#dv-sheet button[type=submit]"); await pg.wait_for_timeout(500)
                check(await pg.evaluate(f"!!({MEU}.fechadas||{{}})['{iso_f}']") and await pg.locator(".fech-card").count() == 1, "a semana continua fechada")
                d = await pg.evaluate(f"{MEU}.devolucoes.at(-1)")
                check(d["iso"] == iso_f and d["isoRegistro"] != iso_f, "ajuste nasce no ciclo atual, ligado à semana original")
                await pg.click("#fech-pagos > summary") if await pg.locator("#fech-pagos").get_attribute("open") is None else None
                check("devolvido" in await pg.locator("#fech-pagos").inner_text(), "rastro 'devolvido' no fechamento")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== 6. Larguras ==")
            for w, h in [(320, 700), (390, 844), (1280, 900)]:
                c = await contexto(b, w, h); pg = await entrar(c); await ir(pg, "hoje")
                await pg.click("#organizar"); await pg.wait_for_timeout(300)
                ruim = await pg.evaluate("document.documentElement.scrollWidth") > w + 1
                check(not ruim and not pg.erros, f"{w}px: sem rolagem horizontal e sem erros {pg.erros[:1]}")
                if w == 1280:
                    await pg.click("#sec-atencao > summary"); await pg.wait_for_timeout(200)
                    await foto(pg, "11_desktop_hoje_organizar")
                if w == 320: await foto(pg, "12_320_organizar")
                await c.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
