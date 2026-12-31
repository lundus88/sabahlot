# Sprint foundation-local-first-cloudflare (P0.1)

## Objective
Create an explicit isolated Local-First preview profile for the existing GIS engine. No live Supabase requests, no fake authenticated user, no cloud features presented as available. Preserve legacy profile with no environment flag. Prepare a static Cloudflare Pages artifact path if export validation succeeds; D1/auth/storage migration follows security review.

## Base
- main `db12a3fc512daffdddf881bfe709ab29e09de12c`
- Branch `sprint-foundation-local-first-cloudflare`, clean at start.
- Role: Foundation/Integration, single-agent sprint.

## Allowed files
`docs/ai/SPRINT_BRIEF_local-first-cloudflare.md`, `docs/ai/LOCAL_FIRST_CLOUDFLARE_REPORT.md`, `src/lib/runtime-profile.ts`, `src/lib/runtime-profile.qa.ts`, `src/lib/local-lots.ts`, `src/lib/local-lots.qa.ts`, `src/lib/land-records/feature-gate.ts`, `src/lib/supabase/{client,server}.ts`, `src/proxy.ts`, `src/components/AccountSessionBoundary.tsx`, `src/components/feedback/FeedbackModal.tsx`, `src/app/page.tsx`, `src/app/local-first/page.tsx`, `scripts/ai/build-local-first-pages.mjs`, `scripts/ai/local-first-browser.qa.mjs`.

## Forbidden files
Production configuration, `.env*`, dependency manifests/lockfile, all Supabase SQL/migrations, all unrelated files. No deploy, remote SQL, live data reads, account/billing changes, commit, push, PR or merge in this sprint.

## Security invariants
- Preview only when NEXT_PUBLIC_SABAHLOT_RUNTIME=local-first (explicit build value). Legacy remains default.
- No cloud identity spoofing; existing v3 account storage quarantine/owner switching retained; local profile opens only the anonymous namespace and never migrates old account records automatically.
- Cloud routes display unavailable status, no request to Supabase; guard client/server constructors and exact-host gates even if legacy env vars exist.
- Local saves must not be marked synced. No silently persistent sensitive file data; warn that queued attachments are not durably saved in preview. Preserve ownership and validation policies in legacy code.
- Cloudflare static preview must not contain keys, live endpoints or live data config; no deployment.

## Acceptance / tests
Run TypeScript, ESLint, Next build, existing QA suites, new runtime tests (explicit opt-in, route deny, fail-closed gates, local sync state); local browser save/reload/load with no Supabase env and no Supabase requests; local-first Pages export build if feasible. Android, auth/D1/storage, full offline cold-start, public maps licenses and public launch are not in P0.1.

## Stop conditions
Incompatibility with static export, no safe migration preserving data/identity, lint/type errors, or security regression: report evidence, do not bypass gates. Do not modify production. Never claim migration complete from this preview.

## P0.2 isolated D1 repository spike (additional explicit scope)
Allowed additions: `cloudflare/migrations/0001_lot_snapshots.sql`, `cloudflare/src/lot-store.ts`, `cloudflare/tests/lot-store.qa.mjs`. Database operations only on synthetic in-memory SQLite rows; no remote database, Worker routes, user auth, or live migration. This is a server-side repository contract for the eventual verified-session Worker, not a public API. The owner must come from a future verified server session, never a HTTP request field. Test actual SQL via local SQLite: cross-owner isolation, strict allowlist, idempotent create/update, conflict handling, deletion tombstone, invalid coordinates, oversized limits, and SQL injection. Test this separately from the UI; no wiring to actual user data before auth and review.

Additional P0.1 safety scope: `src/app/components/Map.tsx`, `src/components/documentGuide/DocumentGuideScreen.tsx`, `src/components/OfflineMapLite.tsx`. Local preview offers OSM Standard interactive viewing only; no bulk map prefetch, unverified satellite/CARTO layers, or claim of durable attachment saving. Legacy mode unchanged. This is not a replacement for the public-license map migration; do not publish it as full functionality.

P0.1 static-only offline shell: generated service worker caches only build-owned public shell/assets on the isolated Pages preview origin. No provider tile precaching, no account/admin/auth routes, no arbitrary network response caching. Build validation checks asset count/size. Real browser cold-start still requires testing.
Allowed static artifact QA: `scripts/ai/local-first-static.qa.mjs` (Node VM simulation, not a real-browser test).
