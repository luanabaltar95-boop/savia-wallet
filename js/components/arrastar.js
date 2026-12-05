// =========================================================
// ARRASTAR PARA REORDENAR — segurar a alça de uma linha e soltar
// onde ela deve ficar. Ponteiro (dedo, mouse, caneta) e teclado.
//   ativarArrastar(lista, { aoSoltar(id, antesDe), aoMoverTeclado(id, delta) })
//   · linhas: <li data-id> com um botão [data-alca] (só as que podem mover)
//   · começa ao segurar ~180 ms ou mover o dedo 6 px na alça; um toque curto
//     não faz nada e a rolagem fora da alça continua normal
//   · perto da borda da tela a página rola sozinha
//   · antesDe: id da linha que vai ficar logo depois (null = fim da lista)
//   · teclado: ↑/↓ na alça move uma posição (aoMoverTeclado)
// =========================================================
const SEGURAR_MS = 180;
const MOVER_PX = 6;
const BORDA = 72; // px perto do topo/da barra de baixo que fazem rolar

export function ativarArrastar(lista, { aoSoltar, aoMoverTeclado }) {
  if (!lista) return;
  lista.querySelectorAll("[data-alca]").forEach((alca) => {
    alca.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      aoMoverTeclado && aoMoverTeclado(alca.dataset.alca, e.key === "ArrowUp" ? -1 : 1);
    });
    alca.addEventListener("pointerdown", (e) => iniciar(e, alca));
    alca.addEventListener("contextmenu", (e) => e.preventDefault());
  });

  function iniciar(e, alca) {
    if (e.button !== undefined && e.button !== 0) return;
    const linha = alca.closest("[data-id]");
    if (!linha) return;
    const id = linha.dataset.id;
    const y0 = e.clientY;
    let ativo = false, timer = null, rolar = 0, raf = 0, ultimoY = y0, alvo = null;
    let marca = null, scroll0 = window.scrollY;
    try { alca.setPointerCapture(e.pointerId); } catch { /* sem suporte */ }

    const linhas = () => [...lista.querySelectorAll("[data-id]")];
    const comecar = () => {
      if (ativo) return;
      ativo = true;
      scroll0 = window.scrollY;
      linha.classList.add("arrastando");
      lista.classList.add("em-arraste");
      document.body.classList.add("sem-selecao");
      marca = document.createElement("li");
      marca.className = "encaixe"; marca.setAttribute("aria-hidden", "true");
      if (navigator.vibrate) { try { navigator.vibrate(10); } catch { /* ok */ } }
      atualizar(ultimoY);
      raf = requestAnimationFrame(passo);
    };
    timer = setTimeout(comecar, SEGURAR_MS);

    // Onde a linha vai encaixar: antes da primeira linha cujo meio fica abaixo do dedo
    const atualizar = (y) => {
      ultimoY = y;
      if (!ativo) return;
      linha.style.transform = `translateY(${y - y0 + (window.scrollY - scroll0)}px)`;
      const outras = linhas().filter((l) => l !== linha);
      alvo = outras.find((l) => { const r = l.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
      if (alvo) lista.insertBefore(marca, alvo); else lista.appendChild(marca);
      const h = window.innerHeight, nav = document.getElementById("nav")?.offsetHeight || 0;
      rolar = y < BORDA ? -Math.ceil((BORDA - y) / 6) : y > h - nav - BORDA ? Math.ceil((y - (h - nav - BORDA)) / 6) : 0;
    };
    const passo = () => {
      if (!ativo) return;
      if (rolar) { window.scrollBy(0, rolar); atualizar(ultimoY); }
      raf = requestAnimationFrame(passo);
    };
    const mover = (ev) => {
      if (!ativo && Math.abs(ev.clientY - y0) > MOVER_PX) { clearTimeout(timer); comecar(); }
      if (ativo) { ev.preventDefault(); atualizar(ev.clientY); }
    };
    const fim = (ev) => {
      clearTimeout(timer); cancelAnimationFrame(raf);
      alca.removeEventListener("pointermove", mover);
      alca.removeEventListener("pointerup", fim);
      alca.removeEventListener("pointercancel", fim);
      if (!ativo) return;
      ativo = false;
      linha.classList.remove("arrastando"); linha.style.transform = "";
      lista.classList.remove("em-arraste");
      document.body.classList.remove("sem-selecao");
      marca && marca.remove();
      if (ev.type === "pointercancel") return;
      const antesDe = alvo ? alvo.dataset.id : null;
      // Soltou no mesmo lugar: nada muda
      const ordem = linhas().map((l) => l.dataset.id);
      const k = ordem.indexOf(id);
      if ((antesDe === null && k === ordem.length - 1) || ordem[k + 1] === antesDe) return;
      aoSoltar(id, antesDe);
    };
    alca.addEventListener("pointermove", mover);
    alca.addEventListener("pointerup", fim);
    alca.addEventListener("pointercancel", fim);
  }
}
