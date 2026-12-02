// Controleert de mailinstellingen zonder iets te versturen, tenzij je dat expliciet vraagt.
//   node server/mailcheck.js                 alleen instellingen controleren
//   node server/mailcheck.js --connect       ook SMTP-verbinding, TLS en inloggen testen (geen mail)
//   node server/mailcheck.js --to ADRES      bewust één testmail sturen
import { mailConfig, createMailer, normalizeEmail } from './mail.js';

const args = process.argv.slice(2);
const toIdx = args.indexOf('--to');
const to = toIdx >= 0 ? normalizeEmail(args[toIdx + 1]) : null;
if (toIdx >= 0 && !to) {
  console.error('FOUT: --to vraagt een geldig e-mailadres.');
  process.exit(2);
}

const cfg = mailConfig();
if (!cfg.ok) {
  for (const p of cfg.problems) console.error(`FOUT: ${p}`);
  process.exit(1);
}
console.log(`Instellingen OK: ${cfg.host}:${cfg.port} (${cfg.security}), afzender ${cfg.from}, links naar ${cfg.publicUrl}`);

if (args.includes('--connect') || to) {
  const mailer = createMailer(cfg);
  try {
    await mailer.verify();
    console.log('SMTP-verbinding en inloggen OK.');
    if (to) {
      await mailer.send({ to, subject: 'CodeKrokodil testmail', text: 'Dit is een testmail van CodeKrokodil. Je hoeft niets te doen.' });
      console.log('Testmail verstuurd.');
    }
  } catch (err) {
    console.error(`FOUT: SMTP mislukt (${err.code ?? err.responseCode ?? 'onbekend'}): ${String(err.message).split('\n')[0]}`);
    process.exit(1);
  }
}
