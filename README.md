# CodeKrokodil

Een Nederlandstalige Python-cursus voor nieuwsgierige kinderen uit groep 6–8. In 13 lessen groeit een eerste `print()` uit tot een speelbare Snake. Kinderen voorspellen wat voorbeeldcode doet, voeren die uit, veranderen een regel en krijgen bij de controle een gerichte hint. De spellogica wordt met vaste situaties gecontroleerd: je hoeft niet goed te zijn in Snake om goed te kunnen programmeren.

## Proberen op je eigen computer

Met Node.js 24 of hoger:

```sh
npm ci
HOST=127.0.0.1 CK_COOKIE_SECURE=false npm start
```

Open [localhost:8000](http://localhost:8000). Zonder mailinstellingen werkt de cursus als gast; een account maken vraagt e-mail (zie [E-mail en accounts](#e-mail-en-accounts)). Om accounts lokaal te proberen: start `npm run dev:mail` in een tweede terminal (een testmailserver die alles in de terminal toont en niets verstuurt) en gebruik de startopdracht die die server afdrukt. Je hebt als leerling geen installatie nodig: Skulpt voert de cursuscode in de browser uit. Een tekstvraag wacht op Enter; de slang reageert tijdens het bewegen op de pijltjestoetsen. Voor lokaal programmeren kun je de code kopiëren of downloaden; in de app staat een ouderhandleiding voor [Thonny](https://thonny.org/), ook voor het spel.

Een gast bewaart werk in deze browser. Met een account (bijnaam + e-mail van een ouder of verzorger) worden code, les en voortgang ook in SQLite opgeslagen. Kies op school bij het inloggen de optie voor een gedeeld apparaat en log na afloop uit. Een browserconcept is geen back-up.

## Ubuntu met Nginx Proxy Manager

Met Docker en Compose geïnstalleerd:

1. Kopieer `.env.example` naar `.env`. Zet `CK_PROXY_NETWORK` op de naam van het bestaande Docker-netwerk van NPM; laat `CK_COOKIE_SECURE=true` staan voor HTTPS. Vul ook de e-mailinstellingen in (zie hieronder). `deploy/setup.sh [--proxy-network NET] [--public-url https://…]` doet dit en de SMTP-geheimen interactief.
2. Start met `deploy/compose.sh up -d --build`. Controleer op de host: `curl -f http://127.0.0.1:8070/healthz` (pas de poort aan als `CK_PORT` is gewijzigd).
3. Maak in NPM een Proxy Host naar **`http://codekrokodil:8000`**, koppel het certificaat en zet **Force SSL** aan. Gebruik niet `localhost` als upstream: dat verwijst binnen NPM naar NPM zelf.

## E-mail en accounts

Een nieuw account bestaat uit een **bijnaam** (de identiteit in de lessen) en het **e-mailadres van een ouder of verzorger**. De ouder krijgt een link, bevestigt en **kiest zelf het wachtwoord**; vóór die bevestiging kan niemand inloggen. Zo kan niemand een account met andermans adres voorregistreren en er het wachtwoord van kennen. Het adres mag voor meerdere kinderen gelden. Een bevestigd adres is geen formele ouderlijke toestemming.

- **Bevestiging opnieuw aanvragen**: inlogpagina → “Geen bevestigingsmail gekregen?” (bijnaam + adres). De vorige link vervalt.
- **Wachtwoord vergeten**: bijnaam + adres van de ouder; bij een match komt er een link (1 uur, eenmalig). Na een reset worden alle sessies ingetrokken. Antwoorden zijn altijd gelijk, ook bij een onbekende combinatie.
- **Beveiliging**: tokens zijn 256 bit, eenmalig, verlopen (24 uur voor bevestigen/koppelen, 1 uur voor herstel) en staan alleen als SHA-256-hash in de database. Links staan in het `#`-deel en bevatten dus nooit een token in een serverlog of Referer; ze gebruiken altijd `CK_PUBLIC_URL`, nooit de `Host`-header. Mailverzending is begrensd per IP (10 per uur), per adres en per bijnaam (3 per uur). Tokens, wachtwoorden en SMTP-geheimen worden niet gelogd.
- **Niet-bevestigde accounts** hebben nooit data en verdwijnen zodra hun laatste link verlopen is; de bijnaam komt dan vrij.

### Bestaande accounts (migratie)

De databasemigratie (versie 2) voegt alleen kolommen en een `tokens`-tabel toe: bijnamen, wachtwoorden en voortgang blijven ongewijzigd en inloggen werkt direct. Accounts zonder e-mail zien een melding en kunnen onder *Mijn account → E-mail van ouder of verzorger* een adres koppelen: dat vraagt een actieve sessie én het wachtwoord van het account, en wordt pas gekoppeld nadat de ouder de mail bevestigt. Pas daarna werkt wachtwoordherstel; er is geen automatische koppeling op basis van alleen een bijnaam. Een al gekoppeld adres wordt niet stilletjes vervangen.

### Mailinstellingen

| Variabele | Betekenis |
|---|---|
| `CK_PUBLIC_URL` | Vaste publieke basis-URL, `https://` zonder pad (alleen voor localhost mag `http://`). |
| `CK_SMTP_HOST`, `CK_SMTP_PORT` | SMTP-server; poort standaard 587 (`tls`: 465). |
| `CK_SMTP_SECURITY` | `starttls` (standaard, TLS verplicht, certificaat gecontroleerd), `tls`, of `none` (alleen lokale testserver). |
| `CK_MAIL_FROM` | Afzender, bijv. `noreply@example.nl`. |
| `CK_SMTP_USER`, `CK_SMTP_PASSWORD` | Alleen in `deploy/smtp.env` (modus 600, niet in git; zie `deploy/smtp.env.example`), zonder aanhalingstekens. Compose leest dit bestand als raw `env_file` (Compose ≥ 2.30). |

Zonder geldige instellingen start de app wel, maar registreren, herstellen en koppelen geven een nette foutmelding (503) en er wordt geen account aangemaakt. Controleer de instellingen zonder iets te versturen met `deploy/compose.sh exec codekrokodil node server/mailcheck.js`; voeg `--connect` toe voor een SMTP-login (geen mail) of `--to ADRES` om bewust één testmail te sturen. Aflevering bij een echte provider is niet getest.

Het benoemde Docker-volume `codekrokodil-data` bevat de database. Maak een consistente kopie met `deploy/backup.sh [doelmap]`; bewaar back-ups buiten de server en beperk toegang ertoe. Gebruik geen `docker compose down -v` als je de voortgang wilt behouden. Voor alleen een lokale HTTP-proef zijn `CK_COOKIE_SECURE=false` en `CK_TRUST_PROXY=false` bedoeld.

## Ontwikkelen

`npm test` controleert API (incl. accountmails met een opgevangen mailer en een lokale SMTP-testserver, zonder externe verzending), lesinhoud en spelregels (gebruik ook `python3` voor de lokale spelmotor). Installeer voor de browserproeven eenmalig Chromium met `npx playwright-core install chromium` en draai `npm run test:e2e`. De suite gebruikt een eigen tijdelijke database en vrije poort.

Het [onderzoek](specs/001-pythonexpeditie/research.md), de [acceptatiescenario's](specs/001-pythonexpeditie/spec.md) en het [plan](specs/001-pythonexpeditie/plan.md) staan bij elkaar. De projectafspraken en workflows staan in `.specify/`; voor Copilot zijn de Spec Kit-skills meegeleverd. Technische verificatie vervangt geen lespilot: laat vóór brede inzet kinderen uit groep 6, 7 en 8 een wijziging voorspellen en zelfstandig een hint toepassen.
