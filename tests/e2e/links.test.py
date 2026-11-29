"""Links de e-mail do Supabase Auth no navegador (Playwright + Chrome) contra a pilha local
com o Auth OFICIAL configurado como a produção (AUTH_PRODUCAO=1: confirmar e-mail, senha 12+,
senha atual ao trocar, reautenticação, troca de e-mail segura).
Três rodadas:
  padrao — modelos de e-mail padrão do Supabase (o que a produção usa hoje)
  savia  — modelos do repositório (supabase/templates, token_hash no #)
  curto  — links que vencem em 4 s (link expirado)
Tudo fictício. Uso:
  PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/caminho/auth-recente python3 tests/e2e/links.test.py [padrao|savia|curto]
Screenshots em /tmp/shots/l-*.png"""
import asyncio, json, os, quopri, re, subprocess, sys, time, urllib.request, urllib.error
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
UMD = os.environ.get("SBJS", "/tmp/sbjs/umd-global.js")
URL = "http://127.0.0.1:8765/"
AUTH = "http://127.0.0.1:9999"
SENHA_ANA = "Ana-senha-teste-2026"
SENHA_NOVA = "Savia-teste-nova-2026!"
EMAILS = "/tmp/e2e-emails-full.txt"
os.makedirs("/tmp/shots", exist_ok=True)
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
CH = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()
ANON, SERV = CH[0], CH[1]
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

def http(metodo, url, corpo=None, token=None, chave=ANON):
    h = {"Content-Type": "application/json", "apikey": chave}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, method=metodo, headers=h, data=json.dumps(corpo).encode() if corpo is not None else None)
    try: r = web.open(req, timeout=20); return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

def sql(q):
    return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", q], text=True).strip()

