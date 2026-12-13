# Deploying TravelSphere

The recommended setup uses three services, all with free plans. The repository already contains their
configuration:

| Part | Service | Configured by |
| --- | --- | --- |
| Website: Public Portal + Admin Panel (`frontend/`) | **Vercel** | [`vercel.json`](../vercel.json) |
| API (`backend/`) | **Render** | [`render.yaml`](../render.yaml), [`.node-version`](../.node-version) |
| Database: PostgreSQL, **photos included** | **Neon** | the API's migrations |

```
  Visitors ──► Vercel  https://travelsphere.vercel.app          the website
                 │  /api/*  and  /uploads/*  are forwarded (rewrites in vercel.json)
                 ▼
               Render  https://travelsphere-api.onrender.com    the API ──► Neon  PostgreSQL + photos
```

Why it is built this way:

- **The browser only talks to Vercel.** Vercel forwards `/api` and `/uploads` to Render, so the sign-in cookie belongs
  to the website's own address and works in every browser. If the browser called `onrender.com` directly, Safari and
  Firefox would block that "third-party" cookie and nobody could sign in there.
- **Photos are stored in the database.** Render's free plan wipes its disk on every restart and deploy, so the API
  keeps uploaded photos in Neon (`UPLOAD_STORAGE=database`). Vercel's CDN caches them, so they still load quickly.
- **No secrets in the website.** The database connection exists only in Render's settings.

Before you start:

- The code must be in a GitHub repository, on the `main` branch. This folder is not a Git repository yet. From the
  project folder, run `git init`, `git add .` and `git commit -m "TravelSphere"`, then create an empty repository on
  GitHub and push to it. `.gitignore` already keeps out `.env` files, `node_modules`, builds and uploaded photos.
