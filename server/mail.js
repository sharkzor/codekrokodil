import nodemailer from 'nodemailer';

const EMAIL_RE = /^[^\s@,<>"';()\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

export function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/** Leest de mailinstellingen uit de omgeving. Geeft nooit het wachtwoord terug in `problems`. */
export function mailConfig(env = process.env) {
  const problems = [];
  let publicUrl = null;
  const rawUrl = (env.CK_PUBLIC_URL ?? '').trim();
  if (!rawUrl) problems.push('CK_PUBLIC_URL ontbreekt (bijv. https://codekrokodil.example.nl).');
  else {
    try {
      const u = new URL(rawUrl);
      const local = LOCAL_HOSTS.has(u.hostname);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('protocol');
      if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new Error('vorm');
      publicUrl = u.origin;
    } catch {
      problems.push('CK_PUBLIC_URL moet een https-adres zijn zonder pad, gebruikersnaam of query (http alleen voor localhost).');
    }
  }

  const host = (env.CK_SMTP_HOST ?? '').trim();
  const security = (env.CK_SMTP_SECURITY || 'starttls').trim().toLowerCase();
  const port = Number(env.CK_SMTP_PORT || (security === 'tls' ? 465 : 587));
  const from = (env.CK_MAIL_FROM ?? '').trim();
  const user = env.CK_SMTP_USER ?? '';
  const pass = env.CK_SMTP_PASSWORD ?? '';
  if (!host) problems.push('CK_SMTP_HOST ontbreekt.');
  if (!['starttls', 'tls', 'none'].includes(security)) problems.push('CK_SMTP_SECURITY moet starttls, tls of none zijn.');
  if (security === 'none' && !LOCAL_HOSTS.has(host)) problems.push('CK_SMTP_SECURITY=none is alleen toegestaan voor een lokale testserver.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('CK_SMTP_PORT is ongeldig.');
  if (!normalizeEmail(from.replace(/^.*<([^>]+)>\s*$/, '$1'))) problems.push('CK_MAIL_FROM moet een e-mailadres zijn.');
  if (Boolean(user) !== Boolean(pass)) problems.push('Vul CK_SMTP_USER en CK_SMTP_PASSWORD allebei in, of geen van beide.');

  return { publicUrl, host, port, security, user, pass, from, problems, ok: problems.length === 0 };
}

export function createMailer(cfg) {
  if (!cfg.ok) return null;
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.security === 'tls',
    requireTLS: cfg.security === 'starttls',
    ignoreTLS: cfg.security === 'none',
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    from: cfg.from,
    verify: () => transport.verify(),
    send: ({ to, subject, text }) => transport.sendMail({ from: cfg.from, to, subject, text }),
  };
}

const sign = 'Groetjes,\nKobi de krokodil van CodeKrokodil';

export const mails = {
  verify: ({ alias, url }) => ({
    subject: 'Bevestig het CodeKrokodil-account van je kind',
    text: `Hallo,

Er is een CodeKrokodil-account gemaakt met bijnaam "${alias}" en dit e-mailadres als adres van een ouder of verzorger.

Ben jij de ouder of verzorger? Open dan deze link, bevestig het account en kies een wachtwoord (de link werkt 24 uur en maar één keer):

${url}

Zonder deze bevestiging kan niemand het account gebruiken. Heb je hier niet om gevraagd? Dan hoef je niets te doen; het account wordt vanzelf verwijderd.

${sign}
`,
  }),
  reset: ({ alias, url }) => ({
    subject: 'Nieuw wachtwoord voor CodeKrokodil',
    text: `Hallo,

Er is een nieuw wachtwoord aangevraagd voor het CodeKrokodil-account met bijnaam "${alias}".

Kies hier een nieuw wachtwoord (de link werkt 1 uur en maar één keer; daarna moet iedereen opnieuw inloggen):

${url}

Heb je dit niet aangevraagd? Dan hoef je niets te doen; het wachtwoord blijft zoals het was.

${sign}
`,
  }),
  link: ({ alias, url }) => ({
    subject: 'Koppel dit e-mailadres aan een CodeKrokodil-account',
    text: `Hallo,

Bij het CodeKrokodil-account met bijnaam "${alias}" is gevraagd om dit e-mailadres als adres van een ouder of verzorger te koppelen.

Ben jij de ouder of verzorger? Open dan deze link en bevestig (de link werkt 24 uur en maar één keer):

${url}

Heb je hier niet om gevraagd? Dan hoef je niets te doen. Er verandert dan niets aan het account.

${sign}
`,
  }),
};
