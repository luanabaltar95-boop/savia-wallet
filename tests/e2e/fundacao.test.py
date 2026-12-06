"""Auditoria funcional da Product Foundation (Release 001) na pilha local com o Auth oficial.
Dados fictícios. Cobre: carteira vazia, onboarding com vários objetivos, principal, edição,
troca de principal, progresso ligado aos dados, reaproveitamento, persistência no banco,
isolamento, sem internet, conflito entre dois aparelhos, 320/375/390/430 px.
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/fundacao.test.py"""
import asyncio, json, os, subprocess, sys, time, urllib.request, urllib.error
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UMD = os.environ.get("SBJS", "/tmp/sbjs/umd-global.js")
URL, AUTH, REST = "http://127.0.0.1:8765/", "http://127.0.0.1:9999", "http://127.0.0.1:3999"
SENHA = "Senha-fundacao-2026"
SHOTS = "/tmp/audit"
os.makedirs(SHOTS, exist_ok=True)
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
CH = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()
ANON, SERV = CH[0], CH[1]
ok = falhas = 0
resultados = []

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c); resultados.append((bool(c), n))

def http(metodo, url, corpo=None, token=None, chave=ANON):
    h = {"Content-Type": "application/json", "apikey": chave}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, method=metodo, headers=h, data=json.dumps(corpo).encode() if corpo is not None else None)
    try: r = web.open(req, timeout=20); return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

def sql(q): return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", q], text=True).strip()
def dados(u):
    t = sql(f"select c.dados::text from wallet_carteiras c join wallet_perfis p using (user_id) where p.usuario='{u}'")
    return json.loads(t) if t else {}

async def pagina(b, w=390):
    ctx = await b.new_context(viewport={"width": w, "height": 844})
    await ctx.add_init_script(path=UMD)
    await ctx.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await ctx.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await ctx.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5}}'))
    pg = await ctx.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    return pg

async def criar(pg, u):
    await pg.goto(URL); await pg.wait_for_timeout(1200)
    await pg.click("[data-modo=criar]"); await pg.fill("#lg-user", u); await pg.fill("#lg-email", f"{u}@teste.local")
    await pg.fill("#lg-pass", SENHA); await pg.fill("#lg-pass2", SENHA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2800)

async def entrar(pg, u):
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1200)
    if await pg.locator("#lg-user").count():
        await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", SENHA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)

async def texto(pg): return await pg.locator("main").inner_text()
async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(700)

async def abrir_sec(pg, sec):
    # PX-002: Ajustes é um menu; cada seção é uma tela (#ajustes/<sec>)
    await pg.evaluate(f"location.hash = 'ajustes/{sec}'")
    await pg.wait_for_timeout(500)

async def larguras(pg, nome):
    for w in (320, 375, 390, 430):
        await pg.set_viewport_size({"width": w, "height": 844}); await pg.wait_for_timeout(250)
        sw = await pg.evaluate("document.documentElement.scrollWidth")
        check(sw <= w, f"{nome}: cabe em {w}px (largura {sw})")
    await pg.set_viewport_size({"width": 390, "height": 844})