- You need free accounts on [neon.com](https://neon.com), [render.com](https://render.com) and
  [vercel.com](https://vercel.com). The easiest way to sign up for each is **Continue with GitHub**.

---

## Step 1: Database on Neon

1. In Neon, click **New project**:
   - **Name:** `TravelSphere`
   - **Postgres version:** the same as this computer's (`npm run db:status` shows it, for example 18).
   - **Region:** *AWS Asia Pacific (Singapore)*, which is the closest to the Philippines and the same region as the API.
2. Open **Connect**, turn **off** *Connection pooling*, and copy the connection string. It looks like
   `postgresql://neondb_owner:…@ep-….ap-southeast-1.aws.neon.tech/neondb?sslmode=require`. If you copy the pooled one
   by mistake, TravelSphere switches to the direct address by itself. Treat the string like a password: it opens your
   database.
3. Fill the database. Choose one of these:

   **a. Start fresh** (recommended for a new installation). This creates the tables, loads the open data (about
   70,000 records) and adds a first administrator. Allow about 20 minutes: most of it goes on downloading the
   destination photos, which Wikimedia hands out slowly.

   ```powershell
   $env:DATABASE_URL = '<the connection string>'
   $env:UPLOAD_STORAGE = 'database'   # the photos go into Neon, where the API on Render reads them
   $env:SEED_ADMIN_EMAIL = '<the administrator''s real email>'   # optional, default admin@travelsphere.local
   npm run db:migrate
   npm run db:seed
   Remove-Item Env:DATABASE_URL, Env:UPLOAD_STORAGE, Env:SEED_ADMIN_EMAIL -ErrorAction SilentlyContinue
   ```

   The administrator's password is printed **once**, so store it safely and change it after signing in. Keep the
   `UPLOAD_STORAGE` line: without it the photos are saved on this computer (as `backend/.env` says), where the API on
   Render cannot reach them. If the seed stops before the end (the computer sleeps, the window is closed), run the
   same lines again: each step skips what is already there, and only the missing photos are downloaded. If you lost
   the password, set `$env:DATABASE_URL` again and run `npm run db:admin-password`.

   **b. Copy everything from this computer.** Use this when you have already added your own content locally. It
   copies accounts, destinations, facilities, assessments, reviews, trips, map layers, guides, events, every photo,
   and the audit log, including any test activity. On this computer, add the connection string to `backend/.env`:

   ```
   CLOUD_DATABASE_URL=postgresql://neondb_owner:…@ep-….aws.neon.tech/neondb?sslmode=require
   ```

   Then, from the project folder:

   ```powershell
   npm run db:copy-to-cloud
   ```

   It first brings this computer's database up to date. Then it copies the database in one transaction (if anything
   fails, Neon is left unchanged), copies the photos, and compares the row counts on both sides. It refuses to
   overwrite a Neon database that already has tables. `npm run db:copy-to-cloud -- --replace` overwrites it, and
   everything in Neon is lost. Everyone signs in with the same email and password as on this computer. It needs
   `pg_dump` and `pg_restore`, which come with PostgreSQL; set `PG_BIN` if they are not found.

## Step 2: API on Render

1. In Render, click **New → Blueprint**, connect GitHub and choose the TravelSphere repository. Render reads
   `render.yaml` and shows one web service, **travelsphere-api** (free plan, Singapore).
2. Fill in the two values it asks for:

   | Setting | Value |
   | --- | --- |
   | `DATABASE_URL` | the Neon connection string from step 1 |
   | `CORS_ORIGINS` | the website's address, e.g. `https://travelsphere.vercel.app` (correct it in step 4 if Vercel gives you another one) |

   Everything else is already set in `render.yaml`: `NODE_ENV=production`, `UPLOAD_STORAGE=database`,
   `TRUST_PROXY=all` (requests arrive through Vercel), `COOKIE_SAMESITE=lax`, and Node 24.
3. Click **Deploy Blueprint**. The first build takes a few minutes. Database migrations run at the end of every build,
   because the free plan has no separate pre-deploy step.
4. Open `https://travelsphere-api.onrender.com/api/health`. It should show `"status":"ok"` and `"database":"ok"`.

**Check the address.** The service's address is at the top of its page in Render. If it is not exactly
`https://travelsphere-api.onrender.com` (Render adds letters when a name is taken), replace that address in the
`/api` and `/uploads` rewrites of [`vercel.json`](../vercel.json), then commit and push.

## Step 3: Website on Vercel

1. In Vercel, click **Add New → Project** and import the TravelSphere repository.
2. Leave every setting as it is. **Root Directory** stays `./`, and the build settings come from `vercel.json`. No
   environment variables are needed: `VITE_API_URL` stays empty because the API is reached through the website's own
   address. If Vercel chose `frontend` as the Root Directory, the build fails with `No workspaces found:
   --workspace=frontend`: clear it under **Settings → Build and Deployment → Root Directory**, save, and redeploy.
3. Click **Deploy**. When it finishes, open the address Vercel shows (for example `https://travelsphere.vercel.app`).
4. Open the project's **Settings → Build and Deployment → Node.js Version** and choose **24.x**, the version the API
   runs on Render (`.node-version`).

Connect the repository to **one** Vercel project only. A second project on the same repository rebuilds every push,
and if its settings are wrong the build fails and GitHub marks the commit with a red ✗ even though the website is
fine.

The build commands in `vercel.json` start with `unset npm_config_cache_dir …`. Vercel's build machines set that
variable, which npm does not know, so every `npm` command would print *npm warn Unknown env config "cache-dir"*.
Removing it changes nothing else.

## Step 4: Connect the two

If the website's address differs from what you entered as `CORS_ORIGINS` in step 2, open the service in Render →
**Environment**, set `CORS_ORIGINS` to the exact address (no `/` at the end) and save; Render redeploys by itself.
To add your own domain later, add it in Vercel (**Settings → Domains**) and list it in `CORS_ORIGINS` too, with
addresses separated by commas.

## Check the deployment

1. The home page shows the numbers, the destinations at their best this month and the upcoming events, and the map
   shows the destinations. The browser console shows no errors.
2. Sign in as an administrator: you land on the **Admin Panel** (`/admin`). Admin Panel → Settings → System status
   shows the database as connected and every migration as applied.
3. Add a photo to a destination, then open the destination in a private window: the photo shows.
4. Optional: run the automated browser check from this computer:

   ```powershell
   $env:E2E_BASE_URL = 'https://travelsphere.vercel.app'
   $env:E2E_EMAIL = '<administrator email>'; $env:E2E_PASSWORD = '<password>'
   npm run test:e2e
   ```

   It registers a temporary traveller account and deletes it again, and it creates, publishes, unpublishes and
   deletes a temporary destination.

## Updating

Push to `main` on GitHub. Vercel rebuilds the website. Render rebuilds the API (only when `backend/`, `shared/`,
`data/` or the package files changed) and applies new database migrations during its build. Open browser tabs show
"A new version of TravelSphere is available" with a **Reload** button.

## What to expect from the free plans

- **The API sleeps.** Render stops a free service after 15 minutes without visitors, and the next visit waits about a
  minute while it starts. Meanwhile the website shows "Waking up the server…" and then continues by itself.
- **The database sleeps too.** Neon pauses after 5 minutes without queries and wakes on the next one in about a
  second. Render's health checks use `/api/health/live`, which does not touch the database, so Neon can pause.
- **Limits.** Both free plans have monthly limits (Neon: storage per project and compute hours; Render: instance
  hours); see their pricing pages for the current figures. TravelSphere's open data takes about 60 MB, and the destination
  photos about 85 MB more. Photos are what fill the database, so each one is resized to at most 1800 px and saved as
  WebP. Imports stage their rows in a temporary table that is emptied once an import is saved or discarded.
- **Backups.** Neon keeps a short history for point-in-time restore. For your own copy, back up regularly, for
  example with pgAdmin 4 (register the Neon server with its host, user, password and SSL mode *require*) → **Backup**.

To leave the free plans later: on a paid Render plan you can attach a persistent disk and switch to
`UPLOAD_STORAGE=disk` with `UPLOAD_DIR=/var/data/uploads` (copy the photos first), and move the migration command to
Render's pre-deploy command.

---

## Reference: API environment variables

Set them on Render (or in `backend/.env` on your own server). Template:
[`backend/.env.example`](../backend/.env.example).

| Variable | Vercel + Render + Neon | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | HTTPS-only session cookies, no development defaults. |
| `PORT` | set by Render | |
| `DATABASE_URL` | Neon connection string | Replaces `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`. Its `sslmode` decides SSL. |
| `DB_SSL` | – | Without a connection string: `true` (certificate checked), `no-verify` (providers with their own certificates) or `false`. |
| `DB_POOL_MAX` | – | Connections per API instance (default 10). |
| `UPLOAD_STORAGE` | `database` | `disk` keeps photos in `UPLOAD_DIR`; use it only on a disk that survives restarts. |
| `MAX_UPLOAD_MB` | – | Largest photo accepted (default 10). |
| `TRUST_PROXY` | `all` | `all` only behind a proxy that overwrites `X-Forwarded-For` (Vercel). With the API on its own address behind one load balancer, use `true`. |
| `CORS_ORIGINS` | the website's address(es) | Comma-separated, no trailing slash. |
| `COOKIE_SAMESITE` | `lax` | `none` only if the browser calls the API on an unrelated domain (requires HTTPS; Safari blocks it). |
| `GEOCODER_USER_AGENT` | – | How the API identifies itself to Nominatim (place search) and Open-Meteo (weather). The default is fine; you may add a contact address of your organisation. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` | only for `db:seed` | |

The website needs no settings. `VITE_API_URL` (read at build time) is only for an API on its own address without a
proxy; the API then has to list the website in `CORS_ORIGINS`.

## Other setups

**Your own domain for both parts** (for example `travelsphere.example.ph` and `api.travelsphere.example.ph`): build
the website with `VITE_API_URL=https://api.travelsphere.example.ph`, remove the `/api` and `/uploads` rewrites from
`vercel.json`, and set `CORS_ORIGINS=https://travelsphere.example.ph` and `TRUST_PROXY=true` on the API. Because both
addresses share `example.ph`, `COOKIE_SAMESITE=lax` keeps working.

**Netlify or Cloudflare Pages** for the website: build command `npm run build -w frontend`, output directory
`frontend/dist`. `frontend/public/_headers` and `_redirects` are applied automatically. To forward the API as Vercel
does, add these lines at the top of `_redirects`:

```
/api/*      https://travelsphere-api.onrender.com/api/:splat      200
/uploads/*  https://travelsphere-api.onrender.com/uploads/:splat  200
```

**Your own server** (a VPS, Windows or Linux): run `npm ci`, `npm run build` and `npm run db:migrate:prod -w backend`,
then keep `npm start -w backend` running with a service manager (systemd, PM2, NSSM). Put an HTTPS reverse proxy in
front that serves `frontend/dist` and forwards `/api` and `/uploads` to the API, for example with Caddy:

```
travelsphere.example.ph {
  handle /api/*     { reverse_proxy localhost:3000 }
  handle /uploads/* { reverse_proxy localhost:3000 }
  handle {
    root * /srv/travelsphere/frontend/dist
    try_files {path} /index.html
    file_server
  }
}
```

With this setup, set `TRUST_PROXY=true` and `CORS_ORIGINS=https://travelsphere.example.ph` on the API, and use
`UPLOAD_STORAGE=disk` if the server's disk is permanent.
