"""Bank Connect B2 — testes pelo caminho do navegador (PostgREST, o mesmo motor do Supabase).
Dois usuários fictícios (X e Y) + anônimo. Dados inventados, criados pelo papel do servidor.
Rodar depois de tests/rls/rodar.sh, com o PostgREST local apontando para savia_rls.
Uso: python3 tests/rls/bank_api.py  (variáveis: API, SEGREDO, PGHOST, PGPORT)"""
import base64, hashlib, hmac, json, os, subprocess, urllib.request, urllib.error
API = os.environ.get("API", "http://127.0.0.1:3999")
SEGREDO = os.environ.get("SEGREDO", "segredo-de-teste-local-com-32-caracteres!!")
X, Y = "c3c3c3c3-0000-4000-8000-0000000000c3", "d4d4d4d4-0000-4000-8000-0000000000d4"

PREPARO = f"""
insert into auth.users (id, email) values ('{X}', 'api-x@teste.local'), ('{Y}', 'api-y@teste.local') on conflict (id) do nothing;
set role service_role;
select bank_privado.registrar_conexao('{X}', 'sandbox', 'plaid', 'item-api-x', 'ins_x', 'Banco X (teste)', array['transactions'], '\\x00112233445566778899aabbccddeeff'::bytea, '\\x000102030405060708090a0b'::bytea, 1::smallint)
  where not exists (select 1 from bank_conexoes where id_externo = 'item-api-x');
select bank_privado.registrar_conexao('{Y}', 'sandbox', 'plaid', 'item-api-y', 'ins_y', 'Banco Y (teste)', array['transactions'], '\\x00112233445566778899aabbccddeeff'::bytea, '\\x000102030405060708090a0b'::bytea, 1::smallint)
  where not exists (select 1 from bank_conexoes where id_externo = 'item-api-y');
select bank_privado.salvar_contas((select id from bank_conexoes where id_externo = 'item-api-x'), '[{{"id_externo":"x-chk","tipo":"corrente","moeda":"USD","saldo_atual":100}}]');
select bank_privado.salvar_contas((select id from bank_conexoes where id_externo = 'item-api-y'), '[{{"id_externo":"y-chk","tipo":"corrente","moeda":"USD","saldo_atual":200}}]');
select bank_privado.aplicar_lote((select id from bank_conexoes where id_externo = 'item-api-y'), null, 'y1',
  '[{{"id_externo":"y-t1","conta":"y-chk","data":"2026-12-11","valor":900,"moeda":"USD","descricao":"SALARIO Y"}}]', '[]', '{{}}')
  where (select cursor from bank_privado.segredos s join bank_conexoes c on c.id = s.conexao_id where c.id_externo = 'item-api-y') is null;
reset role;
select json_build_object('contaY', (select id from bank_contas where id_externo = 'y-chk'), 'txY', (select id from bank_transacoes where id_externo = 'y-t1'),
  'cxY', (select id from bank_conexoes where id_externo = 'item-api-y'), 'contaX', (select id from bank_contas where id_externo = 'x-chk'));
"""
saida = subprocess.run(["psql", "-qtA", "-d", "savia_rls", "-U", "postgres", "-c", PREPARO], capture_output=True, text=True, check=True).stdout
IDS = json.loads([l for l in saida.splitlines() if l.startswith("{")][-1])

b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def jwt(claims):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b64(json.dumps(claims).encode())
    return f"{h}.{p}." + b64(hmac.new(SEGREDO.encode(), f"{h}.{p}".encode(), hashlib.sha256).digest())
TOK = {"X": jwt({"sub": X, "role": "authenticated"}), "Y": jwt({"sub": Y, "role": "authenticated"}), "anon": jwt({"role": "anon"})}
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
def req(quem, metodo, caminho, corpo=None, perfil=None):
    h = {"Authorization": f"Bearer {TOK[quem]}", "Content-Type": "application/json", "Prefer": "return=representation"}
    if perfil: h["Accept-Profile"] = h["Content-Profile"] = perfil
    r = urllib.request.Request(API + caminho, method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None, headers=h)
    try:
        with opener.open(r) as x: return x.status, json.loads(x.read() or "null")
    except urllib.error.HTTPError as e: return e.code, (e.read() or b"").decode()[:160]
ok = falha = 0
def check(cond, nome):
    global ok, falha
    print(("OK    " if cond else "FALHA ") + nome); ok += bool(cond); falha += (not cond)
vazio_ou_negado = lambda s, d: s in (401, 403, 404) or (s in (200, 204) and not d)

