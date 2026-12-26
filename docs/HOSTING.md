# Hosting: web app on Vercel, API on Render, database on Atlas

```
browser → https://<app>.vercel.app          web app
          https://<app>.vercel.app/api/…  → https://<api>.onrender.com/api/…  → MongoDB Atlas
```

The browser only talks to the Vercel address. Vercel passes `/api/*` on to Render, using the `BACKEND_URL` setting
(`Frontend/vercel.mjs`). The sign-in cookie is `SameSite=Strict`, so it would be lost if the web app called Render
directly: do not set `VITE_API_URL` to the Render address.

## 1. Atlas

- Database Access: a database user with a strong password of its own.
- Network Access: allow the API's addresses. `0.0.0.0/0` (anywhere) is the simple option and relies on the password alone.

## 2. Render

New → Blueprint → this repository and branch. `render.yaml` holds the settings; Render asks for:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the Atlas connection string, with `/neuraops` before the `?` |
| `APP_URL` | the web app address, e.g. `https://neuraops.vercel.app` (no `/` at the end) |
| `CORS_ORIGIN` | the same as `APP_URL` |
| `RESEND_API_KEY` | from resend.com |
| `RESEND_FROM_EMAIL` | an address on a domain verified in Resend; `onboarding@resend.dev` for trials (delivers only to your own Resend address) |

Check: `https://<api>.onrender.com/api/v1/health` answers `{"ok":true,…}`.

## 3. Vercel

Add New → Project → this repository. Root Directory `Frontend`; environment variable `BACKEND_URL` = the Render address.
The other settings come from `vercel.mjs`.

## 4. Afterwards

- If the Vercel address is not the one given to Render, correct `APP_URL` and `CORS_ORIGIN` on Render. While they are
  wrong, users are signed out on every page reload ("Request blocked"). Preview deployments have other addresses, so
  staying signed in works only on the address in `CORS_ORIGIN`.
- If the Render address changes, change `BACKEND_URL` on Vercel and redeploy.

## Limits

- Free Render services stop after 15 minutes without traffic; the next visit waits about a minute.
- Behind two proxies the API may see a proxy's address instead of the visitor's, so sign-in rate limits (10 a minute)
  can be shared between users, and audit logs can show the proxy's address.
