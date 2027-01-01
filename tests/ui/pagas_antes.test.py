"""Semana pela previsão (ADR-042), modo demonstração, dados fictícios. Servidor estático na porta 8767.
1. Conta quitada antes do início do ciclo ("já tinha pago", data anterior) sai de "Pagas" e vai para
   "Pagas antes deste ciclo" (recolhida); não muda "Já pago" nem o que resta.
2. Conta paga no ciclo continua em "Pagas".
3. 320 px e desktop sem rolagem horizontal.
Uso: python3 tests/ui/pagas_antes.test.py"""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8767/?mock"
ok = falhas = 0

def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def contexto(b, w=390, h=844):
    c = await b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
    await c.clock.set_fixed_time("2026-12-11T10:00:00")
    await c.route("https://esm.sh/**", lambda r: r.fulfill(content_type="application/javascript", body="export const createClient=()=>({});"))
    await c.route("https://fonts.googleapis.com/**", lambda r: r.fulfill(content_type="text/css", body=""))
    await c.route("https://open.er-api.com/**", lambda r: r.fulfill(content_type="application/json", body='{"result":"success","rates":{"USD":1,"BRL":5,"ARS":1000}}'))
    return c

async def entrar(c):
    pg = await c.new_page(); pg.erros = []
    pg.on("pageerror", lambda e: pg.erros.append(str(e)))
    await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
    senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
    await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
    await pg.evaluate("location.hash='hoje'"); await pg.wait_for_timeout(700)
    return pg

# Marca duas contas abertas do ciclo como pagas (uma antes do início do ciclo, outra hoje) e recarrega
MARCAR = """async () => {
  const ids = [...document.querySelectorAll('#sec-semana .ct-linha[data-id]')].map(b => b.dataset.id).filter(i => !i.startsWith('c:'));
  const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); const s = M.dados[M.sessao];
  const { weekDays, toISO, pagamentoAte } = await import('/js/core/calendar.js');
  const pay = pagamentoAte(new Date('2026-12-11T10:00:00'));
  const iso = toISO(pay), ini = toISO(weekDays(pay)[0]);
  const antes = new Date(Date.parse(ini + 'T12:00:00Z') - 5 * 864e5).toISOString().slice(0, 10);
  s.pagos = s.pagos || {}; s.pagos[iso] = s.pagos[iso] || {};
  const ts = Date.parse('2026-12-11T10:00:00');
  s.pagos[iso][ids[0]] = { valor: 10, juros: 0, data: antes, quitado: true, banco: null, ts, registradoEm: ts, nome: '', anterior: true };
  s.pagos[iso][ids[1]] = { valor: 20, juros: 0, data: '2026-12-11', quitado: true, banco: null, ts, registradoEm: ts, nome: '' };
  s.updatedAt = Date.now(); localStorage.setItem('savia-wallet-mock', JSON.stringify(M));
  Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k));
  return { ids: ids.slice(0, 2), iso, ini, antes };
}"""

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8767"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8767", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            print("\n== 1. Pagas antes deste ciclo ==")
            c = await contexto(b); pg = await entrar(c)
            info = await pg.evaluate(MARCAR)
            check(len(info["ids"]) == 2, f"duas contas abertas para marcar ({info})")
            await pg.reload(); await pg.wait_for_timeout(1800); await pg.evaluate("location.hash='hoje'"); await pg.wait_for_timeout(700)
            check(await pg.locator("#sec-pagas-antes").count() == 1, "aparece 'Pagas antes deste ciclo'")
            check(await pg.locator("#sec-pagas-antes").get_attribute("open") is None, "recolhida por padrão")
            cab = await pg.locator("#sec-pagas-antes > summary").inner_text()
            check("1 conta" in cab and "10" in cab, f"conta e total ({' '.join(cab.split())})")
            await pg.click("#sec-pagas-antes > summary"); await pg.wait_for_timeout(200)
            check("não saem do dinheiro deste ciclo" in await pg.locator("#sec-pagas-antes").inner_text(), "explica que não sai deste ciclo")
            check(await pg.locator(f'#sec-pagas-antes [data-id="{info["ids"][0]}"], #sec-pagas-antes .ct-linha').count() >= 1, "a conta quitada antes está nessa lista")
            pagas = await pg.locator("#sec-pagas > summary").inner_text()
            check("1 conta" in pagas and "20" in pagas, f"'Pagas' só com a do ciclo ({' '.join(pagas.split())})")
            jp = await pg.locator(".cr-ind.pago b").inner_text()
            check(re.sub(r"\s", "", jp) in ("20,00", "20.00"), f"'Já pago' não conta a quitada antes ({jp})")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== 2. Larguras ==")
            for w, h in [(320, 640), (1280, 900)]:
                c = await contexto(b, w, h); pg = await entrar(c); await pg.evaluate(MARCAR)
                await pg.reload(); await pg.wait_for_timeout(1800); await pg.evaluate("location.hash='hoje'"); await pg.wait_for_timeout(700)
                await pg.click("#sec-pagas-antes > summary")
                check(await pg.evaluate("document.documentElement.scrollWidth") <= w + 1 and not pg.erros, f"{w}px sem rolagem horizontal e sem erros")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
