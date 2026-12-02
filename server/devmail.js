// Lokale testmailserver: vangt mail op en toont die in de terminal. Verstuurt nooit iets naar buiten.
// Alleen voor ontwikkelen: de getoonde mails bevatten de echte links.
//   npm run dev:mail   (luistert op 127.0.0.1:1025)
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const decodeQp = (s) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

export function startMailSink(port, onMail, host = '127.0.0.1') {
  const server = createServer((sock) => {
    let inData = false;
    let buf = '';
    sock.on('error', () => {});
    sock.write('220 devmail ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (inData) {
        if (!buf.endsWith('\r\n.\r\n')) return;
        onMail(decodeQp(buf.slice(0, -5)));
        buf = '';
        inData = false;
        sock.write('250 OK\r\n');
        return;
      }
      const lines = buf.split('\r\n');
      buf = lines.pop();
      for (const line of lines) {
        if (/^EHLO/i.test(line)) sock.write('250-devmail\r\n250 8BITMIME\r\n');
        else if (/^DATA/i.test(line)) {
          inData = true;
          sock.write('354 go\r\n');
        } else if (/^QUIT/i.test(line)) sock.end('221 bye\r\n');
        else sock.write('250 OK\r\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startMailSink(Number(process.env.PORT ?? 1025), (raw) => console.log(`\n----- nieuwe testmail -----\n${raw}\n---------------------------`));
  console.log(`Testmailserver op 127.0.0.1:${server.address().port}. Start de app met:\n  CK_PUBLIC_URL=http://localhost:8000 CK_COOKIE_SECURE=false CK_SMTP_HOST=127.0.0.1 CK_SMTP_PORT=${server.address().port} CK_SMTP_SECURITY=none CK_MAIL_FROM=test@example.test npm start`);
}
