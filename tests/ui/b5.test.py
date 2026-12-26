"""Bank Connect B5 — Conferir movimentos (modo demonstração, dados fictícios). Servidor estático na porta 8766.
1. Conectar o banco de teste e ligar a conta e o cartão aos que já existem.
2. Conferir movimentos: sugestões (compra, reembolso), pergunta (gasto sem conta), pendente esperando o banco.
3. Confirmar reembolso: a dívida do cartão diminui; não vira renda. Desfazer volta.
4. Confirmar todas as sugestões; ignorar; nada duplica ao recarregar.
5. Hoje mostra o link discreto "N movimentos do banco para conferir".
6. 390 px e desktop sem rolagem horizontal e sem erros. Capturas em /tmp/b5/.
Uso: python3 tests/ui/b5.test.py"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
CAP = "/tmp/b5"
ok = falhas = 0
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
    await fixar_relogio(c)  # FC-001.1: sem depender do dia em que o teste roda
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

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(700)
async def foto(pg, nome, sel=None):
    os.makedirs(CAP, exist_ok=True)
    if sel: await pg.locator(sel).first.screenshot(path=f"{CAP}/{nome}.png")
    else: await pg.screenshot(path=f"{CAP}/{nome}.png")
async def ligar(pg, nome_conta, alvo):
    await pg.locator(".bc-conta", has_text=nome_conta).locator("[data-bc-ligar]").click(); await pg.wait_for_timeout(300)
    await pg.locator("#bc-sheet label.bc-opcao", has_text=alvo).first.click()
    await pg.click("#bc-sheet [data-bc-salvar-ligacao]"); await pg.wait_for_timeout(700)
divida = lambda pg, cartao: pg.evaluate(f"(()=>{{const m={MEU}; return (m.movs||[]).filter(x=>x.cartao==='{cartao}').map(x=>x.tipo+':'+x.valor)}})()")

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c); await ir(pg, "contas/bancos")

            print("\n== 1. Conectar e ligar ==")
            await pg.click("[data-bc-conectar]"); await pg.wait_for_timeout(1200)
            check(await pg.locator(".bc-cx").count() == 1, "banco de teste conectado (demonstração)")
            bancos = await pg.evaluate(f"({MEU}.bancos||[]).map(b=>b.banco)")
            cartoes = await pg.evaluate(f"({MEU}.config.cartoes||[]).map(c=>c.nome)")
            await ligar(pg, "Conta Corrente de Teste", bancos[0])
            await ligar(pg, "Cartão de Teste", cartoes[0])
            vinc = await pg.evaluate("(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('savia-wallet:bank-demo:')); return JSON.parse(localStorage.getItem(k)).contas.filter(c=>c.vinculo_tipo).length})()")
            check(vinc == 2, "conta e cartão ligados aos que já existem")

            print("\n== 2. Conferir movimentos ==")
            card = pg.locator("#conferir")
            check(await card.count() == 1, "seção Conferir movimentos aparece")
            t = await card.inner_text()
            check("para conferir" in t and "O banco informa; eu decido" in t, "resumo e princípio visíveis")
            check("Esperando o banco" in t, "pendente fica esperando o banco (não muda a carteira)")
            await foto(pg, "01_conferir_390", "#conferir")
            antes = await pg.evaluate(f"JSON.stringify({{g:{MEU}.gastos||[],m:{MEU}.movs||[]}})")

            print("\n== 3. Reembolso ==")
            ref = card.locator(".cm-linha", has_text="LOJA TESTE REFUND")
            if not await ref.count(): ref = card.locator(".cm-linha", has_text="Loja Teste").filter(has_text="+")
            check("reembolso" in (await ref.first.inner_text()).lower(), "reembolso reconhecido como reembolso (não renda, não devolução)")
            await ref.first.locator("[data-cm-ok]").click(); await pg.wait_for_timeout(500)
            mv = await divida(pg, (await pg.evaluate(f"{MEU}.config.cartoes[0].id")))
            check(any(x.startswith("reembolso:80") for x in mv), "reembolso baixa a dívida do cartão")
            check(not await pg.evaluate(f"({MEU}.devolucoes||[]).length"), "não registrou devolução de pagamento")
            check(await pg.locator(".toast .toast-acao").count() == 1, "aviso com Desfazer")
            await pg.locator(".toast .toast-acao").click(); await pg.wait_for_timeout(500)
            depois = await pg.evaluate(f"JSON.stringify({{g:{MEU}.gastos||[],m:{MEU}.movs||[]}})")
            check(depois == antes, "desfazer volta a carteira ao que era")

            print("\n== 4. Confirmar todas, ignorar, recarregar ==")
            todas = card.locator("[data-cm-todas]")
            n_sug = 0
            if await todas.count():
                n_sug = int(''.join(ch for ch in await todas.inner_text() if ch.isdigit()) or 0)
                await todas.click(); await pg.wait_for_timeout(700)
            conc = await pg.evaluate(f"({MEU}.conciliacoes||[]).filter(c=>!c.desfeitaEm).length")
            check(conc >= n_sug and n_sug >= 2, f"confirmar todas as sugestões ({n_sug})")
            ign = card.locator("[data-cm-ignorar]")
            if await ign.count():
                await ign.first.click(); await pg.wait_for_timeout(500)
            g1 = await pg.evaluate(f"JSON.stringify({{g:({MEU}.gastos||[]).length,m:({MEU}.movs||[]).length,c:({MEU}.conciliacoes||[]).length}})")
            await pg.reload(); await pg.wait_for_timeout(2000); await ir(pg, "contas/bancos"); await pg.wait_for_timeout(800)
            g2 = await pg.evaluate(f"JSON.stringify({{g:({MEU}.gastos||[]).length,m:({MEU}.movs||[]).length,c:({MEU}.conciliacoes||[]).length}})")
            check(g1 == g2, "recarregar não duplica nada")
            await foto(pg, "02_conferidos_390", "#conferir")
            fe = pg.locator("#conferir details.cm-dobra", has_text="Já conferidos")
            if await fe.count():
                await fe.locator("summary").click(); await pg.wait_for_timeout(200)
                check(await fe.locator("[data-cm-desfazer-c]").count() >= 1, "já conferidos têm desfazer")
                await foto(pg, "03_ja_conferidos_390", "#conferir")

            print("\n== 5. Hoje ==")
            # Um movimento novo esperando decisão: a Hoje mostra o link discreto
            await pg.evaluate("""(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('savia-wallet:bank-demo:')); const d=JSON.parse(localStorage.getItem(k));
              const cc=d.contas.find(c=>c.tipo==='cartao'); d.transacoes.push({id:'tx-novo',conta_id:cc.id,conexao_id:cc.conexao_id,id_externo:'demo-novo',data:new Date().toISOString().slice(0,10),valor:-9.9,moeda:'USD',descricao:'CAFE TESTE',estabelecimento:'Cafe Teste',pendente:false,removida_em:null,motivo_remocao:null});
              localStorage.setItem(k, JSON.stringify(d));})()""")
            await pg.reload(); await pg.wait_for_timeout(2000); await ir(pg, "hoje"); await pg.wait_for_timeout(1200)
            hj = pg.locator(".hj-conferir")
            check(await hj.count() == 1 and "para conferir" in await hj.inner_text(), "Hoje: link discreto para conferir movimentos")
            await foto(pg, "04_hoje_link_390", ".ciclo-resumo")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            ruim = await pg.evaluate("document.documentElement.scrollWidth") > 391
            check(not ruim, "390px sem rolagem horizontal")
            await c.close()

            print("\n== 6. Desktop ==")
            c = await contexto(b, 1280, 900); pg = await entrar(c); await ir(pg, "contas/bancos")
            await pg.click("[data-bc-conectar]"); await pg.wait_for_timeout(1200)
            await foto(pg, "05_desktop_bancos")
            ruim = await pg.evaluate("document.documentElement.scrollWidth") > 1281
            check(not ruim and not pg.erros, f"desktop sem rolagem horizontal e sem erros {pg.erros[:1]}")
            await c.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