# 1. Consultar o banco de outra pessoa
s, d = req("X", "GET", "/bank_contas?select=id_externo"); check(s == 200 and [c["id_externo"] for c in d] == ["x-chk"], "API: X lista só a própria conta")
s, d = req("X", "GET", f"/bank_contas?id=eq.{IDS['contaY']}"); check(s == 200 and d == [], "API: X pede a conta de Y pelo id → vazio")
s, d = req("X", "GET", f"/bank_transacoes?id=eq.{IDS['txY']}"); check(s == 200 and d == [], "API: X pede a transação de Y pelo id → vazio")
s, d = req("X", "GET", f"/bank_transacoes?user_id=eq.{Y}"); check(s == 200 and d == [], "API: X filtra pelo user_id de Y → vazio")
s, d = req("X", "GET", f"/bank_conexoes?id=eq.{IDS['cxY']}"); check(s == 200 and d == [], "API: X pede a conexão de Y → vazio")
s, d = req("X", "GET", "/bank_eventos?select=user_id"); check(s == 200 and all(e["user_id"] == X for e in d), "API: X vê só os próprios eventos")
# 2. Alterar dados de outra pessoa (e os próprios, direto)
s, d = req("X", "PATCH", f"/bank_transacoes?id=eq.{IDS['txY']}", {"valor": 0}); check(vazio_ou_negado(s, d), f"API: X altera transação de Y → bloqueado ({s})")
s, d = req("X", "PATCH", f"/bank_contas?id=eq.{IDS['contaX']}", {"saldo_atual": 999999}); check(vazio_ou_negado(s, d), f"API: X altera o próprio saldo direto → bloqueado ({s})")
s, d = req("X", "DELETE", f"/bank_transacoes?user_id=eq.{Y}"); check(vazio_ou_negado(s, d), f"API: X apaga transações de Y → bloqueado ({s})")
s, d = req("X", "POST", "/bank_transacoes", {"conta_id": IDS["contaY"], "user_id": Y, "conexao_id": IDS["cxY"], "id_externo": "falsa", "valor": 1}); check(s in (401, 403), f"API: X insere transação em nome de Y → bloqueado ({s})")
s, d = req("X", "POST", "/rpc/bank_vincular_conta", {"p_conta": IDS["contaY"], "p_tipo": "banco", "p_id": "x"}); check(s >= 400, f"API: X vincula a conta de Y → recusado ({s})")
s, d = req("X", "POST", "/rpc/bank_conciliar", {"p_transacao": IDS["txY"], "p_tipo": "gasto", "p_alvo_tipo": None, "p_alvo_id": None, "p_periodo": None, "p_operacoes": []}); check(s >= 400, f"API: X concilia transação de Y → recusado ({s})")
s, d = req("X", "POST", "/rpc/bank_desconectar", {"p_conexao": IDS["cxY"], "p_apagar": True}); check(s >= 400, f"API: X desconecta/apaga o banco de Y → recusado ({s})")
s, d = req("Y", "GET", "/bank_transacoes?select=valor"); check(s == 200 and [t["valor"] for t in d] == [900], "API: dados de Y intactos")
# 3. Tokens inacessíveis pelo navegador
s, d = req("X", "GET", "/segredos", perfil="bank_privado"); check(s >= 400, f"API: X pede o schema privado (tokens) → recusado ({s})")
s, d = req("X", "GET", "/segredos"); check(s >= 400, f"API: tabela de tokens não existe na API pública ({s})")
s, d = req("X", "POST", "/rpc/aplicar_lote", {}, perfil="bank_privado"); check(s >= 400, f"API: X chama função do servidor → recusado ({s})")
s, d = req("X", "GET", "/bank_conexoes?select=*"); check(s == 200 and not any(k for c in d for k in c if "token" in k or "cursor" in k), "API: conexão vista pelo navegador não tem token nem cursor")
for f, corpo in (("bank_srv_conexao", {"p_conexao": IDS["cxY"]}), ("bank_srv_conexao", {"p_item": "item-api-y"}), ("bank_srv_limite", {"p_chave": "x", "p_janela_seg": 1, "p_max": 9}),
                 ("bank_srv_desconectar", {"p_conexao": IDS["cxY"], "p_user": Y, "p_apagar": True}), ("bank_srv_marcar_status", {"p_conexao": IDS["cxY"], "p_status": "ativa"}), ("bank_srv_trava", {"p_chave": "sync:x", "p_segundos": 999}), ("bank_srv_gravar_sync", {"p_chave": "sync:x", "p_dono": IDS["cxY"], "p_inicio": "2026-01-01", "p_conexao": IDS["cxY"], "p_contas": [], "p_cursor_anterior": None, "p_proximo_cursor": "x", "p_adicionadas": [], "p_modificadas": [], "p_removidas": []})):
    s, d = req("X", "POST", f"/rpc/{f}", corpo); check(s >= 400, f"API: X chama {f} → recusado ({s})")
    s, d = req("anon", "POST", f"/rpc/{f}", corpo); check(s >= 400, f"API: anônimo chama {f} → recusado ({s})")
# 4. Não autenticado
for t in ("bank_conexoes", "bank_contas", "bank_transacoes", "bank_passivos", "bank_conciliacoes", "bank_regras", "bank_eventos"):
    s, d = req("anon", "GET", f"/{t}"); check(vazio_ou_negado(s, d), f"API: anônimo não lê {t} ({s})")
s, d = req("anon", "POST", "/rpc/bank_desconectar", {"p_conexao": IDS["cxY"]}); check(s in (401, 403, 404), f"API: anônimo não chama funções ({s})")
falso = TOK["Y"].rsplit(".", 1)[0] + ".assinaturafalsa"
r = urllib.request.Request(API + "/bank_transacoes", headers={"Authorization": f"Bearer {falso}"})
try: opener.open(r); check(False, "API: token com assinatura falsa é recusado")
except urllib.error.HTTPError as e: check(e.code == 401, f"API: token com assinatura falsa é recusado ({e.code})")
print(f"\n{ok} ok, {falha} falharam")
