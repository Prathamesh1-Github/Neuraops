# Security audit

Scope: the API, the database layer, the web app and the deployment files on `audit/production-readiness`. Evidence is the code plus the automated tests named below (they run against PostgreSQL with row-level security on).

## Verified controls

| Area | Control | Evidence |
|---|---|---|
| Passwords | Argon2id (OWASP: 19 MiB, t=2); 10+ characters with three character classes or 16+; common and email-derived passwords refused | `secrets.ts`; `auth.e2e` |
| Sign-in | Same answer for wrong password, unknown email and wrong portal; equal timing (dummy hash); paused after 5 failures | `auth.e2e` |
| Sessions | Access token kept **in memory only** in the web app (never localStorage; `Frontend/src/lib/api.ts`). Short-lived HS256 access token with issuer check; rotating refresh token in an httpOnly cookie with CSRF header; reuse of a rotated token revokes the whole session family; token version revokes all sessions on password change, deactivation or suspension | `auth.e2e` (sessions block) |
| One-time links | Only SHA-256 hashes stored; single use; expiry; failed emails with links are never blindly re-sent | `auth.e2e`, `onboarding.e2e` |
| Authorisation | One global guard, **deny by default**; session rebuilt from the DB on each request; company status, module entitlement, dependency and permission checked; a unit test fails if any route lacks a policy | `access.guard.ts`, `route-coverage.spec.ts`, `onboarding.e2e` |
| Tenant isolation | 4 layers: app-level `company_id` filter, transaction-local `app.company_id`, **forced** row-level security, composite `(company_id, id)` FKs plus same-company triggers. API refuses to start in production under a role that bypasses RLS | `tenancy-isolation.e2e` (cross-company read/write/delete attempts) |
| New table | `stock_movements`: forced RLS, append-only trigger, API role limited to SELECT/INSERT | `stock-ledger.e2e` (owner can't update/delete); migration checked on a data copy |
| Raw SQL | Parameterised (`Prisma.sql`/tagged templates); the new numbering query also filters `company_id` explicitly | `numbering.ts` |
| Privilege escalation | Nobody can grant permissions they don't hold; no self role change or self deactivation; last Company Admin and last Super Admin protected | `onboarding.e2e` |
| Super Admin | No route reaches company operational data | `onboarding.e2e` "company detail never includes operational data" |
| Audit | Append-only (trigger) for platform, company and ERP events; secrets scrubbed from metadata | `audit.service.ts`, `integrity.e2e` |
| HTTP | Helmet headers; CORS limited to configured origins (no `*` with credentials); 1 MB body limit; rate limiting (stricter on auth routes); Swagger off in production by default | `platform.e2e` |
| Request ids | `X-Request-Id` accepted only if it matches `[A-Za-z0-9._-]{8,64}`, otherwise replaced (no header or log injection) | `platform.e2e` |
| Webhooks | Resend (Svix) signature verified; each event processed once | `onboarding.e2e` |
| Exports | CSV cells that start with `= + - @` are neutralised (formula injection) | `intelligence.spec` |
| Secrets | `.env`, `deploy.env`, dumps and dev mailbox git-ignored; nothing sensitive tracked; config validated at boot | `git ls-files` check |
| Containers | API runs as `node` (non-root); web on unprivileged nginx; security headers in nginx | `Dockerfile`s |
| Dependencies | Backend production deps: 0 advisories. Frontend: 20 → 3 moderate (build tooling only) | `npm audit --omit=dev`, commit `3ce2fc8` |

## Findings and status

| # | Finding | Severity | Status |
|---|---|---|---|
| S1 | Concurrent company status changes could both pass the transition check | Low | Fixed (R16) |
| S2 | UI offered actions the API refuses (no data exposure; the API enforced it) | Low | Fixed (R20) |
| S3 | Frontend dependency advisories incl. XSS in DOMPurify and React Router | High | Fixed (R26 / `3ce2fc8`) |
| S4 | 5xx errors not traceable to a user or company in logs | Low | Fixed (R23) |
| S5 | Database dumps and app role privileges after restore could drift from migrations | Medium | `restore.sh` re-applies the exact grants and keeps append-only tables append-only; round-trip tested |
| S6 | No multi-factor authentication | Medium | Open — recommended for Company Admins and Super Admins |
| S8 | No Content-Security-Policy on the web app | Medium | Open — add a CSP to `Frontend/nginx.conf` once asset origins are fixed |
| S9 | No external error tracker (Sentry etc.) or log shipping | Low | Open — logs go to stdout with request ids |
| S10 | 3 moderate advisories in build-time tooling | Low | Open — clears with the next Tailwind upgrade |
