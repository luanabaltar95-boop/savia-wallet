// =========================================================
// Plaid SIMULADA (só testes): servidor HTTP local com as respostas no formato
// da documentação da Plaid para os endpoints que a Savia usa. Dados fictícios.
// Permite injetar falhas (erro por endpoint, mutação durante a paginação).
// =========================================================
export type Item = {
  id: string; token: string; instituicao: string; removido: boolean;
  contas: any[]; paginas: { added: any[]; modified: any[]; removed: any[] }[];
  passivos: any | null; erroLiabilities?: string;
};
export class PlaidSimulada {
  itens = new Map<string, Item>();
  porToken = new Map<string, Item>();
  publicos = new Map<string, Item>();
  chamadas: { caminho: string; corpo: any }[] = [];
  multiItem = false;
  falhas = new Map<string, { codigo: string; tipo?: string; status?: number; vezes: number }>();
  mutarNaPagina: number | null = null;
  falharNaPagina: number | null = null;
  atrasoMs = 0;
  atrasoUmaVezMs = 0; // atrasa só a próxima resposta de /transactions/sync, já montada (dados "velhos")
  removerSemEfeito = false; // simula /item/remove que responde 200 mas não revoga
  credenciais = { id: "0123456789abcdef01234567", secret: "segredo-sandbox-ficticio-0000000000" };
  private n = 0;
  private servidor: Deno.HttpServer | null = null;
  url = "";

  // /link/token/get: o que a "Plaid" contaria de cada sessão (padrão: sem dados, como um Link comum sem "Link events")
  sessoes = new Map<string, any[]>();
  sessaoConcluida(linkToken: string, publicToken: string, instituicao = "ins_teste") { this.sessoes.set(linkToken, [{ link_session_id: "s1", finished_at: "2026-12-17T12:00:00Z", results: { item_add_results: [{ public_token: publicToken, institution: { institution_id: instituicao, name: "Banco Teste" } }] } }]); }
  sessaoSemConexao(linkToken: string) { this.sessoes.set(linkToken, [{ link_session_id: "s2", finished_at: "2026-12-17T12:00:00Z", on_exit: { error: null }, results: { item_add_results: [] } }]); }
  ultimoLink(): string { const c = this.chamadasDe("/link/token/create"); return (c[c.length - 1] as any)?.resposta || ""; }
  falhar(caminho: string, codigo: string, vezes = 1, tipo = "ITEM_ERROR", status = 400) { this.falhas.set(caminho, { codigo, tipo, status, vezes }); }
  chamadasDe(caminho: string) { return this.chamadas.filter((c) => c.caminho === caminho); }

  novoItem(instituicao = "ins_109508"): string {
    const k = ++this.n;
    const it: Item = {
      id: `item-sim-${k}`, token: `access-sandbox-sim-${k}-${crypto.randomUUID()}`, instituicao, removido: false,
      contas: [
        { account_id: `chk-${k}`, name: "Plaid Checking", mask: "0000", type: "depository", subtype: "checking", balances: { current: 110, available: 100, limit: null, iso_currency_code: "USD" } },
        { account_id: `cc-${k}`, name: "Plaid Credit Card", mask: "3333", type: "credit", subtype: "credit card", balances: { current: 410, available: 1590, limit: 2000, iso_currency_code: "USD" } },
        { account_id: `sav-${k}`, name: "Plaid Saving", mask: "1111", type: "depository", subtype: "savings", balances: { current: null, available: null, limit: null, iso_currency_code: "USD" } },
      ],
      paginas: [
        { added: [tx(`t1-${k}`, `chk-${k}`, -1100, "2026-12-11", "EMPRESA TESTE PAYROLL"), tx(`t2-${k}`, `chk-${k}`, 55, "2026-12-14", "PROVEDOR INTERNET")], modified: [], removed: [] },
        { added: [tx(`t3-${k}`, `cc-${k}`, 20, "2026-12-15", "MERCADO", true)], modified: [], removed: [] },
      ],
      passivos: { credit: [{ account_id: `cc-${k}`, last_statement_balance: 410, last_statement_issue_date: "2026-11-28", minimum_payment_amount: 25,
        next_payment_due_date: "2026-12-23", aprs: [{ apr_type: "purchase_apr", apr_percentage: 24.99 }], last_payment_amount: 100, last_payment_date: "2026-11-20", is_overdue: false }] },
    };
    this.itens.set(it.id, it); this.porToken.set(it.token, it);
    const pub = `public-sandbox-sim-${k}-${crypto.randomUUID()}`;
    this.publicos.set(pub, it);
    return pub;
  }

  iniciar() {
    this.servidor = Deno.serve({ port: 0, hostname: "127.0.0.1", onListen: () => {} }, (req) => this.responder(req));
    this.url = `http://127.0.0.1:${(this.servidor.addr as Deno.NetAddr).port}`;
  }
  async parar() { await this.servidor?.shutdown(); }

