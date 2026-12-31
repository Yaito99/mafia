# Mafia

Online multiplayer Mafia for a table of people **sitting in the same room**,
each on their own phone. The app replaces the human moderator: it deals roles,
runs the night privately, sequences the phases, and tallies the votes. There is
no chat — discussion happens out loud.

Next.js 16 · React 19 · Tailwind 4 · shadcn/ui · Framer Motion · Supabase (Postgres +
Realtime + anonymous auth).

## Docs

| | |
| --- | --- |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) | Rules, the co-located adaptations, phase machine, schema, RLS |
| [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md) | Noir palette, type, mobile constraints, the 20 avatar prompts |
| [supabase/README.md](supabase/README.md) | Backend setup, in order |

The single most important section is **GAME_DESIGN.md §2.7**, the night secrecy
protocol. Because everyone can see everyone, the threat model is *behavioural*,
not network: if only the mafia, doctor and officer touch their phones at night,
the roles are obvious by night one. Read it before changing anything under
`src/components/game/`.

## Setup

1. **Enable anonymous sign-in** — Supabase → Authentication → Sign In /
   Providers → Anonymous sign-ins. Players have no credentials, but RLS needs a
   real `auth.uid()`, and a persisted session is what lets a backgrounded phone
   rejoin its own seat. Nothing works without this.
2. **Enable pg_cron** (optional) — Database → Extensions. Powers the phase
   watchdog for rooms nobody is watching. Skipped cleanly if absent.
3. **Run the migrations** — paste [supabase/all_migrations.sql](supabase/all_migrations.sql)
   into the SQL editor, or run `supabase/migrations/*.sql` in order.
4. **Configure env** — copy `.env.local.example` to `.env.local` and fill in the
   project URL and the **publishable** key.

```bash
npm install
npm run check:db     # verifies auth, tables, functions, and role secrecy
npm run dev
```

`check:db` names the exact remedy for whatever is missing, and asserts that
`player_secrets` is unreadable by a non-member and that `players` has no `role`
column. Run it after any change to the SQL.

## Reviewing screens — `/mock`

```bash
npm run dev    # then open http://localhost:3000/mock
```

Every screen and every state of it, in a 390×844 phone frame, with no backend
and no game in progress. 49 scenes: entry, settings (valid and invalid), lobby
(empty through all-ready, host and guest), all four role cards, all five night
screens plus the refusal and the dead view, the morning reveal animation in all
three outcomes, every morning-card variant, voting (open, cast, abstained,
secret ballot, final ten seconds, dead), both verdicts, both endings, and the
individual pieces.

Three controls worth knowing:

- **Reveal secrets** forces every press-and-hold open at once, so the four role
  card faces and the nine morning cards can be read side by side.
- **Play the reveal** plays the morning animation in whatever is on stage, and
  again on every press. It lives in the header rather than inside the phone on
  purpose: nothing may be added to the inside of a frame that a real player
  would not see, or the frame stops being an honest preview of their screen.
- **Contact sheet** renders all 49 at once, for spotting a regression across
  the whole app after a token change.

Some scenes are live, not stills: the night carousel really swipes and moves
its selection, the morning reveal really animates, votes really update the
tally badges, and steppers really step.

The gallery renders **the same components the game renders** — see the view /
screen split below — so it cannot drift into a lookalike. `/mock` 404s in a
production build.

## Testing a real game

Five players minimum. The host can tap an empty seat in the lobby to add a bot, which
the database plays (`supabase/migrations/0013_bots.sql`). That is the quick way to fill a
table.

To exercise the client API as well, use the script bots, which join from outside:

```bash
npm run dev
# browser: enter a name -> Create Room -> set Players to 5 -> Create
npm run bots -- ABC234 4     # the 6-char code from the lobby
```

The script bots are genuine separate anonymous users going through the same PostgREST
API as a browser — no privileged key, no RLS bypass. They ready up, submit a
night action every night, and vote every day, and they log the role each was
dealt so you can verify resolution end to end. They also call `advance_phase`
when a deadline passes, so the game progresses with no browser watching.

If you do want real browser sessions, note that multiple incognito windows in
one browser **share a cookie jar** and are therefore the same player. Use
separate profile directories instead:

```
chrome.exe --user-data-dir=C:\temp\mafia5 http://localhost:3000
```

## Layout

```
src/app/                  routes; the room screens are thin Suspense wrappers
src/app/mock/             the screen gallery (dev only)
src/components/game/      role card, night carousel, vote, reveal, log
src/components/lobby/     lobby, profile editor, settings
src/components/mock/      phone frame, gallery chrome, scene catalogue
src/components/shared/    player tile, hold-to-reveal, phase banner, config form
src/lib/game/             pure logic: roles, config validation, phases
src/lib/hooks/            room snapshot, phase clock, wake lock
src/lib/mock/             deterministic fixtures
supabase/migrations/      schema, functions, RLS, realtime, cron
public/sounds/            stings and night music; swap any file by name
scripts/                  check:db, bots, make-sounds
```

### Three invariants worth knowing before you edit

**Screens are split into a view and a wrapper.** `*-view.tsx` is pure: props in,
callbacks out, no Supabase, no routing, no clock. `*-screen.tsx` reads the room
and supplies the write callbacks. All layout and all state-dependent rendering
belongs in the view, because that is what `/mock` renders. Put UI in a screen
and the gallery stops telling the truth about it.

**Clients can only read.** Every table is `SELECT`-only under RLS; every
mutation goes through a `SECURITY DEFINER` function. `src/types/database.ts` types
`Insert`/`Update` as empty on purpose.

**Roles live in `player_secrets`, not on `players`.** Postgres RLS is row-level,
not column-level, so a `players` table containing `role` could never be safely
published to Realtime for the lobby list. The split makes secrecy structural.
`player_secrets` is deliberately absent from the Realtime publication.
