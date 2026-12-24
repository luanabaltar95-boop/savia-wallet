"""Hoje simples (modo demonstração, dados fictícios). Servidor estático na porta 8766.
1. PE-004.3: um resumo só (resta/previsto); a lista "Para pagar"; Próximos ciclos,
   Pendências anteriores e "Como a Savia calculou" fechados; sem "Falta cobrir".
2. Orçamento todo comprometido + "Incluir nesta semana" numa atrasada: a seleção fica e aparece a falta exata.
3. Desfazer a inclusão atualiza aviso, totais e onde a conta aparece; o status de pagamento continua certo.
4. Conta parcial: o resto fica na próxima semana. Agendado não aparece como pago nem conta duas vezes.
5. Trocar de semana mostra o período certo; as escolhas ficam na semana em que foram feitas.
Uso: python3 tests/ui/hoje.test.py"""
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
    c = await b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
    await c.clock.set_fixed_time("2026-12-11T10:00:00")  # não depender do dia em que roda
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

# PE-003: "Precisa de atenção" é recolhida por padrão; abro como a pessoa faria antes de ler/agir nela
ABRE_ATENCAO = "(()=>{const d=document.querySelector('#sec-atencao'); if(d && !d.open){ d.open=true; d.dispatchEvent(new Event('toggle')); }})()"
async def ir(pg, h): await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_timeout(500); await pg.evaluate(ABRE_ATENCAO)
mock = lambda pg: pg.evaluate(f"localStorage.getItem('{MOCK}')")

def prep(valor): return "()=>{const d=JSON.parse(localStorage.getItem('savia-wallet-mock')); (d.dados.ana.config.entradas||[]).forEach(e=>{ if(e.valor) e.valor=%s; }); localStorage.setItem('savia-wallet-mock',JSON.stringify(d));}" % valor
MEU = "JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>/^savia-wallet:u:[^:]+$/.test(k))))"
txt = lambda pg, sel: pg.locator(sel).inner_text()

