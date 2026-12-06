// URLs limpas: tradução rota interna ↔ endereço público, links antigos e títulos (Brand Identity 001.1)
const { caminhoDe, rotaDe, rotaDoHash, tituloDe } = await import("../js/core/rotas.js");
const { lerRetorno } = await import("../js/core/retornoLink.js");

let ok = 0, falhou = 0;
const t = (nome, fn) => { try { fn(); ok++; console.log("OK   ", nome); } catch (e) { falhou++; console.log("FALHA", nome, "—", e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); };

t("páginas principais", () => {
  for (const p of ["home", "hoje", "contas", "dividir", "dividas", "planejar", "ajustes"]) eq(caminhoDe(p), `/${p}`, p);
  eq(caminhoDe("contas/bancos"), "/contas/bancos");
  eq(caminhoDe("hoje/atrasadas"), "/hoje/atrasadas");
  eq(caminhoDe(""), "/");
});

t("ajustes: nomes curtos no endereço, internos no app (ida e volta)", () => {
  const pares = { ciclo: "ganhos", financiamentos: "parcelamentos", cambio: "moedas", bancos: "bancos", cartoes: "cartoes", dividas: "dividas", menu: "menu", seguranca: "seguranca", dados: "dados", conexoes: "conexoes", contas: "contas" };
  for (const [int, url] of Object.entries(pares)) {
    eq(caminhoDe(`ajustes/${int}`), `/ajustes/${url}`, int);
    eq(rotaDe(`/ajustes/${url}`).rota, `ajustes/${int}`, url);
  }
  eq(caminhoDe("ajustes/perfil"), "/perfil"); eq(rotaDe("/perfil").rota, "ajustes/perfil");
  eq(caminhoDe("ajustes/objetivo"), "/objetivos"); eq(rotaDe("/objetivos").rota, "ajustes/objetivo");
  eq(rotaDe("/ajustes/objetivos").rota, "ajustes/objetivo");
});

t("telas públicas", () => {
  eq(rotaDe("/login").publica, "entrar");
  eq(rotaDe("/signup").publica, "criar");
  eq(rotaDe("/forgot-password").publica, "esqueci");
  eq(rotaDe("/reset-password").publica, "nova-senha");
  eq(rotaDe("/auth/callback").publica, "callback");
  eq(caminhoDe("signup"), "/signup");
});

t("links antigos com # viram rota; fragmento de autenticação não", () => {
  eq(rotaDoHash("#hoje"), "hoje");
  eq(rotaDoHash("#ajustes/ciclo"), "ajustes/ciclo");
  eq(caminhoDe(rotaDoHash("#ajustes/ciclo")), "/ajustes/ganhos");
  eq(rotaDoHash("#access_token=abc&refresh_token=x&type=recovery"), null);
  eq(rotaDoHash("#token_hash=x&type=invite"), null);
  eq(rotaDoHash("#error=access_denied&error_code=otp_expired"), null);
  eq(rotaDoHash(""), null);
  // e o leitor dos links de e-mail continua vendo os tokens em qualquer caminho
  eq(!!lerRetorno("https://gosavia.com/hoje#access_token=a&refresh_token=b&type=recovery"), true);
  eq(lerRetorno("https://gosavia.com/hoje#hoje"), null);
});

t("nunca vira outro site nem id de usuário na URL", () => {
  eq(caminhoDe("//evil.com"), "/evil.com");
  eq(caminhoDe("/hoje/"), "/hoje");
});

t("títulos", () => {
  eq(tituloDe("home"), "Savia");
  eq(tituloDe("hoje"), "Pagamentos | Savia");
  eq(tituloDe("contas/bancos"), "Minhas contas | Savia");
  eq(tituloDe("home/caminho"), "Minha jornada | Savia");
  eq(tituloDe("ajustes/objetivo"), "Meus objetivos | Savia");
  eq(tituloDe("entrar"), "Entrar | Savia");
});

console.log(`\n${ok} ok, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);
