"""Bank Connect B5.1 — validação da interface (modo demonstração, dados fictícios). Porta 8766.
1. HSA aparece como recurso restrito (fora da soma); empréstimo mostra só o que o banco informou.
2. Dívida do cartão: diferença banco × Savia aparece para revisar (nunca troca sozinha).
3. Movimento de antes da conexão: só consulta (não aparece para conferir).
4. Escolha manual: "É outra conta/entrada" lista os compromissos e aplica.
5. Regras automáticas: lista, desligar e religar.
6. 320 px, 430 px e desktop sem rolagem horizontal e sem erros. Capturas em /tmp/b51/.
Uso: python3 tests/ui/b51.test.py"""
import asyncio, os, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relogio import fixar_relogio

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
CAP = "/tmp/b51"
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

DEMO = "(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('savia-wallet:bank-demo:')); return [k, JSON.parse(localStorage.getItem(k))]})()"
async def mexer_demo(pg, js):
    await pg.evaluate("(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('savia-wallet:bank-demo:')); const d=JSON.parse(localStorage.getItem(k)); " + js + "; localStorage.setItem(k, JSON.stringify(d));})()")

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b, 320, 760); pg = await entrar(c); await ir(pg, "contas/bancos")
            await pg.click("[data-bc-conectar]"); await pg.wait_for_timeout(1200)
            bancos = await pg.evaluate(f"({MEU}.bancos||[]).map(b=>b.banco)")
            cartoes = await pg.evaluate(f"({MEU}.config.cartoes||[]).map(c=>c.nome)")
            await ligar(pg, "Conta Corrente de Teste", bancos[0])
            await ligar(pg, "Cartão de Teste", cartoes[0])
            # Dados fictícios extras: HSA, empréstimo sem detalhes, movimento antigo, regra autorizada
            await mexer_demo(pg, """
              const cx=d.conexoes[0].id, chk=d.contas.find(c=>c.tipo==='corrente');
              const base={conexao_id:cx,vinculo_tipo:null,vinculo_id:null,encerrada_em:null,saldo_em:new Date().toISOString(),moeda:'USD',saldo_atual:null,saldo_disponivel:null,divida:null,limite:null,credito_disponivel:null};
              d.contas.push({...base,id:'hsa-1',id_externo:'demo-hsa',tipo:'outro',subtipo:'hsa',nome:'Conta Saúde',final:'7777',saldo_atual:500});
              d.contas.push({...base,id:'loan-1',id_externo:'demo-loan',tipo:'emprestimo',subtipo:'student',nome:'Empréstimo Estudantil',final:'8888',divida:9000});
              d.passivos.push({conta_id:'loan-1',saldo_ultima_fatura:null,minimo:null,vencimento:'2027-01-05',aprs:[{tipo:'juros',percentual:5.25}],em_atraso:false});
              const antigo=new Date(Date.now()-40*864e5).toISOString().slice(0,10);
              d.transacoes.push({id:'tx-antigo',conta_id:chk.id,conexao_id:cx,id_externo:'demo-antigo',data:antigo,valor:-77,moeda:'USD',descricao:'OLD BILL',estabelecimento:null,categoria_provedor:null,pendente:false,removida_em:null,motivo_remocao:null,revisar:false});
              d.regras=[{id:'rg-demo',conta_id:chk.id,tipo:'conta',alvo_id:'x',valor:12.99,tolerancia:1,moeda:'USD',janela_antes:3,janela_depois:3,descricao_contem:'streaming teste',ativa:true,versao:1,autorizada_em:new Date().toISOString(),desativada_em:null,criada_em:new Date().toISOString()}];""")
            await pg.reload(); await pg.wait_for_timeout(2000); await ir(pg, "contas/bancos"); await pg.wait_for_timeout(900)

            print("\n== 1. Saldos e classificação ==")
            hsa = pg.locator(".bc-conta", has_text="Conta Saúde")
            ht = await hsa.inner_text() if await hsa.count() == 1 else ""
            check(all(x in ht for x in ("restrito", "fora da soma", "HSA/FSA")), "HSA: recurso restrito, fora da soma")
            soma = await pg.locator(".bc-sub", has_text="Nos bancos conectados").first.inner_text()
            check("500," not in soma and "1.250,40" in soma, f"soma só com a conta corrente ({soma.strip()[:60]})")
            loan = pg.locator(".bc-conta", has_text="Empréstimo Estudantil")
            await loan.locator("summary").click()  # 002: detalhes do empréstimo ficam recolhidos
            lt = await loan.inner_text()
            check("juros 5.25%" in lt and "vence 05/01" in lt and "completo à mão" in lt, "empréstimo: só o que o banco informou; o resto à mão")
            await foto(pg, "01_contas_320", ".bc-cx")

            print("\n== 2. Dívida do cartão ==")
            cc = pg.locator(".bc-conta", has_text="Cartão de Teste")
            ct = await cc.inner_text()
            savia = await pg.evaluate(f"(()=>{{const m={MEU}; return m.config.cartoes[0].saldo}})()")
            check(("Dívida: banco" in ct) == (abs(410 - float(savia or 0)) >= 1), f"diferença banco × Savia só aparece quando existe (Savia {savia})")
            check("Nada muda sozinho" in ct or "Dívida: banco" not in ct, "nunca troca sozinha")

            print("\n== 3. Antes da conexão ==")
            card = pg.locator("#conferir")
            hist = card.locator("details.cm-dobra", has_text="Antes da conexão")
            check(await hist.count() == 1, "movimento antigo vai para 'Antes da conexão · só consulta'")
            check(await card.locator(".cm-linha:not(.historico)", has_text="OLD BILL").filter(has=pg.locator("button")).count() == 0, "não aparece para conferir")

            print("\n== 4. Escolha manual ==")
            outra = card.locator("[data-cm-outra]").first
            if await outra.count():
                await outra.click(); await pg.wait_for_timeout(300)
            sel = card.locator("select[data-cm-sel]").first
            check(await sel.count() == 1, "há uma escolha manual de conta/entrada")
            n_op = await sel.locator("option").count()
            check(n_op >= 2, f"opções listadas ({n_op - 1})")
            await foto(pg, "02_escolha_320", "#conferir")
            if n_op >= 2:
                c0 = await pg.evaluate(f"({MEU}.conciliacoes||[]).length")
                await sel.select_option(index=1); await pg.wait_for_timeout(700)
                c1 = await pg.evaluate(f"({MEU}.conciliacoes||[]).length")
                check(c1 == c0 + 1, "escolher aplica uma conferência")

            print("\n== 5. Regras automáticas ==")
            rg = pg.locator("#conferir details.cm-dobra", has_text="Regras automáticas")
            check(await rg.count() == 1, "lista de regras aparece")
            await rg.locator("summary").click(); await pg.wait_for_timeout(200)
            await rg.locator("[data-cm-regra-ativa]").first.click(); await pg.wait_for_timeout(900)
            d = await pg.evaluate(DEMO)
            check(d[1]["regras"][0]["ativa"] is False and d[1]["regras"][0]["versao"] == 2, "desligar: regra para (nova versão)")
            rg = pg.locator("#conferir details.cm-dobra", has_text="Regras automáticas")
            await rg.locator("summary").click(); await pg.wait_for_timeout(200)
            check("religar" in await rg.inner_text(), "religar disponível")
            await foto(pg, "03_regras_320", "#conferir")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            check(await pg.evaluate("document.documentElement.scrollWidth") <= 321, "320px sem rolagem horizontal")
            for w in (430, 1280):
                await pg.set_viewport_size({"width": w, "height": 900}); await pg.wait_for_timeout(400)
                check(await pg.evaluate("document.documentElement.scrollWidth") <= w + 1, f"{w}px sem rolagem horizontal")
            await foto(pg, "04_desktop")
            await c.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falharam")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
