# SabahLot P0.1–P0.3 — Local-First & Cloudflare Draft PR

Date: 2026-12-31. Base: main at db12a3fc512daffdddf881bfe709ab29e09de12c.
Branch: sprint-foundation-local-first-cloudflare. Isolated preview only.

## Repository state and files

The local-first profile retains local plotting/planning, the existing GIS and local lot record model, local document preparation/export and field tools, with legacy cloud entry points disabled. The original main runtime remains intact. The new explicit cloudflare-preview profile enables a separate account & geometry control panel on /local-first/; it deliberately does not copy anonymous or legacy account work, documents, personal data or attachments to the network. Its API is implemented as a Pages Function and uses two local D1-compatible migrations. Neither migration has been applied to any remote database.

- Build: isolated static export; routes /auth, /admin, /listings, /listing-partners redirect to the notice. No implicit fallback to Supabase, no API or dynamic data cached. Geography reference layer restricted to interactive OSM; no unauthorized bulk offline downloads.
- Cloud API: Google OIDC authorization code + PKCE S256, nonce, one-time browser-bound state, verified RSA signature, issuer/audience/time and allowlist. Turnstile challenge site/action verified before OAuth writes. Opaque secure HttpOnly cookie, hashed token, expiry, revocation. Explicit isolated HTTPS Pages origin, no CORS, bounded JSON body, no-store, generic errors. Authenticated CRUD requires server-derived session scope to reject stale account tabs; SQL owner comes solely from verified auth. Revisions, stable mutation IDs, tombstones and strict geometry fields protect writes. No roles or user-provided owner accepted.
- CI: dedicated standard public GitHub-hosted runner workflow; synthetic SQL + OIDC tests, static exports and Chromium mobile-viewport regression. No deployments, real credentials, paid runner, account provisioning or remote database changes.

## Verification

- Existing TS QA suites: 30/30 PASS, equivalent per-file compile/run of the repository PowerShell runner (PowerShell unavailable).
- D1 repository logic: 17/17 PASS using local SQLite.
- Preview HTTP/OIDC security: 36/36 PASS using synthetic signed tokens and SQLite D1 adapter. These are not live Google/D1/Turnstile tests.
- Static builds: final post-hardening builds both passed (77 files each; 7,969,988 bytes local-first and 7,969,993 bytes cloudflare-preview). Generated cache-policy VM checks passed six groups per profile.
- Final TypeScript PASS; final ESLint PASS (0 errors, 33 warnings); CI repeats. Regular legacy Next build using the required default Turbopack command passed with placeholder public config; optional Webpack check exposed an existing named page export incompatibility.
- Physical Android and real Chrome: not established here. Local Chromium launcher has no usable browser binary; no adb/emulator. CI mobile viewport is not an Android hardware test. CI is a required check, not claimed successful before a result is observed.

## Migration parity / missing release gates

| PRD / module | Draft status |
|---|---|
| Plot and plan (GIS, local calculations, local lot data, field tools) | Local profile source retained; regression QA passed, physical-device workflow pending |
| Save/load anonymous device | Local profile; no remote calls; local namespace and backup warnings |
| Cloud geometry CRUD | API + explicitly isolated synthetic control panel; not integrated with the main GIS local record or offline outbox |
| Authentication | Synthetic OIDC tests pass; actual isolated provider credentials, callback, Turnstile, D1 binding, browser session test not configured |
| Prepare documents / output | Existing local code retained; attachment bytes not persisted in preview, actual PDF/Android acceptance pending |
| Parties, manual points, document metadata and storage | Remaining migration to owner-scoped D1 + safe storage; no real customer data allowed |
| Listings / professional service / admin / feedback | Not fully ported; legacy cloud routes disabled; independent authorization and workflow parity required |
| Existing Supabase users/data | No export or copy; mapping ownership, consent, data validation, provider identity linkage, backup and recovery required |
| Offline maps / satellite | Interactive OSM only; provider licensing and quota must be independently resolved; no bulk tile cache |

## Cost and security gate

No subscription, billing change, deploy, merge, remote migration, or live account/data operation initiated. The selected public standard CI runner and intended Cloudflare Free profile avoid a paid plan; free-tier limits, billing settings and actual traffic must be checked before any authorized provisioning. An existing custom domain may still require separate renewal. All newly introduced server functionality is fail-closed without explicitly configured isolated environment and credentials. No claim of equivalent Supabase user authentication or complete all-module migration is made.

**Decision: CHANGES REQUIRED / DRAFT ONLY. Production HOLD.** Do not merge or deploy; complete live isolated authentication, feature/data parity, independent security review, real Android acceptance and quota verification first.
