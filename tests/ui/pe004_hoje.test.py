"""PE-004.3/004.4 — Hoje como ferramenta de execução: um resumo só, checklist na primeira tela,
Processando / Pagos / Pendências separados, barra fixa ao rolar, deslizar, segurar para reorganizar.
Inclui a sexta-feira com vários pagamentos seguidos (um deles processando).
Modo demonstração com @gabi (dados fictícios). Porta 8769. Capturas em /tmp/pe004hoje.
@gabi: salário 1.550 no dia 25 (sexta); Aluguel 200 processando no Azul; Banco Azul 500 (reserva 50),
Banco Norte 180 (Streaming 15 automático), Conta Laranja (saldo de 9 dias), Poupança 1200."""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = "http://127.0.0.1:8769"
CAP = "/tmp/pe004hoje"
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"
DOMINGO = "2026-12-20T10:00:00"
SEXTA = "2026-12-25T12:00:00"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844, quando=DOMINGO, movimento=False):
    # movimento=False: prefers-reduced-motion (números sem animação → leitura exata)
    ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" if w < 500 else None
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, has_touch=w < 500, is_mobile=w < 500, user_agent=ua, reduced_motion="no-preference" if movimento else "reduce")
    await c.clock.set_fixed_time(quando)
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
    return (await pg.locator(sel).first.inner_text()).replace("USD\u00a0", "$").replace("USD ", "$")
async def destaque(pg): return (await txt(pg, "#cr-val")).strip()
async def linha_cr(pg, k):
    if k == "curso": return (await txt(pg, ".cr-curso .num")).strip() if await pg.locator(".cr-curso").count() else "0,00"
    return (await txt(pg, f".cr-ind.{k} b")).strip()
async def contas(pg): return " ".join((await txt(pg, "#cr-contas")).split())
def linha(pg, sec, nome): return pg.locator(f"{sec} .ct-linha", has_text=nome).first

