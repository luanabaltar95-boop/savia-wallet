"""Atualizar saldo não é despesa (modo demonstração, dados fictícios). Servidor estático na porta 8766.
1. Atualizo o saldo de um banco bem abaixo do calculado: só muda o saldo; nada de "Taxas e ajustes";
   o plano da semana (Hoje) não muda.
2. Home, Hoje e Bancos mostram o mesmo saldo real.
3. Mudo o valor de uma entrada: Previsto e o plano recalculam na hora.
4. Uma diferença antiga guardada (ajustesSaldo) fica no dado, mas não aparece nem desconta.
Uso: python3 tests/ui/saldo.test.py"""
import asyncio, os, re, subprocess, sys
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import types
# Reaproveito os ajudantes da suíte da Hoje (contexto, entrar, ir), sem rodar a suíte
_src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "hoje.test.py"), encoding="utf-8").read()
h = types.SimpleNamespace(); _ns = {"__file__": os.path.join(os.path.dirname(os.path.abspath(__file__)), "hoje.test.py")}
exec(_src.split("async def main")[0], _ns); h.__dict__.update(_ns)

ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

num = lambda s: float(re.sub(r"[^\d,\-]", "", s.replace("− ", "-")).replace(",", ".") or "nan")
# Mexo no dado da demonstração como o app faria ao salvar (mock + sem cache local)
async def mexer(pg, js):
    await pg.evaluate("""(js) => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock'));
      const k = Object.keys(localStorage).find(k => /^savia-wallet:u:[^:]+$/.test(k));
      const s = k ? JSON.parse(localStorage.getItem(k)) : M.dados[M.sessao];
      new Function('s', js)(s); s.updatedAt = Date.now(); M.dados[M.sessao] = s;
      localStorage.setItem('savia-wallet-mock', JSON.stringify(M));
      Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k)); }""", js)
    await pg.reload(); await pg.wait_for_timeout(1800)

