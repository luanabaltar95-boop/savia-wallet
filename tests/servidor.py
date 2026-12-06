"""Servidor local de teste com as mesmas reescritas da Vercel (vercel.json → rewrites).
Rotas do app (/hoje, /contas/bancos…) devolvem index.html; o resto é arquivo ou 404 (404.html).
Uso: python3 tests/servidor.py 8766 [pasta]"""
import http.server, json, os, re, sys

RAIZ = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def regras(raiz=RAIZ):
    v = json.load(open(os.path.join(raiz, "vercel.json")))
    out = []
    for r in v.get("rewrites", []):
        # "/:pagina(a|b)/:sub([a-z]+)" → ^/(a|b)/([a-z]+)$
        rx = re.sub(r":[a-zA-Z]+\(([^)]*)\)", r"(\1)", r["source"])
        out.append((re.compile("^" + rx + "$"), r["destination"]))
    return out

def destino(caminho, raiz=RAIZ):
    for rx, d in regras(raiz):
        if rx.match(caminho): return d
    return None

class App(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=RAIZ, **k)
    def log_message(self, *a): pass
    def send_head(self):
        caminho = self.path.split("?")[0].split("#")[0]
        d = destino(caminho)
        if d: self.path = d + (self.path[len(caminho):] if "?" in self.path else "")
        elif caminho != "/" and not os.path.exists(os.path.join(RAIZ, caminho.lstrip("/"))):
            self.send_response(404); b = open(os.path.join(RAIZ, "404.html"), "rb").read()
            self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(b))); self.end_headers()
            import io; return io.BytesIO(b)
        return super().send_head()

if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    http.server.ThreadingHTTPServer(("127.0.0.1", porta), App).serve_forever()