async def pagar(pg, nome, modo="agora", banco=None, data=None):
    await linha(pg, "#sec-semana", nome).locator("input[data-pago]").click(); await pg.wait_for_timeout(300)
    await pg.locator(f"#pay-sheet input[name=pg-modo][value={modo}]").check(force=True)
    if banco: await pg.select_option("#pg-banco", banco)
    if data: await pg.fill("#pg-data", data); await pg.locator("#pg-data").dispatch_event("change")
    await pg.wait_for_timeout(200)
    aviso = await txt(pg, "#pg-impacto")
    await pg.click("#pay-sheet button[type=submit]"); await pg.wait_for_timeout(500)
    return aviso

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8769"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8769", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1); os.makedirs(CAP, exist_ok=True)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

            print("\n== 1. Estrutura (domingo: o pagamento ainda não caiu) ==")
            c = await contexto(b); pg = await entrar(c)
            check(pg.url.split("?")[0].endswith("/hoje"), "abre no Hoje")
            r = await txt(pg, ".ciclo-resumo")
            check(r.startswith("Previsto · cai em 25 dez") and await destaque(pg) == "$1.550,00", f"antes de cair: previsto e a data ({await destaque(pg)})")
            check(await linha_cr(pg, "pago") == "0,00" and await linha_cr(pg, "curso") == "200,00" and await linha_cr(pg, "resta") == "1.350,00", "já pago 0 · processando 200 · resta 1.350")
            bl = await txt(pg, "#banco-linha")
            check("Disponível nos bancos" in bl and "$415,00" in bl and "1 para conferir" in bl and "bancos" not in r, "banco numa linha abaixo do resumo: 415 seguro, 1 para conferir (saldo desatualizado)")
            check(await pg.locator(".disp-hero, .acoes-rapidas, .urg-card, .prox-receb, .entra-card, .dz-mais, [data-dz-abrir], #organizar, .pend").count() == 0, "sem cartões antigos, sem três pontos, sem botão Organizar, sem '!' nos títulos")
            check(await contas(pg) == "1 de 7 contas pagas", f"contas resolvidas ({await contas(pg)})")
            check(await pg.locator(".ciclo-resumo .mascote").count() == 1 and await pg.locator(".cr-ind").count() == 3, "resumo verde: 3 indicadores e o gatinho")
            per = " ".join((await txt(pg, ".periodo-txt")).split())
            check(per == "25 – 31 dezembro Recebimento · 25 dez", f"seletor: {per}")
            pw = await pg.evaluate("[document.querySelector('.periodo').getBoundingClientRect().width, document.querySelector('#ciclo-resumo').getBoundingClientRect().width]")
            check(abs(pw[0] - pw[1]) < 2, f"seletor com a largura dos cartões ({pw})")
            sec_ic = await pg.evaluate("[...document.querySelectorAll('.sec-ic, .secao-ic')].map(e=>{const r=e.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height)})")
            check(len(set(sec_ic)) == 1 and len(sec_ic) >= 5, f"ícones de seção do mesmo tamanho ({set(sec_ic)})")
            check(await pg.locator(".sec-grupo > .sec-item").count() >= 3 and await pg.locator(".sec-grupo .sec-item[open]").count() == 0, "seções secundárias num cartão só, recolhidas")
            check(await pg.locator("main button.link, main a.link").count() == 0, "sem textos sublinhados como botão")
            check(await pg.locator(".ciclo-resumo").count() == 1 and await pg.locator(".add-menu.mini > summary").count() == 1, "um resumo e um botão + compacto")
            main = await txt(pg, "main")
            check(main.index("Previsto") < main.index("Para pagar") < main.index("Processando", main.index("Para pagar")) < main.index("Pendências anteriores") < main.index("Próximos ciclos"), "ordem: resumo, para pagar, processando, pendências, próximos ciclos")
            topo1 = await pg.evaluate("document.querySelector('#sec-semana .ct-linha').getBoundingClientRect().top")
            check(topo1 < 844 - 80, f"o checklist aparece na primeira tela ({topo1:.0f}px)")
            vals = await pg.locator("#sec-semana .ct-val").all_inner_texts()
            check(vals and not any("USD" in v or "$" in v for v in vals), "linhas sem repetir USD")
            check(await pg.locator("#sec-pagas").count() == 0 or await pg.locator("#sec-pagas").get_attribute("open") is None, "Pagos recolhido")
            check(await pg.locator("#sec-atrasadas").get_attribute("open") is None and await pg.locator(".fica-card").get_attribute("open") is None, "pendências e fora do plano recolhidas")
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(100)
            check("Aluguel" in await txt(pg, "#sec-processando") and "Aluguel" not in await txt(pg, "#sec-semana"), "processando fica fora do checklist")
            await pg.evaluate("document.querySelector('#sec-processando').open=false")
            await pg.screenshot(path=f"{CAP}/01_domingo_390.png")
            await c.close()

            print("\n== 2. Sexta-feira: vários pagamentos seguidos ==")
            c = await contexto(b, quando=SEXTA); pg = await entrar(c)
            check((await txt(pg, ".ciclo-resumo")).startswith("Resta do pagamento") and await destaque(pg) == "$1.350,00", f"caiu: destaque é o que resta ({await destaque(pg)})")
            check(await linha_cr(pg, "pago") == "0,00", "nada pago ainda")
            await pagar(pg, "Passeador", banco="azul")
            check(await destaque(pg) == "$1.212,51" and await linha_cr(pg, "pago") == "137,49", f"1º (Passeador 137,49): resta 1.212,51 ({await destaque(pg)})")
            check(await linha(pg, "#sec-semana", "Passeador").count() == 0 and "Passeador" in await pg.locator("#sec-pagas").text_content(), "saiu do checklist e foi para Pagas")
            check(await contas(pg) == "2 de 7 contas pagas", f"contas: {await contas(pg)}")
            toast = await txt(pg, ".toast")
            check("Desfazer" in toast and await pg.locator(".toast.conquista-leve .gato-mini").count() == 1, f"mensagem curta com o gatinho e Desfazer ({toast[:40]})")
            await pagar(pg, "Comida dos cachorros", modo="processando", banco="norte")
            check(await destaque(pg) == "$1.150,02" and await linha_cr(pg, "curso") == "262,49", f"2º processando (62,49): resta 1.150,02, processando 262,49 ({await destaque(pg)})")
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(100)
            check("Comida dos cachorros" in await txt(pg, "#sec-processando"), "foi para Processando")
            aviso = await pagar(pg, "Celular", modo="anterior", data="2026-12-19")
            check("sem tirar do dinheiro deste ciclo" in aviso and await destaque(pg) == "$1.150,02", "3º 'já tinha pago': quita sem tirar do ciclo")
            await pagar(pg, "Internet", banco="azul")
            check(await destaque(pg) == "$1.110,02" and await linha_cr(pg, "pago") == "177,49", f"4º (Internet 40): resta 1.110,02 ({await destaque(pg)})")
            check(await contas(pg) == "5 de 7 contas pagas", f"contas: {await contas(pg)}")
            await pg.locator(".toast .toast-acao").click(); await pg.wait_for_timeout(400)
            check(await destaque(pg) == "$1.150,02" and await linha(pg, "#sec-semana", "Internet").count() == 1, "Desfazer: Internet volta ao checklist e o resta volta")
            await pagar(pg, "Internet", banco="azul")
            # aviso contextual antes de pagar: risco de devolução por falta de saldo
            await linha(pg, "#sec-semana", "Condomínio").locator("input[data-pago]").click(); await pg.wait_for_timeout(300)
            await pg.select_option("#pg-banco", "norte"); await pg.wait_for_timeout(200)
            imp = await txt(pg, "#pg-impacto")
            check("Risco de devolução" in imp and "Norte" in imp and (await pg.locator("#pg-ok").inner_text()).strip() == "Registrar mesmo assim", "Condomínio no Norte: aviso de risco de devolução antes de registrar")
            await pg.select_option("#pg-banco", "laranja"); await pg.wait_for_timeout(200)
            check("desatualizado" in await txt(pg, "#pg-impacto"), "Conta Laranja: saldo desatualizado, sem falsa segurança")
            await pg.click("#pg-cancel"); await pg.wait_for_timeout(300)
            reg = await pg.evaluate(f"(()=>{{const s={MEU}; const p=s.pagos['2026-12-25']||{{}}; return Object.values(p).map(x=>({{n:x.nome,v:x.valor,a:!!x.anterior,pr:!!x.processando}}))}})()")
            check(len(reg) == 5 and sum(1 for x in reg if x["a"]) == 1 and sum(1 for x in reg if x["pr"]) == 2, f"5 registros: 1 anterior, 2 processando ({len(reg)})")
            await pg.screenshot(path=f"{CAP}/02_sexta_390.png")
            # barra fixa ao rolar
            await pg.evaluate("window.scrollTo(0, 900)"); await pg.wait_for_timeout(400)
            rf = pg.locator("#resta-fixa")
            check("ver" in (await rf.get_attribute("class")) and "1.110,02" in await rf.inner_text(), "rolando: barra fixa com o que resta")
            await pg.screenshot(path=f"{CAP}/03_sexta_rolado_390.png")
            await pg.evaluate("window.scrollTo(0, 0)"); await pg.wait_for_timeout(400)
            check("ver" not in (await rf.get_attribute("class")), "no topo a barra some")
            # recarregar: tudo igual
            await pg.reload(); await pg.wait_for_timeout(1800)
            check(await destaque(pg) == "$1.110,02", "depois de recarregar, o mesmo resta")
            check(not pg.erros, f"sem erros {pg.erros[:2]}")
            await c.close()

            print("\n== 3. Deslizar e segurar ==")
            c = await contexto(b, quando=SEXTA); pg = await entrar(c)
            ln = linha(pg, "#sec-semana", "Comida dos cachorros")
            await ln.evaluate("l=>l.scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
            bx = await ln.bounding_box()
            y = bx["y"] + bx["height"] / 2
            cdp = await c.new_cdp_session(pg)
            async def toque(pts):
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": pts[0][0], "y": pts[0][1]}]})
                for x, yy in pts[1:]:
                    await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": yy}]}); await pg.wait_for_timeout(16)
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            await toque([(bx["x"] + bx["width"] - 90 + i * -14, y) for i in range(12)]); await pg.wait_for_timeout(300)
            aberta = "aberta" in (await ln.get_attribute("class"))
            check(aberta and await pg.locator(".ct-linha.aberta .dz-acoes button", has_text="Adiar").is_visible(), "deslizar revela as ações")
            check(await linha(pg, "#sec-semana", "Comida dos cachorros").count() == 1, "deslizar não executa nada")
            rots = [" ".join(t.split()) for t in await pg.locator(".ct-linha.aberta .dz-acoes button").all_inner_texts()]
            check(rots == ["Priorizar", "Adiar", "Já paguei", "Editar"], f"ações da conta aberta: {rots}")
            await pg.locator(".ct-linha.aberta [data-rap=adiar]").click(); await pg.wait_for_timeout(500)
            check(await linha(pg, "#sec-semana", "Comida dos cachorros").count() == 0, "Adiar passa para o próximo ciclo")
            await pg.locator(".toast .toast-acao").click(); await pg.wait_for_timeout(400)
            check(await linha(pg, "#sec-semana", "Comida dos cachorros").count() == 1, "Desfazer traz de volta")
            ln = linha(pg, "#sec-semana", "Celular"); await ln.evaluate("l=>l.scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
            bc = await ln.bounding_box(); yc = bc["y"] + bc["height"] / 2
            await toque([(bc["x"] + bc["width"] - 90 + i * -16, yc) for i in range(14)]); await pg.wait_for_timeout(300)
            await pg.locator(".ct-linha.aberta [data-rap=japaguei]").click(); await pg.wait_for_timeout(400)
            check(await pg.locator("#pay-sheet input[value=anterior]").is_checked() and await pg.input_value("#pg-data") == "" and await pg.locator("#pg-ok").is_disabled(), "Já paguei: 'Já tinha pago' sem data, Registrar bloqueado até informar o dia")
            await pg.click("#pg-cancel"); await pg.wait_for_timeout(300)
            check(not await pg.evaluate(f"(()=>{{const s={MEU}; return !!((s.pagos['2026-12-25']||{{}}).celular)}})()"), "o gesto sozinho não registrou nada")
            await pagar(pg, "Passeador", banco="azul")
            r0 = await destaque(pg)
            async def abrir_paga(nome):
                if await pg.locator("#sec-pagas[open]").count() == 0: await pg.locator("#sec-pagas > summary").click(); await pg.wait_for_timeout(300)
                lp = linha(pg, "#sec-pagas", nome); await lp.evaluate("l=>l.scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
                bp = await lp.bounding_box(); yp = bp["y"] + bp["height"] / 2
                await toque([(bp["x"] + bp["width"] - 90 + i * -16, yp) for i in range(14)]); await pg.wait_for_timeout(300)
            await abrir_paga("Passeador")
            rots = [" ".join(t.split()) for t in await pg.locator(".ct-linha.aberta .dz-acoes button").all_inner_texts()]
            check(rots == ["Detalhes", "Devolução", "Corrigir"], f"ações da conta paga: {rots}")
            await pg.locator(".ct-linha.aberta [data-rap=corrigir]").click(); await pg.wait_for_timeout(400)
            check("Corrigir" in await txt(pg, "#pg-title") and await pg.input_value("#pg-valor") in ("137.49", "137,49"), "Corrigir reabre o registro com o valor dele")
            await pg.fill("#pg-valor", "140"); await pg.click("#pay-sheet button[type=submit]"); await pg.wait_for_timeout(500)
            check(await destaque(pg) == "$1.210,00" and r0 == "$1.212,51", f"correção troca o valor (não soma de novo): {r0} → {await destaque(pg)}")
            await abrir_paga("Passeador")
            await pg.locator(".ct-linha.aberta [data-rap=devolucao]").click(); await pg.wait_for_timeout(400)
            check(await pg.locator("#dv-sheet").count() == 1, "Devolução abre o registro de devolução (com confirmação)")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            # rolar na vertical não abre
            ln2 = linha(pg, "#sec-semana", "Internet"); await ln2.evaluate("l=>l.scrollIntoView({block:'center'})"); bx2 = await ln2.bounding_box()
            await toque([(bx2["x"] + 150, bx2["y"] + 20 + i * 12) for i in range(10)]); await pg.wait_for_timeout(300)
            check(not await pg.locator(".ct-linha.aberta").count(), "rolar a página não abre ações")
            # segurar e arrastar: Celular para o topo
            antes = await pg.locator("#sec-semana .ct-linha .ct-nome").all_inner_texts()
            alvo = pg.locator("#sec-semana [data-segurar]", has_text="Celular"); topo = pg.locator("#sec-semana [data-segurar]").first
            ba = await alvo.bounding_box(); bt = await topo.bounding_box()
            await pg.mouse.move(ba["x"] + 40, ba["y"] + ba["height"] / 2); await pg.mouse.down(); await pg.wait_for_timeout(650)
            for k in range(1, 9):
                await pg.mouse.move(ba["x"] + 40, ba["y"] + (bt["y"] - 6 - ba["y"]) * k / 8); await pg.wait_for_timeout(30)
            await pg.mouse.up(); await pg.wait_for_timeout(600)
            depois = await pg.locator("#sec-semana .ct-linha .ct-nome").all_inner_texts()
            check(depois.index("Celular") < antes.index("Celular"), f"segurar e arrastar reorganiza ({antes[:4]} → {depois[:4]})")
            check(await pg.locator("#det-sheet").count() == 0, "soltar não abre os detalhes")
            # alternativa sem gesto: tocar abre os detalhes com as mesmas ações
            await linha(pg, "#sec-semana", "Internet").locator(".ct-abrir").click(); await pg.wait_for_timeout(300)
            det = await txt(pg, "#det-sheet")
            check("Passar para" in det and await pg.locator("#det-sheet [data-dt=posicao], #det-sheet #mv-pos").count() >= 1, "tocar na linha: adiar e mudar a posição sem gesto")
            await pg.keyboard.press("Escape"); await pg.wait_for_timeout(300)
            check(not pg.erros, f"sem erros {pg.erros[:2]}")
            await c.close()

            print("\n== 3b. Animação (sem movimento reduzido) e semana fechada ==")
            c = await contexto(b, quando=SEXTA, movimento=True); pg = await entrar(c)
            await linha(pg, "#sec-semana", "Passeador").locator("input[data-pago]").click(); await pg.wait_for_timeout(300)
            await pg.click("#pay-sheet button[type=submit]"); await pg.wait_for_timeout(150)
            check(await pg.locator("#sec-semana .ct-linha.recem", has_text="Passeador").count() == 1, "o círculo anima no checklist antes de a conta sair")
            await pg.wait_for_timeout(1500)
            check(await linha(pg, "#sec-semana", "Passeador").count() == 0 and await destaque(pg) == "$1.212,51", "depois da animação: em Pagas e o resta exato")
            await pg.click("#fechar-semana"); await pg.wait_for_timeout(300)
            await pg.click("#fechar-semana"); await pg.wait_for_timeout(500)
            check("avançou" in (await pg.locator(".toast").first.inner_text() if await pg.locator(".toast").count() else ""), "fechar mostra a conquista")
            await pg.wait_for_timeout(400)
            await pg.click(".periodo-btn[data-week='-1']"); await pg.wait_for_timeout(700)
            check(await pg.locator(".fech-card").count() == 1 and await pg.locator(".fech-card .gato-mini").count() == 1, "semana fechada: resumo fechado com o gatinho")
            check(not pg.erros, f"sem erros {pg.erros[:2]}")
            await c.close()

            print("\n== 3c. Componentes: seções, botões, barra flutuante (PE-004.5) ==")
            SOBREPOE = """() => { const r = (e) => e && e.getBoundingClientRect(); const cruza = (a, b) => a && b && a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
              const ruins = [];
              const par = (sel, a, b) => document.querySelectorAll(sel).forEach((el) => { if (cruza(r(el.querySelector(a)), r(el.querySelector(b)))) ruins.push(sel + ': ' + el.textContent.trim().slice(0, 30)); });
              par('.secao-cab', '.secao-txt', '.secao-total'); par('.secao-cab', '.secao-total', '.secao-seta');
              par('.lf', '.lf-txt', '.lf-val'); par('.ct-frente', '.ct-abrir', '.ct-val'); par('.ct-frente', '.ct-val', '.ct-dir');
              par('.atb-top', '.atb-nome', '.atb-val'); par('.secao-orc > div', 'dt', 'dd'); par('.barra-fin', '.bf-esq', '.bf-dir');
              par('.cr-topo', '.cr-val', '.cr-mascote'); par('.banco-linha', '.bl-txt', 'b');
              document.querySelectorAll('.cr-ind-rot, .cr-ind b, .secao-tit, .ct-nome, .lf-nome, .bl-txt').forEach((e) => { if (e.offsetParent && e.scrollWidth > e.clientWidth + 1) ruins.push('cortado: ' + e.textContent.trim().slice(0, 25)); });
              document.querySelectorAll('.cr-val .num, .cr-ind b').forEach((e) => { const b = r(e), box = r(e.closest('.ciclo-resumo')); if (b.right > box.right - 4) ruins.push('fora do cartão: ' + e.textContent.trim()); });
              document.querySelectorAll('.num').forEach((n) => { const b = r(n), box = r(n.closest('li, .secao-cab, .cr-ind, .banco-linha, .barra-fin, .ciclo-resumo')); if (b && box && b.width && (b.right > box.right + 0.5 || b.left < box.left - 0.5)) ruins.push('valor fora: ' + n.textContent.trim()); });
              document.querySelectorAll('.btn').forEach((bt) => { const s = bt.querySelector(':scope > svg'); if (!s || !bt.offsetParent) return; const a = r(bt), c = r(s); if (Math.abs((c.top + c.bottom) / 2 - (a.top + a.bottom) / 2) > 6 || bt.scrollWidth > bt.clientWidth + 1) ruins.push('botão: ' + bt.textContent.trim()); });
              return ruins; }"""
            for w in (320, 375, 390, 430):
                c = await contexto(b, w, 844, quando=SEXTA); pg = await entrar(c)
                await pagar(pg, "Passeador", banco="azul")
                for estado in ("fechadas", "abertas"):
                    if estado == "abertas": await pg.evaluate("document.querySelectorAll('details.secao').forEach(d=>d.open=true)"); await pg.wait_for_timeout(200)
                    ruins = await pg.evaluate(SOBREPOE)
                    check(not ruins, f"{w}px, seções {estado}: nada sobreposto ou cortado {ruins[:3]}")
                    check(not await pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1"), f"{w}px, seções {estado}: sem rolagem horizontal")
                if w == 390:
                    await pg.screenshot(path=f"{CAP}/05_abertas_390.png", full_page=True)
                    await pg.evaluate("document.querySelectorAll('details.secao').forEach(d=>d.open=false)")
                    await pg.evaluate("window.scrollTo(0, 900)"); await pg.wait_for_timeout(400)
                    bf = await pg.locator("#resta-fixa").bounding_box(); t = " ".join((await pg.locator("#resta-fixa").inner_text()).split())
                    check(bf["height"] < 64 and t.startswith("Ainda resta") and "1.212,51" in t and "2/7" in t, f"barra flutuante: Ainda resta + valor, 2/7 e barrinha, compacta ({bf['height']:.0f}px · {t})")
                    check(await pg.evaluate("getComputedStyle(document.querySelector('#resta-fixa')).backdropFilter") in ("none", ""), "barra sem desfoque")
                    await pg.screenshot(path=f"{CAP}/06_barra_390.png")
                await c.close()
            # nome longo, valor alto, outra moeda e fonte ampliada (125%)
            c = await contexto(b, 320, 700, quando=SEXTA); pg = await entrar(c)
            await pg.evaluate("""(()=>{ const troca = (o) => { if (Array.isArray(o)) return o.forEach(troca); if (o && typeof o === 'object') { if (o.nome === 'Internet') { o.nome = 'Internet fibra 1 Gbps + telefone fixo + TV a cabo da casa nova'; if ('valor' in o) o.valor = 98765.43; } Object.values(o).forEach(troca); } };
              for (const k of Object.keys(localStorage)) { if (!/^savia-wallet(:u:[^:]+|-mock)$/.test(k)) continue; try { const v = JSON.parse(localStorage.getItem(k)); troca(v); localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } })()""")
            await pg.reload(); await pg.wait_for_timeout(1500)
            await pg.evaluate("document.documentElement.style.zoom='1.25'; document.querySelectorAll('details.secao').forEach(d=>d.open=true)"); await pg.wait_for_timeout(300)
            ruins = await pg.evaluate(SOBREPOE)
            check(not ruins, f"320px + fonte 125% + nome longo + 98.765,43 + pesos: nada sobreposto {ruins[:3]}")
            check("98.765,43" in await pg.locator("main").text_content(), "valor alto aparece inteiro")
            await pg.screenshot(path=f"{CAP}/07_extremos_320.png", full_page=True)
            await c.close()
            # animação de abrir/recolher
            c = await contexto(b, quando=SEXTA, movimento=True); pg = await entrar(c)
            await pg.click("#sec-atrasadas > summary"); await pg.wait_for_timeout(60)
            anim = await pg.evaluate("document.querySelector('#sec-atrasadas .secao-corpo').getAnimations().length")
            await pg.wait_for_timeout(400)
            check(anim >= 1 and await pg.locator("#sec-atrasadas[open]").count() == 1, "abrir anima e fica aberta")
            await pg.click("#sec-atrasadas > summary"); await pg.wait_for_timeout(400)
            check(await pg.locator("#sec-atrasadas[open]").count() == 0, "recolher anima e fecha")
            await c.close()

            print("\n== 4. Tamanhos ==")
            for w, h in [(320, 640), (375, 667), (390, 844), (430, 932), (1280, 860)]:
                c = await contexto(b, w, h, quando=SEXTA); pg = await entrar(c)
                check(not await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"), f"{w}px: sem rolagem horizontal")
                quebra = await pg.evaluate("[...document.querySelectorAll('#cr-val, .cr-ind b, .ct-val, .resta-fixa b, .banco-linha b')].some(e=>e.getClientRects().length>1)")
                vaza = await pg.evaluate("[...document.querySelectorAll('.cr-ind')].some(d=>{const r=d.getBoundingClientRect(); return [...d.querySelectorAll('b')].some(b=>b.getBoundingClientRect().right > r.right + 0.5)})")
                check(not vaza, f"{w}px: valores dos indicadores dentro dos blocos")
                check(not quebra, f"{w}px: valores sem quebrar linha")
                sob = await pg.evaluate("[...document.querySelectorAll('#sec-semana .ct-frente')].some(f=>{const v=f.querySelector('.ct-val').getBoundingClientRect(), d=f.querySelector('.ct-dir').getBoundingClientRect(); return v.right > d.left + 1})")
                check(not sob, f"{w}px: valor e círculo não se encostam")
                if w < 500:
                    t = await pg.evaluate("document.querySelector('#sec-semana .ct-linha').getBoundingClientRect().top")
                    check(t < h - 60, f"{w}px: checklist na primeira tela ({t:.0f}px)")
                else:
                    r1 = await pg.locator(".ciclo-resumo").bounding_box(); r2 = await pg.locator(".plano-card").bounding_box()
                    check(r2["x"] > r1["x"] + r1["width"] - 1, "desktop: resumo à esquerda, checklist à direita")
                await pg.screenshot(path=f"{CAP}/04_hoje_{w}.png", full_page=w > 500)
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
