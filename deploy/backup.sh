#!/usr/bin/env bash
# Back-up van de SQLite-database uit het Docker-volume (consistent, ook tijdens gebruik).
# Gebruik: deploy/backup.sh [doelmap]   (standaard ./backups)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-$ROOT/backups}"
mkdir -p "$DEST"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="codekrokodil-$STAMP.sqlite"

"$ROOT/deploy/compose.sh" exec -T codekrokodil node --disable-warning=ExperimentalWarning -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('/data/codekrokodil.sqlite');
db.exec(\"VACUUM INTO '/tmp/$OUT'\");
"
"$ROOT/deploy/compose.sh" exec -T codekrokodil cat "/tmp/$OUT" > "$DEST/$OUT"
"$ROOT/deploy/compose.sh" exec -T codekrokodil rm -f "/tmp/$OUT"
echo "Back-up: $DEST/$OUT"
