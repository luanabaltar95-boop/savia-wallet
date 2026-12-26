"""Pagamentos da semana (modo demonstração, dados fictícios). Servidor estático na porta 8766.
Cartão sem dinheiro: alerta com quanto falta e "Montar novo plano" (escolho o que passa para a
próxima ou deixo o cartão atrasar); minha ordem da semana (⋯ → Pagar primeiro; voltar à sugerida);
"Pagar cartão" agendado para sexta já conta como comprometido; débito automático em Ajustes.
Uso: python3 tests/ui/pagamentos.test.py"""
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

# PE-003: "Precisa de atenção" é recolhida por padrão; abro como a pessoa faria antes de ler/agir nela
ABRE_ATENCAO = "(()=>{const d=document.querySelector('#sec-atencao'); if(d && !d.open){ d.open=true; d.dispatchEvent(new Event('toggle')); }})()"
async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(500); await pg.evaluate(ABRE_ATENCAO)
mock = lambda pg: pg.evaluate(f"localStorage.getItem('{MOCK}')")

# Cartão Verde vence 2 dias depois do próximo pagamento (dentro do ciclo, qualquer que seja o dia do teste)
PREP = "()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); (d.dados.ana.config.entradas||[]).forEach(e=>{ if(e.valor) e.valor=160; }); const h=new Date(); const f=new Date(h); f.setDate(h.getDate()+((5-h.getDay()+7)%7)); f.setDate(f.getDate()+2); (d.dados.ana.config.cartoes||[]).forEach(c=>{ if(c.nome==='Cartão Verde') c.dia=f.getDate(); }); localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}"
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            for w, h in [(390, 844), (1280, 900)]:
                print(f"\n== {w}px ==")
                c = await contexto(b, w, h); pg = await entrar(c, "ana", PREP)
                await ir(pg, "hoje")
                check(re.search(r"\d+ – \d+", await pg.locator(".periodo-txt").inner_text()) and "Recebimento ·" in await pg.locator(".periodo-txt").inner_text(), "seletor diz de quais dias são as contas e quando recebo")
                cd = await pg.locator(".ciclo-resumo").inner_text()
                check("Disponível agora" not in cd and ("Previsto · cai em" in cd or "Resta do pagamento" in cd) and "Já pago" in cd and "Resta" in cd and "Falta cobrir" not in cd, "topo: um resumo do ciclo (previsto ou resta)")
                await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-atencao'))"); await pg.wait_for_timeout(100)
                pr = await pg.locator(".prio-card").inner_text() if await pg.locator(".prio-card").count() else ""
                check("Precisa de atenção" in pr and "mínimo do cartão" in pr and "Falta reservar" in pr, "cartão sem dinheiro: precisa de atenção, com quanto falta reservar")
                FALTA = ".prio-card .atb-falta b"
                f0 = await pg.locator(FALTA).first.inner_text()
                await pg.click("#revisar-abrir"); await pg.wait_for_timeout(300)
                rv = await pg.locator("#rev-sheet").inner_text()
                check("passa para a próxima" in rv and await pg.locator("#rev-sheet input[name=liberar]").count() >= 2, "Revisar plano: lista de prioridade para decidir")
                if await pg.locator("#rev-sheet details.rv-escolha").get_attribute("open") is None: await pg.click("#rev-sheet details.rv-escolha > summary")
                await pg.locator("#rev-sheet label:has-text('Mercado')").click()
                check("Dá para cobrir" in await pg.locator("#rv-msg").inner_text(), "mostra quando o dinheiro liberado basta")
                await pg.click("#rv-escolha"); await pg.wait_for_timeout(400)
                await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-atencao'))"); await pg.wait_for_timeout(100)
                check(not await pg.locator(".prio-card").count() or not await pg.locator(FALTA).count() or (await pg.locator(FALTA).first.inner_text()) != f0, "aplicar cobre (ou reduz) o que faltava do cartão")
                check(await pg.locator("#ordem-sugerida").count() == 1, "a lista oferece 'Voltar à ordem sugerida' (sem modo Organizar)")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                check(await pg.locator(".prio-card").count() == 1, "restaurar a ordem sugerida desfaz")
                await pg.click("#revisar-abrir"); await pg.click("#rv-atrasar"); await pg.wait_for_timeout(300)
                if await pg.locator(".fica-card").get_attribute("open") is None: await pg.click(".fica-card > summary")
                await pg.evaluate(ABRE_ATENCAO)
                # PE-003: passar para depois não apaga o risco — continua em Precisa de atenção, marcado
                await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-atencao'))"); await pg.wait_for_timeout(100)
                check("Passei para depois" in await pg.locator(".prio-card li", has_text="Cartão Verde").inner_text(), "deixar o cartão atrasar: a escolha fica visível e o risco continua em atenção")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                await pg.locator("#sec-semana .ct-lista > .ct-linha .ct-abrir").last.click(); await pg.wait_for_timeout(200)
                await pg.click("[data-dt=topo]"); await pg.wait_for_timeout(300)
                check(await pg.evaluate(f"Object.values({MEU}.ordem||{{}}).length") == 1, "detalhes → Pagar primeiro grava a ordem desta semana")
                await pg.click("#ordem-sugerida"); await pg.wait_for_timeout(300)
                await ir(pg, "hoje"); await pg.click(".add-menu.mini > summary"); await pg.click(".add-op[data-cadastro=pagarCartao]")
                check(await pg.locator("#folha-titulo").inner_text() == "Pagar cartão", "Adicionar → Pagar cartão")
                cartao_prio = "Cartão Verde"
                await pg.locator(f"#cadastro label:has-text('{cartao_prio}')").first.click()
                await pg.fill("#cadastro #valor", "120"); await pg.wait_for_timeout(200)
                check("Fica agendado" in await pg.locator("#cadastro").inner_text(), "data futura (próximo pagamento): fica agendado")
                await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(500)
                await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(100)
                t = await pg.locator("#sec-processando").inner_text()
                check("Agendada" in t and "agendada para" in t and not await pg.locator(".prio-card li", has_text="Cartão Verde").count(), "agendado aparece na lista, cobre o mínimo e já conta como comprometido")
                await ir(pg, "ajustes/cartoes"); await pg.locator("[data-cartao-menu]").first.click(); await pg.wait_for_timeout(300)
                check("Pagamento automático" in await pg.locator("#ct-sheet").inner_text(), "Ajustes → Cartões: a folha do cartão mostra o pagamento automático")
                await pg.click("[data-ct-editar]"); await pg.wait_for_timeout(300)
                check(await pg.locator("#cadastro label:has-text('Pagamento automático do mínimo')").count() >= 1, "Editar cartão (mesmo formulário de Dívidas) tem o pagamento automático")
                await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
                ruim = await pg.evaluate("document.documentElement.scrollWidth") > w + 1
                check(not ruim and not pg.erros, f"sem rolagem horizontal e sem erros {pg.erros[:1]}")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
