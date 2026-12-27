"""Product Experience 002 — Fase 3 (modo demonstração, só dados fictícios). Porta 8766.
Bancos (resumo, distribuição, folha, atualizar saldo, transferir), Gastos (filtro, busca, folha, apagar),
Dívidas (abas, ordem x juros 10.5, comparação antes de trocar, cartão: atualização rápida sem mexer no resto),
Dividir (abas, você deve | te devem, Recebi/Paguei, estado único da conta, nova conta 50/50, A receber fora do disponível).
Uso: python3 tests/ui/fase3.test.py"""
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

async def main():
    subprocess.call(["pkill", "-f", "servidor.py 8766"])
    srv = subprocess.Popen([sys.executable, os.path.join(RAIZ, "tests", "servidor.py"), "8766", RAIZ], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    await asyncio.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
            c = await contexto(b); pg = await entrar(c, "ana"); await preparar(pg)

            print("\n== Bancos ==")
            await ir(pg, "contas/bancos")
            t = await pg.locator(".bk-resumo").inner_text()
            check("Total nos bancos" in t and "2 contas" in t and await pg.locator(".bk-dist span").count() == 2, "resumo: total, quantidade e barra de distribuição")
            check(await pg.locator(".atalho-r").all_inner_texts() == ["Banco", "Transferir", "Extrato"], "atalhos Banco · Transferir · Extrato")
            await pg.locator("[data-banco-menu]").first.click(); await pg.wait_for_timeout(300)
            sh = await pg.locator("#bk-sheet").inner_text()
            check(all(x in sh for x in ["Saldo", "Última conferência", "Atualizar saldo", "Transferir dinheiro", "Ver movimentações", "Importar extrato", "Editar banco"]), "folha do banco com as ações que existem")
            await pg.fill("#bk-sheet .saldo-form input", "400"); await pg.click("#bk-sheet .saldo-form button[type=submit]"); await pg.wait_for_timeout(400)
            check(not await pg.locator("#bk-sheet").count() and "$400,00" in await pg.locator(".bk-lista").inner_text(), "atualizar saldo fecha a folha e mostra o novo saldo")
            await pg.locator("[data-banco-menu]").first.click(); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(200)
            check(not await pg.locator("#bk-sheet").count() and await pg.evaluate("document.activeElement.dataset.bancoMenu") is not None, "Esc fecha e o foco volta para o banco")
            await pg.click("#tf-abrir"); await pg.fill("#tf-saiu", "50"); await pg.click("#form-transf button[type=submit]"); await pg.wait_for_timeout(400)
            check("$350,00" in await pg.locator(".bk-lista").inner_text(), "transferir pela folha move o saldo")
            r = await pg.evaluate("""async () => { const m = (await import('/js/pages/contas.js')).distribuicaoBancos;
                return [m([{id:'a',saldo:10},{id:'b',saldo:-5}]).motivo, m([{id:'a',saldo:10},{id:'b',saldo:null}]).motivo, m([{id:'a',saldo:30},{id:'b',saldo:10}]).partes.map(p=>Math.round(p.pct))]; }""")
            check("negativo" in r[0] and "conferir" in r[1] and r[2] == [75, 25], "distribuição não desenha proporção com saldo negativo ou desconhecido")

            print("\n== Gastos ==")
            await ir(pg, "contas/gastos")
            check("$102,80" in await pg.locator(".gs-resumo").inner_text() and await pg.locator(".gs-linha").count() == 4, "resumo do período e lista por dia")
            await pg.click("[data-gs-cat=alimentacao]"); await pg.wait_for_timeout(200)
            check(await pg.locator(".gs-linha").count() == 2, "categoria filtra a lista")
            await pg.click("[data-gs-cat='']"); await pg.fill("#gs-busca", "ração"); await pg.wait_for_timeout(300)
            check(await pg.locator(".gs-linha").count() == 1 and await pg.evaluate("document.activeElement.id") == "gs-busca", "busca filtra sem perder o foco")
            await pg.fill("#gs-busca", ""); await pg.wait_for_timeout(200)
            check(await pg.locator("main button:text-is('apagar')").count() == 0, "sem 'apagar' sempre visível na lista")
            await pg.locator("[data-gs-menu=g4]").click(); await pg.wait_for_timeout(200)
            await pg.click("#gs-sheet [data-delg]"); await pg.wait_for_timeout(100)
            check(await pg.locator("#gs-sheet").count() == 1, "apagar pede confirmação")
            await pg.click("#gs-sheet [data-delg]"); await pg.wait_for_timeout(300)
            check(not any(g["id"] == "g4" for g in (await dados(pg))["gastos"]), "confirmado, o gasto sai")

            print("\n== Dívidas ==")
            await ir(pg, "dividas")
            t = await pg.locator("main").inner_text()
            check("Falta quitar" in t and "$8.300,00" in t and "Meu próximo passo" in t, "resumo e próximo passo")
            check("quem mais cobra juros é Cartão Azul" in t, "10.5: diz que a ordem foi escolhida antes e quem mais cobra juros")
            await pg.click("[data-dv-entender]"); await pg.wait_for_timeout(300)
            e = await pg.locator("#dv-entender").inner_text()
            check("Comparação (estimativa)" in e and "Pelos juros mais altos seria" in e, "Entender meu plano compara as duas ordens")
            antes = (await dados(pg))["config"]["alvos"]
            await pg.click("#dv-usar-juros"); await pg.wait_for_timeout(200)
            check((await dados(pg))["config"]["alvos"] == antes, "trocar a ordem pede confirmação (nada muda no primeiro toque)")
            await pg.click("#dv-usar-juros"); await pg.wait_for_timeout(400)
            check((await dados(pg))["config"]["alvos"][:3] == ["ca", "cl", "cv"], "confirmado: juros mais altos primeiro")
            await ir(pg, "dividas/cartoes")
            check(await pg.locator(".ct-quitados").count() == 1 and "Uma dívida a menos!" in await pg.locator(".ct-quitados").inner_text(), "quitados em seção separada")
            await pg.locator("[data-cartao-menu=cv]").click(); await pg.wait_for_timeout(200)
            await pg.click(".ct-rapido summary"); await pg.fill("#cr-saldo", "2300"); await pg.fill("#cr-dia", "40"); await pg.click("#ct-rapido button[type=submit]")
            check("1 a 31" in await pg.locator("#cr-erro").inner_text(), "atualização rápida: erro perto do campo")
            await pg.fill("#cr-dia", "16"); await pg.click("#ct-rapido button[type=submit]"); await pg.wait_for_timeout(400)
            cv = [x for x in (await dados(pg))["config"]["cartoes"] if x["id"] == "cv"][0]
            check(cv["saldo"] == 2300 and cv["dia"] == 16 and cv["apr"] == 28 and cv["limite"] == 3000 and cv["minimo"] == 70, "atualização rápida muda só fatura e vencimento")
            await pg.keyboard.press("Escape")
            await ir(pg, "dividas/outras"); await pg.locator("[data-outra-menu]").first.click(); await pg.wait_for_timeout(200)
            check("Falta" in await pg.locator("#ou-sheet").inner_text(), "outras dívidas: detalhes ao tocar")
            await pg.keyboard.press("Escape")

            print("\n== Dividir ==")
            await ir(pg, "dividir")
            t = await pg.locator(".dv-topo2").inner_text()
            check("Você deve" in t and "$45,00" in t and "Te devem" in t, "resumo: você deve | te devem")
            sub = await pg.evaluate("[...document.querySelectorAll('main a, main button')].filter(e => getComputedStyle(e).textDecorationLine.includes('underline') && !e.closest('p')).length")
            check(await pg.locator("main button:text-is('remover')").count() == 0 and sub == 0, "sem remover visível e sem link sublinhado como botão")
            await ir(pg, "dividir/pessoas")
            await pg.locator(".cg-item", has_text="Rui").click(); await pg.wait_for_timeout(500)
            ac = pg.locator(".cg-topo [data-dv-abrir^='pagar']")
            check(await ac.inner_text() == "Acertar" and (await ac.get_attribute("data-dv-abrir")).endswith("|paguei"), "quem eu devo: Acertar abre como Paguei")
            await ac.click(); await pg.wait_for_timeout(300)
            check(await pg.locator("#dv-sh-pagar input[name=dir][value=paguei]").is_checked(), "folha abre com 'Paguei' marcado")
            await pg.click("#dv-sh-pagar button[type=submit]"); await pg.wait_for_timeout(500)
            await ir(pg, "dividir")
            check("$0,00" in await pg.locator(".dv-topo2 .dv-t").first.inner_text(), "pago: Você deve zera")
            await ir(pg, "dividir/contas")
            est = pg.locator("[data-dv-toggle]").first
            check(await est.inner_text() == "Dividido", "estado da conta num controle só")
            await est.click(); await pg.wait_for_timeout(300)
            check(await pg.locator("[data-dv-toggle]").first.inner_text() == "Paguei sozinha", "um toque troca para Paguei sozinha")
            await pg.click("#dvn-abrir"); await pg.wait_for_timeout(300)
            check(await pg.locator("#dvn-pessoa").is_hidden(), "nome da pessoa só aparece em 'Outra pessoa'")
            await pg.fill("#dvn-nome", "TESTE-AGUA"); await pg.fill("#dvn-valor", "80"); await pg.wait_for_timeout(100)
            check("$40,00" in await pg.locator("#dvn-minha").inner_text(), "mostra a parte de cada um (50/50)")
            await pg.click("label:has(input[name=freq][value=mensal])"); await pg.click("#dv-nova button[type=submit]"); await pg.wait_for_timeout(400)
            nova = [x for x in (await dados(pg))["config"]["compartilhadas"] if x["nome"] == "TESTE-AGUA"]
            check(len(nova) == 1 and nova[0]["valor"] == 80 and nova[0]["freq"] == "mensal" and nova[0]["pessoa"] == "pe-l", "nova conta dividida salva com pessoa, valor e frequência")
            await ir(pg, "dividir/receber")
            t = await pg.locator(".rcb-card").inner_text()
            check("Não conta no meu disponível" in t and "Previsto em 30/03" in t and "$0,00 recebido de $4.000,00" in t, "A receber: previsto, data e progresso, fora do disponível")
            await pg.locator("[data-recebi=r-dep]").click(); await pg.fill("#rv-r-dep", "1000"); await pg.click("[data-recform=r-dep] button[type=submit]"); await pg.wait_for_timeout(400)
            check("$1.000,00 recebido de $4.000,00" in await pg.locator(".rcb-card").inner_text(), "Recebi registra o parcial")
            check(not pg.erros, f"sem erros {pg.erros[:1]}")
            await c.close()

            print("\n== Larguras ==")
            for w, hh in [(320, 640), (375, 812), (430, 932), (768, 1024), (1280, 900)]:
                c = await contexto(b, w, hh); pg = await entrar(c, "ana"); await preparar(pg); ruins = []
                for pag in ["contas/bancos", "contas/gastos", "dividas", "dividas/cartoes", "dividas/outras", "dividir", "dividir/contas", "dividir/receber", "ajustes/cartoes"]:
                    await ir(pg, pag)
                    if await pg.evaluate("document.documentElement.scrollWidth") > w + 1: ruins.append(pag)
                check(not ruins and not pg.erros, f"{w}px: sem rolagem horizontal {ruins} e sem erros {pg.erros[:1]}")
                await c.close()
            await b.close()
    finally:
        srv.terminate()
    print(f"\n{ok} ok, {falhas} falhas")
    sys.exit(1 if falhas else 0)

asyncio.run(main())
