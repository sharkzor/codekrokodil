import { createApp } from './app.js';
import { mailConfig } from './mail.js';

const port = Number(process.env.PORT ?? 8000);
const host = process.env.HOST ?? '0.0.0.0';
const { server, mailReady } = createApp({ log: (...a) => console.error(...a) });

if (!mailReady) {
  console.error('Waarschuwing: e-mail is niet geconfigureerd; nieuwe accounts en wachtwoordherstel zijn niet beschikbaar.');
  for (const p of mailConfig().problems) console.error(`  - ${p}`);
}

server.listen(port, host, () => console.log(`CodeKrokodil luistert op http://${host}:${port}`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
