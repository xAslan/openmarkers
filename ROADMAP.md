# Personal self-hosted OpenMarkers roadmap

## Phase 1 — Local hosting (implemented)

- Retain Bun, React, Recharts, PostgreSQL and Drizzle.
- Local owner authentication; hosted authentication explicitly optional.
- Compose startup, migrations, registry sync, readiness and persistent private storage.
- Disable public access, telemetry, cloud extraction and billing in local mode.
- Backup/restore and development instructions; tests, build, visual verification.

## Phase 2 — Historical imports (implemented; verification tracked per source)

- Preview history arrays, provider result objects, CSV and native OpenMarkers JSON before applying.
- Preserve reported values, units, dates and laboratory reference ranges.
- Detect unmatched biomarkers, ambiguous aliases, duplicates and conflicts.
- Idempotent transactional apply with provenance; synthetic automated tests.
- Provider observation imports preserve source codes/identifiers and source-specific measurements.
- Offline ZIP inspected without execution: useful filtering, manual corrections, and print concepts; preserve actual upstream UI instead of applying standalone HTML patch.
- Historical data imported locally; exact source-row preservation and duplicate replay verified.
- Supplied-report comparisons recorded without changing source values; unresolved unit mismatches remain explicit.
- Source comparisons are not clinical validation; unprovided original reports remain unverified.

## Phase 3 — Clinical usability (planned)

- Separate personal targets from laboratory ranges and clinical thresholds.
- Intervention timeline and before/after comparisons labelled as associations.
- DEXA and body-composition records with protected original attachments.
- Complete CSV export and doctor PDF reports with selected data, source provenance and current interventions.
- Favorites, retest scheduling and accessibility/mobile refinements.

## Phase 4 — Optional extensions (planned)

- Selected-data sharing with expiry, passwords, revocation and access logs.
- Read-only MCP; reviewed writes and additional analytical tools.
- Explicitly configured local model endpoint; no automatic external AI transmission.
- Wearables/FHIR adapter boundaries without mandatory integrations.

## Delivery constraints

Private data, credentials, reports and backups must never enter Git.
Upstream HEAD at inspection: c15701cb85922ecbbb6ce067addbf7d5f284c99f.
No top-level LICENSE was present at that revision; licensing remains unverified.
Do not assign an upstream license or represent this fork as newly licensed.
