"""0010 revisada: concorrência do limite, bloqueio malicioso, privacidade (só conexão ACEITA),
gatilho de perfil (conflito, cadastro incompleto e recuperação), HMAC, compatibilidade com o app publicado.
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/login_0010.test.py"""
import hashlib, json, os, subprocess, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
AUTH, API, FN = "http://127.0.0.1:9999", "http://127.0.0.1:3999", "http://127.0.0.1:8000"
ANON = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()[0]
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)
def http(m, url, corpo=None, token=ANON, extra=None):
    r = urllib.request.Request(url, method=m, data=json.dumps(corpo).encode() if corpo is not None else None,
        headers={"apikey": ANON, "Authorization": f"Bearer {token}", "Content-Type": "application/json", "Prefer": "return=representation", **(extra or {})})
    try:
        with web.open(r, timeout=30) as x: t = x.read(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t.decode()[:200]
def fn(c, ip): return http("POST", FN, c, extra={"X-Forwarded-For": ip})
def sql(c): return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", c], text=True).strip()
def cadastro(email, usuario=None, senha="senhaTeste123"):
    d = {"email": email, "password": senha}
    if usuario is not None: d["data"] = {"usuario": usuario}
    return http("POST", f"{AUTH}/signup", d)

# Banco como em produção hoje (até 0009), usuária criada pelo app publicado, depois 0010
subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0009"], stdout=subprocess.DEVNULL)
s, b = cadastro("publicada@teste.local", "publicada")
tok_pub, id_pub = b["access_token"], b["user"]["id"]
http("POST", f"{API}/wallet_perfis", {"user_id": id_pub, "usuario": "publicada"}, token=tok_pub)
s, b = cadastro("semperfil@teste.local")  # cadastro antigo incompleto (sem @)
tok_sem = b["access_token"]
subprocess.check_call(["psql", "-qd", "savia_e2e", "-v", "ON_ERROR_STOP=1", "-f", f"{RAIZ}/supabase/migrations/0010_login_seguro.sql"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)

# ---------- Compatibilidade com o app publicado ----------
s, b = cadastro("nova.pub@teste.local", "novapub")
t2, i2 = b.get("access_token"), (b.get("user") or {}).get("id")
s2, _ = http("POST", f"{API}/wallet_perfis", {"user_id": i2, "usuario": "novapub"}, token=t2)  # o app publicado ainda faz isto
check(s == 200 and sql("select count(*) from wallet_perfis where usuario='novapub'") == "1", f"app publicado: cadastro segue funcionando (insert repetido do app → {s2}, ignorado por ele)")
s, b = http("POST", f"{API}/rpc/wallet_email_do_usuario", {"p_usuario": "publicada"})
check(s == 200 and b == "publicada@teste.local", "app publicado: login antigo por @ continua até a 0011")
s, b = http("POST", f"{API}/rpc/wallet_usuario_livre", {"p_usuario": "publicada"})
check(s == 200 and b is False, "app publicado: consulta de @ livre continua até a 0011")
s, _ = http("PATCH", f"{API}/wallet_perfis?user_id=eq.{id_pub}", {"encontravel": False}, token=tok_pub)
s2, _ = http("PATCH", f"{API}/wallet_perfis?user_id=eq.{id_pub}", {"usuario": "trocado"}, token=tok_pub)
check(s in (200, 204) and s2 in (401, 403) and sql(f"select usuario||encontravel from wallet_perfis where user_id='{id_pub}'") == "publicadafalse",
      f"perfis: só encontravel muda; @ não ({s}/{s2}). O app publicado não faz UPDATE em perfis")
http("PATCH", f"{API}/wallet_perfis?user_id=eq.{id_pub}", {"encontravel": True}, token=tok_pub)

# ---------- Gatilho de perfil ----------
s, b = cadastro("roubo@teste.local", "publicada")
check(s >= 400 and sql("select count(*) from auth.users where email='roubo@teste.local'") == "0", f"@ de outra pessoa: cadastro inteiro cancelado, sem conta órfã ({s})")
s, b = cadastro("Maiusc@teste.local", "@Nova.Pessoa")
check(s == 200 and sql("select usuario from wallet_perfis p join auth.users u on u.id=p.user_id where u.email='maiusc@teste.local'") == "nova.pessoa", "@ normalizado (sem @, minúsculas)")
s, b = cadastro("invalido@teste.local", "a!")
check(s == 200 and sql("select count(*) from wallet_perfis p join auth.users u on u.id=p.user_id where u.email='invalido@teste.local'") == "0", "@ inválido: conta criada sem perfil (completa depois)")
s, r = http("POST", f"{API}/rpc/wallet_completar_perfil", {"p_usuario": "publicada"}, token=tok_sem); s1, r1 = s, r
s, r2 = http("POST", f"{API}/rpc/wallet_completar_perfil", {"p_usuario": "x"}, token=tok_sem)
s, r3 = http("POST", f"{API}/rpc/wallet_completar_perfil", {"p_usuario": "@Recuperada"}, token=tok_sem)
s, r4 = http("POST", f"{API}/rpc/wallet_completar_perfil", {"p_usuario": "outra_coisa"}, token=tok_sem)
check([r1, r2, r3, r4] == ["em_uso", "invalido", "ok", "ja_tem"], f"recuperação de cadastro incompleto: {[r1, r2, r3, r4]}")
s, r = http("POST", f"{API}/rpc/wallet_completar_perfil", {"p_usuario": "anonimo"})
check(s in (401, 403, 404), f"anônimo não completa perfil ({s})")
# corrida: dois cadastros simultâneos com o mesmo @
with ThreadPoolExecutor(8) as ex:
    rs = list(ex.map(lambda i: cadastro(f"corrida{i}@teste.local", "disputado")[0], range(8)))
check(sql("select count(*) from wallet_perfis where usuario='disputado'") == "1" and rs.count(200) == 1
      and sql("select count(*) from auth.users where email like 'corrida%'") == "1", f"8 cadastros simultâneos com o mesmo @: 1 conta, 1 perfil, nenhuma órfã ({rs})")

# ---------- Limite atômico (banco) ----------
def tentar(_):
    return sql("set role service_role; select coalesce(array_length(wallet_login_tentar(array['k:corrida'], 'entrar', array[5], 15),1),0)").splitlines()[-1]
with ThreadPoolExecutor(20) as ex: res = list(ex.map(tentar, range(40)))
check(res.count("1") == 5 and res.count("0") == 35, f"40 reservas simultâneas com limite 5 → exatamente 5 passam ({res.count('1')})")
s = subprocess.run(["psql", "-qAtd", "savia_e2e", "-c", "set role authenticated; select wallet_login_tentar(array['x'],'entrar',array[5],15)"], capture_output=True, text=True)
check("permission denied" in s.stderr, "usuário logado não chama a função de tentativas")

# ---------- Limite atômico pela função, com requisições simultâneas ----------
sql("delete from wallet_login_tentativas")
with ThreadPoolExecutor(20) as ex:
    st = list(ex.map(lambda i: fn({"acao": "entrar", "login": "@publicada", "senha": "errada!!"}, "30.0.0.1")[0], range(20)))
check(st.count(401) == 5 and st.count(429) == 15, f"20 tentativas simultâneas (mesmo @ e IP): 5 chegam ao Auth, 15 bloqueadas ({st.count(401)}/{st.count(429)})")
s, b = fn({"acao": "entrar", "login": "@publicada", "senha": "senhaTeste123"}, "30.0.0.9")
check(s == 200, "bloqueio malicioso: a dona entra do próprio IP mesmo durante o ataque")
with ThreadPoolExecutor(25) as ex:
    st = list(ex.map(lambda i: fn({"acao": "entrar", "login": "@publicada", "senha": "x"}, f"31.0.{i}.1")[0], range(60)))
s, b = fn({"acao": "entrar", "login": "@publicada", "senha": "senhaTeste123"}, "30.0.0.10")
check(s == 429 and st.count(401) <= 45, f"ataque com 60 IPs: teto da conta (50 em 15 min) segura o ataque ({st.count(401)} chegaram ao Auth)")
check(sql("select count(*) from wallet_login_tentativas where ok is null") == "0", "nenhuma reserva ficou pendurada")

# ---------- HMAC ----------
previsivel = ["id:" + hashlib.sha256(b"id|publicada").hexdigest(), "ip:" + hashlib.sha256(b"ip|30.0.0.1").hexdigest()]
chaves = sql("select string_agg(distinct chave, ' ') from wallet_login_tentativas")
check(chaves and all(p not in chaves for p in previsivel) and "publicada" not in chaves, "chaves são HMAC com segredo (não batem com hash simples do @ ou IP)")

# ---------- Privacidade: só conexão ACEITA encontra quem desligou ----------
def usuario(nome):
    s, b = cadastro(f"{nome}@teste.local", nome); return b["access_token"], b["user"]["id"]
ta, ia = usuario("aaa_priv"); tb, ib = usuario("bbb_priv"); tc, ic = usuario("ccc_priv")
http("PATCH", f"{API}/wallet_perfis?user_id=eq.{ib}", {"encontravel": False}, token=tb)
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "bbb_priv"}, token=ta)
check(b == [], "desconhecida não acha quem desligou o @")
http("POST", f"{API}/wallet_conexoes", {"para": ib}, token=ta)  # A pede (sabendo o id)
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "bbb_priv"}, token=ta)
check(b == [], "pedido PENDENTE meu não contorna a privacidade")
http("POST", f"{API}/wallet_conexoes", {"para": ia}, token=tc)
http("PATCH", f"{API}/wallet_perfis?user_id=eq.{ic}", {"encontravel": False}, token=tc)
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "ccc_priv"}, token=ta)
check(b == [], "pedido PENDENTE recebido também não contorna")
s, cx = http("POST", f"{API}/rpc/wallet_minhas_conexoes", {}, token=tb)
http("PATCH", f"{API}/wallet_conexoes?id=eq.{cx[0]['id']}", {"status": "aceita"}, token=tb)
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "bbb_priv"}, token=ta)
check(len(b) == 1 and b[0]["user_id"] == ib and set(b[0]) == {"user_id", "usuario"}, "conexão ACEITA encontra (só id e @)")
s, b = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "bbb_priv"}, token=tb)
check(len(b) == 1, "eu sempre me encontro")

print(f"\n{ok} ok, {falhas} falharam"); sys.exit(1 if falhas else 0)