async def main():
    subprocess.call(["pkill", "-f", "gateway.py"]); subprocess.call(["pkill", "-f", "http.server 8765"])
    subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/gateway.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
    # Evolução 002: banco com a 0012 (sincronização com versão) e sem a 0011
    subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0012"], stdout=subprocess.DEVNULL, env={**os.environ, "PULAR": "0011"})
    sfx = str(int(time.time()))[-5:]
    U1, U2, U3 = f"fund{sfx}", f"vazia{sfx}", f"migr{sfx}"
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")

        print("\n== Carteira inicialmente vazia ==")
        pg = await pagina(b)
        await criar(pg, U2)
        check("O que você deseja alcançar?" in await texto(pg), "conta nova abre o onboarding")
        await larguras(pg, "onboarding passo 1")
        await pg.click("#cm-pular"); await pg.wait_for_timeout(1500)
        t = await texto(pg)
        check(await pg.locator("#nav").is_visible() and not pg.erros, "pular: Home de carteira vazia abre sem erros")
        check("CONFIRMADO" not in t.upper().replace("NÃO CONFIRMADO", ""), "carteira vazia não mostra número como confirmado")
        await pg.screenshot(path=f"{SHOTS}/f1-carteira-vazia.png", full_page=True)
        for h in ["hoje", "contas", "planejar", "dividir", "ajustes"]:
            await ir(pg, h)
        check(not pg.erros, f"carteira vazia: todas as páginas sem erros {pg.erros[:1]}")
        await pg.context.close()

        print("\n== Onboarding com vários objetivos e principal ==")
        pg = await pagina(b)
        await criar(pg, U1)
        for t_ in ("organizar", "compra", "reserva"): await pg.click(f"[data-ob-tipo={t_}]")
        await pg.click("[data-ob-principal=compra]"); await pg.wait_for_timeout(200)
        await pg.screenshot(path=f"{SHOTS}/f2-varios-objetivos.png", full_page=True)
        await pg.click("#onb-seguir"); await pg.wait_for_timeout(500)
        await larguras(pg, "onboarding passo 2")
        await pg.fill("#cm-salario", "1200"); await pg.fill("#cm-banco", "Banco Teste"); await pg.select_option("#cm-moeda", "USD")
        await pg.fill("#ob-compra-nome", "Viagem"); await pg.fill("#ob-compra-alvo", "4000"); await pg.fill("#ob-compra-semanal", "100")
        await pg.click("#comecar button[type=submit]"); await pg.wait_for_timeout(2500)
        t = await texto(pg)
        topo = (await pg.locator(".objetivo-card").inner_text()) if await pg.locator(".objetivo-card").count() else ""
        check("Minha meta" in topo and "Viagem" in topo, "Home: o principal (Viagem) aparece no topo com a estrela")
        await pg.screenshot(path=f"{SHOTS}/f3-home-principal-compra.png", full_page=True)
        await larguras(pg, "Home com objetivos")
        d = dados(U1); obs = d.get("config", {}).get("objetivos", [])
        check(len(obs) == 3 and [o["tipo"] for o in obs if o.get("principal")] == ["compra"], f"banco: 3 objetivos, principal = compra ({[(o['tipo'], o.get('principal')) for o in obs]})")
        via = [o for o in obs if o["tipo"] == "compra"][0]
        check(via.get("alvo") == 4000 and via.get("semanal") == 100 and via.get("nome") == "Viagem", "banco: valor, ritmo e nome do objetivo")
        check(any(b_.get("banco") == "Banco Teste" for b_ in d.get("bancos", [])) and d.get("config", {}).get("entradas"), "banco: banco e salário do onboarding")
        check(d.get("config", {}).get("moeda") == "USD", "banco: moeda escolhida")

        print("\n== Editar objetivo e trocar o principal ==")
        await ir(pg, "ajustes"); await abrir_sec(pg, "objetivo")
        await pg.click(f"[data-ob-menu='{via['id']}']"); await pg.wait_for_timeout(200)
        await pg.click(f"[data-ob-editar='{via['id']}']"); await pg.wait_for_timeout(300)
        f = pg.locator(f"[data-ob-form='{via['id']}']")
        await f.locator("input[id$='-alvo']").fill("6000")
        await f.locator("button[type=submit]").click(); await pg.wait_for_timeout(2000)
        via2 = [o for o in dados(U1)["config"]["objetivos"] if o["id"] == via["id"]][0]
        check(via2.get("alvo") == 6000, "editar: novo valor gravado no banco")
        res = [o for o in dados(U1)["config"]["objetivos"] if o["tipo"] == "reserva"][0]
        await pg.click(f"[data-ob-menu='{res['id']}']"); await pg.wait_for_timeout(200)
        await pg.click(f"[data-ob-principal-set='{res['id']}']"); await pg.wait_for_timeout(2000)
        obs = dados(U1)["config"]["objetivos"]
        check([o["tipo"] for o in obs if o.get("principal")] == ["reserva"], "trocar principal: gravado no banco")
        await ir(pg, "home")
        t = await texto(pg)
        topo = await pg.locator(".objetivo-card").inner_text()
        check("Minha meta" in topo and "Reserva" in topo, "Home acompanha o novo principal")
        await pg.screenshot(path=f"{SHOTS}/f4-home-principal-reserva.png", full_page=True)

        print("\n== Progresso ligado aos dados (Organizar) ==")
        org = [o for o in obs if o["tipo"] == "organizar"][0]
        await pg.click(f"[data-ob-principal]") if False else None
        await ir(pg, "ajustes"); await abrir_sec(pg, "objetivo")
        await pg.click(f"[data-ob-menu='{org['id']}']"); await pg.click(f"[data-ob-principal-set='{org['id']}']"); await pg.wait_for_timeout(1500)
        await ir(pg, "home")  # Organizar agora é o principal: já está no topo
        antes = await pg.locator("main").inner_text()
        pct_antes = [l for l in antes.split("\n") if "cuidados em dia" in l]
        # Ajustes → Contas a pagar → "Adicionar em <categoria>" abre a folha "Adicionar conta a pagar"
        await ir(pg, "ajustes"); await abrir_sec(pg, "contas")
        # PX-002: categorias recolhíveis no gerenciador compartilhado; abro a primeira
        await pg.evaluate("(()=>{const d=document.querySelector('details[data-gc-cat]'); if(d && !d.open) d.querySelector('summary').click();})()"); await pg.wait_for_timeout(300)
        await pg.locator("[data-cadastro=pagar][data-cat]").first.click(); await pg.wait_for_timeout(500)
        check(await pg.locator("#cadastro").is_visible(), "Adicionar em <categoria>: o formulário aparece")
        await pg.fill("#cadastro #nome", "Aluguel teste"); await pg.fill("#cadastro #valor", "800")
        await pg.click("label:has(input[name=rec][value=mensal])"); await pg.wait_for_timeout(300)  # PX-002: Repete = Única · Semanal · Mensal · Outra
        await pg.select_option("#cadastro select[name=diaMes]", "20")
        await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(2000)
        await ir(pg, "home")
        depois = await pg.locator("main").inner_text()
        pct_depois = [l for l in depois.split("\n") if "cuidados em dia" in l]
        check(pct_antes and pct_depois and pct_antes != pct_depois, f"cadastrar uma conta muda o progresso do Organizar ({pct_antes} → {pct_depois})")
        await pg.screenshot(path=f"{SHOTS}/f6-organizar.png", full_page=True)
        check(len(dados(U1).get("config", {}).get("mensais", []) or []) + len(dados(U1).get("config", {}).get("semanais", []) or []) >= 1, "a conta cadastrada está no banco")
        check(not pg.erros, f"sem erros {pg.erros[:1]}")

        print("\n== Sem internet e volta ==")
        await ir(pg, "contas/gastos")
        await pg.context.set_offline(True)
        await pg.click("#add-gasto"); await pg.fill("#cadastro #valor", "9.99"); await pg.fill("#cadastro #desc", "GASTO-OFFLINE"); await pg.click("#cadastro button[type=submit]")
        await pg.wait_for_timeout(2500)
        corpo = await pg.locator("body").inner_text()
        check("salvo neste aparelho" in corpo, "sem internet: avisa que está salvo neste aparelho")
        check("GASTO-OFFLINE" not in json.dumps(dados(U1)), "sem internet: ainda não está no banco (esperado)")
        await pg.context.set_offline(False); await pg.wait_for_timeout(3000)
        volta_sozinho = "GASTO-OFFLINE" in json.dumps(dados(U1))
        check(volta_sozinho, "volta sozinho ao reconectar, sem recarregar nem mexer")
        await pg.reload(); await pg.wait_for_timeout(3500)
        check("GASTO-OFFLINE" in json.dumps(dados(U1)), "ao reabrir com internet, o gasto feito sem internet chega ao banco")

        print("\n== Conflito: dois aparelhos abertos na mesma conta ==")
        pg2 = await pagina(b); await entrar(pg2, U1); await ir(pg2, "contas/gastos")
        await ir(pg, "contas/gastos")
        await pg.click("#add-gasto"); await pg.fill("#cadastro #valor", "1.11"); await pg.fill("#cadastro #desc", "GASTO-APARELHO-A"); await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(2500)
        await pg2.click("#add-gasto"); await pg2.fill("#cadastro #valor", "2.22"); await pg2.fill("#cadastro #desc", "GASTO-APARELHO-B"); await pg2.click("#cadastro button[type=submit]"); await pg2.wait_for_timeout(2500)
        s = json.dumps(dados(U1))
        conflito_ok = "GASTO-APARELHO-A" in s and "GASTO-APARELHO-B" in s
        check(conflito_ok, f"dois aparelhos abertos: as duas mudanças ficam no banco (A={'GASTO-APARELHO-A' in s}, B={'GASTO-APARELHO-B' in s})")
        await pg2.context.close()

        print("\n== Reaproveitamento (carteira com dados de antes) ==")
        st, u = http("POST", f"{AUTH}/admin/users", {"email": f"{U3}@teste.local", "password": SENHA, "email_confirm": True, "user_metadata": {"usuario": U3}}, token=SERV, chave=SERV)
        st, s3 = http("POST", f"{AUTH}/token?grant_type=password", {"email": f"{U3}@teste.local", "password": SENHA})
        http("POST", f"{REST}/wallet_carteiras", {"user_id": u["id"], "dados": {"bancos": [{"id": "bmi7777777", "banco": "Banco Antigo", "tipo": "checking"}], "config": {"entradas": [{"id": "en-x", "nome": "Salário", "tipo": "fixo", "valor": 900, "conta": "bmi7777777"}], "ciclo": {"freq": "semanal", "dia": 5}}, "updatedAt": 5}}, token=s3["access_token"])
        pg3 = await pagina(b); await entrar(pg3, U3)
        t = await texto(pg3)
        check("O que você deseja alcançar?" not in t and await pg3.locator("#nav").is_visible(), "carteira que já tem dados não passa de novo pelo onboarding")
        await ir(pg3, "ajustes"); await abrir_sec(pg3, "objetivo")
        await pg3.click("[data-ob-novo]"); await pg3.wait_for_timeout(300)
        await pg3.click("[data-ob-tipo=reserva]"); await pg3.wait_for_timeout(400)
        novo = pg3.locator("form[data-ob-form^='novo']")
        ids = await novo.evaluate("f=>[...f.querySelectorAll('input,select')].map(i=>i.id)")
        check(not any(("salario" in i or "banco" in i or "freq" in i) for i in ids), f"novo objetivo não pergunta de novo salário nem banco ({ids})")
        await novo.evaluate("f=>f.requestSubmit()"); await pg3.wait_for_timeout(2000)
        await ir(pg3, "home"); t = await texto(pg3)
        check("Falta: Quando e quanto recebo" not in t and "Falta: Minhas contas bancárias" not in t, "Home não pede o que já está cadastrado (salário, banco)")
        await pg3.screenshot(path=f"{SHOTS}/f5-reaproveita.png", full_page=True)
        d3 = dados(U3)
        check(any(b_["banco"] == "Banco Antigo" for b_ in d3.get("bancos", [])) and len(d3.get("bancos", [])) == 1 and len(d3.get("config", {}).get("objetivos", [])) >= 1, "dados antigos preservados, sem duplicar; objetivo novo gravado")

        print("\n== Isolamento ==")
        tok = json.loads(await pg3.evaluate("localStorage.getItem('savia-wallet-auth')"))["access_token"]
        st, linhas = http("GET", f"{REST}/wallet_carteiras?select=user_id,dados", token=tok)
        check(st == 200 and len(linhas) == 1 and U1 not in json.dumps(linhas) and "Viagem" not in json.dumps(linhas), "isolamento: só a própria carteira")
        check(not pg.erros and not pg3.erros, f"sem erros nas páginas {(pg.erros + pg3.erros)[:1]}")
        await b.close()
    print(f"\n{ok} ok, {falhas} falhas")
    json.dump(resultados, open(f"{SHOTS}/fundacao.json", "w"), ensure_ascii=False)

asyncio.run(main())
