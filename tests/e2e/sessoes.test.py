"""Sessões e recuperação de senha de ponta a ponta (Auth oficial do Supabase local, token de 5 s):
expiração, renovação, logout, revogação de outras sessões, recuperação completa, CORS da função.
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/sessoes.test.py
(com a caixa de e-mail falsa: python3 tests/e2e/smtp.py &)"""
import json, os, re, subprocess, sys, time, urllib.request, urllib.error, html
RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUTH, API, FN = "http://127.0.0.1:9999", "http://127.0.0.1:3999", "http://127.0.0.1:8000"
ANON = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()[0]
class SemRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
web = urllib.request.build_opener(urllib.request.ProxyHandler({}), SemRedirect)
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)
def http(m, url, corpo=None, token=ANON, extra=None):
    r = urllib.request.Request(url, method=m, data=json.dumps(corpo).encode() if corpo is not None else None,
        headers={"apikey": ANON, "Authorization": f"Bearer {token}", "Content-Type": "application/json", **(extra or {})})
    try:
        with web.open(r, timeout=20) as x: t = x.read(); return x.status, (json.loads(t) if t else None), {k.lower(): v for k, v in x.headers.items()}
    except urllib.error.HTTPError as e:
        t = e.read()
        try: b = json.loads(t)
        except Exception: b = t.decode()[:200]
        return e.code, b, {k.lower(): v for k, v in e.headers.items()}
def entrar(login, senha, ip):
    s, b, _ = http("POST", FN, {"acao": "entrar", "login": login, "senha": senha}, extra={"X-Forwarded-For": ip}); return s, (b or {}).get("sessao") if isinstance(b, dict) else None
def renovar(rt): return http("POST", f"{AUTH}/token?grant_type=refresh_token", {"refresh_token": rt})

subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0011"], stdout=subprocess.DEVNULL, env={**os.environ, "JWT_EXP": "5"})
http("POST", f"{AUTH}/signup", {"email": "sessao@teste.local", "password": "senhaInicial1", "data": {"usuario": "sessao"}})

# Expiração e renovação
s, ses = entrar("@sessao", "senhaInicial1", "20.0.0.1")
check(s == 200, "entrou (token de 5 s)")
s1, _, _ = http("GET", f"{API}/wallet_carteiras?select=user_id", token=ses["access_token"])
import base64
claims = json.loads(base64.urlsafe_b64decode(ses["access_token"].split(".")[1] + "=="))
check(claims["exp"] - claims["iat"] == 5, "token emitido com validade curta (exp - iat = 5 s)")
time.sleep(38)  # o PostgREST tolera até 30 s de diferença de relógio
s2, _, _ = http("GET", f"{API}/wallet_carteiras?select=user_id", token=ses["access_token"])
s2a, _, _ = http("GET", f"{AUTH}/user", token=ses["access_token"])
check(s1 == 200 and s2 == 401 and s2a in (401, 403), f"token expirado é recusado pela API e pelo Auth ({s1} → {s2}, auth {s2a})")
s, novo, _ = renovar(ses["refresh_token"])
check(s == 200 and novo["access_token"] != ses["access_token"], "renovação com refresh token gera novo acesso")
s3, _, _ = http("GET", f"{API}/wallet_carteiras?select=user_id", token=novo["access_token"])
check(s3 == 200, "novo acesso funciona")

# Logout
s, b, _ = http("POST", f"{AUTH}/logout", token=novo["access_token"])
sr, _, _ = renovar(novo["refresh_token"])
check(s == 204 and sr in (400, 401, 403), f"logout encerra a sessão (renovar depois → {sr})")

# Revogar as outras sessões (ex.: celular perdido)
_, a = entrar("@sessao", "senhaInicial1", "20.0.0.2")
_, b2 = entrar("sessao@teste.local", "senhaInicial1", "20.0.0.3")
s, _, _ = http("POST", f"{AUTH}/logout?scope=others", token=a["access_token"])
sa, _, _ = renovar(a["refresh_token"]); sb, _, _ = renovar(b2["refresh_token"])
check(s == 204 and sa == 200 and sb in (400, 401, 403), f"revogar outras sessões: esta continua ({sa}), a outra cai ({sb})")

# Recuperação de senha completa (função → e-mail → link oficial → nova senha)
open("/tmp/e2e-emails-full.txt", "w").close()
s, b, _ = http("POST", FN, {"acao": "recuperar", "login": "@sessao", "redirectTo": "http://127.0.0.1:8765/"}, extra={"X-Forwarded-For": "20.0.0.4"})
time.sleep(2)
mail = html.unescape(open("/tmp/e2e-emails-full.txt").read()).replace("=\n", "").replace("=3D", "=")
m = re.search(r"(http://127\.0\.0\.1:9999/verify\?[^\s\"'<>]+)", mail)
check(s == 200 and m is not None, "recuperar: e-mail com link oficial do Supabase")
if m:
    st, _, hd = http("GET", m.group(1))
    loc = hd.get("location", "")
    at = re.search(r"access_token=([^&]+)", loc)
    check(st in (302, 303) and at is not None and loc.startswith("http://127.0.0.1:8765/"), "link leva de volta para o app com a sessão de recuperação")
    if at:
        s, _, _ = http("PUT", f"{AUTH}/user", {"password": "senhaNova456"}, token=at.group(1))
        sn, _ = entrar("@sessao", "senhaNova456", "20.0.0.5")
        so, _ = entrar("@sessao", "senhaInicial1", "20.0.0.6")
        check(s == 200 and sn == 200 and so == 401, f"nova senha vale, a antiga não ({s}, {sn}, {so})")

# CORS da função
r = urllib.request.Request(FN, method="OPTIONS", headers={"Origin": "https://malicioso.example", "Access-Control-Request-Method": "POST"})
with web.open(r) as x: acao = x.headers.get("Access-Control-Allow-Origin")
check(acao != "https://malicioso.example", f"pré-checagem de outra origem não é autorizada ({acao})")
s, b, hd = http("POST", FN, {"acao": "entrar", "login": "@sessao", "senha": "senhaNova456"}, extra={"Origin": "https://malicioso.example"})
check(s == 403 and "sessao" not in json.dumps(b), f"login vindo de outra origem é recusado ({s})")
s, b, hd = http("POST", FN, {"acao": "entrar", "login": "@sessao", "senha": "senhaNova456"}, extra={"Origin": "http://127.0.0.1:8765", "X-Forwarded-For": "20.0.0.7"})
check(s == 200 and hd.get("access-control-allow-origin") == "http://127.0.0.1:8765", "origem autorizada funciona")

log = open("/tmp/e2e-funcao.log").read()
check(all(x not in log for x in ["senhaNova456", "senhaInicial1", "sessao@teste.local", "eyJ", "refresh_token"]), "logs da função sem credenciais nem tokens")
print(f"\n{ok} ok, {falhas} falharam"); sys.exit(1 if falhas else 0)
