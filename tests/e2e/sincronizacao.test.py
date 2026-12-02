"""Sincronização com versão (Evolução 002, fase S) na pilha local com o Auth oficial. Dados fictícios.
Migrações até a 0012, sem a 0011 (como a produção). Cobre:
  duas abas e dois aparelhos na mesma conta (P4), aba desatualizada que volta a ficar visível,
  sem internet → volta sozinho (P5), gravação da versão publicada (direto na tabela) durante uma
  mudança pendente, sair com tudo enviado apaga a cópia local (P10), sair com pendência avisa e
  envia no próximo login, e banco sem a 0012 (o app grava como antes).
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/pasta/auth-recente python3 tests/e2e/sincronizacao.test.py"""
import asyncio, json, os, subprocess, sys, time, urllib.request, urllib.error
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UMD = os.environ.get("SBJS", "/tmp/sbjs/umd-global.js")
URL, AUTH, REST = "http://127.0.0.1:8765/", "http://127.0.0.1:9999", "http://127.0.0.1:3999"
SENHA = "Senha-sincronia-2026"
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
def carteira(u):
    t = sql(f"select c.dados::text from wallet_carteiras c join wallet_perfis p using (user_id) where p.usuario='{u}'")
    return t or ""
def versao(u): return int(sql(f"select coalesce(c.versao,0) from wallet_carteiras c join wallet_perfis p using (user_id) where p.usuario='{u}'") or 0)

def subir(ate, pular=""):
    subprocess.call(["pkill", "-f", "gateway.py"]); subprocess.call(["pkill", "-f", "http.server 8765"])
    subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/gateway.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
    subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", ate], stdout=subprocess.DEVNULL, env={**os.environ, "PULAR": pular})

def conta(u):
    st, us = http("POST", f"{AUTH}/admin/users", {"email": f"{u}@teste.local", "password": SENHA, "email_confirm": True, "user_metadata": {"usuario": u}}, token=SERV, chave=SERV)
    assert st == 200, (st, us)
    st, s = http("POST", f"{AUTH}/token?grant_type=password", {"email": f"{u}@teste.local", "password": SENHA})
    http("POST", f"{REST}/wallet_carteiras", {"user_id": us["id"], "dados": {"config": {"onboarding": True}, "bancos": [{"id": "bmi1111aaaa", "banco": "Banco Fictício", "tipo": "checking"}], "gastos": [], "updatedAt": 1}}, token=s["access_token"])
    return us["id"], s["access_token"]

async def contexto(b):
    ctx = await b.new_context(viewport={"width": 390, "height": 844})
    await ctx.add_init_script(path=UMD)
    await ctx.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await ctx.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await ctx.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1}}'))
    return ctx

async def pagina(ctx):
    pg = await ctx.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    return pg

async def entrar(pg, u):
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1200)
    if await pg.locator("#lg-user").count():
        await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", SENHA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)

async def gasto(pg, desc, valor="1.00", esperar=2500):
    await pg.evaluate("location.hash='contas/gastos'"); await pg.wait_for_timeout(600)
    await pg.click("#add-gasto"); await pg.wait_for_timeout(250)
    await pg.fill("#cadastro #valor", valor); await pg.fill("#cadastro #desc", desc); await pg.click("#cadastro button[type=submit]")
    await pg.wait_for_timeout(esperar)

