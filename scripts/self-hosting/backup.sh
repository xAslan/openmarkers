#!/bin/sh
# Encrypted database + private authentication/attachment backup. Requires age.
set -eu
umask 077
: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to your age public recipient key}"
command -v age >/dev/null
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$ROOT"
CONFIGURED_STORE=$(docker compose config --environment | sed -n 's/^HEALTH_DATA_DIR=//p')
STORE=${HEALTH_DATA_DIR:-${CONFIGURED_STORE:-$HOME/HealthData/openmarkers}}
DEST=${BACKUP_DIR:-$STORE/backups}
mkdir -p "$DEST"
WORK=$(mktemp -d "$DEST/.backup.XXXXXX")
trap 'rm -rf "$WORK"' EXIT HUP INT TERM
# Capture a consistent database snapshot; pause writes for a coordinated backup.
docker compose stop app
trap 'docker compose start app >/dev/null; rm -rf "$WORK"' EXIT HUP INT TERM
docker compose exec -T db pg_dump -U openmarkers -d openmarkers -Fc > "$WORK/database.dump"
docker compose run --rm --no-deps --user 0 --entrypoint tar app -C /health-data -czf - . > "$WORK/private.tar.gz"
OUT="$DEST/openmarkers-$(date -u +%Y%m%dT%H%M%SZ).tar.age"
tar -C "$WORK" -cf "$WORK/backup.tar" database.dump private.tar.gz
age -r "$AGE_RECIPIENT" -o "$OUT" "$WORK/backup.tar"
printf '%s\n' "$OUT"
