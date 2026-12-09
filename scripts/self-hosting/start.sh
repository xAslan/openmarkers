#!/bin/sh
set -eu
bun run db:migrate
bun run db:sync-biomarkers
exec bun packages/web/src/server.ts
