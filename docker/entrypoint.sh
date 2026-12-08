#!/bin/sh
set -e

DATA_DIR="$(dirname "${DB_PATH:-/data/hphisto.db}")"
mkdir -p "$DATA_DIR/uploads"

if [ "$(id -u)" = "0" ]; then
  chown -R node:node "$DATA_DIR" 2>/dev/null || true
  exec su-exec node "$@"
fi

exec "$@"
