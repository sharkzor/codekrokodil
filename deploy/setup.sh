#!/usr/bin/env bash
# Eerste installatie op Ubuntu 22.04/24.04: installeert Docker Engine + Compose-plugin (indien nodig),
# maakt .env aan en start CodeKrokodil.
# Gebruik: deploy/setup.sh [--proxy-network NPM_NETWERK]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

network=""
while [ $# -gt 0 ]; do
  case "$1" in
    --proxy-network) network="${2:?netwerknaam ontbreekt}"; shift 2 ;;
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
if [ -n "$network" ]; then
  if grep -q '^CK_PROXY_NETWORK=' .env; then
    sed -i.bak "s|^CK_PROXY_NETWORK=.*|CK_PROXY_NETWORK=$network|" .env && rm -f .env.bak
  else
    echo "CK_PROXY_NETWORK=$network" >> .env
  fi
fi

deploy/compose.sh up -d --build
deploy/compose.sh ps
echo
echo "Klaar. Test lokaal: curl http://127.0.0.1:\$(grep -E '^CK_PORT=' .env | cut -d= -f2)/healthz"
echo "NPM: Proxy Host -> http://codekrokodil:8000 (netwerk: ${network:-niet gekoppeld, gebruik host-poort}), SSL + Force SSL aan."
