"""Caixa de e-mail falsa (porta 2525) para os testes: guarda destinatários em /tmp/e2e-emails.txt."""
import asyncio
from aiosmtpd.controller import Controller
class H:
    async def handle_DATA(self, server, session, envelope):
        with open("/tmp/e2e-emails.txt", "a") as f: f.write(",".join(envelope.rcpt_tos) + "\n")
        with open("/tmp/e2e-emails-full.txt", "a") as f: f.write(envelope.content.decode("utf8", "replace") + "\n=====\n")
        return "250 OK"
c = Controller(H(), hostname="127.0.0.1", port=2525); c.start()
asyncio.get_event_loop().run_forever()
