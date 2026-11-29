"""Correção de segurança 0009 isolada, contra o banco como está na versão PUBLICADA (até 0008).
1) faz, pela API, tudo o que o app publicado faz com conexões e contas divididas;
2) mostra as falhas; 3) aplica a 0009; 4) repete: o app continua funcionando e as falhas fecham;
5) desfaz (rollback) e reaplica: as duas direções funcionam.
Uso: PGHOST=/tmp PGPORT=5499 PGUSER=postgres FERR=/tmp/tools python3 tests/e2e/correcao_0009.test.py"""
import json, os, subprocess, sys, time, urllib.request, urllib.error
RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SEGREDO = "segredo-de-teste-local-com-32-caracteres!!"
AUTH, API = "http://127.0.0.1:9999", "http://127.0.0.1:3999"
ANON, SERV = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", SEGREDO], text=True).split()
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)
def http(m, url, corpo=None, token=ANON, extra=None):
    r = urllib.request.Request(url, method=m, data=json.dumps(corpo).encode() if corpo is not None else None,
        headers={"apikey": ANON, "Authorization": f"Bearer {token}", "Content-Type": "application/json", "Prefer": "return=representation", **(extra or {})})
    try:
        with web.open(r, timeout=20) as x: t = x.read(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t = e.read()
        try: return e.code, json.loads(t)
        except Exception: return e.code, t.decode()[:200]
def psqlf(caminho):
    subprocess.check_call(["psql", "-qd", "savia_e2e", "-v", "ON_ERROR_STOP=1", "-f", caminho], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
def sql(c): return subprocess.check_output(["psql", "-qAtd", "savia_e2e", "-c", c], text=True).strip()

subprocess.check_call(["bash", f"{RAIZ}/tests/e2e/subir.sh", "0008"], stdout=subprocess.DEVNULL)
U = {}
for n in ["ana", "bia", "caio"]:
    s, b = http("POST", f"{AUTH}/signup", {"email": f"{n}@teste.local", "password": "senhaTeste123", "data": {"usuario": n}})
    U[n] = {"tok": b["access_token"], "id": b["user"]["id"]}
    http("POST", f"{API}/wallet_perfis", {"user_id": U[n]["id"], "usuario": n}, token=U[n]["tok"])

def fluxo_do_app(rotulo):
    """O que a versão publicada faz (mesmas chamadas de js/core/backend.js da main)."""
    a, b = U["ana"], U["bia"]
    sql("delete from wallet_compartilhados; delete from wallet_conexoes;")
    s, r = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "bia"}, token=a["tok"])
    ok1 = s == 200 and r and r[0]["user_id"] == b["id"]
    s, _ = http("POST", f"{API}/wallet_conexoes", {"para": b["id"]}, token=a["tok"])
    ok2 = s == 201
    s, r = http("POST", f"{API}/rpc/wallet_minhas_conexoes", {}, token=b["tok"])
    cid = r[0]["id"] if s == 200 and r else None
    s, _ = http("PATCH", f"{API}/wallet_conexoes?id=eq.{cid}", {"status": "aceita"}, token=b["tok"])
    ok3 = s in (200, 204) and sql(f"select status from wallet_conexoes where id='{cid}'") == "aceita"
    s, r = http("POST", f"{API}/wallet_compartilhados", {"com": b["id"], "tipo": "conta", "nome": "Aluguel", "valor": 100}, token=a["tok"], extra={"Accept": "application/vnd.pgrst.object+json"})
    iid = r["id"] if s == 201 else None
    s1, _ = http("PATCH", f"{API}/wallet_compartilhados?id=eq.{iid}", {"dados": {"x": 1}, "atualizado_em": "2026-11-28T00:00:00Z"}, token=a["tok"])
    s2, _ = http("PATCH", f"{API}/wallet_compartilhados?id=eq.{iid}", {"pagamentos": [{"id": "p1", "v": 50}], "atualizado_em": "2026-11-28T00:00:00Z"}, token=b["tok"])
    ok4 = s1 in (200, 204) and s2 in (200, 204) and sql(f"select pagamentos::text from wallet_compartilhados where id='{iid}'").startswith("[")
    s, r = http("GET", f"{API}/wallet_compartilhados?select=*", token=b["tok"])
    ok5 = s == 200 and len(r) == 1
    s, _ = http("POST", f"{API}/rpc/wallet_reivindicar", {}, token=a["tok"])
    ok6 = s == 200
    s, _ = http("DELETE", f"{API}/wallet_compartilhados?id=eq.{iid}", token=a["tok"])
    s2, _ = http("DELETE", f"{API}/wallet_conexoes?id=eq.{cid}", token=b["tok"])
    ok7 = sql("select count(*) from wallet_compartilhados") == "0" and sql("select count(*) from wallet_conexoes") == "0"
    check(all([ok1, ok2, ok3, ok4, ok5, ok6, ok7]), f"{rotulo}: app publicado funciona (buscar @, pedir, aceitar, dividir, pagar, ver, apagar) {[ok1, ok2, ok3, ok4, ok5, ok6, ok7]}")

