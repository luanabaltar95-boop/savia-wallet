"""Integridade dos dados no aparelho e na troca de conta (pré-merge da Release 001).
Pilha local com o Auth oficial configurado como a produção (AUTH_PRODUCAO=1). Dados fictícios.
  1. Cópia antiga (versão publicada) com alterações não sincronizadas: volta só com prova de dono
  2. Sem prova (mesma chave, registros diferentes; ou conta sem carteira no banco): nada importado, nada apagado
  3. Troca de conta na mesma aba: rascunhos, caches e gravação pendente não passam para a outra conta
  4. Nenhuma gravação antes de a carteira ser conferida com o banco
  5. Redirecionamento externo recusado (Auth e função); tokens da URL trocados na hora
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/dados_locais.test.py"""
import asyncio, json, os, quopri, re, subprocess, sys, time, urllib.parse, urllib.request, urllib.error
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UMD = os.environ.get("SBJS", "/tmp/sbjs/umd-global.js")
URL, AUTH, REST, FUNC = "http://127.0.0.1:8765/", "http://127.0.0.1:9999", "http://127.0.0.1:3999", "http://127.0.0.1:54321/functions/v1/entrar"
SENHA = "Senha-de-teste-2026"
EMAILS = "/tmp/e2e-emails-full.txt"
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
CH = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()
ANON, SERV = CH[0], CH[1]
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

def http(metodo, url, corpo=None, token=None, chave=ANON, extra=None):
    h = {"Content-Type": "application/json", "apikey": chave, **(extra or {})}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, method=metodo, headers=h, data=json.dumps(corpo).encode() if corpo is not None else None)
    try: r = web.open(req, timeout=20); return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

def sql(q): return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", q], text=True).strip()

def conta(usuario, bancos=None):
    st, u = http("POST", f"{AUTH}/admin/users", {"email": f"{usuario}@teste.local", "password": SENHA, "email_confirm": True, "user_metadata": {"usuario": usuario}}, token=SERV, chave=SERV)
    assert st == 200, (st, u)
    if bancos is not None:
        st, s = http("POST", f"{AUTH}/token?grant_type=password", {"email": f"{usuario}@teste.local", "password": SENHA})
        st2, _ = http("POST", f"{REST}/wallet_carteiras", {"user_id": u["id"], "dados": {"config": {"onboarding": True}, "bancos": bancos, "updatedAt": 100}}, token=s["access_token"])
        assert st2 in (200, 201), st2
    return u["id"]

def carteira(uid): return sql(f"select coalesce(dados::text,'') from wallet_carteiras where user_id='{uid}'")

def emails_para(dest):
    blocos = open(EMAILS, encoding="utf8").read().split("=====")
    return [quopri.decodestring(b.encode()).decode("utf8", "replace") for b in blocos if re.search(rf"^To: .*{re.escape(dest)}", b, re.M)]

def link_para(dest):
    for _ in range(25):
        es = emails_para(dest)
        if es: break
        time.sleep(0.3)
    return re.findall(r'href="([^"]+)"', es[-1])[0].replace("&amp;", "&")

B = lambda i, n: {"id": i, "banco": n, "tipo": "checking"}

async def pagina(b):
    ctx = await b.new_context(viewport={"width": 390, "height": 844})
    pg = await ctx.new_page()
    pg.erros, pg.escritas = [], []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.add_init_script(path=UMD)
    await pg.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await pg.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    return pg

async def entrar(pg, usuario):
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1200)
    await pg.fill("#lg-user", "@" + usuario); await pg.fill("#lg-pass", SENHA)
    await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)

async def sair(pg):
    await pg.evaluate("location.hash = 'ajustes'"); await pg.wait_for_timeout(500)
    await pg.click("#sair"); await pg.wait_for_timeout(1500)

