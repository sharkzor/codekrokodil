# CodeKrokodil

Een Nederlandstalige Python-cursus voor nieuwsgierige kinderen uit groep 6–8. In 13 lessen groeit een eerste `print()` uit tot een speelbare Snake. Kinderen voorspellen wat voorbeeldcode doet, voeren die uit, veranderen een regel en krijgen bij de controle een gerichte hint. De spellogica wordt met vaste situaties gecontroleerd: je hoeft niet goed te zijn in Snake om goed te kunnen programmeren.

## Proberen op je eigen computer

Met Node.js 24 of hoger:

```sh
npm ci
HOST=127.0.0.1 CK_COOKIE_SECURE=false npm start
```

Open [localhost:8000](http://localhost:8000). Je hebt als leerling geen installatie nodig: Skulpt voert de cursuscode in de browser uit. Een tekstvraag wacht op Enter; de slang reageert tijdens het bewegen op de pijltjestoetsen. Voor lokaal programmeren kun je de code kopiëren of downloaden; in de app staat een ouderhandleiding voor [Thonny](https://thonny.org/), ook voor het spel.

Een gast bewaart werk in deze browser. Met een alias en wachtwoord worden code, les en voortgang ook in SQLite opgeslagen. Kies op school bij het inloggen de optie voor een gedeeld apparaat en log na afloop uit. Een browserconcept is geen back-up.

## Ubuntu met Nginx Proxy Manager

Met Docker en Compose geïnstalleerd:

1. Kopieer `.env.example` naar `.env`. Zet `CK_PROXY_NETWORK` op de naam van het bestaande Docker-netwerk van NPM; laat `CK_COOKIE_SECURE=true` staan voor HTTPS.
2. Start met `deploy/compose.sh up -d --build`. Controleer op de host: `curl -f http://127.0.0.1:8070/healthz` (pas de poort aan als `CK_PORT` is gewijzigd).
3. Maak in NPM een Proxy Host naar **`http://codekrokodil:8000`**, koppel het certificaat en zet **Force SSL** aan. Gebruik niet `localhost` als upstream: dat verwijst binnen NPM naar NPM zelf.

Het benoemde Docker-volume `codekrokodil-data` bevat de database. Maak een consistente kopie met `deploy/backup.sh [doelmap]`; bewaar back-ups buiten de server en beperk toegang ertoe. Gebruik geen `docker compose down -v` als je de voortgang wilt behouden. Voor alleen een lokale HTTP-proef zijn `CK_COOKIE_SECURE=false` en `CK_TRUST_PROXY=false` bedoeld.

## Ontwikkelen

`npm test` controleert API, lesinhoud en spelregels (gebruik ook `python3` voor de lokale spelmotor). Installeer voor de browserproeven eenmalig Chromium met `npx playwright-core install chromium` en draai `npm run test:e2e`. De suite gebruikt een eigen tijdelijke database en vrije poort.

Het [onderzoek](specs/001-pythonexpeditie/research.md), de [acceptatiescenario's](specs/001-pythonexpeditie/spec.md) en het [plan](specs/001-pythonexpeditie/plan.md) staan bij elkaar. De projectafspraken en workflows staan in `.specify/`; voor Copilot zijn de Spec Kit-skills meegeleverd. Technische verificatie vervangt geen lespilot: laat vóór brede inzet kinderen uit groep 6, 7 en 8 een wijziging voorspellen en zelfstandig een hint toepassen.
