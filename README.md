# Fantasy League

Web version of the Fantasy Football workbook — Supabase for data, a Netlify
function to talk to the FPL API (browsers can't call it directly, it blocks
cross-origin requests), React for the UI.

Two audiences:
- **Public link** (`/`) — league table, click any manager to see their squad. No login.
- **Admin** (`/admin`) — password-gated. Manage managers/squads, run gameweeks, edit scoring rules.

## 1. Supabase setup

1. Create a project at supabase.com.
2. SQL Editor → paste the contents of `supabase/schema.sql` → Run.
3. Project Settings → API: copy the **Project URL**, **anon public key**, and
   **service_role key** (keep the service role key secret — it goes to
   Netlify only, never in the frontend).

## 2. Local dev

```bash
npm install
cp .env.example .env   # fill in the values from step 1, plus an ADMIN_PASSWORD
npm run dev
```

Functions need the Netlify CLI to run locally alongside Vite:

```bash
npm install -g netlify-cli
netlify dev
```

## 3. Deploy to Netlify

1. Push this folder to a GitHub repo.
2. Netlify → Add new site → Import from Git → pick the repo.
3. Build command `npm run build`, publish directory `dist` (already set in `netlify.toml`).
4. Site configuration → Environment variables → add all six values from `.env.example`.
5. Deploy.

## 4. Season setup (once, before GW1)

1. Log in at `/admin` with your `ADMIN_PASSWORD`.
2. Gameweek tab → **Sync players from FPL** (pulls the full player list + prices).
3. **Lock prices** (freezes budgets at pre-season prices — mid-season price
   changes on the real FPL site won't affect your league).
4. Share the site link's **Enter Team** tab with your league — anyone can
   pick their own 11-player squad there (name, team name, budget/formation
   validated live) without needing the admin password. The browser they
   submit from remembers their entry so they can come back and edit it
   before the deadline. You can also add/edit squads yourself from Admin →
   Squads.
5. Once the season starts, Admin → Gameweek → **Close team entry** so picks
   are locked in. Reopen it any time if you need to let someone back in.
6. Optionally set an **Entry deadline** on the same page — it shows a live
   countdown on the Enter Team tab, and once it passes the server rejects
   any submission automatically, independent of the open/closed toggle
   above. Handy if you want entries to self-lock without you needing to be
   online at kickoff.

## 5. Each gameweek

Admin → Gameweek tab → set the GW number → **Run Gameweek**. It pulls that
week's stats from the FPL API, scores every player against whatever's set on
the Scoring Rules tab, and archives the result. Safe to click again — it
skips a GW that's already archived.

**If the FPL API is down, blocked, or a stat looks wrong:** Admin → Manual
Entry. It lists only the players who are actually in a squad, lets you type
in minutes/goals/clean sheet per player with a live points preview, and
saves straight to the archive — overwriting that GW's row if one already
exists, so it doubles as a correction tool.

## 6. At Christmas (league changeover)

Scoring Rules tab → set **gw_start** to the first Boxing Day gameweek. The
league table and all season totals immediately only count gameweeks in the
new window. Nothing in `gw_archive` is deleted, so setting `gw_start` back to
1 any time shows League 1's final table again.

If instead you want a genuinely clean slate for League 2 (different
entrants, no lingering League 1 squads):

1. Admin → Gameweek → **Download full backup (CSV)** — one row per manager
   per player, with a column for every archived gameweek's points and a
   season total. Keep this; it's the only record once you reset.
2. Admin → Gameweek → **Danger zone** → tick "also clear GW Archive" only if
   you want scoring history wiped too (leave it unticked to keep it) → type
   `RESET` → **Reset league**. This deletes every manager and squad and
   resets the current gameweek / entry deadline / open-closed flag back to
   defaults. The player database and locked prices are untouched, so you
   don't need to re-sync or re-lock prices for League 2.
3. Reopen team entry (Admin → Gameweek) and share the **Enter Team** link
   again for League 2 sign-ups.

## Notes

- Admin login is rate-limited: 5 wrong passwords from the same IP locks it
  out for 15 minutes. The lock lifts on its own once the timer's up — you
  never need to go into Supabase to clear it. If you ever do get stuck (e.g.
  testing and locking yourself out), it's a normal database row: Supabase
  dashboard → Table Editor → `login_attempts` → delete the row for your IP,
  or just wait it out.
- Password comparison is constant-time, so a wrong guess can't be narrowed
  down by how fast the server responds.

- Admin auth is a single shared password, rate-limited to 5 wrong attempts
  per IP before a 15-minute lockout. The lockout is purely time-based (a
  timestamp comparison) — it clears itself automatically once 15 minutes
  pass, so there's nothing to reset in Supabase if you or a friend get
  temporarily locked out. Password comparison is also timing-safe, so a
  network attacker can't use response-time differences to guess it
  character by character.
- `gw_archive` only stores rows for players who actually played that
  gameweek (kept lean, matches the original workbook's approach).
- The FPL API sometimes lags shortly after a match finishes — if a Run
  Gameweek looks incomplete, just wait a bit and it's safe to re-check.
  Admin → Manual Entry is the backup if the API is unavailable entirely.
- Edit tokens (which let a manager re-edit their own entry) live in a
  separate `manager_secrets` table with no public read access — only the
  admin-gated functions can see them. If someone loses access (cleared
  browser data, new device), Admin → Squads → **Copy edit link** next to
  their name gets you a one-time link that restores it in their browser.
- The team-entry form has a basic honeypot field to filter out simple bots;
  it won't stop a determined human, but the link isn't meant to be public
  anyway.
