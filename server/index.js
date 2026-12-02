import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8000);
const host = process.env.HOST ?? '0.0.0.0';
const { server } = createApp({ log: (...a) => console.error(...a) });

server.listen(port, host, () => console.log(`CodeKrokodil luistert op http://${host}:${port}`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
