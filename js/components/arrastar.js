// =========================================================
// ARRASTAR PARA REORDENAR — no modo Organizar, segurar a alça de uma
// linha e soltar onde ela deve ficar. Ponteiro (dedo, mouse, caneta) e teclado.
//   ativarArrastar(lista, { aoSoltar(id, antesDe), aoMoverTeclado(id, delta) })
//   · linhas: <li data-id> com um botão [data-alca] (só as que podem mover)
//   · dedo: começa depois de SEGURAR ~500 ms parado na alça. Se o dedo
//     começar a rolar antes disso, o arraste é cancelado e a página rola.
//     Quando pode mover, a linha "levanta" (retorno visual e vibração curta).
//   · mouse: começa ao arrastar (sem conflito com a rolagem)
//   · perto da borda da tela a página rola sozinha
//   · antesDe: id da linha que vai ficar logo depois (null = fim da lista)
//   · teclado: ↑/↓ na alça move uma posição (aoMoverTeclado)
//   · destinos (opcional): soltar sobre um elemento [data-destino] fora da lista
//     (ex.: "Próximo ciclo") chama aoSoltarEm(id, destino) em vez de reordenar.
//     reordenar: false = a lista só serve de origem (ex.: contas fora do plano).
//   · seletor (PE-004.3): outro alvo de segurar, ex. "[data-segurar]" = a própria linha fora do
//     modo Organizar; nesse caso o mouse também precisa segurar (arrastar rápido para o lado é
//     deslizar, não reordenar). Depois de um arraste, o clique que o navegador gera é ignorado.
// =========================================================
const SEGURAR_MS = 500;
const ROLAR_PX = 8;   // mexeu isso antes do tempo: é rolagem, não arraste
const MOUSE_PX = 6;
const BORDA = 72;     // px perto do topo/da barra de baixo que fazem rolar

export function ativarArrastar(lista, { aoSoltar, aoMoverTeclado, aoSoltarEm, reordenar = true, seletor = "[data-alca]" }) {
  if (!lista) return;
  const segurarSempre = seletor !== "[data-alca]";
  lista.querySelectorAll(seletor).forEach((alca) => {
    alca.addEventListener("keydown", (e) => {
      if (segurarSempre || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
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
    const toque = segurarSempre || e.pointerType !== "mouse";
    const y0 = e.clientY, x0 = e.clientX;
    let ativo = false, cancelado = false, timer = null, rolar = 0, raf = 0, ultimoY = y0, alvo = null;
    let marca = null, scroll0 = window.scrollY, ultimoX = x0, destino = null;

    const linhas = () => [...lista.querySelectorAll("[data-id]")];
    // Enquanto arrasta, o dedo não rola a página (só a rolagem automática da borda)
    const travaRolagem = (ev) => { if (ativo) ev.preventDefault(); };
    alca.addEventListener("touchmove", travaRolagem, { passive: false });

    const comecar = () => {
      if (ativo || cancelado) return;
      ativo = true;
      try { alca.setPointerCapture(e.pointerId); } catch { /* sem suporte */ }
      scroll0 = window.scrollY;
      linha.classList.add("arrastando");
      lista.classList.add("em-arraste");
      document.body.classList.add("sem-selecao");
      if (aoSoltarEm) document.body.classList.add("arrastando-conta");
      marca = document.createElement("li");
      marca.className = "encaixe"; marca.setAttribute("aria-hidden", "true");
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* ok */ } }
      atualizar(ultimoY);
      raf = requestAnimationFrame(passo);
    };
    if (toque) timer = setTimeout(comecar, SEGURAR_MS);

    // Onde a linha vai encaixar: antes da primeira linha cujo meio fica abaixo do dedo
    const atualizar = (y, x = ultimoX) => {
      ultimoY = y; ultimoX = x;
      if (!ativo) return;
      linha.style.transform = `translateY(${y - y0 + (window.scrollY - scroll0)}px)`;
      // Sobre um destino (outro ciclo, o plano): marca o destino e não reordena
      const sob = aoSoltarEm ? document.elementFromPoint(x, y)?.closest("[data-destino]") : null;
      if (sob !== destino) { destino && destino.classList.remove("solta-aqui"); destino = sob; destino && destino.classList.add("solta-aqui"); }
      if (destino || !reordenar) { marca && marca.remove(); alvo = null; }
      else {
        const outras = linhas().filter((l) => l !== linha);
        alvo = outras.find((l) => { const r = l.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
        if (alvo) lista.insertBefore(marca, alvo); else lista.appendChild(marca);
      }
      const h = window.innerHeight, nav = document.getElementById("nav")?.offsetHeight || 0;
      rolar = y < BORDA ? -Math.ceil((BORDA - y) / 6) : y > h - nav - BORDA ? Math.ceil((y - (h - nav - BORDA)) / 6) : 0;
    };
    const passo = () => {
      if (!ativo) return;
      if (rolar) { window.scrollBy(0, rolar); atualizar(ultimoY); }
      raf = requestAnimationFrame(passo);
    };
    const mover = (ev) => {
      if (!ativo) {
        const d = Math.max(Math.abs(ev.clientY - y0), Math.abs(ev.clientX - x0));
        if (toque && d > ROLAR_PX) { cancelado = true; clearTimeout(timer); return limpar(); } // é rolagem
        if (!toque && d > MOUSE_PX) comecar();
      }
      if (ativo) { ev.preventDefault(); atualizar(ev.clientY, ev.clientX); }
    };
    const limpar = () => {
      clearTimeout(timer); cancelAnimationFrame(raf);
      alca.removeEventListener("pointermove", mover);
      alca.removeEventListener("pointerup", fim);
      alca.removeEventListener("pointercancel", fim);
      alca.removeEventListener("touchmove", travaRolagem);
    };
    const fim = (ev) => {
      limpar();
      if (!ativo) return;
      ativo = false;
      // o "click" que vem depois de soltar não abre os detalhes
      const engolir = (c) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", engolir, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", engolir, { capture: true }), 400);
      linha.classList.remove("arrastando"); linha.style.transform = "";
      lista.classList.remove("em-arraste");
      document.body.classList.remove("sem-selecao", "arrastando-conta");
      marca && marca.remove();
      const solto = destino; destino && destino.classList.remove("solta-aqui"); destino = null;
      if (ev.type === "pointercancel") return;
      if (solto) return aoSoltarEm(id, solto.dataset.destino);
      if (!reordenar) return;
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
