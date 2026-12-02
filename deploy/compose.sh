#!/usr/bin/env bash
# Draait docker compose voor CodeKrokodil. Laadt docker-compose.npm.yml automatisch als
# CK_PROXY_NETWORK in .env (of in de omgeving) is gezet.
# Gebruik: deploy/compose.sh up -d --build | ps | logs -f | down
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${CK_ENV_FILE:-$ROOT/.env}"

files=(-f "$ROOT/docker-compose.yml")
env_args=()
network="${CK_PROXY_NETWORK:-}"
if [ -f "$ENV_FILE" ]; then
  env_args=(--env-file "$ENV_FILE")
  if [ -z "$network" ]; then
    network="$(grep -E '^CK_PROXY_NETWORK=.+' "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
  fi
fi
if [ -n "$network" ]; then
  export CK_PROXY_NETWORK="$network"
  files+=(-f "$ROOT/docker-compose.npm.yml")
fi

# Geheimen (SMTP-gebruiker/-wachtwoord) staan buiten .env, zodat ze nooit door compose worden geïnterpoleerd.
export CK_SMTP_ENV_FILE="${CK_SMTP_ENV_FILE:-$ROOT/deploy/smtp.env}"

exec docker compose ${env_args[@]+"${env_args[@]}"} "${files[@]}" "$@"