async def main():
    subprocess.call(["pkill", "-f", "gateway.py"])
    if subprocess.call(["pgrep", "-f", "smtp.py"], stdout=subprocess.DEVNULL):
        subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/smtp.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/gateway.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0010"], stdout=subprocess.DEVNULL, env={**os.environ, "AUTH_PRODUCAO": "1"})
    open(EMAILS, "w").close()
    ana = conta("ana", [B("bmiaaa1111", "Banco A1"), B("bmiaaa2222", "Banco A2")])
    bia = conta("bia", [B("bmibbb1111", "Banco B1"), B("bmibbb2222", "Banco B2")])
    cris = conta("cris")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")

        print("\n== 1. cópia antiga com prova de dono ==")
        pg = await pagina(b)
        await pg.goto(URL); await pg.wait_for_timeout(800)
        antiga_ana = {"updatedAt": int(time.time() * 1000), "config": {"onboarding": True},
                      "bancos": [B("bmiaaa1111", "Banco A1"), B("bmiaaa2222", "Banco A2"), B("bmiaaa3333", "BANCO-NAO-SINCRONIZADO")]}
        await pg.evaluate("v => localStorage.setItem('savia-wallet:ana', JSON.stringify(v))", antiga_ana)
        await entrar(pg, "ana")
        corpo = await pg.locator("body").inner_text()
        check("Recuperei alterações" in corpo, "avisa que recuperou alterações não salvas")
        check("BANCO-NAO-SINCRONIZADO" in carteira(ana), "alteração não sincronizada da versão antiga chegou ao banco")
        bkp = await pg.evaluate(f"localStorage.getItem('savia-wallet:u:{ana}:antes-de-recuperar')")
        check(bkp and "Banco A2" in bkp and "BANCO-NAO" not in bkp, "versão do banco substituída ficou guardada neste aparelho")
        leg = json.loads(await pg.evaluate("localStorage.getItem('savia-wallet:ana')"))
        check(leg.get("_migradoPara") == ana and len(leg["bancos"]) == 3, "cópia antiga marcada como migrada, não apagada")
        await sair(pg); await entrar(pg, "ana")
        check("Recuperei alterações" not in await pg.locator("body").inner_text(), "não recupera duas vezes")

        print("\n== 2. sem prova: nada importado, nada apagado ==")
        antiga_bia = json.dumps({"updatedAt": int(time.time() * 1000) + 5000, "config": {"onboarding": True}, "bancos": [B("bmizzz9999", "DADO-SEM-PROVA")]})
        await sair(pg)
        await pg.evaluate("v => localStorage.setItem('savia-wallet:bia', v)", antiga_bia)
        await entrar(pg, "bia")
        check("DADO-SEM-PROVA" not in carteira(bia) and "Banco B1" in carteira(bia), "mesma chave, registros diferentes: nada importado")
        check(await pg.evaluate("localStorage.getItem('savia-wallet:bia')") == antiga_bia, "cópia sem prova continua intacta no aparelho")
        check("Recuperei" not in await pg.locator("body").inner_text(), "sem aviso de recuperação")
        await sair(pg)
        antiga_cris = json.dumps({"updatedAt": int(time.time() * 1000), "config": {"onboarding": True}, "bancos": [B("bmiccc1111", "DADO-CRIS-ANTIGO")]})
        await pg.evaluate("v => localStorage.setItem('savia-wallet:cris', v)", antiga_cris)
        await entrar(pg, "cris")
        check("DADO-CRIS-ANTIGO" not in carteira(cris), "conta sem carteira no banco: cópia antiga não é importada")
        check(await pg.evaluate("localStorage.getItem('savia-wallet:cris')") == antiga_cris, "e continua intacta")
        check("O que você deseja alcançar?" in await pg.locator("main").inner_text(), "a conta abre vazia (onboarding)")
        await sair(pg)

        print("\n== 3. troca de conta na mesma aba ==")
        await entrar(pg, "ana")
        await pg.evaluate("location.hash = 'contas/gastos'"); await pg.wait_for_timeout(800)
        await pg.click("#add-gasto"); await pg.wait_for_timeout(300)
        await pg.fill("#cadastro #desc", "RASCUNHO-DA-ANA"); await pg.fill("#cadastro #valor", "7")
        await pg.wait_for_timeout(200)
        # Sai com a folha aberta (ex.: sessão que expira): o rascunho não pode ir para a próxima conta
        await pg.evaluate("location.hash = 'ajustes'"); await pg.wait_for_timeout(500)
        await pg.evaluate("document.querySelector('#sair').click()"); await pg.wait_for_timeout(1500)
        await entrar(pg, "bia")
        check(await pg.locator("#cadastro").count() == 0, "a folha aberta da conta anterior não aparece para a nova")
        await pg.evaluate("location.hash = 'contas/gastos'"); await pg.wait_for_timeout(800)
        await pg.click("#add-gasto"); await pg.wait_for_timeout(300)
        v = await pg.locator("#cadastro #desc").input_value()
        check(v == "" and "RASCUNHO-DA-ANA" not in await pg.content(), "rascunho da conta anterior não aparece para a nova")
        check("Banco A" not in await pg.locator("main").inner_text(), "nada da carteira anterior na tela")
        cb = carteira(bia)
        check("bmiaaa" not in cb and "Banco B1" in cb, "carteira da nova conta no banco sem dados da anterior")
        # gravação pendente da conta anterior é gravada antes de sair
        await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
        await pg.evaluate("location.hash = 'contas/gastos'"); await pg.wait_for_timeout(600)
        await pg.click("#add-gasto"); await pg.wait_for_timeout(300)
        await pg.fill("#cadastro #valor", "12.34"); await pg.fill("#cadastro #desc", "GASTO-ANTES-DE-SAIR")
        await pg.click("#cadastro button[type=submit]")
        await pg.evaluate("location.hash = 'ajustes'"); await pg.wait_for_timeout(150)
        await pg.click("#sair"); await pg.wait_for_timeout(1500)
        check("GASTO-ANTES-DE-SAIR" in carteira(bia), "mudança feita logo antes de sair foi gravada na conta certa")
        check("GASTO-ANTES-DE-SAIR" not in carteira(ana), "e não na outra conta")
        local = await pg.evaluate("JSON.stringify(Object.fromEntries(Object.entries(localStorage)))")
        # Evolução 002 (P10): com tudo enviado, sair apaga a cópia da conta e o controle de sincronização.
        # Ficam de propósito: cópias antigas (só mexidas com prova de dono) e o backup ":antes-de-recuperar".
        chaves = [k for k in json.loads(local) if k.startswith("savia-wallet:u:")]
        principais = [k for k in chaves if not k.endswith(":antes-de-recuperar")]
        check(principais == [], f"tudo enviado: sair apaga a cópia local e o controle de sincronização {principais}")
        check("GASTO-ANTES" not in local, "o último gasto não fica no aparelho depois de sair")
        check(not pg.erros, f"sem erros na página {pg.erros[:1]}")
        await pg.context.close()

        print("\n== 4. nada é gravado antes de conferir com o banco ==")
        pg = await pagina(b)
        eventos = []
        async def atrasar(route):
            if route.request.method == "GET":
                eventos.append(("leitura-pedida", time.time())); await asyncio.sleep(2.5)
                await route.continue_(); eventos.append(("leitura-liberada", time.time()))
            else:
                eventos.append(("escrita", time.time())); await route.continue_()
        await pg.route("**/rest/v1/wallet_carteiras*", atrasar)
        await pg.goto(URL); await pg.wait_for_timeout(800)
        await pg.evaluate(f"localStorage.setItem('savia-wallet:u:{bia}', JSON.stringify({{_dono:'{bia}', updatedAt: 1, bancos: []}}))")
        antes = carteira(bia)
        await entrar(pg, "bia"); await pg.wait_for_timeout(2500)
        lib = [t for e, t in eventos if e == "leitura-liberada"]
        esc = [t for e, t in eventos if e == "escrita"]
        check(lib and all(t > lib[0] for t in esc), f"nenhuma gravação antes da leitura do banco ({[e for e, _ in eventos]})")
        check(carteira(bia) == antes, "cópia local velha e vazia não sobrescreveu a carteira do banco")
        await pg.context.close()

        print("\n== 5. redirecionamentos e tokens ==")
        for destino in ["https://evil.example/", "http://127.0.0.1:8765.evil.example/", "http://evil.example/?x=http://127.0.0.1:8765/"]:
            open(EMAILS, "w").close()
            http("POST", f"{AUTH}/recover?redirect_to={urllib.parse.quote(destino, safe='')}", {"email": "ana@teste.local"})
            lk = link_para("ana@teste.local")
            rt = urllib.parse.parse_qs(urllib.parse.urlparse(lk).query).get("redirect_to", [""])[0]
            check(rt.startswith("http://127.0.0.1:8765") and "evil" not in rt, f"Auth recusa destino externo {destino} → {rt}")
            time.sleep(1.1)
        open(EMAILS, "w").close()
        st, _ = http("POST", FUNC, {"acao": "recuperar", "login": "@bia", "redirectTo": "https://evil.example/"})
        lk = link_para("bia@teste.local")
        rt = urllib.parse.parse_qs(urllib.parse.urlparse(lk).query).get("redirect_to", [""])[0]
        check(st == 200 and "evil" not in rt, f"função não repassa destino externo ({rt or 'Site URL'})")
        # convite no formato padrão: os tokens que vieram na URL deixam de valer
        open(EMAILS, "w").close()
        st, _ = http("POST", f"{AUTH}/invite", {"email": "dora@teste.local"}, token=SERV, chave=SERV)
        lk = link_para("dora@teste.local")
        pg = await pagina(b)
        finais = []
        pg.on("framenavigated", lambda f: finais.append(f.url) if f == pg.main_frame else None)
        await pg.goto(lk); await pg.wait_for_timeout(2000)
        url_tokens = next((u for u in finais if "refresh_token=" in u), "")
        rt_url = urllib.parse.parse_qs(urllib.parse.urlparse(url_tokens).fragment).get("refresh_token", [""])[0]
        check(rt_url and "refresh_token" not in pg.url, "token chegou no # e saiu da barra de endereço")
        await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
        check(await pg.locator("#ct-user").count() == 1, "convite aceito (Configurar minha conta)")
        time.sleep(11)  # intervalo de reuso do refresh token no Auth (10 s)
        st, _ = http("POST", f"{AUTH}/token?grant_type=refresh_token", {"refresh_token": rt_url})
        check(st == 400, f"refresh token que ficou no histórico já não vale ({st})")
        await pg.context.close()
        await b.close()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