  private async responder(req: Request): Promise<Response> {
    const caminho = new URL(req.url).pathname;
    const corpo = await req.json().catch(() => ({}));
    this.chamadas.push({ caminho, corpo });
    const resp = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
    const erro = (codigo: string, tipo = "INVALID_INPUT", status = 400) => resp(status, { error_type: tipo, error_code: codigo, error_message: "mensagem da plaid (não deve ir para log)", request_id: "req-sim" });
    if (req.headers.get("PLAID-CLIENT-ID") !== this.credenciais.id || req.headers.get("PLAID-SECRET") !== this.credenciais.secret) return erro("INVALID_API_KEYS", "INVALID_INPUT", 400);
    const f = this.falhas.get(caminho);
    if (f && f.vezes > 0) { f.vezes--; return erro(f.codigo, f.tipo, f.status); }
    const item = corpo.access_token ? this.porToken.get(corpo.access_token) : null;
    if (corpo.access_token && (!item || item.removido)) return erro("ITEM_NOT_FOUND", "ITEM_ERROR");
    switch (caminho) {
      case "/link/token/create": {
        const lt = `link-sandbox-${crypto.randomUUID()}`;
        const c = this.chamadas[this.chamadas.length - 1] as any; if (c) c.resposta = lt;
        if (corpo.enable_multi_item_link) this.multiItem = true;
        return resp(200, { link_token: lt, expiration: "2026-12-08T12:00:00Z", request_id: "r" });
      }
      case "/link/token/get": return resp(200, { link_token: corpo.link_token, link_sessions: this.sessoes.get(corpo.link_token) || [], request_id: "r" });
      case "/sandbox/public_token/create": return resp(200, { public_token: this.novoItem(corpo.institution_id), request_id: "r" });
      case "/item/public_token/exchange": {
        const it = this.publicos.get(corpo.public_token);
        if (!it) return erro("INVALID_PUBLIC_TOKEN");
        this.publicos.delete(corpo.public_token);
        return resp(200, { access_token: it.token, item_id: it.id, request_id: "r" });
      }
      case "/item/get": return resp(200, { item: { item_id: item!.id, institution_id: item!.instituicao, error: null }, request_id: "r" });
      case "/item/remove": if (!this.removerSemEfeito) item!.removido = true; return resp(200, { request_id: "r" });
      case "/accounts/get": case "/accounts/balance/get": return resp(200, { accounts: item!.contas, item: { item_id: item!.id }, request_id: "r" });
      case "/liabilities/get":
        if (item!.erroLiabilities) return erro(item!.erroLiabilities, "ITEM_ERROR");
        return resp(200, { accounts: item!.contas, liabilities: item!.passivos, request_id: "r" });
      case "/transactions/sync": {
        const n = corpo.cursor ? Number(String(corpo.cursor).replace("cur-", "")) : 0;
        if (this.mutarNaPagina !== null && n === this.mutarNaPagina) { this.mutarNaPagina = null; return erro("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", "TRANSACTIONS_ERROR"); }
        if (this.falharNaPagina !== null && n === this.falharNaPagina) { this.falharNaPagina = null; return erro("INTERNAL_SERVER_ERROR", "API_ERROR", 500); }
        if (this.atrasoMs) await new Promise((r) => setTimeout(r, this.atrasoMs));
        const pg = item!.paginas[n];
        const corpoR = JSON.parse(JSON.stringify(!pg ? { added: [], modified: [], removed: [], accounts: item!.contas, next_cursor: `cur-${n}`, has_more: false, request_id: "r" }
          : { ...pg, accounts: item!.contas, next_cursor: `cur-${n + 1}`, has_more: n + 1 < item!.paginas.length, request_id: "r" }));
        if (this.atrasoUmaVezMs) { const ms = this.atrasoUmaVezMs; this.atrasoUmaVezMs = 0; await new Promise((r) => setTimeout(r, ms)); }
        return resp(200, corpoR);
      }
      case "/institutions/search": {
        const cat = [{ institution_id: "ins_5", name: "Citibank Online", oauth: true, products: ["transactions", "liabilities", "balance"], country_codes: ["US"] },
          { institution_id: "ins_56", name: "Chase", oauth: true, products: ["transactions", "liabilities", "balance"], country_codes: ["US"] }];
        return resp(200, { institutions: cat.filter((i) => i.name.toLowerCase().includes(String(corpo.query).toLowerCase())), request_id: "r" });
      }
      case "/sandbox/item/fire_webhook": case "/sandbox/item/reset_login": return resp(200, { webhook_fired: true, reset_login: true, request_id: "r" });
      case "/sandbox/transactions/create": {
        const lista = Array.isArray(corpo.transactions) ? corpo.transactions : [];
        if (!lista.length || lista.length > 10) return erro("INVALID_FIELD");
        const added = lista.map((t: any, i: number) => ({ transaction_id: `sbx-${Date.now()}-${i}`, account_id: t.account_id || item!.contas[0].account_id, amount: t.amount, iso_currency_code: t.iso_currency_code || "USD",
          date: t.date_posted, authorized_date: t.date_transacted, name: t.description, merchant_name: null, pending: false, pending_transaction_id: null, personal_finance_category: null }));
        item!.paginas.push({ added, modified: [], removed: [] });
        return resp(200, { request_id: "r" });
      }
      case "/transactions/refresh": return resp(200, { request_id: "r" });
    }
    return erro("NOT_FOUND", "INVALID_REQUEST", 404);
  }
}

export function tx(id: string, conta: string, amount: number, data: string, nome: string, pendente = false, pendenteOrigem: string | null = null) {
  return { transaction_id: id, account_id: conta, amount, iso_currency_code: "USD", date: data, authorized_date: data, name: nome,
    merchant_name: null, pending: pendente, pending_transaction_id: pendenteOrigem, personal_finance_category: { primary: "GENERAL" },
    location: { address: "não deve ser guardado" }, payment_meta: { payee: "não deve ser guardado" } };
}
