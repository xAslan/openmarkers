# Self-hosting OpenMarkers

## Start locally

Requirements: Docker Desktop or Docker Engine with Compose v2. No hosted auth,
paid API, or cloud service is required. From the repository directory:

```sh
docker compose up -d --build
```

Open http://localhost:3000. The initial owner email defaults to `owner@localhost`.
The application generates an initial password in private storage on first boot;
read it using `docker compose exec app cat /health-data/initial-password.txt`.
Do not paste passwords or health records into GitHub issues or pull requests.
An existing account is never reset by restarting the application.

PostgreSQL and account files persist in `~/HealthData/openmarkers/` outside Git.
The application listens only on host loopback; PostgreSQL has no published port.
`docker compose down` stops containers without deleting private data.
Never use `down -v` as a backup or reset procedure.

Optional configuration goes in an ignored root `.env`:

```dotenv
HEALTH_DATA_DIR=/absolute/path/outside/the/repository
PORT=3000
CORS_ORIGIN=http://localhost:3000
LOCAL_AUTH_EMAIL=owner@localhost
# Optional first-boot password (at least 12 characters):
# LOCAL_AUTH_PASSWORD=your-unique-long-password
# Optional read-only MCP token (at least 32 random characters); unset disables:
# LOCAL_MCP_TOKEN=your-cryptographically-random-token
```

Enable the private-file commit guard in a new clone with `git config core.hooksPath .githooks`.
This is defense in depth, not a guarantee; always review staged files.

Protect `.env` with `chmod 600 .env`. Keep database passwords URL-safe if changing
POSTGRES_PASSWORD. The default database password is only for the unexposed local
Compose network. Do not publish these containers to a shared network.

## Development and checks

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
```

Open http://localhost:5173 for Vite hot reload. Bun watches the API. Stop the
development stack before switching back to production. The same private database
is used; automated integration tests must use a separate synthetic database.

With Bun 1.3.10 installed locally: `bun install --frozen-lockfile`, `bun run lint`,
`bun test packages/db/src/ packages/web/src/`, `bunx tsc --noEmit -p packages/web/tsconfig.client.json`, and `bun run build`. Alternatively use the Bun Docker
image with a repository bind mount. Do not mix Linux and macOS node_modules.

## Import formats

The local import screen detects history JSON (arrays of five fields), provider JSON
(arrays of result objects), native OpenMarkers exports (an object with categories),
and CSV files. Mixed array/object rows are rejected instead of guessing a format.
Every format goes through the same validation preview and explicit confirmation.
Keep original files outside the repository and verify extracted values against reports.

## Migrations and upgrades

Do not use `db:push` on the persistent self-hosted database: it bypasses migration
history. `db:push` refuses to run unless `ALLOW_SCHEMA_PUSH=1` is explicitly set
for a disposable schema experiment.
Startup runs versioned Drizzle migrations and synchronizes the biomarker registry.
Back up before every upgrade. Fetch upstream, review changes and migrations, build,
then run `docker compose up -d --build`. Verify `docker compose ps` and the dashboard.
Database migrations are not automatically reversed by checking out older code;
restore the matching backup when rolling back an incompatible schema change.

## Encrypted backup and restore

Install `age` and generate an identity using `age-keygen`; keep the private identity
in a separate secure location. Use only the public recipient for backups:

```sh
AGE_RECIPIENT=age1... sh scripts/self-hosting/backup.sh
```

The script stops the app while taking a consistent database and private-file backup,
then restarts it. Files placed under the app private directory (including its
`source/` subdirectory) are included; source files kept elsewhere must be copied there
or backed up separately. The encrypted archive goes to the private backups directory. Keep
an offline copy and the matching identity. Temporary plaintext exists only in the
private backup directory during the operation. PostgreSQL storage itself is not
application-encrypted; use operating-system disk encryption for data at rest.

Restore replaces local data. Make a fresh backup first, then:

```sh
AGE_IDENTITY=/secure/identity.txt CONFIRM_RESTORE=replace-local-data \
  sh scripts/self-hosting/restore.sh /private/path/backup.tar.age
```

## External dependencies and privacy

Docker pulls Bun, Alpine and PostgreSQL images; dependency installation downloads
packages. These operations do not require health data. Build telemetry is disabled.
Local mode disables hosted authentication, billing, cloud AI extraction, analytics
and public-profile endpoints. Hosted SDK packages remain for upstream compatibility.
Local MCP is disabled without an explicitly configured token. This milestone exposes
read-only MCP tools in both local and hosted modes; reviewed MCP mutations remain
roadmap work.
Remote sharing is not enabled. Existing links to upstream documentation/GitHub open
only on user action. Never upload lab reports to public issue trackers.

## Licensing and current limitations

No top-level LICENSE exists at the inspected upstream revision. No new upstream
license has been inferred. Report-match status confirms transcription against a
supplied document; it does not establish clinical validation or resolve disputed
source units. Converted numbers retain eight significant digits to avoid destructive
rounding; original reported strings remain available alongside them.
See ROADMAP.md for unfinished features; the roadmap is not a completion claim.

## Verification scope

The full upstream server TypeScript project currently exhausts the compiler heap in
MCP SDK/Zod generic comparisons. The separate client and database projects are strictly typechecked in CI; MCP
privacy and discovery are covered by runtime tests. Do not treat a client typecheck
as a successful full-server typecheck.

## Local account recovery

Stop the app, securely remove the private `local-auth.json` and `initial-password.txt`
files, set a new `LOCAL_AUTH_PASSWORD` if desired, then restart. This changes the
local account password without deleting laboratory data. Restart invalidates sessions.
Keep the backup identity separately from backup archives; losing it prevents decryption.