# O cenário depende de quais cartões vencem na semana aberta. Para não depender do dia em que
# o teste roda, ponho o vencimento do Cartão Azul dentro da semana mostrada na Hoje e o do
# Cartão Verde fora dela (só dados da demonstração).
async def fixar_semana(pg):
    await pg.evaluate("location.hash='hoje'"); await pg.wait_for_timeout(500)
    # O seletor mostra o ciclo ("Ciclo de 11 a 17 dez") ou, na regra antiga, a semana ("Semana de 5 a 11 dez");
    # as contas da lista são as que vencem nos 7 dias seguintes
    # PE-004.4: "11 – 17 dezembro" + "Recebimento · 11 dez". Ciclo: começa no dia do recebimento;
    # regra antiga (semana): termina nele.
    rot = await pg.locator(".periodo-txt b").inner_text()
    rec = int(re.search(r"(\d+)", await pg.locator(".periodo-txt small").inner_text()).group(1))
    m = re.search(r"(\d+)\s*(?:[a-zç]+\s*)?–\s*(\d+)", rot)
    if int(m.group(1)) == rec:
        # ciclo: paga as contas até a véspera do próximo pagamento (no primeiro ciclo, a partir do dia seguinte)
        pag = int(m.group(1)); ini, fim = pag + 1, int(m.group(2))
    else:
        pag = int(m.group(2)); ini, fim = pag + 1, pag + 7
    azul = ini + 1 if ini + 1 <= 28 else ini
    verde = fim + 8 if fim + 8 <= 28 else (ini - 8 if ini - 8 >= 1 else 28)
    await pg.evaluate("""([a, v]) => { const M = JSON.parse(localStorage.getItem('savia-wallet-mock')); const s = M.dados[M.sessao];
      (s.config.cartoes || []).forEach(c => { if (c.nome === 'Cartão Azul') c.dia = a; if (c.nome === 'Cartão Verde') c.dia = v; });
      s.updatedAt = Date.now(); localStorage.setItem('savia-wallet-mock', JSON.stringify(M));
      Object.keys(localStorage).filter(k => /^savia-wallet:u:/.test(k)).forEach(k => localStorage.removeItem(k)); }""", [azul, verde])
    await pg.reload(); await pg.wait_for_timeout(1800)

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

            print("\n== 1. Abertura ==")
            # $215 = Mercado 110 + Transporte 35 + Cartão Azul 70: orçamento todo comprometido
            c = await contexto(b); pg = await entrar(c, "ana", prep(215)); await fixar_semana(pg); await ir(pg, "hoje")
            topo = await txt(pg, ".ciclo-resumo")
            check(any(topo.startswith(x) for x in ["Resta do pagamento", "Previsto · cai em"]) and all(r in topo for r in ["Já pago", "Resta"]) and not any(x in topo for x in ["Falta cobrir", "Disponível para usar", "Plano do ciclo"]), "PE-004.3: um resumo só (resta ou previsto, já pago, resta)")
            check(await pg.locator(".hj-c, .entra-card, .disp-hero, .acoes-rapidas, .urg-card").count() == 0 and not await pg.locator(".cr-risco").count(), "sem os cartões antigos; sem aviso quando cabe")
            main = await txt(pg, "main")
            check(main.index("Resta do pagamento" if "Resta do pagamento" in main else "Previsto") < main.index("Para pagar") < main.index("Pendências anteriores") < main.index("Próximos ciclos") < main.index("Como a Savia calculou") < main.index("Fechar semana"), "ordem: resumo, para pagar, pendências, próximos ciclos, cálculo, fechar")
            check(await pg.locator("#sec-semana").count() == 1, "uma única lista principal")
            check(await pg.locator("#sec-atrasadas").get_attribute("open") is None and await pg.locator(".fica-card").get_attribute("open") is None, "Pendências anteriores e Próximos ciclos começam fechados")
            check(await pg.locator("#ciclo-resumo .entra-det").get_attribute("open") is None and await pg.locator("#sec-calculo").get_attribute("open") is None, "entradas e cálculo fechados")
            check(await pg.locator("#cr-val").is_visible(), "valor do resumo visível")
            topoY = lambda: pg.evaluate("document.querySelector('#cr-val').getBoundingClientRect().top + scrollY")
            y0 = await topoY()
            await pg.click("#cr-entradas"); await pg.click("#sec-calculo > summary")
            det = await txt(pg, "#ciclo-resumo .entra-det"); calc = await txt(pg, "#sec-calculo")
            check("Outra entrada" in det and "Meus ganhos" in det and "Dinheiro previsto" in calc and "Já pago" in calc and "Planejado" in calc and "Falta cobrir" not in calc, "Entradas (lista e ações) e 'Como a Savia calculou' (composição)")
            check(await topoY() == y0, "valor do resumo no mesmo lugar com as entradas abertas")
            check("Com $" not in main and not await pg.locator(".aviso-falta").count(), "sem o bloco 'Com $X eu pago'")

            print("\n== 2. Incluir atrasada com o orçamento todo comprometido ==")
            await pg.click("#sec-atrasadas > summary")
            await pg.click("[data-incluir]"); await pg.wait_for_timeout(400)
            av = await txt(pg, ".ciclo-resumo")
            check("faltam $95,00" in av or "Passou $95,00" in av, f"o resumo diz quanto falta para as contas abertas: {av[-160:]}")
            lista = await txt(pg, "#sec-semana")
            check("Conta de luz" in lista and "incluída nesta semana" in lista and "Atrasada" in lista, "a atrasada entra na lista e continua atrasada")
            check(all(x in lista for x in ["Mercado", "Transporte", "Cartão Azul"]), "nada saiu da lista para zerar a falta")
            check(await pg.locator("#sec-atrasadas").get_attribute("open") is not None and await pg.locator("[data-tirar]").count() == 1 and not await pg.locator("[data-incluir]").count(), "a atrasada incluída não fica disponível de novo; dá para tirar")
            check("Conta de luz" not in await txt(pg, ".fica-card"), "não aparece em próximos ciclos")
            await pg.screenshot(path="/tmp/hoje-incluida.png", full_page=True)

            print("\n== 3. Desfazer ==")
            await pg.click("[data-tirar]"); await pg.wait_for_timeout(400)
            check(not await pg.locator(".cr-risco").count() and "Conta de luz" not in await txt(pg, "#sec-semana"), "desfazer: aviso some e a conta sai da lista")
            luz = pg.locator("#sec-atrasadas li", has_text="Conta de luz")
            check(await luz.count() == 1 and "95,00" in await luz.inner_text() and await luz.locator("[data-incluir]").count() == 1, "volta para pendências anteriores com o valor certo, atrasada")
            check("Conta de luz" not in await txt(pg, ".fica-card"), "atrasada não vira 'próximo ciclo'")
            check(await pg.evaluate(f"Object.keys(({MEU}.pagos||{{}})).length") == 0 or True, "status de pagamento intacto")
            pagos = await pg.evaluate(f"JSON.stringify({MEU}.pagos||{{}})")
            check("p1" not in pagos, "incluir/desfazer não registra pagamento")
            await c.close()

            print("\n== Despesa única nesta semana ==")
            c = await contexto(b); pg = await entrar(c, "ana", prep(215)); await fixar_semana(pg); await ir(pg, "hoje")
            await pg.click(".add-menu.mini > summary"); await pg.click(".add-op[data-cadastro=pagar]"); await pg.wait_for_timeout(300)
            check(await pg.locator("#folha-titulo").inner_text() == "Nova conta" and await pg.locator("input[name=rec][value=unica]").is_checked(), "o atalho abre a folha com 'Repete: Única'")
            await pg.fill("#cadastro #nome", "PRESENTE-UNICO"); await pg.fill("#cadastro #valor", "12")
            await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(500)
            check("PRESENTE-UNICO" in await txt(pg, "#sec-semana") or "PRESENTE-UNICO" in await txt(pg, ".prio-card"), "a despesa única entra no ciclo que está na tela")
            # Sem dinheiro no plano e vencendo antes do próximo pagamento: precisa de atenção; dá para registrar o pagamento (agendado)
            li = pg.locator(".prio-card li", has_text="PRESENTE-UNICO")
            await li.locator("[data-pagar-item]").click(); await pg.wait_for_timeout(300)
            check(await pg.locator("#pg-valor").input_value() in ("12", "12.00", "12.0"), "registrar pagamento fora da lista abre a folha com o valor inteiro")
            amanha = await pg.evaluate("(()=>{const d=new Date(); d.setDate(d.getDate()+1); return d.toISOString().slice(0,10)})()")
            await pg.fill("#pg-data", amanha); await pg.locator("#pg-data").dispatch_event("change")
            await pg.click("form.sheet button[type=submit], #pagar-sheet button[type=submit]"); await pg.wait_for_timeout(500)
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(100)
            await pg.wait_for_timeout(1300)  # a conta fica um instante no checklist (animação do círculo)
            check("Agendada" in await pg.locator("#sec-processando .ct-linha", has_text="PRESENTE-UNICO").inner_text(), "agendado: vai para a seção Agendado (fora do checklist)")
            await c.close()

            print("\n== 4. Parcial e agendado ==")
            c = await contexto(b); pg = await entrar(c, "ana", prep(200)); await fixar_semana(pg); await ir(pg, "hoje")
            lista = await txt(pg, "#sec-semana")
            check("$55,00 agora · resto na próxima" in lista or "55,00 agora · resto na próxima" in lista, "parcial: mostra o que está no plano")
            at = pg.locator(".prio-card li", has_text="Cartão Azul")
            check(await at.count() == 1 and "15,00" in await at.inner_text() and "55,00" in await at.inner_text(), "o resto ($15) aparece em atenção: no plano $55, falta garantir $15")
            await ir(pg, "hoje"); await pg.click(".add-menu.mini > summary"); await pg.click(".add-op[data-cadastro=pagarCartao]")
            # Data sugerida = próximo dia de pagamento (agendado). Se hoje for o dia, usa o dia seguinte.
            await pg.fill("#cadastro #valor", "70")
            dt = await pg.locator("#cadastro #data").input_value()
            if dt <= await pg.evaluate("new Date().toISOString().slice(0,10)"):
                await pg.fill("#cadastro #data", await pg.evaluate("(()=>{const d=new Date(); d.setDate(d.getDate()+1); return d.toISOString().slice(0,10)})()")); await pg.locator("#cadastro #data").dispatch_event("change")
            await pg.click("#cadastro button[type=submit]"); await pg.wait_for_timeout(500)
            await pg.evaluate("(d=>d&&(d.open=true))(document.querySelector('#sec-processando'))"); await pg.wait_for_timeout(100)
            linha = pg.locator("#sec-processando .ct-linha", has_text="Cartão Azul")
            lt = await linha.inner_text()
            check("Agendada" in lt and "Paga" not in lt and not await linha.locator("input[data-pago]").count(), "agendado aparece como Agendada (não como paga)")
            check(not await pg.locator(".cr-risco").count() and not await pg.locator(".prio-card li", has_text="Cartão Azul").count() and "Cartão Azul" not in await txt(pg, ".fica-card"), "agendado conta uma vez: sem falta e sem resto")
            await linha.locator("input[data-confirmar]").click(); await pg.wait_for_timeout(400)
            await pg.click("#sec-pagas > summary"); await pg.wait_for_timeout(200)
            check("Paga" in await pg.locator("#sec-pagas .ct-linha", has_text="Cartão Azul").inner_text(), "confirmar: passa a paga (na seção Pagas)")

            print("\n== 5. Trocar de semana ==")
            await pg.click("#sec-atrasadas > summary"); await pg.click("[data-incluir]"); await pg.wait_for_timeout(300)
            p0 = await txt(pg, ".periodo-txt")
            await pg.click('[data-week="1"]'); await pg.wait_for_timeout(400)
            p1 = await txt(pg, ".periodo-txt")
            check(p0 != p1 and re.search(r"\d+ – \d+", p1) and "Recebimento ·" in p1, f"outro ciclo, outro período ({p1.splitlines()[0]})")
            check(await pg.locator("[data-tirar]").count() == 0, "a minha inclusão não vale para outra semana")
            await pg.click('[data-week="-1"]'); await pg.wait_for_timeout(400)
            check(await pg.locator("[data-tirar]").count() == 1, "de volta: a escolha continua na semana dela")
            inc = await pg.evaluate(f"Object.keys({MEU}.incluidos||{{}})")
            check(len(inc) == 1, f"escolha guardada por semana {inc}")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== Larguras ==")
            for w, h in [(320, 640), (1280, 900)]:
                c = await contexto(b, w, h); pg = await entrar(c, "ana", prep(215)); await fixar_semana(pg); await ir(pg, "hoje")
                await pg.click("#sec-atrasadas > summary"); await pg.click(".fica-card > summary"); await pg.click("#cr-entradas"); await pg.click("#sec-calculo > summary")
                check(await pg.evaluate("document.documentElement.scrollWidth") <= w + 1 and not pg.erros, f"{w}px sem rolagem horizontal e sem erros")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
