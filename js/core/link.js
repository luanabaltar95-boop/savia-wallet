// =========================================================
// LINKS DE E-MAIL — o que acontece depois que retornoLink.js tirou os
// parâmetros da URL. Fases de ctx.link:
//   validando → confirmar (um toque) → validação no Supabase → destino
//   erro (vencido, já usado ou inválido) · info (troca de e-mail em 2 passos)
// O toque em "Aceitar/Confirmar" evita que leitores automáticos de
// e-mail gastem o link. Quem decide a validade é sempre o Supabase.
// Destinos: convite → Configurar minha conta (@ + senha) → Começar;
// recuperação → Nova senha; cadastro/troca de e-mail → minha carteira.
// =========================================================
import { backend } from "./backend.js";
import { abrirCarteira, trocarDeConta } from "./sync.js";
import { toast } from "../components/ui.js";

export const linkDe = (r) => (r ? { r, fase: "validando", tipo: r.tipo || null } : null);

export async function prepararLink(ctx) {
  const L = ctx.link, r = L.r;
  try { L.atual = await backend.sessao(); } catch { L.atual = null; }
  if (r.erro) { L.fase = "erro"; L.motivo = r.erro; return; }
  if (r.mensagem) { L.fase = "info"; return; }
  // Formato padrão do Supabase: já sei de quem é a sessão (conferida no servidor)
  if (r.sessao) {
    try { L.conta = await backend.contaDoLink(r); } catch (e) { L.fase = "erro"; L.motivo = e.motivo || "invalido"; return; }
  }
  L.fase = "confirmar";
}

// Outra conta já aberta neste aparelho?
export const outraConta = (L) => !!(L.atual && (!L.conta || L.conta.id !== L.atual.id));

export async function confirmarLink(ctx) {
  const L = ctx.link;
  L.fase = "validando"; ctx.rerender();
  // Sei que o link é de outra conta: saio daqui antes de abrir a nova
  if (L.atual && L.conta && L.conta.id !== L.atual.id) { await trocarDeConta(ctx); L.atual = null; }
  let v;
  try { v = await backend.validarLink(L.r); }
  catch (e) {
    L.fase = "erro"; L.motivo = e.motivo || "invalido";
    try { L.atual = await backend.sessao(); } catch { L.atual = null; } // a sessão anterior continua
    return ctx.rerender();
  }
  // Troca de e-mail segura: falta abrir o link do outro endereço
  if (!v.sessao) { L.fase = "info"; return ctx.rerender(); }
  // Era de outra conta: nada da carteira anterior fica aberto
  if (L.atual && v.conta && v.conta.id !== L.atual.id) { ctx.usuario = null; ctx.userId = null; }
  ctx.link = null;
  if (v.recuperacao) { ctx.recuperar = { email: v.conta.email }; return ctx.rerender(); }
  if (v.convidada) ctx.conta = { senha: true, convite: true, email: v.conta.email };
  await abrirCarteira(ctx, v.conta);
  if (v.tipo === "email_change") toast("E-mail atualizado ✓");
  else if ((v.tipo === "signup" || v.tipo === "email") && !ctx.conta) toast("E-mail confirmado ✓");
}

// Sair da tela do link: volta para a conta que já estava aberta (ou login)
export async function deixarLink(ctx, destino) {
  const atual = ctx.link && ctx.link.atual;
  ctx.link = null;
  if (destino) ctx.loginModo = destino;
  if (atual && !destino) return abrirCarteira(ctx, atual);
  ctx.rerender();
}
