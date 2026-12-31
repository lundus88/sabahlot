# SabahLot P0.4 — GIS to Cloudflare snapshot + quota protection

2026-12-31; Draft PR #86; local base 881aecc, GitHub base a2d3860 (identical tree 52583456c6bccbfaf43c4a2283694856d66391f3). Owner approved commit/push to existing draft and isolated Cloudflare Preview Free only. Production remains HOLD.

## Files / behavior
- Cloudflare geometry handoff in the isolated account panel: selection of a saved anonymous device GIS lot, explicit synthetic-only confirmation, allowlisted label and coordinates. No names, title numbers, parties, points, documents, notes, source local IDs, or authentication credentials sent. A snapshot is distinct from the original lot and does not imply full bidirectional sync.
- Owner-scoped single pending operation stored on device; stable UUID and mutation ID; Web Locks serializes concurrent tabs; authenticated session checked before enqueue/send; server independently validates cookie and scope. No automatic transmission. Queue preserved after lost/invalid receipt, timeout, conflict, account change or hide; exact receipt required before clearing. Queue is not encrypted and must not contain real client data. It cannot queue new authenticated items while completely offline; saved GIS work stays local. Existing pending items can retry after connectivity and same-account login return. There is no automatic merge, update or deletion of GIS records.
- Pages invocation routes: cloud preview invokes Functions only for /api/v1/*; local-first profile excludes all invocation; static resources bypass Functions. Official Cloudflare docs: https://developers.cloudflare.com/pages/functions/routing/ and https://developers.cloudflare.com/pages/functions/pricing/.
- Synthetic browser UI CI test exercises selected GIS record, persistent lost-receipt retry after reload and verifies source record unchanged. This new test is not locally executed because usable local Chromium is absent; GitHub standard public runner must validate it. It is NOT physical Android or live OAuth/D1.

## Verified locally
- 31/31 TypeScript QA suites, including 21/21 outbox assertions (projection/sensitive fields, queue ownership, expiry/stale tab, concurrent locks, idempotency, offline/lost receipt, wrong receipt/conflict, storage errors).
- 17/17 SQLite D1 store and 36/36 synthetic API/OIDC security regression.
- TypeScript PASS, ESLint 0 errors (33 existing warnings), default Next build PASS with placeholder public Supabase configuration.
- Final two static builds + 7 policy QA groups per profile PASS (78 files, local-first 7,985,938 bytes; cloud 7,985,931 bytes). Route-lint and syntax check completed.
- Actual Cloudflare dashboard redirected to sign-in. No authenticated Cloudflare account, billing settings, D1 binding or provider credentials verified. No remote migration, deployment, payment, policy or DNS change made.

## Isolated live validation sequence (not authorized for Production)
1. Sign in to the real Cloudflare account, inspect Workers plan and remaining D1/Pages/Turnstile quotas; stop if Free cannot be assured. Use separate project and D1 database only, no existing databases or customer data.
2. Configure a new dedicated Pages preview project on its own pages.dev hostname (suggested name sabahlot-isolated-preview, availability not established), only the draft branch; no sabahlot.com/custom domain. Git-connected build command from repository root: `node scripts/ai/build-local-first-pages.mjs ./cloudflare-dist cloudflare-preview`; output directory `cloudflare-dist`. Do not enable deployment from main. Functions are rooted in /functions. Enable fail-closed at quota exhaustion.
3. Apply only the two checked-in migrations to a new, explicitly isolated D1 test DB after confirming its name and scope; bind as DB. No remote database operations yet. Configure exact pages.dev origin, isolated flag, preview-only Google OAuth OAuth2 authorization code callback and Turnstile, hashed allowlist of verified synthetic Google subjects; store provider secrets in Cloudflare secret UI, never in source/chat. Do not bypass the allowlist, verification or CSRF.
4. Confirm actual unauthenticated/stale/wrong-origin/other-account rejection, create/read/update/delete and repeated lost-receipt snapshots with synthetic data; verify static assets bypass Functions and no paid usage.
5. On Lundus's physical Android Chrome, open isolated HTTPS preview (not yet available): open map, save synthetic lot, return to account panel, queue, simulate network loss, retry, reload, export and confirm readable document, switch accounts, verify no data crossover. Record device/browser version and screenshots/observations. No claim of Android acceptance without actual execution.

Remaining: actual provider and device access, full GIS bidirectional synchronization, documents/attachments, parties, field points, listings, admin, existing data migration and independent live security review. Cloudflare Free caps and existing domain renewal mean no guarantee of unlimited cost-free operation.

**Decision: CHANGES REQUIRED / DRAFT ONLY. Production HOLD.**
