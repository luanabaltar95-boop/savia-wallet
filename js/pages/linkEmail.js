// =========================================================
// PÁGINA LINK DE E-MAIL — convite, confirmação de cadastro, nova senha,
// troca de e-mail. Um toque confirma; erros com mensagem clara.
// =========================================================
import { esc } from "../components/ui.js";
import { telaAcesso } from "../components/acesso.js";
import { confirmarLink, deixarLink, outraConta } from "../core/link.js";

const CONFIRMAR = {
  invite: { titulo: "Convite para a Savia Wallet", texto: "Fui convidada(o) para a Savia Wallet. Aceito o convite e configuro minha conta: meu @, minha senha e meus objetivos.", botao: "Aceitar convite" },
  signup: { titulo: "Confirmar meu e-mail", texto: "Confirmo meu e-mail e entro na minha carteira.", botao: "Confirmar e entrar" },
  email: { titulo: "Confirmar meu e-mail", texto: "Confirmo meu e-mail e entro na minha carteira.", botao: "Confirmar e entrar" },
  recovery: { titulo: "Criar nova senha", texto: "Confirmo que sou eu e crio uma nova senha.", botao: "Continuar" },
  email_change: { titulo: "Confirmar meu novo e-mail", texto: "Confirmo a troca do e-mail da minha conta.", botao: "Confirmar" },
  magiclink: { titulo: "Entrar na Savia Wallet", texto: "Entro na minha carteira por este link.", botao: "Entrar" },
};
const GERAL = { titulo: "Confirmar meu link", texto: "Confirmo o link que recebi por e-mail e continuo.", botao: "Continuar" };

const ERRO_PASSO = {
  invite: { texto: "Peço um novo convite a quem me convidou.", botao: "Ir para o login", modo: "entrar" },
  recovery: { texto: "Peço um novo link de recuperação.", botao: "Pedir novo link", modo: "esqueci" },
  signup: { texto: "Se eu já confirmei, é só entrar.", botao: "Entrar", modo: "entrar" },
  email: { texto: "Se eu já confirmei, é só entrar.", botao: "Entrar", modo: "entrar" },
  email_change: { texto: "Entro e peço a troca de e-mail de novo em Ajustes.", botao: "Entrar", modo: "entrar" },
};

const quem = (a) => (a.usuario ? `@${esc(a.usuario)}` : esc(a.email || "outra conta"));

export function renderLink(root, ctx) {
  const L = ctx.link;
  if (L.fase === "validando") { root.innerHTML = telaAcesso({ titulo: "Conferindo o link…", corpo: `<p class="foot">Só um instante.</p>` }); return; }

  const voltar = L.atual ? `<button class="btn block" type="button" id="lk-voltar">Voltar para minha carteira (${quem(L.atual)})</button>` : "";

  if (L.fase === "erro") {
    const p = ERRO_PASSO[L.tipo] || { texto: "Peço um link novo ou entro com meu @ e senha.", botao: "Ir para o login", modo: "entrar" };
    root.innerHTML = telaAcesso({
      titulo: L.motivo === "expirado" ? "Este link expirou ou já foi usado" : L.motivo === "outro_navegador" ? "Abri o link em outro navegador" : "Este link não é válido",
      corpo: `<div class="card stack">
        <p>${L.motivo === "expirado" ? "Por segurança, cada link vale uma vez e por pouco tempo."
          : L.motivo === "outro_navegador" ? "Este link só abre no aparelho e navegador em que fiz o pedido. Meu e-mail já foi confirmado: entro com meu @ e senha."
          : "O link pode estar incompleto. Copio o endereço inteiro do e-mail ou peço outro."}</p>
        ${L.motivo === "outro_navegador" ? "" : `<p class="hint">${p.texto}</p>`}
        <button class="btn primary block" type="button" id="lk-ir">${L.motivo === "outro_navegador" ? "Entrar" : p.botao}</button>
      </div>${voltar}`,
    });
    root.querySelector("#lk-ir").onclick = () => deixarLink(ctx, L.motivo === "outro_navegador" ? "entrar" : p.modo);
  } else if (L.fase === "info") {
    root.innerHTML = telaAcesso({
      titulo: "Falta um passo",
      corpo: `<div class="card stack"><p>Este e-mail está confirmado. Para concluir a troca, abro também o link que mandei para o outro e-mail.</p>
        <button class="btn primary block" type="button" id="lk-ir">Entendi</button></div>${voltar}`,
    });
    root.querySelector("#lk-ir").onclick = () => deixarLink(ctx, L.atual ? null : "entrar");
  } else {
    const t = CONFIRMAR[L.tipo] || GERAL;
    const aviso = outraConta(L)
      ? `<p class="banner warn" id="lk-outra">Este aparelho está conectado como ${quem(L.atual)}. ${L.conta ? "Este link é de outra conta." : "Se este link for de outra conta,"} Ao continuar, ${quem(L.atual)} sai deste aparelho. Os dados continuam salvos na conta de cada um.</p>`
      : "";
    root.innerHTML = telaAcesso({
      titulo: t.titulo,
      corpo: `${aviso}<div class="card stack">
        <p>${t.texto}</p>
        ${L.conta && L.conta.email ? `<p class="hint">Conta: <b>${esc(L.conta.email)}</b></p>` : ""}
        <button class="btn primary block" type="button" id="lk-ok">${t.botao}</button>
      </div>${voltar || `<button class="link" type="button" id="lk-cancelar">Agora não</button>`}`,
    });
    root.querySelector("#lk-ok").onclick = (e) => { e.target.disabled = true; confirmarLink(ctx); };
    const c = root.querySelector("#lk-cancelar");
    if (c) c.onclick = () => deixarLink(ctx, "entrar");
  }
  const v = root.querySelector("#lk-voltar");
  if (v) v.onclick = () => deixarLink(ctx, null);
}
