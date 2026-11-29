"""Login seguro de ponta a ponta: Auth oficial do Supabase + PostgREST + Edge Function "entrar".
Simula a ordem real: banco como está hoje (até 0009) → usuários antigos → aplica 0010 → 0011.
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/auth.test.py
(precisa da caixa de e-mail falsa: python3 tests/e2e/smtp.py &)"""
import json, os, statistics, subprocess, sys, time, urllib.request, urllib.error

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SEGREDO = "segredo-de-teste-local-com-32-caracteres!!"
AUTH, API, FN = "http://127.0.0.1:9999", "http://127.0.0.1:3999", "http://127.0.0.1:8000"
ANON, SERV = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", SEGREDO], text=True).split()
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ok = falhas = 0
pend = []

def check(cond, nome):
    global ok, falhas
    print(("OK    " if cond else "FALHA ") + nome); ok += bool(cond); falhas += (not cond)

def http(metodo, url, corpo=None, token=ANON, extra=None):
    h = {"apikey": ANON, "Authorization": f"Bearer {token}", "Content-Type": "application/json", **(extra or {})}
    r = urllib.request.Request(url, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None, headers=h)
    try:
        with web.open(r, timeout=20) as x:
            t = x.read(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t.decode()[:200]

def fn(corpo, ip="10.0.0.1"):
    t0 = time.time(); s, b = http("POST", FN, corpo, extra={"X-Forwarded-For": ip}); return s, b, time.time() - t0

def sql(cmd):
    return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", cmd], text=True).strip()

def aplicar(arq):
    subprocess.check_call(["psql", "-qd", "savia_e2e", "-v", "ON_ERROR_STOP=1", "-f", f"{RAIZ}/supabase/migrations/{arq}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)  # PostgREST recarrega o schema

# ---------- 1. Banco como na produção de hoje (até 0009) ----------
subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0009"], stdout=subprocess.DEVNULL)
open("/tmp/e2e-emails.txt", "w").close()
s, b = http("POST", f"{AUTH}/signup", {"email": "antiga@teste.local", "password": "senhaAntiga1", "data": {"usuario": "antiga"}})
tok_antiga = b.get("access_token") if isinstance(b, dict) else None
uid_antiga = (b.get("user") or {}).get("id") if isinstance(b, dict) else None
http("POST", f"{API}/wallet_perfis", {"user_id": uid_antiga, "usuario": "antiga"}, token=tok_antiga)  # como o app publicado faz
http("POST", f"{API}/wallet_carteiras", {"user_id": uid_antiga, "dados": {"x": 1}}, token=tok_antiga)
check(sql("select count(*) from wallet_perfis where usuario='antiga'") == "1", "usuária antiga criada como no app publicado")
s, b = http("POST", f"{API}/rpc/wallet_email_do_usuario", {"p_usuario": "antiga"})
check(s == 200 and b == "antiga@teste.local", "ANTES: anônimo descobre o e-mail pelo @ (falha que vamos fechar)")

# ---------- 2. Aplica 0010 (aditiva): o app publicado continua funcionando ----------
aplicar("0010_login_seguro.sql")
s, b = http("POST", f"{API}/rpc/wallet_email_do_usuario", {"p_usuario": "antiga"})
check(s == 200 and b == "antiga@teste.local", "0010: login antigo por @ ainda funciona (compatível com o app publicado)")
s, b, _ = fn({"acao": "entrar", "login": "@antiga", "senha": "senhaAntiga1"})
check(s == 200 and "access_token" in (b.get("sessao") or {}), "0010: usuária existente entra pela função com @ (preservada)")

# cadastro novo: perfil criado pelo gatilho, com o @ do cadastro
s, b = http("POST", f"{AUTH}/signup", {"email": "nova@teste.local", "password": "senhaNova123", "data": {"usuario": "nova"}})
check(sql("select count(*) from wallet_perfis where usuario='nova'") == "1", "cadastro: perfil nasce junto com o usuário (gatilho)")
http("POST", f"{AUTH}/signup", {"email": "outra@teste.local", "password": "senhaOutra123", "data": {"usuario": "nova"}})
check(sql("select count(*) from auth.users where email='outra@teste.local'") == "0" and sql("select count(*) from wallet_perfis where usuario='nova'") == "1",
      "cadastro com @ repetido: cadastro cancelado inteiro (sem conta órfã), @ não é roubado")

# ---------- 3. Aplica 0011: fecha as consultas públicas ----------
aplicar("0011_fechar_consultas_publicas.sql")
s, b = http("POST", f"{API}/rpc/wallet_email_do_usuario", {"p_usuario": "antiga"})
check(s in (401, 403, 404) and "antiga@teste.local" not in json.dumps(b), f"0011: anônimo NÃO descobre e-mail pelo @ ({s})")
s, b = http("POST", f"{API}/rpc/wallet_email_do_usuario", {"p_usuario": "antiga"}, token=tok_antiga)
check(s in (401, 403, 404), f"0011: usuário logado também não ({s})")
s, b = http("POST", f"{API}/rpc/wallet_email_para_login", {"p_usuario": "antiga"})
check(s in (401, 403, 404), f"função interna de @→e-mail fechada para anônimo ({s})")
s, b = http("POST", f"{API}/rpc/wallet_usuario_livre", {"p_usuario": "antiga"})
check(s in (401, 403, 404), f"0011: consulta pública de @ fechada ({s})")
s, b = http("GET", f"{API}/wallet_login_tentativas?select=*")
s2, b2 = http("GET", f"{API}/wallet_login_tentativas?select=*", token=tok_antiga)
check(s in (401, 403) and s2 in (401, 403), f"tentativas de login invisíveis para anônimo e usuários ({s}/{s2})")

# ---------- 4. Login pela função ----------
s, b, _ = fn({"acao": "entrar", "login": "@nova", "senha": "senhaNova123"}, "10.0.0.2")
check(s == 200 and b["sessao"].get("access_token"), "entra com @")
tok = b["sessao"]["access_token"]
s, b, _ = fn({"acao": "entrar", "login": "NOVA@teste.local", "senha": "senhaNova123"}, "10.0.0.2")
check(s == 200, "entra com e-mail")
s, me = http("GET", f"{AUTH}/user", token=tok)
check(s == 200 and me.get("email") == "nova@teste.local", "sessão devolvida é a do Auth oficial (vale no Supabase)")
s, b = http("GET", f"{API}/wallet_carteiras?select=user_id", token=tok)
check(s == 200 and b == [], "com a sessão, só vejo a minha carteira (não a da antiga)")

# ---------- 5. Sem enumeração ----------
casos = {
    "@ existe, senha errada": {"acao": "entrar", "login": "@nova", "senha": "errada!!"},
    "@ não existe": {"acao": "entrar", "login": "@naoexiste", "senha": "errada!!"},
    "e-mail existe, senha errada": {"acao": "entrar", "login": "nova@teste.local", "senha": "errada!!"},
    "e-mail não existe": {"acao": "entrar", "login": "ninguem@teste.local", "senha": "errada!!"},
}
resp, tempos = {}, {}
for i, (nome, c) in enumerate(casos.items()):
    t = []
    for k in range(3):
        s, b, dt = fn(c, f"10.1.{i}.{k}"); t.append(dt)
    resp[nome] = (s, json.dumps(b, sort_keys=True)); tempos[nome] = statistics.mean(t)
check(len(set(resp.values())) == 1, "mesma resposta (status e mensagem) nos 4 casos de falha: " + str(list(resp.values())[0]))
spread = max(tempos.values()) - min(tempos.values())
check(spread < 0.25, f"tempo parecido nos 4 casos (diferença {spread*1000:.0f} ms; mínimo 700 ms)")

# ---------- 6. Proteção contra robôs ----------
for k in range(5): fn({"acao": "entrar", "login": "@antiga", "senha": "errada!!"}, "10.2.0.1")
s, b, _ = fn({"acao": "entrar", "login": "@antiga", "senha": "senhaAntiga1"}, "10.2.0.1")
check(s == 429, "5 falhas no mesmo @ e IP → esse IP bloqueado por 15 min, mesmo com a senha certa")
s1, _, _ = fn({"acao": "entrar", "login": "@antiga", "senha": "senhaAntiga1"}, "10.2.9.9")
check(s1 == 200, "bloqueio malicioso evitado: a dona entra de outro IP")
for k in range(5): fn({"acao": "entrar", "login": "@fantasma", "senha": "errada!!"}, "10.3.0.1")
s2, b2, _ = fn({"acao": "entrar", "login": "@fantasma", "senha": "x"}, "10.3.0.1")
check(s2 == 429 and b2 == b, "@ inexistente bloqueia igual (não revela se existe)")
for k in range(30): fn({"acao": "entrar", "login": f"@robo{k}", "senha": "x"}, "10.4.4.4")
s, b, _ = fn({"acao": "entrar", "login": "@nova", "senha": "senhaNova123"}, "10.4.4.4")
check(s == 429, "30 falhas do mesmo IP com @ variados → IP bloqueado")
s, b, _ = fn({"acao": "entrar", "login": "@nova", "senha": "senhaNova123"}, "10.5.5.5")
check(s == 200, "outro IP continua entrando")
cru = sql("select string_agg(chave, ' ') from wallet_login_tentativas")
check("nova" not in cru and "10.4.4.4" not in cru and "@" not in cru, "tentativas guardam só hash (sem @, e-mail ou IP)")

# ---------- 7. Recuperar senha ----------
open("/tmp/e2e-emails.txt", "w").close()
s1, b1, _ = fn({"acao": "recuperar", "login": "@antiga", "redirectTo": "http://127.0.0.1:8765/"}, "10.6.0.1")
s2, b2, _ = fn({"acao": "recuperar", "login": "@naoexiste", "redirectTo": "http://127.0.0.1:8765/"}, "10.6.0.2")
s3, b3, _ = fn({"acao": "recuperar", "login": "nova@teste.local"}, "10.6.0.3")
time.sleep(2)
emails = open("/tmp/e2e-emails.txt").read()
check((s1, b1) == (s2, b2) == (s3, b3), "recuperar: mesma resposta com ou sem conta")
check("antiga@teste.local" in emails and "nova@teste.local" in emails and emails.count("@") == 2, f"recuperar: link enviado só para contas que existem ({emails.strip().replace(chr(10), ' | ')})")

# ---------- 8. Cadastro: @ disponível pela função ----------
s, b, _ = fn({"acao": "disponivel", "usuario": "nova"}); s2, b2, _ = fn({"acao": "disponivel", "usuario": "livre_ainda"})
check(b == {"livre": False} and b2 == {"livre": True}, "disponibilidade do @ pela função (com limite por IP)")

# ---------- 9. @ para conexões e privacidade ----------
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "antiga"})
check(s in (401, 403, 404), f"anônimo não busca @ ({s})")
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "antiga"}, token=tok)
check(s == 200 and len(b) == 1 and set(b[0].keys()) == {"user_id", "usuario"}, "logada, encontro @ para conectar (sem e-mail)")
s, b = http("PATCH", f"{API}/wallet_perfis?user_id=eq.{uid_antiga}", {"encontravel": False}, token=tok)
check(sql(f"select encontravel from wallet_perfis where user_id='{uid_antiga}'") == "t", "não mudo a privacidade de outra pessoa")
fn_antiga = fn({"acao": "entrar", "login": "antiga@teste.local", "senha": "senhaAntiga1"}, "10.7.0.1")
tok_a = fn_antiga[1].get("sessao", {}).get("access_token") if fn_antiga[0] == 200 else None
if not tok_a: pend.append("entrar como antiga depois do bloqueio (esperado: bloqueio de 15 min)")
tok_a = tok_a or tok_antiga
s, b = http("PATCH", f"{API}/wallet_perfis?user_id=eq.{uid_antiga}", {"encontravel": False}, token=tok_a, extra={"Prefer": "return=minimal"})
check(sql(f"select encontravel from wallet_perfis where user_id='{uid_antiga}'") == "f", f"eu escolho não ser encontrada pelo @ ({s})")
s, b = http("PATCH", f"{API}/wallet_perfis?user_id=eq.{uid_antiga}", {"usuario": "trocado"}, token=tok_a)
check(sql(f"select usuario from wallet_perfis where user_id='{uid_antiga}'") == "antiga", f"não troco o @ por fora ({s})")
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "antiga"}, token=tok)
check(s == 200 and b == [], "quem não está conectado não me encontra")

# ---------- 10. Logs sem credenciais ----------
log = open("/tmp/e2e-funcao.log").read()
check(all(x not in log for x in ["senhaNova123", "senhaAntiga1", "nova@teste.local", "antiga@teste.local", "access_token", "eyJ"]),
      "logs da função sem senha, e-mail ou token")

print(f"\n{ok} ok, {falhas} falharam" + (f" · observações: {pend}" if pend else ""))
sys.exit(1 if falhas else 0)
