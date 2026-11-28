"""No domínio oficial, falha de configuração → tela "indisponível" (nunca demo).
Simula savia-wallet.vercel.app apontando para o servidor local (python3 -m http.server 8765).
Uso: python3 tests/ui/producao_indisponivel.test.py"""
import asyncio, json
from playwright.async_api import async_playwright
OFICIAL = "http://savia-wallet.vercel.app:8765/"
ok = falhas = 0
def check(c, n):
    global ok, falhas
    print(("OK    " if c else "FALHA ") + n); ok += bool(c); falhas += (not c)

async def abrir(b, config, bloquear_supabase=True):
    ctx = await b.new_context(viewport={"width": 390, "height": 844})
    pg = await ctx.new_page()
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e)))
    # dados já guardados neste aparelho (precisam continuar lá)
    await ctx.add_init_script("try{ if(!localStorage.getItem('savia-wallet:alguem')) localStorage.setItem('savia-wallet:alguem', JSON.stringify({guardado:true})) }catch(e){}")
    async def cfg(r):
        if config is None: await r.abort()
        else: await r.fulfill(status=config[0], content_type="application/json", body=json.dumps(config[1]))
    await pg.route("**/api/config", cfg)
    if bloquear_supabase:
        await pg.route("https://esm.sh/**", lambda r: r.abort())
        await pg.route("https://*.supabase.co/**", lambda r: r.abort())
    await pg.goto(OFICIAL); await pg.wait_for_timeout(2500)
    return ctx, pg, erros

async def estado(pg):
    return await pg.evaluate("""() => ({
      texto: document.body.innerText,
      nav: document.getElementById('nav').hidden,
      faixa: !!document.querySelector('.faixa-ambiente'),
      mock: localStorage.getItem('savia-wallet-mock'),
      guardado: localStorage.getItem('savia-wallet:alguem'),
      login: !!document.querySelector('#lg-user'),
    })""")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--host-resolver-rules=MAP savia-wallet.vercel.app 127.0.0.1"])
        casos = [
            ("Vercel diz 'preview' no domínio oficial", (200, {"ambiente": "preview"})),
            ("Vercel diz 'development' com outro banco", (200, {"ambiente": "development", "supabaseUrl": "https://x.supabase.co", "supabaseKey": "k"})),
            ("/api/config fora do ar e serviço de login fora do ar", None),
            ("/api/config 500 e serviço de login fora do ar", (500, {})),
        ]
        for nome, cfg in casos:
            ctx, pg, erros = await abrir(b, cfg)
            e = await estado(pg)
            check("temporariamente indisponível" in e["texto"] and "Tentar de novo" in e["texto"], f"{nome}: tela de indisponível")
            check(not e["faixa"] and e["mock"] is None and "@ana" not in e["texto"], f"{nome}: nada de demo nem dados fictícios")
            check(e["nav"] and not e["login"], f"{nome}: sem menu e sem operações")
            check(e["guardado"] is not None, f"{nome}: dados guardados no aparelho preservados")
            check("supabase" not in e["texto"].lower() and "erro" not in e["texto"].lower(), f"{nome}: sem detalhes técnicos na tela")
            if nome.startswith("Vercel diz 'preview'"): await pg.screenshot(path="/tmp/shots/r1-indisponivel.png")
            await ctx.close()
        # botão tentar de novo recarrega
        ctx, pg, erros = await abrir(b, (200, {"ambiente": "preview"}))
        n = []; pg.on("framenavigated", lambda f: n.append(f.url))
        await pg.click("#indisp-tentar"); await pg.wait_for_timeout(1500)
        check(len(n) >= 1, "Tentar de novo recarrega")
        await ctx.close()
        # contraprova: preview (outro endereço) continua demo
        ctx = await b.new_context(); pg = await ctx.new_page()
        await pg.goto("http://127.0.0.1:8765/"); await pg.wait_for_timeout(1500)
        check(await pg.locator(".faixa-ambiente").count() == 1, "fora do domínio oficial continua em demonstração")
        await ctx.close(); await b.close()
    print(f"\n{ok} ok, {falhas} falharam")
asyncio.run(main())
