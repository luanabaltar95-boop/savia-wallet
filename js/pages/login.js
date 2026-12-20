// =========================================================
// PÁGINA LOGIN — entrar com @usuario (ou e-mail) e senha, criar usuário
// (com e-mail, para recuperar a senha) e "esqueci minha senha".
// Fica logado (em cada aparelho) até tocar em "Sair".
// =========================================================
import { ir, caminhoDoModo } from "../core/rotas.js";
import { field } from "../components/ui.js";
import { MARCA } from "../config/marca.js";
import { limparUsuario, usuarioValido } from "../core/auth.js";
import { backend, configurado, restaurarDemo } from "../core/backend.js";
import { ehDemo } from "../config/ambiente.js";
import { SENHA_DEMO } from "../demo/perfis.js";
import { abrirCarteira } from "../core/sync.js";
import { LOGO, telaAcesso, avisar } from "../components/acesso.js";
import { SENHA_MIN, conferirNovaSenha, mensagemSenha } from "../core/senha.js";
import { esc } from "../components/ui.js";
const ehEmail = (t) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t);
const TITULO = { entrar: "Entrar", criar: "Criar usuário", esqueci: "Esqueci minha senha" };

export function renderLogin(root, ctx) {
  if (!configurado()) {
    root.innerHTML = `<section class="login">${LOGO}<h1>${MARCA}</h1><p class="hint">Em configuração.</p></section>`;
    return;
  }
  const modo = ctx.loginModo || "entrar";
  const campos = {
    entrar: `
      ${field({ id: "lg-user", name: "usuario", label: "@usuário ou e-mail", type: "text", value: ctx.ultimoUsuario ? `@${ctx.ultimoUsuario}` : "", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"' })}
      ${field({ id: "lg-pass", name: "senha", label: "Senha", type: "password", attrs: 'autocomplete="current-password"' })}`,
    criar: `
      ${field({ id: "lg-user", name: "usuario", label: "Usuário", type: "text", prefix: "@", value: "", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"' })}
      ${field({ id: "lg-email", name: "email", label: "E-mail", type: "email", attrs: 'autocapitalize="none" autocomplete="email" inputmode="email"' })}
      ${field({ id: "lg-pass", name: "senha", label: "Senha", type: "password", attrs: 'autocomplete="new-password"' })}
      ${field({ id: "lg-pass2", name: "senha2", label: "Repetir senha", type: "password", attrs: 'autocomplete="new-password"' })}
      <p class="hint">Senha com pelo menos ${SENHA_MIN} caracteres.</p>`,
    esqueci: `
      ${field({ id: "lg-user", name: "usuario", label: "@usuário ou e-mail", type: "text", value: ctx.ultimoUsuario ? `@${ctx.ultimoUsuario}` : "", attrs: 'autocapitalize="none" autocorrect="off" spellcheck="false"' })}`,
  }[modo];
  const botao = { entrar: "Entrar", criar: "Criar e entrar", esqueci: "Enviar link" }[modo];

  root.innerHTML = `
    <section class="login">
      ${LOGO}
      <h1>${TITULO[modo]}</h1>
      ${ehDemo() ? `<p class="banner calm demo-aviso">Ambiente de teste com dados fictícios. Entre como <b>@ana</b>, <b>@bruno</b>, <b>@carla</b>, <b>@dani</b>, <b>@eva</b> ou <b>@novo</b> · senha <b>${SENHA_DEMO}</b>. Proteção do dinheiro: <b>@gabi</b>. <button class="link" type="button" id="demo-restaurar">restaurar dados de teste</button></p>` : ""}
      ${ctx.avisoSaida ? `<p class="banner warn" id="aviso-saida">${esc(ctx.avisoSaida)}</p>` : ""}
      <form class="card" id="login" novalidate autocomplete="on">
        <div class="fields stack">${campos}</div>
        <p class="preview" id="lg-msg" aria-live="polite"></p>
        <button class="btn primary block" type="submit">${botao}</button>
        ${modo === "entrar" ? `<button class="link" type="button" data-modo="esqueci">Esqueci minha senha</button>` : ""}
      </form>
      <p class="login-trocar">${modo === "criar" ? "Já tenho usuário?" : modo === "entrar" ? "Ainda não tenho usuário?" : ""}</p>
      <button class="btn block" type="button" data-modo="${modo === "entrar" ? "criar" : "entrar"}">${modo === "entrar" ? "Criar usuário" : "Entrar"}</button>
    </section>`;

  // Cada tela de acesso tem o seu endereço (/login, /signup, /forgot-password)
  root.querySelectorAll("[data-modo]").forEach((b) => (b.onclick = () => { ctx.loginModo = b.dataset.modo; ir(caminhoDoModo(b.dataset.modo).slice(1)); }));

  const form = root.querySelector("#login");
  const rest = root.querySelector("#demo-restaurar");
  if (rest) rest.onclick = () => { restaurarDemo(); location.reload(); };
  const btn = form.querySelector("button[type=submit]");
  const msg = (t, ok) => { root.querySelector("#lg-msg").innerHTML = `<span class="status ${ok ? "ok" : "warn"}">${t}</span>`; };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const login = form.usuario.value.trim();
    btn.disabled = true;
    try {
      if (modo === "esqueci") {
        if (!login) throw new Error("Digite o usuário ou e-mail.");
        try { await backend.esqueci(login); } catch (e) { return msg(e.message || "Muitas tentativas. Espere alguns minutos."); }
        btn.disabled = false;
        return msg("Se existir um usuário com esses dados, mandei um link para o e-mail cadastrado.", true);
      }
      let s;
      if (modo === "criar") {
        const usuario = limparUsuario(login);
        const email = form.email.value.trim().toLowerCase();
        if (!usuarioValido(usuario)) throw new Error("Usuário: 3 a 30 letras, números, ponto ou _.");
        if (!ehEmail(email)) throw new Error("Digite um e-mail válido.");
        const m = conferirNovaSenha(form.senha.value, form.senha2.value);
        if (m) throw new Error(m);
        s = await backend.criar(usuario, email, form.senha.value);
      } else {
        if (!login) throw new Error("Digite o usuário ou e-mail.");
        s = await backend.entrar(login, form.senha.value);
      }
      ctx.ultimoUsuario = s.usuario;
      try { localStorage.setItem("savia-wallet-ultimo", s.usuario); } catch { /* nada */ }
      ctx.loginModo = null;
      if (!location.pathname.match(/^\/(home|hoje|contas|dividir|dividas|planejar|evoluir|objetivos|ajustes|perfil|extra)/)) ir("hoje", { substituir: true });
      await abrirCarteira(ctx, s);
    } catch (err) {
      btn.disabled = false;
      msg(err.message || "Não deu certo. Tente de novo.", !!err.ok);
    }
  });
  const foco = form.usuario.value && form.senha ? form.senha : form.usuario;
  foco.focus();
}

