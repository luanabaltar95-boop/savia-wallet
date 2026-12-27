"""Acessibilidade automática (axe-core, WCAG 2.0/2.1 A e AA) nas telas principais e nas folhas,
no celular (390 px) e no desktop (1280 px). Modo demonstração, só dados fictícios. Porta 8766.
Precisa do axe-core: npm install axe-core@4 (ou AXE=/caminho/axe.min.js).
Uso: python3 tests/ui/acessibilidade.test.py"""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8766/?mock"
MOCK = "savia-wallet-mock"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h})
    # Data fixa: os perfis de demonstração têm gastos até 09/12/2026; a lista por período depende do dia
    await c.clock.install(time="2026-12-09T12:00:00")  # relógio anda normalmente a partir daí
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def entrar(c, u, preparar=None):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    if preparar: await pg.evaluate(preparar)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@" + u); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    return pg

async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(500)
mock = lambda pg: pg.evaluate(f"localStorage.getItem('{MOCK}')")

CENA = """(() => {
      const M = JSON.parse(localStorage.getItem("savia-wallet-mock")); const u = M.sessao; const s = M.dados[u];
      const b = (s.bancos||[])[0]?.id || "";
      s.gastos = [
        { id: "g1", data: "2026-12-05", valor: 42.3, desc: "Mercado do bairro", cat: "alimentacao", conta: b, ts: 1 },
        { id: "g2", data: "2026-12-05", valor: 12.5, desc: "Padaria", cat: "alimentacao", conta: b, ts: 2 },
        { id: "g3", data: "2026-12-06", valor: 30, desc: "Ração", cat: "cachorros", conta: b, ts: 3 },
        { id: "g4", data: "2026-12-08", valor: 18, desc: "Ônibus", cat: "transporte", conta: b, ts: 4 },
      ];
      s.config = s.config || {};
      s.config.parcelas = [{ id: "parc-carro", nome: "Financiamento do carro", valor: 320, dia: 10, desde: "2025-06-10", ate: "2028-05-10", total: 11520, grupo: "minimos" }, { id: "parc-sofa", nome: "Sofá parcelado", valor: 85, dia: 20, desde: "2026-09-20", ate: "2027-02-20", grupo: "minimos" }];
      s.config.cartoes = [
        { id: "cv", nome: "Cartão Verde", saldo: 2400, minimo: 70, apr: 28, limite: 3000, dia: 15, confirmado: true },
        { id: "ca", nome: "Cartão Azul", saldo: 1800, minimo: 55, apr: 30.49, limite: 2000, dia: 22, confirmado: true },
        { id: "cl", nome: "Cartão Lilás", saldo: 900, minimo: 35, apr: 29.49, limite: 1500, dia: 3, confirmado: true },
        { id: "co", nome: "Cartão Antigo", saldo: 0, minimo: 0, apr: 25, limite: 1000, dia: 10, confirmado: true },
      ];
      s.config.alvos = ["cv", "ca", "cl", "co"];
      s.config.cartoesInicio = 6000;
      s.config.outras = [{ id: "emp", nome: "Empréstimo Exemplo", saldo: 3200, parcela: 180, nota: "parcelas mensais" }];
      s.pessoas = [{ id: "pe-l", nome: "Lia", inicio: "2026-11-01" }, { id: "pe-r", nome: "Rui", inicio: "2026-11-01" }];
      s.config.compartilhadas = [{ id: "c-net", nome: "Internet", valor: 60, freq: "mensal", pessoa: "pe-l", desde: "2026-11-01" }, { id: "c-luz", nome: "Luz", valor: 90, freq: "mensal", pessoa: "pe-l", desde: "2026-11-01" }];
      s.config.semanais = [...(s.config.semanais || []).filter(x => x.id !== "u-mer"), { id: "u-mer", nome: "Mercado da casa", valor: 120, grupo: "vida", compartilhado: true, pessoa: "pe-l", desde: "2026-11-20" }];
      s.dividasP = [{ id: "dv-1", pessoa: "pe-r", tipo: "eu_devo", nome: "Jantar", valor: 45, data: "2026-12-01" }];
      s.config.receber = [{ id: "r-dep", nome: "Depósito do apartamento", valor: 4000, previsto: "2027-03-30" }, { id: "r-emp", nome: "Empréstimo para amigo", valor: 300, previsto: "2026-12-20" }];
      s.recebimentos = [{ id: "rc-1", receberId: "r-emp", valor: 100, data: "2026-12-02" }];
      s.updatedAt = Date.now(); M.dados[u] = s; localStorage.setItem("savia-wallet-mock", JSON.stringify(M));
      Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k));
    })"""

