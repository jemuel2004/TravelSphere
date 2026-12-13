# TravelSphere

**A web-based geographic information system for Philippine tourism destination discovery, spatial analysis and
accessibility assessment.**

TravelSphere has two interfaces on one backend and one PostgreSQL database:

- **Public Portal:** the website anyone can use without an account. It has the destination map, the destination
  catalog, accessibility grades and how they are computed, festivals and events, travel guides, and public
  statistics. It shows **published information only**. With a free account, travellers can also save places, plan
  and share trips, write reviews and suggest corrections.
- **Admin Panel** (`/admin`): the workspace for the tourism office's staff. It covers destinations, on-site
  accessibility assessments, the facility network (airports, ports, terminals, hospitals), places to stay and eat,
  bulk **data import**, community suggestions and reviews, guides, events, map layers, spatial analysis, reports,
  users, the audit log and settings. Content goes from **Draft** to **Published** (and **Unpublished**), and only an
  administrator can publish.

It comes with real open data: 403 destinations from Wikidata and Wikipedia with credited photos, 6,690 airports, ports,
terminals, hospitals, police stations and tourist offices, 61,989 places to stay, eat and get cash from OpenStreetMap,
and the province and municipal boundaries (see [Data](#data)).

It works on phones as well as desktops, in light and dark themes, and keeps published pages readable offline.

---

## Features

| Area | What you can do |
| --- | --- |
| **Discovery** | Search and filter destinations by kind of trip (coast, nature, culture, city, farm), type of place, island group, region, province, accessibility grade, features for persons with disability, "checked on site", good time to visit, entrance fee, visitor rating and activities. Filters live in the address, so a filtered view can be shared. Each destination page has photos with their credits, a month-by-month season strip, a 7-day weather forecast, the nearest airports, ports and hospitals, places to stay, eat and get cash within 5 km, an accessibility breakdown with its assessment history, reviews, related guides and events, and a link to its source (Wikipedia, Wikidata). |
| **Mapping (GIS)** | Interactive map with clustering, street, satellite and terrain base maps, markers coloured by kind of trip or by accessibility grade, a place search, "show my location", the facility network, places to stay, eat and get cash (drawn one by one up close, counted on a grid further out), and map layers (province and municipal boundaries, protected areas, tourism zones, transport, hazards) imported as GeoJSON. Signed-in users can add a missing place straight from the map. |
| **Spatial analysis** | Draw a polygon or a radius to see what lies inside, with a breakdown by kind and grade. Also: a hotspot grid, a province choropleth (destinations, destinations per 1,000 km², average accessibility score or average visitor rating), and "what can be reached from here" for any point, covering the nearest gateways and services, the destinations within a travel time by car, motorcycle, bus, bicycle or on foot, and the point's own accessibility. |
| **Accessibility assessment** | A transparent index from 0 to 100, graded A to E (see below). It is computed from the facility network for every destination and becomes final once an assessor records an on-site visit. Assessors get a work list of destinations never assessed or assessed more than a year ago. The methodology page shows the same code the server uses. Changing the facility network rescores every destination. |
| **Trip planning** | Trips with stops by day, a suggested visiting order (nearest neighbour, then 2-opt), distance and time estimates for each leg, warnings for legs that need a flight or a ferry, notes, and printing. A trip can be shared by link or QR code, and a shared trip hides its notes and shows only the owner's first name. |
| **Community** | Saved places, ratings and reviews (including how accessible a place really was), and suggestions for a new place, a correction, a closure, a hazard or an accessibility problem. Staff accept or decline suggestions with an answer the sender can read. Moderators can hide reviews. |
| **Content** | Travel guides and advisories written in Markdown, a festivals and events calendar, and a site-wide travel advisory banner (for example a typhoon signal) that administrators switch on and off. |
| **Bulk import** | Admin Panel → **Import data** loads destinations, facilities, places or events from CSV/TSV, Excel (`.xlsx`), GeoJSON, JSON, NDJSON or KML, also inside `.zip` or `.gz`. The browser reads the file in a background thread, so the page never freezes: a 352 MB GeoJSON of 423,346 points (a 35 MB zip) is read in about 12 seconds, and a 12 MB CSV of 86,492 airports in half a second. Only the rows that pass are sent, gzip-compressed, in parallel batches. Columns are matched by name (with presets for OpenStreetMap and OurAirports exports), values are understood in common forms (synonyms, degrees-minutes-seconds, "Dec–May", "₱1,200"), and filters leave rows out. The server checks every row again and shows how many records will be added, updated or skipped, and every problem, before anything changes. It then saves them in one transaction; each import can be undone. The same importer runs from the command line (`npm run db:import`). |
| **Publishing** | Destinations, guides, events and map layers are **Draft → Published → Unpublished**. Staff prepare drafts and only administrators publish them or change published content. The API enforces this, so drafts never reach visitors. |
| **Insights** | A staff dashboard listing the most urgent work (suggestions to answer, drafts to publish, assessments due), public statistics in which every chart has a table view, five printable reports that can also be downloaded as CSV, and destination exports as CSV and GeoJSON. |
| **Platform** | Accounts with four roles, notifications, an audit log of every change, light and dark themes, subtle motion that is turned off for people who prefer less, layouts from 360 px phones to desktops, an installable **PWA** that keeps published content and map tiles for offline reading, and the Data Privacy Act (RA 10173) covered by a notice, consent, data export and self-service account deletion. |

### The accessibility index

Every destination gets a score from 0 to 100 and a grade from **A** (very easy to reach and to enjoy) to **E** (hard).
The score is the weighted mean of the six components that are known:

| Component | Weight | Source |
| --- | --- | --- |
| Gateways: distance to the nearest airport and to the nearest seaport or bus terminal | 25% | facility network |
| Emergency care: distance to the nearest hospital | 15% | facility network |
| Last-mile access: road surface, public transport, transfer time | 15% | on-site assessment |
| Physical effort on site | 10% | on-site assessment |
| Visitor facilities | 15% | on-site assessment |
| Features for persons with disability, seniors and families | 20% | on-site assessment |

Until an assessor visits, only the two network components are known and the grade is marked **provisional**. The
formulas are in [`shared/accessibility.ts`](shared/accessibility.ts), and the public **Accessibility** page explains
them.

## Tech stack

- **Database:** PostgreSQL 13 or newer (developed and tested on 18), managed with **pgAdmin 4** if you like. Only the
  bundled `pg_trgm` extension is used.
- **Backend** (`backend/`): Node.js 22.22+ · Express 5 · TypeScript · `pg` (parameterised SQL) · Zod · Helmet · sharp
- **Frontend** (`frontend/`): React 19 · Vite 8 · TypeScript · Tailwind CSS 4 · TanStack Query · React Router ·
  React Hook Form · Leaflet · vite-plugin-pwa
- **Shared** (`shared/`): Zod schemas, constants, permissions, and the accessibility and geometry code used by both.
  Every form is checked in the browser, and every request is checked again on the server.

The frontend and the backend are separate npm workspaces that build and deploy independently. The recommended hosting
is the frontend on **Vercel**, the API on **Render** and the database on **Neon**; see
[docs/deployment.md](docs/deployment.md).

## Getting started

You need **Node.js 22.22 or newer** (24 recommended, see `.node-version`) and **PostgreSQL 13 or newer** running on
this computer.

### Quick start on Windows: one double-click

Double-click **`Start TravelSphere.bat`**. The first time, it:

1. installs the packages;
2. creates `backend/.env` and asks for the password of your PostgreSQL user (the one you use in pgAdmin 4);
3. creates the `travelsphere` database and its tables, loads the open data (about 70,000 records and the destination
   photos: allow about 15 minutes the first time, as Wikimedia hands out photos slowly), and prints the
   **administrator's email and a generated password, shown only once**.

After that, it applies any new database updates, starts the API and the website, and opens
<http://localhost:5173>. Keep the window open while you use TravelSphere; close it, or double-click
**`Stop TravelSphere.bat`**, to stop. Options: `Start TravelSphere.bat -WebPort 5174 -ApiPort 3001 -NoBrowser`.

### Step by step (any system)

```bash
npm install
cp backend/.env.example backend/.env    # then set DB_PASSWORD (or DATABASE_URL)
npm run db:setup                        # database + tables + open data + first administrator
npm run dev                             # API on :3000, website on :5173
```

Open <http://localhost:5173> and sign in with the administrator account that `db:setup` printed. Then change the
password under **Admin Panel → Settings → Password**. If the password is lost, `npm run db:admin-password` sets a new
one.

## Roles and permissions

| Role | Can do |
| --- | --- |
| **Traveller** | Save places, plan and share trips, write reviews, send suggestions. Every new account is a traveller. |
| **Assessor** | Everything a traveller can, plus: record on-site accessibility assessments, maintain the facility network, answer suggestions. Opens the Admin Panel. |
| **Tourism officer** | Everything a traveller can, plus: prepare destinations, guides and events as drafts, answer suggestions, moderate reviews. Opens the Admin Panel. |
| **Administrator** | Everything: publish and unpublish, change or delete published content, map layers, users and roles, the audit log, the travel advisory and system status. |

The full table is in [`shared/permissions.ts`](shared/permissions.ts). The menu, the page guards and the API all read
it, and administrators can see it under Admin Panel → Users → Roles & permissions.

## Scripts

Run them from the project folder.

| Command | What it does |
| --- | --- |
| `npm run dev` | API (`tsx watch`, port 3000) and website (Vite, port 5173) together; Vite forwards `/api` and `/uploads` to the API |
| `npm run build` | Compiles the API to `backend/dist` and builds the website to `frontend/dist` |
| `npm start` | Runs the compiled API (production) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint for the whole project |
| `npm test` | API integration tests (see Testing) |
| `npm run test:e2e` | Browser smoke test in Microsoft Edge (see Testing) |
| `npm run db:setup` | `db:create` + `db:migrate` + `db:seed` |
| `npm run db:migrate` | Applies new SQL migrations from `backend/database/migrations` |
| `npm run db:seed` | Adds the first administrator and loads the open data in `data/open-data` (safe to run again: files already loaded are skipped) |
| `npm run db:import` | Imports a file from the command line, like Admin Panel → Import data (`npm run db:import -- places my-file.csv`; run it alone for every option) |
| `npm run db:status` | Connection, migrations and row counts |
| `npm run db:recompute` | Recomputes every destination's accessibility score |
| `npm run db:admin-password` | Sets a new administrator password (printed once) |
| `npm run db:copy-to-cloud` | Copies this database, photos included, to `CLOUD_DATABASE_URL` (e.g. Neon) |
| `npm run data:build` | Rebuilds the files in `data/open-data` from their sources (downloads about 70 MB) |

## Configuration

- API: [`backend/.env.example`](backend/.env.example). It covers the database (`DATABASE_URL` or `DB_*`), allowed
  website addresses (`CORS_ORIGINS`), cookies, proxies, photo storage and the first administrator. Copy it to
  `backend/.env`, which is never committed.
- Website: [`frontend/.env.example`](frontend/.env.example). Nothing needs to be set for local use or for Vercel.

## Security

- Passwords are hashed with scrypt (OWASP parameters). Sessions use a random token in an HTTP-only cookie, and only
  its SHA-256 hash is stored. Sessions last 14 days, and users can sign out everywhere at once.
- Rate limits: 600 API requests per minute per address; 20 sign-in or registration attempts per 15 minutes per
  address; 10 failed sign-ins per account per 15 minutes.
- State-changing requests are accepted only from the website's own address (CSRF protection), and CORS allows only
  the addresses in `CORS_ORIGINS`.
- Helmet security headers on the API. The website has a Content-Security-Policy, and its host sends anti-framing
  headers (`vercel.json`, `frontend/public/_headers`).
- All SQL is parameterised, and every request body and query is validated with the shared Zod schemas.
- Uploaded photos are re-encoded to WebP, which drops their metadata, GPS position included.
- Staff actions are written to the audit log. Place search and weather requests go through the API, so visitors'
  browsers never contact those services directly.

## Data

`npm run db:seed` loads real open data, through the same importer as Admin Panel → Import data:

| Data | Records | Source and licence |
| --- | ---: | --- |
| Destinations | 403 | 84 chosen for TravelSphere and 319 notable places from [Wikidata](https://www.wikidata.org) (CC0); descriptions from Wikipedia (CC BY-SA 4.0, credited on each page); photos from Wikimedia Commons under free licences, each shown with its author, licence and source |
| Facilities | 6,690 | 46 airports with scheduled flights from [OurAirports](https://ourairports.com/data/) (public domain); 6,644 seaports and ferry terminals, bus terminals, hospitals, police stations and tourist offices from OpenStreetMap (© OpenStreetMap contributors, ODbL) |
| Places to stay, eat and get cash | 61,989 | Hotels, resorts, inns, restaurants, cafés, banks and ATMs from OpenStreetMap via the Humanitarian OpenStreetMap Team (ODbL) |
| Boundaries | 87 provinces, 1,647 cities and municipalities | geoBoundaries: NAMRIA / PSA via OCHA Philippines (CC BY 3.0 IGO) |
| Guides and festivals | a few | Written for TravelSphere; festival dates follow each festival's usual rule |

Each record keeps its id in the source (a Wikidata `Q977422`, an OpenStreetMap `node/123`), so importing a newer copy
updates the same records instead of adding them again. **No accessibility assessments are included**: they come from
on-site visits, so every grade is provisional (computed from the facility network) until an assessor records one.
Entrance fees, seasons and opening hours are typical values that change, and festival dates move: tourism officers
should confirm them. Sources, licences and the changes made: [data/open-data/README.md](data/open-data/README.md).

## Testing

```bash
# Type checks and lint
npm run typecheck && npm run lint

# API integration tests: the real app against the database in backend/.env. Each test creates its own users
# and content and removes them at the end (their lines stay in the audit log, which is append-only).
npm test

# The same on a database of their own, so yours is left alone. The first line sets it up (once, about 30 seconds).
DB_NAME=travelsphere_test SEED_PHOTOS=false npm run db:setup
DB_NAME=travelsphere_test npm test

# Browser smoke test: start the app first (npm run dev), then
E2E_EMAIL=<administrator email> E2E_PASSWORD=<password> npm run test:e2e
```

The browser test opens every public page and every Admin Panel module at desktop, tablet and phone sizes in the light
and dark themes. It fails on console errors, failed requests, sideways scrolling and a missing heading. It also
checks access rules (with a temporary traveller account it deletes afterwards), the publish/unpublish cycle (with a
temporary destination) and logging out. It uses the installed Microsoft Edge, so no browser download is needed.
Screenshots go to `frontend/tests/.artifacts/`. On PowerShell, set the variables first, one per line:
`$env:E2E_EMAIL = '…'`.

## Deployment

Vercel (website) + Render (API) + Neon (database), all on free plans: step by step in
[docs/deployment.md](docs/deployment.md). The repository already contains `vercel.json`, `render.yaml` and
`.node-version`.

## Project structure

```
backend/                 Express API
  database/migrations/   SQL migrations, applied in order (npm run db:migrate)
  src/config/            environment settings
  src/db/                connection pool, migrations, database CLI, seed (loads data/open-data)
  src/middleware/        security headers and CORS, origin check (CSRF), rate limits, error handling
  src/routes/            REST endpoints, one file per area
  src/services/          accessibility scoring, sessions, publishing, photos and storage, audit log …
  src/utils/             permission guards, password hashing, CSV and SQL helpers
  tests/                 API integration tests
frontend/                React website (Public Portal + Admin Panel)
  public/                icons, robots.txt, host headers and redirects
  src/app/               entry point, router and app shell
  src/components/        UI kit (ui/), map building blocks (map/), domain badges (domain/)
  src/features/          features by area: destinations, map, trips, events, imports, learn, suggestions …
  src/layouts/           public and admin layouts, route guards, admin menu
  src/pages/             public, account and admin pages
  tests/                 browser smoke test
shared/                  schemas, constants, permissions, accessibility and geometry code, import mapping and
                         streaming file readers (used by the browser and the server)
data/open-data/          the open data loaded by db:seed, with its sources and licences
docs/                    deployment guide
scripts/                 Windows start/stop scripts (used by the .bat files); data/ rebuilds the open data
```
