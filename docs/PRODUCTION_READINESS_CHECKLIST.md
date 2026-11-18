# Production readiness checklist

✅ done and verified · 🟨 done, not verified in a real environment · ⬜ to do · 🟥 owner decision

## Before the first production deploy

| | Item | Notes |
|---|---|---|
| ✅ | Automated tests pass | 117 unit, 186 e2e; CI runs them on every push |
| ✅ | Typecheck, lint, format | Backend and frontend; CI |
| ✅ | Tenant isolation proven | 19 e2e tests incl. DB-level checks |
| ✅ | Config validated at boot | Refuses missing secrets, wildcard CORS, RLS-bypassing role in production |
| 🟨 | Docker images | Multi-stage, non-root, healthchecks; built in CI, not run locally |
| 🟨 | Compose deployment | `docker-compose.yml`, `deploy.env.example` |
| ✅ | Backups | `backup.sh`: verified dump, retention; round-trip tested |
| ✅ | Restore | `restore.sh`: empty target only, re-applies grants; RLS policies and triggers restored |
| ⬜ | Schedule backups and copy them off the host | cron / systemd timer; test a restore monthly |
| ✅ | Health checks | `/api/v1/health` (liveness), `/api/v1/health/ready` (DB) |
| ✅ | Graceful shutdown | SIGTERM closes the server and pool |
| ✅ | Request ids in logs and error bodies | `X-Request-Id` |
| ⬜ | Error tracking / log shipping | e.g. Sentry and a log store |
| ⬜ | HTTPS termination | Reverse proxy or load balancer in front of `api` and `web`; `COOKIE_SECURE` on (default in production) |
| ⬜ | Resend domain verified and webhook secret set | Delivery status needs `RESEND_WEBHOOK_SECRET` |
| ⬜ | Content-Security-Policy | `Frontend/nginx.conf` |
| ⬜ | MFA for admins | Recommended |
| ⬜ | Browser click-through of every screen | [FRONTEND_ROUTE_AUDIT.md](FRONTEND_ROUTE_AUDIT.md) is the checklist |
| 🟥 | Business-rule decisions D1–D5, D8 | [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md) |

## Every release

1. CI green on the commit.
2. **Backup** the database (`backup.sh`) and keep the file name.
3. `docker compose --env-file deploy.env up -d --build`. `migrate` runs first; the API starts only if it succeeded.
4. Check `/api/v1/health/ready`, sign in, open the Dashboard and the Inventory stock card.

## Rollback

- **Application only (no new migration in the release):** redeploy the previous image tag / commit: `git checkout <previous> && docker compose --env-file deploy.env up -d --build`.
- **Release included a migration:** migrations are forward-only. Either
  1. roll forward with a fix (preferred), or
  2. restore the pre-release backup into a **new** database (`restore.sh`), point `DATABASE_URL` at it, and deploy the previous version. Data written after the backup is lost; export it first if needed.

## Recovery

| Situation | Action |
|---|---|
| API won't start | `docker compose logs api`. Config errors list each missing or invalid variable. |
| `/health/ready` is 503 | Database unreachable: `docker compose ps db`, `logs db`, disk space. |
| A user reports an error | Server errors end with "(reference xxxxxxxx)" — the start of the request id. Search the API logs for `req=xxxxxxxx`. |
| Stock looks wrong | Inventory shows items that don't reconcile; open the stock card to see every movement; record a count with a reason. |
| Data corrupted or deleted | Restore the latest good backup into a new database (`restore.sh`), compare, then switch `DATABASE_URL`. |
