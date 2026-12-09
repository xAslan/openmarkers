#!/bin/sh
# Explicitly replaces the selected Compose project's database and private files.
set -eu
umask 077
: "${AGE_IDENTITY:?Set AGE_IDENTITY to the path of your private age identity}"
: "${CONFIRM_RESTORE:?Set CONFIRM_RESTORE=replace-local-data after making a backup}"
[ "$CONFIRM_RESTORE" = replace-local-data ] || exit 1
[ "$#" -eq 1 ] || { echo 'Usage: restore.sh backup.tar.age' >&2; exit 1; }
command -v age >/dev/null
ARCHIVE=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$ROOT"
CONFIGURED_STORE=$(docker compose config --environment | sed -n 's/^HEALTH_DATA_DIR=//p')
STORE=${HEALTH_DATA_DIR:-${CONFIGURED_STORE:-$HOME/HealthData/openmarkers}}
mkdir -p "$STORE/backups"
WORK=$(mktemp -d "$STORE/backups/.restore.XXXXXX")
STOPPED=no
cleanup() {
  rm -rf "$WORK"
  if [ "$STOPPED" = yes ]; then
    echo 'Restore did not finish. The app remains stopped; fix the error and retry restore before starting it.' >&2
  fi
}
trap cleanup EXIT HUP INT TERM
age -d -i "$AGE_IDENTITY" -o "$WORK/backup.tar" "$ARCHIVE"
tar -C "$WORK" -xf "$WORK/backup.tar" database.dump private.tar.gz
tar -tzf "$WORK/private.tar.gz" >/dev/null
docker compose stop app
STOPPED=yes
docker compose up -d --wait db
docker compose run --rm --no-deps storage-init
# Recreate instead of --clean: newer schema objects must not survive an older backup.
docker compose exec -T db dropdb -U openmarkers --force --if-exists openmarkers
docker compose exec -T db createdb -U openmarkers openmarkers
docker compose exec -T db pg_restore -U openmarkers -d openmarkers --single-transaction < "$WORK/database.dump"
docker compose run --rm -T --no-deps --user 0 --entrypoint sh app -c '
  set -eu
  find /health-data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
  tar -C /health-data -xzf -
  chown -R 1001:1001 /health-data
  chmod 700 /health-data
' < "$WORK/private.tar.gz"
docker compose up -d --wait app
STOPPED=no
