// =========================================================
// Ferramentas de TESTE da Plaid Sandbox (B3, B5.1).
// Só entram no pacote de teste (supabase/functions/banco-teste → pacotes/banco-teste.js),
// publicado apenas no projeto savia-dev. O pacote de produção (banco.js) não importa este arquivo,
// e mesmo no de teste cada ação exige ambiente "sandbox" no servidor (logica.limiteDe).
// Cenários fixos: nada de texto livre vindo do navegador.
// =========================================================
import type { Deps, FerramentasSandbox, Resposta } from "./logica.ts";
import { PRODUTOS } from "./plaid.ts";

// Endpoints da Plaid usados só aqui (fora da lista fechada do cliente de produção)
export const ENDPOINTS_SANDBOX = Object.freeze([
  "/sandbox/public_token/create", "/sandbox/item/fire_webhook", "/sandbox/item/reset_login",
  "/sandbox/transactions/create", "/transactions/refresh",
]);

const INSTITUICAO = "ins_109508"; // "First Platypus Bank", instituição de teste da Plaid
// Usuário dinâmico da Plaid (pendentes que viram confirmadas com /transactions/refresh), em outra
// instituição de teste para não colidir com a conexão First Platypus
const DINAMICO = { instituicao: "ins_109511", nome: "Tartan Bank (Sandbox dinâmico)", usuario: "user_transactions_dynamic" };

// amount na convenção da Plaid: + saiu da conta, − entrou
export const CENARIOS_SANDBOX: Record<string, { descricao: string; sinal: 1 | -1 }> = {
  compra: { descricao: "SAVIA TESTE LOJA", sinal: 1 },
  pagamento: { descricao: "SAVIA TESTE CONTA", sinal: 1 },
  devolvido: { descricao: "RETURNED PAYMENT SAVIA TESTE", sinal: -1 },
  reembolso: { descricao: "SAVIA TESTE LOJA REFUND", sinal: -1 },
  transferencia_revertida: { descricao: "TRANSFER REVERSAL SAVIA TESTE", sinal: -1 },
  juros: { descricao: "INTEREST CHARGE SAVIA TESTE", sinal: 1 },
};

const ok = (body: Record<string, unknown> = {}): Resposta => ({ status: 200, body: { ok: true, ...body } });
const recusa = (): Resposta => ({ status: 400, body: { ok: false, erro: "Confira os dados e tente de novo." } });

export const ferramentasSandbox: FerramentasSandbox = {
  limites: {
    sandbox_simular: { max: 5, por: "pessoa" },
    sandbox_testar: { max: 10, por: "conexao" },
    sandbox_transacoes: { max: 10, por: "conexao" },
    sandbox_refresh: { max: 10, por: "conexao" },
  },

  async simular(user, corpo, d: Deps, trocar) {
    if (d.ambiente !== "sandbox") return recusa();
    const dinamico = corpo.dinamico === true;
    const pt = await d.plaid("/sandbox/public_token/create", {
      institution_id: dinamico ? DINAMICO.instituicao : INSTITUICAO, initial_products: [...PRODUTOS.obrigatorios, ...PRODUTOS.opcionais],
      options: dinamico ? { webhook: d.webhookUrl, override_username: DINAMICO.usuario, override_password: "pass_good" } : { webhook: d.webhookUrl },
    });
    return trocar(user, { public_token: pt.public_token, instituicao_nome: dinamico ? DINAMICO.nome : "First Platypus Bank (Sandbox)" }, d);
  },

  async comToken(acao, _cx, token, corpo, d: Deps) {
    if (d.ambiente !== "sandbox") return recusa();
    switch (acao) {
      case "sandbox_testar":
        if (corpo.teste === "webhook") await d.plaid("/sandbox/item/fire_webhook", { access_token: token, webhook_code: "SYNC_UPDATES_AVAILABLE" });
        else if (corpo.teste === "reset_login") await d.plaid("/sandbox/item/reset_login", { access_token: token });
        else return recusa();
        return ok();
      case "sandbox_transacoes": {
        const lista = Array.isArray(corpo.transacoes) ? corpo.transacoes.slice(0, 10) : [];
        if (!lista.length) return recusa();
        const hoje = new Date(d.agora()).toISOString().slice(0, 10);
        const transactions = [];
        for (const t of lista as Record<string, unknown>[]) {
          const c = CENARIOS_SANDBOX[String(t.cenario)];
          const valor = Number(t.valor);
          const dias = Math.max(0, Math.min(60, Math.floor(Number(t.diasAtras) || 0)));
          if (!c || !Number.isFinite(valor) || valor <= 0 || valor > 5000) return recusa();
          const data = new Date(d.agora() - dias * 864e5).toISOString().slice(0, 10);
          const tx: Record<string, unknown> = { date_transacted: data, date_posted: data > hoje ? hoje : data, amount: Math.round(valor * 100) / 100 * c.sinal, description: c.descricao, iso_currency_code: "USD" };
          if (typeof t.conta === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(t.conta)) tx.account_id = t.conta;
          transactions.push(tx);
        }
        await d.plaid("/sandbox/transactions/create", { access_token: token, transactions });
        return ok({ criadas: transactions.length });
      }
      case "sandbox_refresh":
        await d.plaid("/transactions/refresh", { access_token: token });
        return ok();
    }
    return null;
  },
};
