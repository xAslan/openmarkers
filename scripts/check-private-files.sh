#!/bin/sh
# Defense in depth: inspect staged paths only; never print file contents.
set -eu
blocked=$(git diff --cached --name-only --diff-filter=ACMR | awk '
  /(^|\/)(HealthData|review-artifacts|postgres|backups)(\/|$)/ ||
  /(^|\/)((history|provider-labs)\.json|local-auth\.json|initial-password\.txt)$/ ||
  /\.(pdf|zip|dump|age|sqlite|db|sql\.gz|csv)$/ ||
  /(^|\/)\.env($|\.)/ && !/\.env\.example$/ { print }
')
if [ -n "$blocked" ]; then
  printf 'Refusing to commit potentially private files:\n%s\n' "$blocked" >&2
  exit 1
fi
