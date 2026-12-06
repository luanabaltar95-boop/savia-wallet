// =========================================================
// PÁGINA CONFIGURAR MINHA CONTA — conta sem @ (convite ou cadastro
// incompleto) e primeira senha do convite. Usa os mesmos campos e
// regras do cadastro (field, usuarioValido, regra de senha) e a mesma
// função do banco que completa o perfil (wallet_completar_perfil).
// Depois segue para o Começar (objetivos) com a carteira vazia.
// =========================================================
import { ir } from "../core/rotas.js";
import { field, esc } from "../components/ui.js";
import { telaAcesso, avisar } from "../components/acesso.js";
import { limparUsuario, usuarioValido } from "../core/auth.js";
import { backend } from "../core/backend.js";
import { abrirCarteira, sairDaConta } from "../core/sync.js";
import { SENHA_MIN, conferirNovaSenha, mensagemSenha } from "../core/senha.js";

export function renderConta(root, ctx) {
  const c = ctx.conta;
  const campos = [
    c.perfil ? field({ id: "ct-user", name: "usuario", label: "Meu @", type: "text", prefix: "@", value: c.sugestao || "", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"' }) : "",
    c.senha ? field({ id: "ct-pass", name: "senha", label: "Senha", type: "password", attrs: 'autocomplete="new-password"' }) : "",
    c.senha ? field({ id: "ct-pass2", name: "senha2", label: "Repetir senha", type: "password", attrs: 'autocomplete="new-password"' }) : "",
  ].join("");
  const dicas = [c.perfil ? "@: 3 a 30 letras, números, ponto ou _. É como as pessoas me acham para dividir contas." : "", c.senha ? `Senha com pelo menos ${SENHA_MIN} caracteres.` : ""].filter(Boolean);
  root.innerHTML = telaAcesso({
    titulo: "Configurar minha conta",
    sub: c.email ? esc(c.email) : "",
    corpo: `
      ${c.emUso ? `<p class="banner warn">O @ do meu cadastro já é de outra pessoa. Escolho outro.</p>` : ""}
      <form class="card" id="conta" novalidate autocomplete="on">
        ${c.email ? `<input type="email" name="email" value="${esc(c.email)}" autocomplete="username" hidden>` : ""}
        <div class="fields stack">${campos}</div>
        <p class="hint">${dicas.join("<br>")}</p>
        <p class="preview" id="ct-msg" aria-live="polite"></p>
        <button class="btn primary block" type="submit">Continuar</button>
      </form>
      <button class="link" type="button" id="ct-sair">Sair</button>`,
  });
  const f = root.querySelector("#conta");
  const btn = f.querySelector("button[type=submit]");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const aviso = (t) => { btn.disabled = false; avisar(root, "ct-msg", t); };
    let usuario = c.usuario || null;
    if (c.perfil) {
      usuario = limparUsuario(f.usuario.value);
      if (!usuarioValido(usuario)) return aviso("@: 3 a 30 letras, números, ponto ou _.");
    }
    if (c.senha) { const m = conferirNovaSenha(f.senha.value, f.senha2.value); if (m) return aviso(m); }
    btn.disabled = true;
    // 1) @ (reserva no banco, numa transação; o mesmo de Conexões)
    if (c.perfil) {
      let r;
      try { r = await backend.completarPerfil(usuario); } catch { return aviso("Não consegui salvar agora. Tente de novo."); }
      if (r === "em_uso") return aviso("Esse @ já é de outra pessoa.");
      if (r === "invalido") return aviso("@: 3 a 30 letras, números, ponto ou _.");
      if (r === "ja_tem") { try { const p = await backend.meuPerfil(); if (p) usuario = p.usuario; } catch { /* segue */ } }
      c.perfil = false; c.usuario = usuario; c.emUso = false;
    }
    // 2) senha (sessão do convite: não pede senha atual)
    if (c.senha) {
      try { await backend.definirSenha(f.senha.value); }
      catch (err) { if (err.code !== "same_password") { ctx.rerender(); return avisar(root, "ct-msg", mensagemSenha(err)); } }
      c.senha = false;
    }
    try { await backend.guardarUsuarioNaConta(usuario); } catch { /* o perfil no banco já vale */ }
    try { localStorage.setItem("savia-wallet-ultimo", usuario); } catch { /* nada */ }
    ctx.ultimoUsuario = usuario;
    const s = await backend.sessao();
    ctx.conta = null;
    ir("home");
    await abrirCarteira(ctx, { ...s, usuario });
  });
  root.querySelector("#ct-sair").onclick = async () => { await sairDaConta(ctx); ctx.rerender(); };
  (f.usuario || f.senha).focus();
}
