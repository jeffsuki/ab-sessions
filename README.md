# Above & Beyond — Session data app

Clinical core for ABA session data: clients, curricula, target databank, targets
(8 data collection methods), live session board, graphs, mastery recommendations,
maintenance, and Word progress reports. Separate from the assessment app; both
use the same Supabase project.

## Setup

1. **Database** — open the Supabase SQL editor and run `supabase/schema.sql` once.
   It only adds tables; the assessment app's `assessments` table is untouched.
2. **Run locally** — `npm install`, then `npm run dev`.
3. **First account** — click *Daftar* on the login screen. The first account ever
   created becomes the admin. Every later account is inactive until the admin
   activates it under *Tim*.
4. **Deploy** — see `DEPLOY.md` (Cloudflare Pages from a private GitHub repo).

`src/supabase.js` already points at the Above & Beyond project. The key in it is
the publishable key; Row Level Security restricts every table to active staff.

## Checks

- `npm test` — unit tests for scoring, mastery rules, maintenance scheduling.
- `python3 tests/smoke.py <dir>` — drives the whole app in a headless browser
  against an in-memory database (`tests/fakeSupabase.js`); needs Playwright.

## Where things live

- `src/lib/logic.js` — all clinical rules (pure functions, tested).
- `src/lib/data.js` — start/end session, recommendations.
- `src/pages/SessionBoard.jsx` — the live recording screen.
- `src/lib/reportDocx.js` — Word report with letterhead and charts.

## Starter library

`supabase/library.txt` is the source for the built-in library: 27 curricula and 961 databank
targets in 134 subcategories (original content). `python3 supabase/build_library.py` turns it
into `library.json` and `seed_library.sql`. The library is already loaded in the live project;
`seed_library.sql` is safe to re-run on a fresh one.

## Clinical workflow (assessment to binder)

1. **Asesmen** tab: link the client's VB-MAPP / ABLLS-R results from the assessment app.
2. **Prioritas program**: a supervisor picks goals from the databank and words them for the child; it exports as a Word document.
3. **Program** tab: therapists turn each published goal into a target or a grouped target.
4. **Binder** tab: Program per quarter, Jadwal, Maintenance, Caregiver training and Probe, all reading the same records.

Maintenance follows the binder rule: each check is three probes at 100%, then 2x a week, weekly, fortnightly and monthly three
times before a target counts as maintained; a miss re-opens it with a "RE-OPEN TARGET" phase line. Only supervisors and admins
can change the library and priority programs (enforced by database policies).
