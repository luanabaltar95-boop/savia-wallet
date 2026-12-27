"""DIVIDIR AUDIT 001 — capturas e checagens de navegação no modo demonstração (dados fictícios). Porta 8794.
Não altera o app. Capturas em /tmp/dividir-audit/. Uso: python3 tests/auditoria/dividir_001_telas.py"""
import asyncio, json, os, subprocess, sys
from playwright.async_api import async_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
URL = "http://127.0.0.1:8794/?mock"
CAP = "/tmp/dividir-audit"
fatos = {}

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8794"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8794", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1); os.makedirs(CAP, exist_ok=True)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, reduced_motion="reduce")
            await c.clock.set_fixed_time("2026-12-26T10:00:00")
            for host, body, ct in [("https://esm.sh/**", "export const createClient=()=>({});", "application/javascript"), ("https://fonts.googleapis.com/**", "", "text/css"), ("https://open.er-api.com/**", '{"result":"success","rates":{"USD":1,"BRL":5}}', "application/json")]:
                def resp(body, ct): return lambda r: r.fulfill(content_type=ct, body=body)
                await c.route(host, resp(body, ct))
            pg = await c.new_page(); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)))
            await pg.goto(URL + "#home"); await pg.wait_for_timeout(1000)
            senha = await pg.locator(".demo-aviso b").nth(6).inner_text()
            await pg.fill("#lg-user", "@ana"); await pg.fill("#lg-pass", senha); await pg.click("#login button[type=submit]"); await pg.wait_for_timeout(1800)
            async def ir(h): await pg.evaluate(f"history.pushState(null,'','/{h}?mock'); dispatchEvent(new CustomEvent('savia:rota'))"); await pg.wait_for_timeout(600)
            async def foto(nome, full=True): await pg.screenshot(path=f"{CAP}/{nome}.png", full_page=full)
            # caminho Contas → Dividir
            await ir("contas"); await foto("00_contas")
            await pg.click("a[href='/dividir']"); await pg.wait_for_timeout(600); await foto("01_acertos_vazio")
            # contatos fictícios
            for nome in ["Pessoa B", "Pessoa C"]:
                await ir("dividir"); await pg.click("#dvc-abrir"); await pg.wait_for_timeout(200)
                await pg.fill("#dvc-nome", nome); await pg.click("#dv-contato button[type=submit]"); await pg.wait_for_timeout(600)
            fatos["contato_novo_abre"] = await pg.evaluate("location.pathname")
            await foto("02_carteira_contato_vazia")
            # despesa direta com B
            await pg.click("#cn-despesa"); await pg.wait_for_timeout(300); await foto("03_folha_despesa_contato", False)
            await pg.fill("#cnf-nome", "Jantar"); await pg.fill("#cnf-total", "200"); await pg.click("#cn-form button[type=submit]"); await pg.wait_for_timeout(500)
            # grupo A/B/C
            await ir("dividir"); await pg.click("#cg-nova"); await pg.wait_for_timeout(300)
            await pg.fill("#cgn-nome", "Viagem Teste")
            for nome in ["Pessoa B", "Pessoa C"]: await pg.click(f"#cg-sh-nova label.cg-chip:has-text('{nome}')")
            await foto("04_folha_nova_carteira", False)
            await pg.click("#cg-form-nova button[type=submit]"); await pg.wait_for_timeout(600)
            d = await pg.evaluate("(() => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); return M.dados[M.sessao]; })()")
            ids = {pp["nome"]: pp["id"] for pp in d["pessoas"]}
            async def desp(nome, total, pagou):
                await pg.click("#cg-despesa"); await pg.wait_for_timeout(300)
                await pg.fill("#cgd-nome", nome); await pg.fill("#cgd-total", total); await pg.select_option("#cgd-pagou", pagou)
                if nome == "Hospedagem": await foto("05_folha_despesa_grupo", False); await pg.click("#cg-form-desp label:has(input[value=valores])"); await pg.wait_for_timeout(150); await foto("05b_folha_despesa_valores", False); await pg.click("#cg-form-desp label:has(input[value=igual])")
                await pg.click("#cg-form-desp button[type=submit]"); await pg.wait_for_timeout(500)
            await desp("Hospedagem", "300", "eu"); await desp("Alimentação", "90", ids["Pessoa B"]); await desp("Transporte", "60", ids["Pessoa C"])
            await foto("06_carteira_grupo")
            fatos["quem_paga_quem"] = " | ".join((await pg.locator(".cg-trs").inner_text()).split("\n"))
            # resumo de Acertos vs grupo
            await pg.click(".cn-voltar"); await pg.wait_for_timeout(600)
            fatos["resumo_acertos"] = " ".join((await pg.locator(".dv-topo2").inner_text()).split())
            fatos["linha_grupo"] = " ".join((await pg.locator(".cg-itens").inner_text()).split())
            await foto("07_acertos_com_grupo")
            # histórico: ← Dividir empilha ou volta?
            n0 = await pg.evaluate("history.length")
            await pg.click(".cg-item"); await pg.wait_for_timeout(500); await pg.click(".cn-voltar"); await pg.wait_for_timeout(500)
            fatos["voltar_empilha_historico"] = (await pg.evaluate("history.length")) - n0
            await pg.go_back(); await pg.wait_for_timeout(500)
            fatos["botao_voltar_do_navegador_depois_de_cn_voltar"] = await pg.evaluate("location.pathname")
            # posição da lista: rolar, abrir e voltar
            await ir("dividir"); await pg.evaluate("scrollTo(0, 400)"); y0 = await pg.evaluate("scrollY")
            await pg.click(".cg-item"); await pg.wait_for_timeout(400); await pg.go_back(); await pg.wait_for_timeout(500)
            fatos["rolagem_antes_depois"] = [y0, await pg.evaluate("scrollY")]
            # outras abas e estados
            await ir("dividir/contas"); await foto("08_aba_contas")
            await pg.click("#dvn-abrir"); await pg.wait_for_timeout(300); await foto("09_folha_nova_conta_dividida", False); await pg.keyboard.press("Escape")
            await ir("dividir/receber"); await foto("10_aba_a_receber")
            await ir(f"dividir/p-{ids['Pessoa C']}"); await foto("11_carteira_contato_com_despesa")
            await pg.click("[data-dv-abrir^='pagar']"); await pg.wait_for_timeout(300); await foto("12_folha_acertar", False); await pg.keyboard.press("Escape")
            # contagem de toques para lançar uma despesa de grupo (mínimo, com teclado)
            fatos["campos_folha_grupo"] = await pg.evaluate("0")
            await ir("dividir"); await pg.click(".cg-item"); await pg.wait_for_timeout(400); await pg.click("#cg-despesa"); await pg.wait_for_timeout(300)
            fatos["campos_folha_grupo"] = await pg.locator("#cg-form-desp input:visible, #cg-form-desp select:visible").count()
            fatos["links_sublinhados"] = await pg.evaluate("[...document.querySelectorAll('main a, main button.link')].filter(e => getComputedStyle(e).textDecorationLine.includes('underline')).map(e => e.textContent.trim()).slice(0, 12)")
            await pg.keyboard.press("Escape")
            fatos["h1_e_voltar"] = await pg.evaluate("[document.querySelector('.page-head h1')?.textContent, document.querySelector('.cn-voltar')?.textContent]")
            fatos["erros"] = erros
    finally:
        srv.terminate()
    print(json.dumps(fatos, ensure_ascii=False, indent=1))

asyncio.run(main())
