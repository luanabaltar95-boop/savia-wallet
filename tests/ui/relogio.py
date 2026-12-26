"""Relógio controlado para os testes de UI (FC-001.1).

Os testes que não fixavam a data dependiam do dia em que rodavam (ex.: no dia de pagamento,
"o próximo pagamento" muda e três checagens falhavam). Aqui a página começa sempre no mesmo
instante e o tempo continua andando a partir dele: ids feitos com Date.now() não se repetem
e as esperas (setTimeout) funcionam normalmente. O desvio é calculado uma vez por contexto,
então recarregar a página não faz o relógio voltar.

Uso, logo depois de criar o contexto:
    from relogio import fixar_relogio
    await fixar_relogio(c)                 # RELOGIO_PADRAO
    await fixar_relogio(c, "2026-12-11T12:00:00-05:00")
"""

# Quarta-feira, 23/12/2026, 15h em Nova York: dia útil, longe do dia de pagamento (sexta).
RELOGIO_PADRAO = "2026-12-23T15:00:00-05:00"

_SCRIPT = """
(() => {
  if (globalThis.__relogioFixo) return;
  const Real = Date;
  const desvio = %s; // fixo para o contexto todo: recarregar a página não faz o tempo voltar
  class DataControlada extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + desvio); else super(...a); }
    static now() { return Real.now() + desvio; }
  }
  DataControlada.parse = Real.parse; DataControlada.UTC = Real.UTC;
  globalThis.Date = DataControlada;
  globalThis.__relogioFixo = true;
})();
"""

async def fixar_relogio(contexto, quando=RELOGIO_PADRAO):
    import time
    from datetime import datetime
    alvo_ms = int(datetime.fromisoformat(quando).timestamp() * 1000)
    await contexto.add_init_script(_SCRIPT % (alvo_ms - int(time.time() * 1000)))