def preparar(rodada):
    subprocess.call(["pkill", "-f", "gateway.py"])
    if subprocess.call(["pgrep", "-f", "smtp.py"], stdout=subprocess.DEVNULL):
        subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/smtp.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.Popen([sys.executable, f"{RAIZ}/tests/e2e/gateway.py"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    env = {**os.environ, "AUTH_PRODUCAO": "1", "MODELOS": "savia" if rodada == "savia" else "padrao", "OTP_EXP": "4" if rodada == "curto" else "3600"}
    subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0010"], stdout=subprocess.DEVNULL, env=env)
    open(EMAILS, "w").close()
    # @ana: conta existente, confirmada, com dados na carteira
    st, u = http("POST", f"{AUTH}/admin/users", {"email": "ana@teste.local", "password": SENHA_ANA, "email_confirm": True, "user_metadata": {"usuario": "ana"}}, token=SERV, chave=SERV)
    assert st == 200, (st, u)
    st, s = http("POST", f"{AUTH}/token?grant_type=password", {"email": "ana@teste.local", "password": SENHA_ANA})
    st2, _ = http("POST", "http://127.0.0.1:3999/wallet_carteiras", {"user_id": u["id"], "dados": {"config": {"onboarding": True}, "bancos": [{"id": "b1", "banco": "BANCO-DA-ANA", "tipo": "checking"}], "updatedAt": 1}}, token=s["access_token"])
    assert st2 in (200, 201), st2
    return u["id"]

def emails_para(dest):
    blocos = open(EMAILS, encoding="utf8").read().split("=====")
    return [quopri.decodestring(b.encode()).decode("utf8", "replace") for b in blocos if re.search(rf"^To: .*{re.escape(dest)}", b, re.M)]

def link_para(dest, n=-1):
    for _ in range(20):
        es = emails_para(dest)
        if es: break
        time.sleep(0.3)
    links = re.findall(r'href="([^"]+)"', es[n])
    return links[0].replace("&amp;", "&")

def codigo_para(dest):
    es = emails_para(dest)
    return re.findall(r"\b(\d{6})\b", es[-1])[-1]

def convidar(email):
    st, _ = http("POST", f"{AUTH}/invite", {"email": email}, token=SERV, chave=SERV)
    assert st == 200, st

async def pagina(b, w=390, h=844):
    pg = await b.new_page(viewport={"width": w, "height": h})
    pg.erros, pg.rede, pg.logs = [], [], []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    pg.on("request", lambda r: pg.rede.append(r.url))
    pg.on("console", lambda m: pg.logs.append(m.text))
    await pg.add_init_script(path=UMD)
    await pg.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript",
        body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await pg.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    return pg

async def abrir_link(pg, link):
    await pg.goto(link); await pg.wait_for_timeout(2200)

def segredos_do_link(link):
    """Valores secretos que o link traz (token do e-mail, token_hash, ou o que o Auth devolve)."""
    return [v for k, v in re.findall(r"(token|token_hash|code|access_token|refresh_token)=([^&#]+)", link)]

async def url_limpa(pg, nome, extras=()):
    u = pg.url
    sujo = [p for p in ("access_token", "refresh_token", "token_hash", "code=", "error_description", "type=") if p in u]
    check(not sujo, f"{nome}: URL sem tokens depois do processamento ({u})")
    # Nenhuma requisição do app levou segredos na URL (fora o próprio link do e-mail, que vai ao Auth)
    vaz = [r for r in pg.rede if any(s and s in r for s in extras) and not r.startswith(AUTH + "/verify")]
    check(not vaz, f"{nome}: nenhum token em URLs de requisições do app {vaz[:1]}")
    check(not any(any(s and s in l for s in extras) for l in pg.logs), f"{nome}: nenhum token no console")

async def texto(pg):
    return await pg.locator("main").inner_text()

async def configurar(pg, usuario, senha):
    await pg.fill("#ct-user", usuario)
    await pg.fill("#ct-pass", senha); await pg.fill("#ct-pass2", senha)
    await pg.click("#conta button[type=submit]"); await pg.wait_for_timeout(2500)

async def onboarding(pg, shot=None):
    await pg.click("[data-ob-tipo=organizar]"); await pg.click("[data-ob-tipo=economizar]")
    if shot: await pg.screenshot(path=shot)
    await pg.click("#onb-seguir"); await pg.wait_for_timeout(500)
    await pg.click("#comecar button[type=submit]"); await pg.wait_for_timeout(2500)

def carteira_de(usuario):
    return sql(f"select coalesce(c.dados::text,'') from wallet_carteiras c join wallet_perfis p using (user_id) where p.usuario='{usuario}'")

async def sem_estouro(pg, nome):
    for w in (320, 430):
        await pg.set_viewport_size({"width": w, "height": 800}); await pg.wait_for_timeout(200)
        sw = await pg.evaluate("document.documentElement.scrollWidth")
        check(sw <= w, f"{nome}: cabe em {w}px (largura {sw})")
    await pg.set_viewport_size({"width": 390, "height": 844})

# =========================================================
async def rodada_padrao(b, ana_id):
    print("\n== modelos padrão do Supabase (produção hoje) ==")
    # 1) Convite para pessoa nova
    convidar("bia@teste.local")
    lk = link_para("bia@teste.local")
    pg = await pagina(b)
    await abrir_link(pg, lk)
    t = await texto(pg)
    check("Convite para a Savia Wallet" in t and "bia@teste.local" in t, "convite abre a tela de aceitar (não o login) e mostra de quem é a conta")
    await pg.screenshot(path="/tmp/shots/l1-convite.png")
    segredos = segredos_do_link(lk) + [await pg.evaluate("''")]
    await url_limpa(pg, "convite", segredos)
    await sem_estouro(pg, "tela do convite")
    await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#ct-user").count() == 1 and await pg.locator("#ct-pass").count() == 1, "aceitar leva a Configurar minha conta (@ + senha)")
    await pg.screenshot(path="/tmp/shots/l2-configurar.png")
    await sem_estouro(pg, "Configurar minha conta")
    await configurar(pg, "ana", SENHA_NOVA)
    check("já é de outra pessoa" in await pg.locator("#ct-msg").inner_text(), "@ já usado é recusado")
    await configurar(pg, "bia", "curta123")
    check("12 caracteres" in await pg.locator("#ct-msg").inner_text(), "senha com menos de 12 é recusada")
    await pg.fill("#ct-user", "bia"); await pg.fill("#ct-pass", SENHA_NOVA); await pg.fill("#ct-pass2", SENHA_NOVA + "x")
    await pg.click("#conta button[type=submit]"); await pg.wait_for_timeout(500)
    check("não são iguais" in await pg.locator("#ct-msg").inner_text(), "confirmação de senha diferente é recusada")
    await pg.fill("#ct-pass", "Vazada-Teste-2026"); await pg.fill("#ct-pass2", "Vazada-Teste-2026")
    await pg.click("#conta button[type=submit]"); await pg.wait_for_timeout(2000)
    m = await pg.locator("#ct-msg").inner_text()
    check("vazamentos" in m, f"senha comprometida (resposta simulada do Supabase) é recusada com mensagem clara ({m})")
    check(sql("select usuario from wallet_perfis p join auth.users u on u.id=p.user_id where u.email='bia@teste.local'") == "bia", "o @ ficou reservado mesmo com a senha recusada")
    check(await pg.locator("#ct-user").count() == 0 and await pg.locator("#ct-pass").count() == 1, "depois do @ salvo, a tela pede só a senha")
    await pg.fill("#ct-pass", SENHA_NOVA); await pg.fill("#ct-pass2", SENHA_NOVA)
    await pg.click("#conta button[type=submit]"); await pg.wait_for_timeout(2500)
    t = await texto(pg)
    check("O que você deseja alcançar?" in t, "depois da senha começa o onboarding existente (objetivos)")
    await onboarding(pg, "/tmp/shots/l3-objetivos.png")
    check(await pg.locator("#nav").is_visible(), "entra na própria carteira")
    await pg.screenshot(path="/tmp/shots/l4-carteira-vazia.png")
    cb = carteira_de("bia")
    check('"onboarding": true' in cb and "BANCO-DA-ANA" not in cb, "carteira da convidada salva no banco: vazia, com os objetivos, sem dados de outra pessoa")
    check("economizar" in cb and "organizar" in cb, "objetivos escolhidos ficaram na carteira")
    meta = sql("select raw_user_meta_data->>'usuario' from auth.users where email='bia@teste.local'")
    check(meta == "bia", "o @ também ficou guardado na conta")
    check(not pg.erros, f"sem erros na página {pg.erros[:2]}")
    await pg.close()
    # login normal pela função (@ e senha nova)
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.fill("#lg-user", "@bia"); await pg.fill("#lg-pass", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#nav").is_visible(), "a convidada entra depois por @ e senha (login convencional)")
    await pg.close()

    # 2) Convite reutilizado
    pg = await pagina(b); await abrir_link(pg, lk)
    t = await texto(pg)
    check("expirou ou já foi usado" in t, "convite reutilizado: mensagem clara")
    await url_limpa(pg, "convite reutilizado", segredos_do_link(lk))
    await pg.screenshot(path="/tmp/shots/l5-convite-usado.png")
    await pg.close()

    # 3) Convite em navegador que já tem outra sessão (@ana) + cópia local antiga com o @ "cris"
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", SENHA_ANA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#nav").is_visible(), "@ana entrou neste navegador")
    local_ana = await pg.evaluate(f"localStorage.getItem('savia-wallet:u:{ana_id}')")
    check(local_ana and "BANCO-DA-ANA" in local_ana, "cópia local da @ana guardada pelo id da conta")
    # cópia antiga (chave pelo @) que um app antigo teria gravado para "cris"
    await pg.evaluate("localStorage.setItem('savia-wallet:cris', JSON.stringify({bancos:[{id:'x',banco:'DADO-LOCAL-ANTIGO',tipo:'checking'}],config:{onboarding:true},updatedAt: Date.now()+1e9}))")
    convidar("cris@teste.local")
    lk2 = link_para("cris@teste.local")
    await abrir_link(pg, lk2)
    t = await texto(pg)
    check("Este aparelho está conectado como @ana" in t and "cris@teste.local" in t, "convite com outra sessão aberta: avisa quem sai e de quem é o link")
    check(await pg.locator("#lk-voltar").count() == 1, "dá para voltar para a carteira da @ana sem aceitar")
    await pg.screenshot(path="/tmp/shots/l6-outra-sessao.png")
    await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    await configurar(pg, "cris", SENHA_NOVA)
    await onboarding(pg)
    cc = carteira_de("cris")
    check("BANCO-DA-ANA" not in cc, "a convidada não recebeu nada da carteira da @ana")
    check("DADO-LOCAL-ANTIGO" not in cc, "cópia local antiga (chave pelo @) não é lida nem enviada para a conta nova")
    ca = carteira_de("ana")
    check("BANCO-DA-ANA" in ca and "economizar" not in ca, "carteira da @ana no banco intacta")
    local_ana2 = await pg.evaluate(f"localStorage.getItem('savia-wallet:u:{ana_id}')")
    check(local_ana2 == local_ana, "cópia local da @ana neste aparelho intacta")
    # isolamento: com a sessão da convidada, o banco só devolve a carteira dela
    tok = json.loads(await pg.evaluate("localStorage.getItem('savia-wallet-auth')"))["access_token"]
    st, linhas = http("GET", "http://127.0.0.1:3999/wallet_carteiras?select=user_id,dados", token=tok)
    check(st == 200 and len(linhas) == 1 and "BANCO-DA-ANA" not in json.dumps(linhas), "isolamento: a convidada só lê a própria carteira")
    await pg.click("#plus") if await pg.locator("#plus").count() else None
    await pg.goto(URL + "#ajustes"); await pg.wait_for_timeout(1500)
    await pg.click("#sair"); await pg.wait_for_timeout(1500)
    await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", SENHA_ANA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    st_ana = await pg.evaluate("JSON.stringify(localStorage)")
    check("BANCO-DA-ANA" in (await pg.evaluate(f"localStorage.getItem('savia-wallet:u:{ana_id}')") or ""), "@ana volta a entrar e encontra os próprios dados")
    await pg.close()

    # 4) Confirmação de cadastro (cadastro pelo app; PKCE no mesmo navegador)
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.click("[data-modo=criar]"); await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "dani"); await pg.fill("#lg-email", "dani@teste.local")
    await pg.fill("#lg-pass", "curta"); await pg.fill("#lg-pass2", "curta"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(600)
    check("12 caracteres" in await pg.locator("#lg-msg").inner_text(), "cadastro pede senha de 12+")
    await pg.fill("#lg-pass", SENHA_NOVA); await pg.fill("#lg-pass2", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    check("Mandei um e-mail" in await pg.locator("#lg-msg").inner_text(), "cadastro pede confirmação por e-mail")
    lk3 = link_para("dani@teste.local")
    # outro navegador (sem o verificador PKCE)
    ctx2 = await b.new_context(viewport={"width": 390, "height": 844}); pg2 = await ctx2.new_page()
    pg2.rede, pg2.logs, pg2.erros = [], [], []
    pg2.on("request", lambda r: pg2.rede.append(r.url))
    await pg2.add_init_script(path=UMD)
    await pg2.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await abrir_link(pg2, lk3)
    await pg2.click("#lk-ok"); await pg2.wait_for_timeout(2500)
    t = await texto(pg2)
    check("outro navegador" in t and "já foi confirmado" in t, "link de confirmação aberto em outro navegador: explica e manda entrar")
    await url_limpa(pg2, "confirmação em outro navegador", segredos_do_link(lk3))
    await pg2.screenshot(path="/tmp/shots/l7-outro-navegador.png")
    await ctx2.close()
    check(sql("select email_confirmed_at is not null from auth.users where email='dani@teste.local'") == "t", "e-mail confirmado no Supabase")
    # o mesmo navegador do cadastro: o link já foi gasto → expirado/usado; entrar funciona
    await abrir_link(pg, lk3)
    t = await texto(pg)
    check("expirou ou já foi usado" in t, "confirmação já usada: mensagem clara")
    await pg.click("#lk-ir"); await pg.wait_for_timeout(400)
    await pg.fill("#lg-user", "@dani"); await pg.fill("#lg-pass", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    check("O que você deseja alcançar?" in await texto(pg), "depois de confirmar, a pessoa entra e começa o onboarding")
    await pg.close()
    # confirmação no mesmo navegador do cadastro (fluxo PKCE completo)
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.click("[data-modo=criar]"); await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "eva"); await pg.fill("#lg-email", "eva@teste.local")
    await pg.fill("#lg-pass", SENHA_NOVA); await pg.fill("#lg-pass2", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    lk4 = link_para("eva@teste.local")
    await abrir_link(pg, lk4)
    check("Confirmar meu link" in await texto(pg), "confirmação de cadastro (PKCE, sem tipo na URL) abre a tela de confirmar")
    await pg.screenshot(path="/tmp/shots/l8-confirmar.png")
    await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    check("O que você deseja alcançar?" in await texto(pg), "confirmação no mesmo navegador: entra direto no onboarding")
    await url_limpa(pg, "confirmação PKCE", segredos_do_link(lk4))
    await pg.close()

    # 5) Recuperação de senha (pela função "entrar", sem saber a senha antiga)
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.click("[data-modo=esqueci]"); await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "@ana"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    lk5 = link_para("ana@teste.local")
    await abrir_link(pg, lk5)
    check("Criar nova senha" in await texto(pg), "link de recuperação abre a tela específica (não o login nem a Home)")
    await url_limpa(pg, "recuperação", segredos_do_link(lk5))
    await pg.click("#lk-ok"); await pg.wait_for_timeout(2000)
    check(await pg.locator("#ns-1").count() == 1 and await pg.locator("#nav").is_hidden(), "tela de nova senha, sem abrir a carteira antes")
    await pg.screenshot(path="/tmp/shots/l9-nova-senha.png")
    await sem_estouro(pg, "Nova senha")
    await pg.fill("#ns-1", SENHA_ANA); await pg.fill("#ns-2", SENHA_ANA); await pg.click("#nova button[type=submit]"); await pg.wait_for_timeout(1500)
    check("diferente da atual" in await pg.locator("#ns-msg").inner_text(), "nova senha igual à antiga: mensagem clara")
    await pg.fill("#ns-1", SENHA_NOVA); await pg.fill("#ns-2", SENHA_NOVA); await pg.click("#nova button[type=submit]"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#nav").is_visible(), "senha trocada sem pedir a antiga (sessão de recuperação; 'senha atual' ligada no Auth)")
    await pg.close()
    st, _ = http("POST", f"{AUTH}/token?grant_type=password", {"email": "ana@teste.local", "password": SENHA_ANA})
    st2, _ = http("POST", f"{AUTH}/token?grant_type=password", {"email": "ana@teste.local", "password": SENHA_NOVA})
    check(st == 400 and st2 == 200, "senha antiga deixou de valer; a nova vale")

    # 6) Troca de senha em Ajustes: senha atual + reautenticação
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    await pg.goto(URL + "#ajustes"); await pg.wait_for_timeout(1500)
    await pg.click("details[data-sec=perfil] > summary"); await pg.wait_for_timeout(300)
    await pg.fill("#pf-atual", "errada-errada-123"); await pg.fill("#pf-nova", SENHA_ANA); await pg.fill("#pf-nova2", SENHA_ANA)
    await pg.click("#form-perfil button[type=submit]"); await pg.wait_for_timeout(1500)
    check("não confere" in await pg.locator("#pf-msg").inner_text(), "Ajustes: senha atual errada é recusada pelo Supabase")
    # sessão com mais de 24 h → o Supabase pede reautenticação
    sql("update auth.sessions set created_at = now() - interval '2 days' where user_id = (select id from auth.users where email='ana@teste.local')")
    await pg.fill("#pf-atual", SENHA_NOVA); await pg.fill("#pf-nova", SENHA_ANA); await pg.fill("#pf-nova2", SENHA_ANA)
    await pg.click("#form-perfil button[type=submit]"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#pf-codigo").count() == 1, "sessão antiga: pede o código de reautenticação mandado por e-mail")
    await pg.locator("details[data-sec=perfil]").screenshot(path="/tmp/shots/l10-reautenticar.png")
    await pg.fill("#pf-codigo", codigo_para("ana@teste.local"))
    await pg.click("#form-perfil button[type=submit]"); await pg.wait_for_timeout(2500)
    st, _ = http("POST", f"{AUTH}/token?grant_type=password", {"email": "ana@teste.local", "password": SENHA_ANA})
    check(st == 200, "senha trocada com senha atual + código")

    # 7) Troca de e-mail (segura: confirma nos dois endereços)
    await pg.goto(URL + "#ajustes"); await pg.wait_for_timeout(1500)
    await pg.click("details[data-sec=perfil] > summary"); await pg.wait_for_timeout(300)
    await pg.fill("#pf-email", "ana.nova@teste.local"); await pg.click("#form-email button[type=submit]"); await pg.wait_for_timeout(2500)
    check("Mandei a confirmação" in await pg.locator("#pe-msg").inner_text(), "pedido de troca de e-mail enviado")
    l_antigo, l_novo = link_para("ana@teste.local"), link_para("ana.nova@teste.local")
    await abrir_link(pg, l_antigo)
    check("Confirmar meu novo e-mail" in await texto(pg) or "Falta um passo" in await texto(pg), "1º link da troca de e-mail abre a tela certa")
    if await pg.locator("#lk-ok").count(): await pg.click("#lk-ok"); await pg.wait_for_timeout(2000)
    check("Falta um passo" in await texto(pg), "1º link: avisa que falta confirmar no outro e-mail")
    await url_limpa(pg, "troca de e-mail (1º)", segredos_do_link(l_antigo))
    await pg.screenshot(path="/tmp/shots/l11-falta-um-passo.png")
    await abrir_link(pg, l_novo)
    if await pg.locator("#lk-ok").count(): await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#nav").is_visible(), "2º link: troca concluída, volta para a carteira")
    check(sql("select email from auth.users where id='%s'" % ana_id) == "ana.nova@teste.local", "e-mail trocado no Supabase")
    await pg.close()

    # 8) Links inválidos
    pg = await pagina(b)
    await abrir_link(pg, URL + "#access_token=abc.def.ghi&refresh_token=x&type=invite&expires_in=3600&token_type=bearer")
    check("não é válido" in await texto(pg) or "expirou" in await texto(pg), "token falso no formato do Supabase: link inválido, nada é salvo")
    check(not await pg.evaluate("localStorage.getItem('savia-wallet-auth')"), "nenhuma sessão salva com token falso")
    # colado na mesma aba (só o # muda): o app recarrega e limpa igual
    await pg.evaluate("location.hash = 'token_hash=abc'"); await pg.wait_for_timeout(2500)
    check("não é válido" in await texto(pg), "link incompleto: mensagem de link inválido")
    await pg.goto("about:blank"); await abrir_link(pg, URL + "#error=access_denied&error_code=otp_expired&error_description=%3Cimg%20src%3Dx%3E")
    t = await texto(pg)
    check("expirou" in t and await pg.locator("img[src=x]").count() == 0 and "src=x" not in t, "erro do Supabase: mensagem própria, sem exibir o texto da URL")
    await pg.screenshot(path="/tmp/shots/l12-link-invalido.png")
    await url_limpa(pg, "erro", ["abc.def.ghi"])
    await pg.close()


async def rodada_savia(b, ana_id):
    print("\n== modelos da Savia (token_hash no #) ==")
    convidar("gil@teste.local")
    lk = link_para("gil@teste.local")
    check("#token_hash=" in lk and "type=invite" in lk and ":9999" not in lk, "e-mail de convite aponta direto para o app, com token_hash no #")
    # leitor automático de e-mail abre o link (GET) antes da pessoa: não gasta o convite
    web.open(urllib.request.Request(lk.split("#")[0])).read()
    pg = await pagina(b); await abrir_link(pg, lk)
    await url_limpa(pg, "convite (Savia)", segredos_do_link(lk))
    check("Convite para a Savia Wallet" in await texto(pg), "convite (modelo Savia) abre a tela de aceitar")
    await pg.reload(); await pg.wait_for_timeout(1500)
    check(await pg.locator("#lg-user").count() == 1, "recarregar a página não reaproveita o token (ele só fica na memória)")
    await abrir_link(pg, lk)
    await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    await configurar(pg, "gil", SENHA_NOVA)
    check("O que você deseja alcançar?" in await texto(pg), "convite (modelo Savia) → configurar → onboarding")
    await pg.close()
    pg = await pagina(b); await abrir_link(pg, lk); await pg.click("#lk-ok"); await pg.wait_for_timeout(2500)
    check("expirou ou já foi usado" in await texto(pg), "convite (modelo Savia) reutilizado: mensagem clara")
    await pg.close()
    # cadastro + confirmação em OUTRO navegador funciona com token_hash
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.click("[data-modo=criar]"); await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "hel"); await pg.fill("#lg-email", "hel@teste.local")
    await pg.fill("#lg-pass", SENHA_NOVA); await pg.fill("#lg-pass2", SENHA_NOVA); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    await pg.close()
    lk2 = link_para("hel@teste.local")
    ctx2 = await b.new_context(viewport={"width": 390, "height": 844}); pg2 = await ctx2.new_page()
    pg2.rede, pg2.logs = [], []
    await pg2.add_init_script(path=UMD)
    await pg2.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient = (...a) => window.supabase.createClient(...a);"))
    await abrir_link(pg2, lk2); await pg2.click("#lk-ok"); await pg2.wait_for_timeout(2500)
    check("O que você deseja alcançar?" in await texto(pg2), "confirmação (modelo Savia) funciona em outro aparelho/navegador")
    await ctx2.close()
    # recuperação
    pg = await pagina(b); await pg.goto(URL); await pg.wait_for_timeout(1500)
    await pg.click("[data-modo=esqueci]"); await pg.wait_for_timeout(300)
    await pg.fill("#lg-user", "@ana"); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(2500)
    lk3 = link_para("ana@teste.local")
    check("#token_hash=" in lk3 and "type=recovery" in lk3, "e-mail de recuperação (modelo Savia) com token_hash")
    await abrir_link(pg, lk3); await pg.click("#lk-ok"); await pg.wait_for_timeout(2000)
    await pg.fill("#ns-1", SENHA_NOVA); await pg.fill("#ns-2", SENHA_NOVA); await pg.click("#nova button[type=submit]"); await pg.wait_for_timeout(2500)
    check(await pg.locator("#nav").is_visible(), "recuperação (modelo Savia): nova senha e entra")
    await pg.screenshot(path="/tmp/shots/l13-home-depois-recuperar.png")
    await pg.close()


async def rodada_curto(b, ana_id):
    print("\n== links que vencem em 4 s ==")
    convidar("ivo@teste.local")
    lk = link_para("ivo@teste.local")
    time.sleep(6)
    pg = await pagina(b); await abrir_link(pg, lk)
    if await pg.locator("#lk-ok").count(): await pg.click("#lk-ok"); await pg.wait_for_timeout(2000)
    t = await texto(pg)
    check("expirou ou já foi usado" in t, "convite expirado: mensagem clara")
    check(not await pg.evaluate("localStorage.getItem('savia-wallet-auth')"), "convite expirado não cria sessão")
    await url_limpa(pg, "convite expirado", segredos_do_link(lk))
    await pg.screenshot(path="/tmp/shots/l14-convite-expirado.png")
    await pg.close()


async def main():
    rodadas = sys.argv[1:] or ["padrao", "savia", "curto"]
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome")
        for r in rodadas:
            ana = preparar(r)
            await {"padrao": rodada_padrao, "savia": rodada_savia, "curto": rodada_curto}[r](b, ana)
        await b.close()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
