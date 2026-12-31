# Supabase setup

Run these once against your project. The migrations are plain SQL with no CLI
dependency — paste them into the dashboard SQL editor, or pipe them through
`psql`.

## 1. Enable anonymous sign-in

**Dashboard → Authentication → Sign In / Providers → Anonymous sign-ins → on.**

Players identify themselves with a nickname and an avatar, so there is nothing
to log in with. But RLS needs a real `auth.uid()`, and a persisted anonymous
session is also what lets a refreshed or backgrounded phone rejoin its own seat
rather than a new one. Nothing works without this.

## 2. Enable pg_cron (optional)

**Dashboard → Database → Extensions → pg_cron → enable.**

Only powers the phase watchdog: a safety net for rooms where every phone
backgrounded at once and no client was awake to advance the clock. Migration
`0006` skips the schedule cleanly if the extension is absent, and the game still
works — rooms just need one live client to progress.

## 3. Run the migrations, in order

```
0001_schema.sql          tables, enums, indexes
0002_helpers.sql         identity helpers, room codes, config validation
0003_lobby.sql           create / join / profile / ready / start / rematch
0004_game.sql            night actions, voting, resolution, advance_phase
0005_rls.sql             row level security and grants
0006_realtime_cron.sql   Realtime publication, phase watchdog
0007_consensus.sql       villager consensus reveal (§3.2)
0008_shared_mafia_target.sql  one shared mafia target (§2.2)
0009_night_reveal.sql    name the attacked player for the morning reveal
0010_vote_calls.sql      "call the vote" petition (replaces the host-only skip)
0011_pause.sql           host may freeze the game mid-phase
0012_officer_verdict_target.sql  the investigated player's id, for the verdict frame
0013_bots.sql            host may fill empty seats with bots; 30s night, 90s discussion
0014_lock_internals.sql  stop players calling the resolution functions directly
```

Order matters: `0005` revokes the blanket privileges Supabase grants on new
tables, so it has to run after the tables and functions exist.

With `psql`:

```bash
for f in supabase/migrations/*.sql; do
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
done
```

## 4. Fill in the app's env

Copy `.env.local.example` to `.env.local` and paste the project URL plus the
**Publishable key** from Project Settings → API Keys.

Supabase now issues **Publishable** keys (browser-safe, `sb_publishable_…`) and
**Secret** keys (server-only). The old `anon` JWT is legacy; the app accepts it
as a fallback but publishable is the current type.

Never put a Secret key or the database password in there. Secret keys bypass RLS
entirely, and anything in a `NEXT_PUBLIC_*` variable is compiled into the browser
bundle and visible to every player. Neither is needed — the app only ever talks
to Postgres through PostgREST as `authenticated`.

## 5. Check it

```bash
npm run check:db
```

Verifies the publishable key works, anonymous sign-in is enabled, and all six
migrations have landed — and names whichever step is missing.

---

## Verifying role secrecy before you trust it

This is the one check worth doing by hand, because every other feature is built
on top of it. Start a game with two players on two devices, then in the browser
console of one:

```js
const sb = window.__sb; // or grab the client from React devtools
// Should return ONLY your own row:
await sb.from("player_secrets").select("*");
// Should return rows with no `role` column at all:
await sb.from("players").select("*");
```

`player_secrets` must yield exactly one row — yours. `players` must have no
`role` field, because the column does not exist on that table at all; roles live
in a separate table that is never published to Realtime and whose only policy is
owner-read.

If either of those returns more, stop and fix RLS before building anything else.
See `docs/GAME_DESIGN.md` §2.4.

## Schema note

`docs/GAME_DESIGN.md` §6 describes `role` as a column on `players` with no
client SELECT policy. The implementation goes further and splits it into a
separate `player_secrets` table. Postgres RLS is row-level, not column-level, so
a single table containing `role` could never be safely exposed to Realtime for
the lobby player list. Splitting makes the guarantee structural instead of
policy-dependent.