// Tela de nova senha: chegou pelo link de recuperação (sessão de
// recuperação do Supabase, que não pede a senha antiga)
export function renderNovaSenha(root, ctx) {
  const email = (ctx.recuperar && ctx.recuperar.email) || "";
  root.innerHTML = telaAcesso({
    titulo: "Nova senha",
    sub: email ? esc(email) : undefined,
    corpo: `
      <form class="card" id="nova" novalidate>
        ${email ? `<input type="email" name="email" value="${esc(email)}" autocomplete="username" hidden>` : ""}
        <div class="fields stack">
          ${field({ id: "ns-1", name: "nova", label: "Nova senha", type: "password", attrs: 'autocomplete="new-password"' })}
          ${field({ id: "ns-2", name: "nova2", label: "Repetir nova senha", type: "password", attrs: 'autocomplete="new-password"' })}
        </div>
        <p class="hint">Pelo menos ${SENHA_MIN} caracteres. Não preciso da senha antiga.</p>
        <p class="preview" id="ns-msg" aria-live="polite"></p>
        <button class="btn primary block" type="submit">Salvar e entrar</button>
      </form>`,
  });
  const f = root.querySelector("#nova");
  const btn = f.querySelector("button[type=submit]");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const aviso = (t) => { btn.disabled = false; avisar(root, "ns-msg", t); };
    const m = conferirNovaSenha(f.nova.value, f.nova2.value);
    if (m) return aviso(m);
    btn.disabled = true;
    try { await backend.definirSenha(f.nova.value); } catch (err) { return aviso(mensagemSenha(err)); }
    ctx.recuperar = false;
    history.replaceState(null, "", location.pathname + location.search + "#home");
    const s = await backend.sessao();
    if (s) await abrirCarteira(ctx, s); else ctx.rerender();
  });
  f.nova.focus();
}