async def plano(pg):
    await h.ir(pg, "hoje")
    # PE-004.3: o resumo do ciclo (resta) e "Como a Savia calculou" (composição, banco como informação)
    return await pg.evaluate("""() => { const t = (s) => (document.querySelector(s) || {}).textContent || null;
      const calc = Object.fromEntries([...document.querySelectorAll('.calc-card dl.orc > div')].map(d => [d.querySelector('dt').firstChild.textContent.trim(), d.querySelector('dd').textContent]));
      return { previsto: calc['Dinheiro previsto'] || null, msg: t('.cr-risco'), jaPago: t('.cr-linhas .pago dd'), resta: t('.cr-linhas .resta dd'), planejado: calc['Planejado'] || null, livre: calc['Livre'] || calc['Passa do previsto'] || null,
        banco: calc['Nos bancos agora'] || null, atencao: t('.prio-card') }; }""")

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(h.RAIZ, "tests", "servidor.py"), "8766", h.RAIZ], cwd=h.RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await h.contexto(b); pg = await h.entrar(c, "ana")
            antes = await plano(pg)
            print("\n== 1. Atualizar saldo ==")
            await h.ir(pg, "contas/bancos")
            await pg.locator("[data-banco-menu]").first.click(); await pg.wait_for_timeout(300)
            form = pg.locator("#bk-sheet [data-saldo]")
            st0 = await pg.evaluate(f"(() => {{ const s = {h.MEU}; return {{ gastos: (s.gastos||[]).length, aj: (s.ajustesSaldo||[]).length, pagos: JSON.stringify(s.pagos||{{}}) }}; }})()")
            await form.locator("input").fill("12,34"); await form.locator("button[type=submit]").click(); await pg.wait_for_timeout(600)
            check("Saldo atualizado" in await pg.locator("body").inner_text(), "aviso: 'Saldo atualizado' (sem taxas e câmbio)")
            st1 = await pg.evaluate(f"(() => {{ const s = {h.MEU}; return {{ gastos: (s.gastos||[]).length, aj: (s.ajustesSaldo||[]).length, pagos: JSON.stringify(s.pagos||{{}}), conf: (s.conferencias||[]).length, saldo: (s.bancos||[])[0] && s.bancos[0].saldo }}; }})()")
            check(st1["gastos"] == st0["gastos"] and st1["aj"] == st0["aj"] and st1["pagos"] == st0["pagos"], "não criou gasto, pagamento nem ajuste")
            check(st1["conf"] >= 1, "guardou a conferência no histórico")
            depois = await plano(pg)
            t = await pg.locator("main").inner_text()
            check("Taxas e" not in t and "Ajuste com o banco" not in t and "Disponível agora" not in t and "Falta cobrir" not in t, "Hoje sem 'Taxas e ajustes', 'Disponível agora' e 'Falta cobrir'")
            check(all(depois[k] == antes[k] for k in ["previsto", "msg", "jaPago", "resta", "planejado", "livre", "atencao"]), "plano do ciclo igual antes e depois de atualizar o saldo")
            await pg.click(".entra-det.calc > summary"); calc = await pg.locator(".entra-det.calc").inner_text()
            check("Nos bancos agora" in calc and "não entra nesta conta" in calc, "'Como a Savia calculou' mostra o saldo do banco como informação, fora da conta")

            print("\n== 2. Mesmo saldo em Home, Hoje e Bancos ==")
            await h.ir(pg, "evoluir"); hm = await pg.evaluate("""() => { const c = [...document.querySelectorAll('*')].find(x => x.children.length && x.firstElementChild && x.firstElementChild.textContent.trim() === 'Nos bancos'); return c ? c.textContent : ''; }""")
            await h.ir(pg, "contas/bancos"); bk = await pg.locator("main").inner_text()
            v = (depois["banco"] or "").split(" · ")[0]
            # PE-004.3: na Hoje o total dos bancos fica em "Como a Savia calculou" (informação, fora da conta)
            total = num(v)
            check(v and abs(num(re.search(r"Nos bancos\s*([^a-z]+)", hm).group(1)) - total) < 0.01, f"Evoluir mostra o mesmo total da Hoje ({total:.2f})")
            check(v and v.replace("− ", "-").lstrip("-") in bk.replace("−", "-"), "Bancos mostra o mesmo total")

            print("\n== 3. Mudar o valor de uma entrada recalcula ==")
            await mexer(pg, "const e = (s.config.entradas||[]).find(e => e.valor); e.valor = Number(e.valor) + 100;")
            novo = await plano(pg)
            await pg.click(".entra-det.calc > summary"); calc2 = await pg.locator(".entra-det.calc").inner_text()
            check(abs(num(novo["previsto"]) - num(depois["previsto"]) - 100) < 0.01, f"Dinheiro previsto sobe 100 ({depois['previsto']} → {novo['previsto']})")
            check(novo["planejado"] != depois["planejado"] or novo["livre"] != depois["livre"] or novo["atencao"] != depois["atencao"], "o plano se reorganiza com o dinheiro a mais")
            check(novo["banco"] == depois["banco"], "saldo do banco não muda por causa de entrada prevista")

            print("\n== 4. Diferença antiga guardada não desconta ==")
            await mexer(pg, "s.ajustesSaldo = [...(s.ajustesSaldo||[]), { id: 'aj-velho', iso: '2026-12-11', banco: (s.bancos||[])[0].id, valor: 1180.41, data: '2026-12-05' }];")
            velho = await plano(pg)
            check(velho == novo, "plano igual com a diferença antiga guardada")
            check("1.180,41" not in await pg.locator("main").inner_text(), "1.180,41 não aparece")
            n = await pg.evaluate(f"({h.MEU}.ajustesSaldo||[]).length")
            check(n >= 1, "registro antigo preservado")

            for w in [320, 430, 1280]:
                await pg.set_viewport_size({"width": w, "height": 900}); await h.ir(pg, "hoje")
                larg = await pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
                check(larg, f"{w}px: sem rolagem lateral")
                await pg.screenshot(path=f"/tmp/saldo_{w}.png", full_page=False)
            check(not pg.erros, "sem erros no console" + (f": {pg.erros[:2]}" if pg.erros else ""))
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas"); sys.exit(1 if falhas else 0)

asyncio.run(main())