async def preparar(pg):
    await pg.evaluate(CENA); await pg.reload(); await pg.wait_for_timeout(1800)

async def dados(pg):
    await pg.wait_for_timeout(1500)  # a gravação no banco (simulado) espera um pouco para juntar mudanças
    return await pg.evaluate("(() => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); return M.dados[M.sessao]; })()")

AXE_JS = os.environ.get("AXE") or next((p for p in ["node_modules/axe-core/axe.min.js", "/tmp/axe/node_modules/axe-core/axe.min.js"] if os.path.exists(os.path.join(RAIZ, p) if not p.startswith("/") else p)), None)
TELAS = [("evoluir", ""), ("evoluir/caminho", ""), ("planejar", ""), ("hoje", ""), ("hoje", "[data-abrir]"), ("hoje", ".add-menu.mini > summary"), ("hoje", ".add-menu.mini > summary >> .add-op[data-cadastro=pagar]"), ("hoje", "#sec-semana input[data-pago]"),
  ("contas/bancos", ""), ("contas/bancos", "[data-banco-menu]"), ("contas/gastos", ""), ("contas/gastos", "[data-gs-menu]"), ("contas/pagar", ""),
  ("dividas", ""), ("dividas/cartoes", "[data-cartao-menu]"), ("dividas/outras", ""), ("dividir", ""), ("dividir", "#cg-nova"), ("dividir", "[data-dv-add]"), ("dividir/pessoas", ""), ("dividir/pessoas", "#dvc-abrir"), ("dividir/atividades", ""),
  ("dividir/contas", ""), ("dividir/receber", ""), ("planejar", ""), ("ajustes", ""), ("ajustes/contas", ""), ("ajustes/menu", ""),
  ("ajustes/financiamentos", ""), ("ajustes/cambio", ""), ("ajustes/seguranca", ""), ("ajustes/senha", ""), ("ajustes/objetivo", ""), ("ajustes/perfil", "")]

async def main():
    if not AXE_JS: print("Falta o axe-core: npm install axe-core@4"); sys.exit(2)
    axe = open(AXE_JS if AXE_JS.startswith("/") else os.path.join(RAIZ, AXE_JS)).read()
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            for w, hh in [(390, 844), (1280, 900)]:
                print(f"\n== {w}px ==")
                c = await contexto(b, w, hh); pg = await entrar(c, "ana"); await preparar(pg)
                for rota, acao in TELAS:
                    await ir(pg, "evoluir"); await ir(pg, rota)
                    for a in (acao.split(" >> ") if acao else []):  # várias ações em sequência
                        await pg.locator(a).first.click(); await pg.wait_for_timeout(400)
                    await pg.add_script_tag(content=axe)
                    v = await pg.evaluate("""async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } }))
                      .violations.map(x => `${x.id} (${x.nodes.length}): ${x.nodes[0].target.join(' ')}`)""")
                    check(not v, f"{rota}{' + ' + acao if acao else ''}: {v[:2] if v else 'sem violações'}")
                    await pg.keyboard.press("Escape")
                check(not pg.erros, f"sem erros {pg.erros[:1]}")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
