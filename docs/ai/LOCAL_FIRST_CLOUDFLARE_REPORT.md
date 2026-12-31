# SabahLot — Local-First + Cloudflare migration checkpoint

Date: 31 Dec 2026 (Malaysia). Decision: **CHANGES REQUIRED for full public production**; isolated P0.1 build and P0.2 D1 SQL prototype passed the checks below. No actual Cloudflare deployment or paid service was activated.

## Repository state
- Base `main@db12a3fc512daffdddf881bfe709ab29e09de12c` verified from cloned GitHub repository. Clean on checkout.
- Local branch `sprint-foundation-local-first-cloudflare` created; changes uncommitted. No remote branch, PR or merge. Existing default runtime unchanged. Patch is review checkpoint, not evidence of GitHub or production changes.

## Changes
- Explicit build-only `NEXT_PUBLIC_SABAHLOT_RUNTIME=local-first` profile; no missing-env auto-fallback or fake identity. Account boundary uses existing anonymous v3 namespace, preserving prior authenticated archives without importing them. Core local lot save/load does not invoke cloud APIs; saved revisions labelled local only, not synced.
- Cloud route redirects, legacy client/server constructor guard and exact-host gate checks; feedback is local only. Existing cloud routes and legacy implementations remain in source for staged migration; Supabase SDK still a build dependency, not required for Local-First runtime.
- Preview explicitly warns that attachment blobs are session-only; no durable upload claim. OSM Standard interactive reference only, suppliers without confirmed terms disabled in preview; no tile prefetch. Existing legacy map layer options untouched by default mode.
- Separate Cloudflare Pages static build script copies allowed source into temporary sibling directory, strips cloud-only routes in that copy, clears public service env variables, never deploys. Generates service worker caching only same-origin build assets and four shell routes, not user data, cross-origin map tiles, or private paths. `out/` tree is 76 files / 7,955,218 bytes; largest asset 5,399,566 bytes (<25 MiB). The compiled preview is for synthetic testing on an isolated origin only.
- D1 schema + server-only repository prototype for geometry snapshot only, with strict payload allowlist, bound parameters, owner-scoped operations, revision-check updates, retry handling and deletion tombstone. Tested with in-memory SQLite. Caller-provided verified-owner contract is NOT a replacement for real authentication; no HTTP endpoint yet, no live DB binding. No change to Supabase tables, auth data, or RLS.

## Cloud operations
- Read-only Git checkout. No remote Supabase queries, migrations, storage writes, data export, or account/settings changes.
- No Worker, D1 database, Pages site, DNS, secrets, spend limit or deployment created. No recurring charge initiated. Free plan quotas and commercial/map terms still apply. A domain renewal is not included in RM0/month target.

## Verification (executed)
| Check | Result |
|---|---|
| `npm ci` pinned existing lockfile | PASS |
| `npx tsc --noEmit` | PASS |
| `npx eslint .` | 0 errors, 33 existing warnings |
| `next build` (local-first env, no Supabase URL/key) | PASS |
| Existing and new TS QA (portable equivalent of PowerShell runner) | 30/30 PASS, re-run after GIS safety edits |
| D1 repository local SQLite tests | 17/17 PASS |
| Next server HTTP smoke | 4 public routes 200, 5 cloud-only routes 307 to notice |
| Cloudflare Pages static export (Turbopack) | PASS: 76 files, 7,955,218 bytes |
| Static artifact QA / mocked Cache API | 6 groups PASS: 42 precache entries, isolation, offline fallback, own assets, cross-origin/private non-caching, file/credential-pattern checks |
| Actual Chromium / Android browser regression | BLOCKED: Chromium executable not installed (launcher exists but target missing); not claimed as tested. |
| Live Cloudflare Workers/D1 integration + authentication | NOT RUN / not deployed |

The first static attempt using Webpack failed on an existing unsupported page export, and first Turbopack static attempt failed manifest route config. Resolved with the existing Turbopack build and temporary force-static manifest route. No dependencies changed. Next server first run errored on network interface discovery; fixed by explicit localhost bind. Browser binary missing remains unresolved.

## Remaining work / release gates
1. Integrate actual identity provider, verified session, server-side roles, CSRF/rate limits, session expiry/revocation and account lifecycle (including migration mapping of existing identities; NEVER use raw owner id from user request or import password hashes without verified secure migration path).
2. Implement Workers API and D1 module parity for land records/geometry/points/parties/documents metadata/feedback/admin/listings. Validate ownership and consent/expiry at query boundary. Validate payloads, audit logs, optimistic sync, offline recovery and idempotency, and quota enforcement. D1 SQL prototype alone is not an API or RLS substitute.
3. Durable owner-scoped IndexedDB document storage and explicit backup/export, then optional private object store with validated hard limits (R2 pay-as-you-go excess is NOT zero-cost guaranteed). No public/sensitive files in Pages or Git. Real map licensing migration (including satellite/contours and lawful offline map packages) remains separate.
4. Restore authorized access to existing DEV and data exports if any; reconcile/migrate non-destructively with backups and counts/checksums, never auto-import quarantined archives or mix owners. Production remains fenced.
5. Verify local-first real browser, Android GPS, PDF/KML/DXF, offline cold-start, A→B→A account isolation, route security, live DEV D1/Workers, negative security cases and CI before public cutover. Report measured capacity/quotas and preserve all PRD v2.1 core functions. No guaranteed 24/7 unlimited free hosting.

Decision: **CHANGES REQUIRED — public operation BLOCKED** until parity, data migration and security gates complete. P0.1 preview and P0.2 local D1 geometry repository accepted for further review only. No commit, push, merge or deployment performed.
