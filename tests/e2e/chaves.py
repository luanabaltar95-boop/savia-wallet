"""Gera as chaves anon e service_role de TESTE (JWT HS256) para a pilha local."""
import base64, hashlib, hmac, json, sys
s = sys.argv[1]
b = lambda x: base64.urlsafe_b64encode(x).rstrip(b"=").decode()
def jwt(c):
    h = b(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()); p = b(json.dumps(c).encode())
    return f"{h}.{p}.{b(hmac.new(s.encode(), f'{h}.{p}'.encode(), hashlib.sha256).digest())}"
print(jwt({"role": "anon", "iss": "savia-teste"})); print(jwt({"role": "service_role", "iss": "savia-teste"}))
