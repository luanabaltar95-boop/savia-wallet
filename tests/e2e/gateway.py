"""Servidor de teste: serve o app (porta 8765) com /api/config apontando para um "Supabase"
local (porta 54321) que repassa /auth/v1 → Auth, /rest/v1 → PostgREST, /functions/v1/entrar → função.
Só para testes locais com dados fictícios."""
import http.server, json, os, subprocess, sys, threading, urllib.request, urllib.error
RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ANON = subprocess.check_output([sys.executable, f"{RAIZ}/tests/e2e/chaves.py", "segredo-de-teste-local-com-32-caracteres!!"], text=True).split()[0]
ROTAS = {"/auth/v1": "http://127.0.0.1:9999", "/rest/v1": "http://127.0.0.1:3999", "/functions/v1/entrar": "http://127.0.0.1:8000"}
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))
VAZADA = b'"password":"Vazada-Teste-2026"'  # senha que o teste trata como vazada

class Gateway(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "http://127.0.0.1:8765")
        self.send_header("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info, prefer, accept, accept-profile, content-profile, x-supabase-api-version")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
        # Como no Supabase: o supabase-js lê a versão da API para entender os códigos de erro
        self.send_header("Access-Control-Expose-Headers", "x-supabase-api-version, x-total-count")
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()
    def _repassar(self):
        alvo = next(((p, u) for p, u in ROTAS.items() if self.path.startswith(p)), None)
        if not alvo: self.send_response(404); self._cors(); self.end_headers(); return
        p, u = alvo
        n = int(self.headers.get("content-length") or 0); corpo = self.rfile.read(n) if n else None
        # Simulação (só testes): senha "vazada" como o HaveIBeenPwned do Supabase responderia
        if VAZADA and self.command == "PUT" and self.path.startswith("/auth/v1/user") and corpo and VAZADA in corpo:
            b = json.dumps({"code": "weak_password", "message": "Password is known to be weak and easy to guess, please choose a different one.", "weak_password": {"reasons": ["pwned"]}}).encode()
            self.send_response(422); self._cors(); self.send_header("Content-Type", "application/json"); self.send_header("x-supabase-api-version", "2024-01-01")
            self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        h = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "content-length", "origin", "accept-encoding")}
        h["X-Forwarded-For"] = "127.0.0.1"
        req = urllib.request.Request(u + self.path[len(p):], data=corpo, method=self.command, headers=h)
        try: r = web.open(req, timeout=30); st, hd, b = r.status, r.headers, r.read()
        except urllib.error.HTTPError as e: st, hd, b = e.code, e.headers, e.read()
        self.send_response(st); self._cors()
        for k, v in hd.items():
            if k.lower() in ("content-type", "content-range", "preference-applied", "x-supabase-api-version"): self.send_header(k, v)
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = _repassar

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from servidor import destino  # mesmas reescritas da Vercel (rotas limpas → index.html)

class App(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=RAIZ, **k)
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith("/api/config"):
            b = json.dumps({"ambiente": "preview", "supabaseUrl": "http://127.0.0.1:54321", "supabaseKey": ANON}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        caminho = self.path.split("?")[0]
        d = destino(caminho, RAIZ)
        if d: self.path = d + self.path[len(caminho):]
        super().do_GET()

threading.Thread(target=lambda: http.server.ThreadingHTTPServer(("127.0.0.1", 54321), Gateway).serve_forever(), daemon=True).start()
http.server.ThreadingHTTPServer(("127.0.0.1", 8765), App).serve_forever()