async def main():
    subir("0012", "0011")
    sfx = str(int(time.time()))[-5:]
    U, U2 = f"sinc{sfx}", f"sair{sfx}"
    uid, tok = conta(U); uid2, _ = conta(U2)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")

        print("\n== Duas abas da mesma conta (P4) ==")
        c1 = await contexto(b); a = await pagina(c1); await entrar(a, U)
        bb = await pagina(c1); await bb.goto(URL + "#contas"); await bb.wait_for_timeout(2500)
        v0 = versao(U)
        await gasto(a, "ABA-A")
        await bb.evaluate("window.__avisos=[]; new MutationObserver(()=>{const t=document.body.innerText; if(t.includes('Juntei alterações')) window.__avisos.push(1);}).observe(document.body,{childList:true,subtree:true,characterData:true})")
        await gasto(bb, "ABA-B", esperar=3500)
        t = carteira(U)
        check("ABA-A" in t and "ABA-B" in t, "as duas mudanças ficam no banco")
        check(versao(U) >= v0 + 2, f"cada gravação sobe a versão ({v0} → {versao(U)})")
        check(await bb.evaluate("window.__avisos.length > 0"), "a aba que juntou avisa")
        await a.evaluate("location.hash='contas/gastos'"); await a.wait_for_timeout(300)
        await a.evaluate("document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus'))"); await a.wait_for_timeout(2500)
        check("ABA-B" in await a.locator("main").inner_text(), "a outra aba, ao voltar a ficar visível, busca a versão nova (sem recarregar)")

        print("\n== Dois aparelhos ==")
        c2 = await contexto(b); d2 = await pagina(c2); await entrar(d2, U)
        await gasto(a, "APARELHO-1")
        await gasto(d2, "APARELHO-2", esperar=3500)
        t = carteira(U)
        check(all(x in t for x in ["ABA-A", "ABA-B", "APARELHO-1", "APARELHO-2"]), "aparelhos diferentes: nada se perde")

        print("\n== Sem internet e volta (P5) ==")
        await c2.set_offline(True)
        await gasto(d2, "OFFLINE-1", esperar=1500)
        check("OFFLINE-1" not in carteira(U), "sem internet: ainda não está no banco")
        check("salvo neste aparelho" in await d2.locator("body").inner_text(), "avisa que está salvo neste aparelho")
        await gasto(a, "ONLINE-NO-OUTRO", esperar=2500)
        await c2.set_offline(False); await d2.wait_for_timeout(4000)
        t = carteira(U)
        check("OFFLINE-1" in t, "ao voltar a internet, envia sozinho (sem recarregar nem mexer)")
        check("ONLINE-NO-OUTRO" in t, "e junta com o que o outro aparelho gravou enquanto isso")

        print("\n== Versão publicada grava direto durante uma mudança pendente ==")
        await c2.set_offline(True)
        await gasto(d2, "PENDENTE-NOVA", esperar=1200)
        st, linhas = http("GET", f"{REST}/wallet_carteiras?select=dados", token=tok)
        dados = linhas[0]["dados"]; dados["gastos"] = dados.get("gastos", []) + [{"id": "gmiVELHAAPP1", "desc": "GRAVADO-PELA-VERSAO-PUBLICADA", "valor": 3}]
        dados["updatedAt"] = int(time.time() * 1000)
        st, _ = http("POST", f"{REST}/wallet_carteiras", {"user_id": uid, "dados": dados, "updated_at": "now()"}, token=tok, extra={"Prefer": "resolution=merge-duplicates"})
        check(st in (200, 201, 204), f"versão publicada grava direto na tabela ({st})")
        await c2.set_offline(False); await d2.wait_for_timeout(4000)
        t = carteira(U)
        check("PENDENTE-NOVA" in t and "GRAVADO-PELA-VERSAO-PUBLICADA" in t, f"a gravação direta e a mudança pendente ficam as duas (pendente={'PENDENTE-NOVA' in t}, direta={'GRAVADO-PELA-VERSAO-PUBLICADA' in t})")
        check(not a.erros and not bb.erros and not d2.erros, f"sem erros nas páginas {(a.erros + bb.erros + d2.erros)[:1]}")
        await c1.close(); await c2.close()

        print("\n== Sair (P10) ==")
        c3 = await contexto(b); s3 = await pagina(c3); await entrar(s3, U2)
        await gasto(s3, "ANTES-DE-SAIR", esperar=2500)
        await s3.evaluate("location.hash='ajustes'"); await s3.wait_for_timeout(500); await s3.click("#sair"); await s3.wait_for_timeout(2000)
        chaves = await s3.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('savia-wallet:u:'))")
        check(chaves == [] and "ANTES-DE-SAIR" in carteira(U2), f"tudo enviado: a cópia local é apagada ao sair ({chaves})")
        await entrar(s3, U2)
        await c3.set_offline(True)
        await gasto(s3, "PENDENTE-AO-SAIR", esperar=1200)
        await s3.evaluate("location.hash='ajustes'"); await s3.wait_for_timeout(500); await s3.click("#sair"); await s3.wait_for_timeout(2500)
        chaves = await s3.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('savia-wallet:u:'))")
        check(len(chaves) >= 1, "com pendência: a cópia local fica guardada")
        check("ainda não foram enviadas" in await s3.locator("main").inner_text(), "e a tela de login avisa")
        await c3.set_offline(False)
        await entrar(s3, U2); await s3.wait_for_timeout(2500)
        check("PENDENTE-AO-SAIR" in carteira(U2), "no próximo login com internet, a pendência é enviada")
        await c3.close()

        print("\n== Banco sem a 0012 (antes de aplicar a migração) ==")
        subir("0010")
        U3 = f"semv{sfx}"; conta(U3)
        c4 = await contexto(b); s4 = await pagina(c4); await entrar(s4, U3)
        await gasto(s4, "SEM-VERSAO", esperar=2500)
        check("SEM-VERSAO" in carteira(U3) and not s4.erros, "sem a 0012 o app grava como antes, sem erros")
        await c4.close()
        await b.close()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
