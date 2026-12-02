#!/usr/bin/env bash
# Eerste installatie op Ubuntu 22.04/24.04: installeert Docker Engine + Compose-plugin (indien nodig),
# maakt .env aan en start CodeKrokodil.
# Gebruik: deploy/setup.sh [--proxy-network NPM_NETWERK] [--public-url https://codekrokodil.example.nl]
# Vraagt (bij een terminal) het SMTP-wachtwoord zonder het te tonen en bewaart het in deploy/smtp.env (modus 600).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

network=""
public_url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --proxy-network) network="${2:?netwerknaam ontbreekt}"; shift 2 ;;
    --public-url) public_url="${2:?URL ontbreekt}"; shift 2 ;;
    *) echo "Onbekende optie: $1" >&2; exit 2 ;;
  esac
done

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker niet gevonden: installeren via get.docker.com (vraagt sudo)..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
  echo "Je bent toegevoegd aan de docker-groep; log opnieuw in als het volgende commando 'permission denied' geeft."
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo ".env aangemaakt uit .env.example"
fi
set_env() { # set_env SLEUTEL WAARDE: zet of vervangt een regel in .env zonder het bestand uit te voeren
  case "$2" in *$'\n'*|*$'\r'*) echo "Waarde voor $1 bevat een regeleinde." >&2; exit 2 ;; esac
  local esc
  esc="$(printf '%s' "$2" | sed -e 's/[\\&|]/\\&/g')"
  if grep -q "^$1=" .env; then
    sed -i.bak "s|^$1=.*|$1=$esc|" .env && rm -f .env.bak
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}
get_env() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- || true; }

if [ -n "$network" ]; then set_env CK_PROXY_NETWORK "$network"; fi
if [ -n "$public_url" ]; then
  [[ "$public_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/?$ ]] || { echo "--public-url moet https://domein zijn, zonder pad." >&2; exit 2; }
  set_env CK_PUBLIC_URL "${public_url%/}"
fi

# SMTP-gebruiker en -wachtwoord: apart bestand, modus 600, nooit getoond of gelogd.
SMTP_ENV="${CK_SMTP_ENV_FILE:-$ROOT/deploy/smtp.env}"
if [ ! -f "$SMTP_ENV" ] && [ -t 0 ]; then
  read -r -p "SMTP-gebruikersnaam (volledig e-mailadres, leeg = later zelf instellen): " smtp_user || true
  if [ -n "$smtp_user" ]; then
    read -r -s -p "SMTP-wachtwoord (wordt niet getoond): " smtp_pass || true; echo
    case "$smtp_user$smtp_pass" in *$'\n'*|*$'\r'*) echo "Regeleinden worden niet ondersteund." >&2; exit 2 ;; esac
    ( umask 077; printf 'CK_SMTP_USER=%s\nCK_SMTP_PASSWORD=%s\n' "$smtp_user" "$smtp_pass" > "$SMTP_ENV" )
    unset smtp_pass
    echo "$SMTP_ENV aangemaakt (modus 600)."
  fi
fi

for key in CK_PUBLIC_URL CK_SMTP_HOST CK_MAIL_FROM; do
  value="$(get_env "$key")"
  case "$value" in ""|*example.nl*) echo "LET OP: zet $key in .env op je echte waarde; zonder e-mail kunnen geen accounts worden gemaakt." ;; esac
done
[ -f "$SMTP_ENV" ] || echo "LET OP: $SMTP_ENV ontbreekt (SMTP-gebruiker/-wachtwoord); zie deploy/smtp.env.example."

deploy/compose.sh up -d --build
deploy/compose.sh ps
echo "Mailcontrole (verstuurt niets): deploy/compose.sh exec codekrokodil node server/mailcheck.js --connect"
echo
echo "Klaar. Test lokaal: curl http://127.0.0.1:\$(grep -E '^CK_PORT=' .env | cut -d= -f2)/healthz"
echo "NPM: Proxy Host -> http://codekrokodil:8000 (netwerk: ${network:-niet gekoppeld, gebruik host-poort}), SSL + Force SSL aan."