def ataques(rotulo, esperado_bloqueado):
    a, b, c = U["ana"], U["bia"], U["caio"]
    sql("delete from wallet_compartilhados; delete from wallet_conexoes;")
    # B troca quem pediu ao aceitar (fabrica conexão com C)
    http("POST", f"{API}/wallet_conexoes", {"para": b["id"]}, token=a["tok"])
    cid = sql("select id from wallet_conexoes limit 1")
    http("PATCH", f"{API}/wallet_conexoes?id=eq.{cid}", {"de": c["id"], "status": "aceita"}, token=b["tok"])
    fabricou = sql(f"select de from wallet_conexoes where id='{cid}'") == c["id"]
    # item de A passado para C por B
    sql(f"update wallet_conexoes set de='{a['id']}', status='aceita' where id='{cid}'")
    s, r = http("POST", f"{API}/wallet_compartilhados", {"com": b["id"], "tipo": "conta", "nome": "X", "valor": 1}, token=a["tok"], extra={"Accept": "application/vnd.pgrst.object+json"})
    http("PATCH", f"{API}/wallet_compartilhados?id=eq.{r['id']}", {"dono": c["id"]}, token=b["tok"])
    passou = sql(f"select dono from wallet_compartilhados where id='{r['id']}'") == c["id"]
    # anônimo chama função interna
    s, _ = http("POST", f"{API}/rpc/wallet_buscar_usuario", {"p_usuario": "ana"})
    anon = s == 200
    vulneravel = [fabricou, passou, anon]
    if esperado_bloqueado: check(not any(vulneravel), f"{rotulo}: as 3 falhas estão fechadas {vulneravel}")
    else: check(all(vulneravel), f"{rotulo}: as 3 falhas existem (reproduzidas) {vulneravel}")

fluxo_do_app("ANTES da 0009")
ataques("ANTES da 0009", False)
psqlf(f"{RAIZ}/supabase/migrations/0009_seguranca_conexoes.sql")
fluxo_do_app("DEPOIS da 0009")
ataques("DEPOIS da 0009", True)
psqlf(f"{RAIZ}/supabase/migrations/0009_seguranca_conexoes.sql")
check(True, "0009 aplicada duas vezes sem erro")
psqlf(f"{RAIZ}/supabase/rollback/0009_reverter.sql")
fluxo_do_app("DEPOIS do rollback")
ataques("DEPOIS do rollback", False)
psqlf(f"{RAIZ}/supabase/migrations/0009_seguranca_conexoes.sql")
ataques("REAPLICADA", True)
check(sql("select count(*) from wallet_perfis") == "3" and sql("select count(*) from auth.users") == "3", "nenhum dado apagado (perfis e usuários intactos)")
print(f"\n{ok} ok, {falhas} falharam"); sys.exit(1 if falhas else 0)
