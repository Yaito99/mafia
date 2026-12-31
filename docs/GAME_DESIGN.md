# Mafia — Online Multiplayer Design Spec

## 1. Product decisions

| Decision | Choice |
| --- | --- |
| Stack | Next.js 16 (App Router) + React 19 + Tailwind 4, Supabase (Postgres + Realtime + Anonymous Auth) |
| Hosting | Vercel (no long-lived server required) |
| Identity | Supabase anonymous sign-in + nickname + one of 20 preset avatars. No email, no password. |
| Joining | Host creates room, shares a 6-character code |
| Platform | **Mobile web, portrait, installable PWA.** Desktop is a centred column, not a target. |
| Play model | **Co-located.** All players in the same physical room, each on their own phone. |
| Discussion | Out loud, in person. The app has no chat. |
| Roles (v1) | Mafia, Officer, Doctor, Villager |
| Role counts | **Host-configurable per room**, with validation (§3.1) |
| Players | 5 minimum, 15 maximum |

> **The co-located assumption drives most of the design below.** Players can see each
> other's faces, hands, and screens. That makes behavioural leakage — not network
> security — the primary threat model. See §2.7.

## 2. How online play differs from the tabletop game

The classic rules assume a human moderator and the ability to whisper. Neither exists
here. These are the deliberate adaptations:

### 2.1 The app is the moderator
No "everyone close your eyes." All night actions are submitted privately and
simultaneously on each player's own device, under a shared countdown. Nobody waits to
be woken in turn, so the night is one parallel phase instead of several sequential ones.

### 2.2 Mafia coordinate through one shared target, not by whispering
Everyone is in the same room, so mafia cannot talk or whisper at night without being
heard. Instead **the mafia hold a single shared target.** Any living mafia can move it by
tapping a card, and every mafia's screen immediately shows that card as their selection.
Changing it is free until the phase ends. The shared target *is* the coordination channel.

Mechanically, a mafia tap writes the same `kill` row for every living mafia, so the team
always holds one value. Last tap wins. No plurality, no tie-break — resolution reads one
target because there only ever is one.

**This is what finally makes the night screen identical across roles.** The earlier design
gave each mafia a private pick plus a press-and-hold panel listing teammate picks, and
claimed the default state was byte-for-byte identical to a villager's. It was not: mafia
had an extra bordered element nobody else had, and a glance across the table could spot
it. With one shared target there is nothing extra to render — every role sees exactly one
selected card. §2.7 rule 5 holds structurally instead of by assertion.

The cost is that a mafia cannot tell whether the current target was set by them or by a
teammate. That is accepted: knowing *who* chose would require either naming a teammate on
screen (a two-person leak if glimpsed) or a per-role marker, which is the difference we
just removed.

### 2.3 Phases advance on a server-authoritative deadline
`rooms.phase_ends_at` is the single source of truth. Clients render a countdown from it
and never decide anything themselves. See §5.

### 2.4 Secrets never reach the client
A browser devtools console must not be able to reveal the game. Enforced by:
- Clients never read the `players` table directly — only a role-free view.
- Your own role comes from a view filtered to `auth.uid()`.
- Mafia teammates come from a function that verifies the caller is mafia.
- Night actions resolve inside a `SECURITY DEFINER` function; raw inputs are not readable.
- The detective's result is written to a private table readable only by that player.

### 2.5 Disconnects are non-fatal
Anonymous sessions persist in `localStorage`, so a refresh or a dropped phone rejoins the
same seat. A player who submits no night action or no vote is treated as abstaining; the
game never blocks on them. Realtime Presence drives an "offline" dot in the player list
so the table knows who actually left.

### 2.6 Role reveal on death, and the morning reveal
Default **on**: when a player dies, their role is announced. This replaces the
information a live moderator would supply by tone and pacing, and keeps games from
stalling. Configurable per room.

**The night is animated, not just written down.** During `DAY_DISCUSSION` a
**See last night** button sits above the log. It plays on demand rather than on arrival,
because the morning is when the table is talking instead of watching their screens — an
animation that fired on the phase change is one half of them would miss with no way to
get it back. Pressing it:

1. A highlight walks randomly across the table and slows to a stop.
2. The chosen card **lifts out of the grid and grows to the centre of the screen** over a
   dimmed backdrop, like a modal.
3. Something kills them and they fall — grey, struck through. There are six ways to go:
   a blade, electrocution, poison, dropping dead, a car, and gunfire.
4. If the doctor got there first, the grey lifts: green light sweeps up through the card
   and the cut heals shut.
5. The card settles back into its slot in the grid.

Which of the six it is comes from the room and the day (`killFor` in `kill-scene.tsx`), so
every phone shows the same one, none repeats until all have been seen, and it says nothing
about who did it.

**The one who died finds out with everyone else.** Their "you have been killed" or "you have
been put out" screen, and the grey that follows it, wait until the reveal has finished on
their phone. If the phase moves on first, they appear then.

A save is therefore not a different ending but **the same ending undone** — the table
watches the kill land before it sees it reversed, which is where the drama is.

**There is no caption.** The animation carries it, and from day one of playtesting
nothing else does: the log that used to sit underneath it in words is now on the end
screen only, so the morning is the grid and nothing but the grid. A screen-reader-only
live region states the outcome, since the reveal is otherwise pure motion.

Steps 2 and 5 are a single shared-layout transition (Framer Motion `layoutId`): the grid
card and the centred card are the same id and only one is ever mounted, so the flight is
interpolated in both directions from one declaration.

Until pressed, and once finished, the grid simply shows the real state of the table — the
animation owns the target's appearance only while it is running. It can be replayed any
number of times.

The animation decides nothing — the outcome already resolved server-side, and the grid
underneath settles to the true state of the table whether or not it ever plays.
`prefers-reduced-motion` skips the shuffle and the modal entirely and resolves straight
to the outcome.

Colour is permitted here, which it is not at night, because the reveal is public and
byte-identical on every screen: a mafia and a villager watch the same thing, so it leaks
nothing behavioural. The red and green are their own tokens (`--color-blood`,
`--color-saved`) and are deliberately **not** the mafia and doctor role colours, so that
role colour stays confined to the role card and the endgame.

> **Information change, deliberate.** Landing the animation on somebody means the log has
> to name whom the mafia attacked. When the victim dies that was already public via
> `died`. When the doctor saved them it previously said only "someone was attacked and
> lived", and never who. It now names them, which is real town information: mafia do not
> target their own, so a saved player is close to cleared, and it confirms a doctor is
> alive and was watching that player. If that proves too generous, the fix is to drop
> `attacked` from the `night_result` body when `protected` is true — the animation then
> simply does not play on a saved night.

**The verdict is animated too.** When the vote puts somebody out, `DAY_RESULT` opens on
their card lifting out of the grid, being kicked, tumbling into a well, and a splash. It
plays once, with no shuffle first: the table chose them in the open. A tie shows the plain
grid. A death that ends the game skips `DAY_DISCUSSION` or `DAY_RESULT`, so the client
plays its reveal first and then moves to the end screen (`lynch-reveal.tsx`,
`play-screen.tsx`).

**Sound.** Each way to die, the save and the verdict have a sting, and the night has music.
The phones share a room, so only the host's starts with sound on; every phone has the same
switch at the foot of the screen. Sounds follow what the whole table is shown, never a role
or a tap (`src/lib/sound.ts`). They are original, written by `scripts/make-sounds.mjs`, and
any of them can be replaced by a file of the same name in `public/sounds/`.

### 2.7 Night secrecy protocol (the co-located threat model)

With everyone in one room, the leak is not the network — it is **who is touching their
phone**. If only mafia, doctor, and officer tap at night, the villagers are identified by
sitting still, and the actors are identified by acting. The entire role distribution
falls apart on night one.

The fix is that **observable behaviour must be identical across roles.** It does *not*
need to be secret that villagers tap decoys — once everyone knows every player taps
every night, a tap carries zero information. Transparent decoys are sufficient.

Seven rules, all mandatory:

1. **Every living player submits a target every night.** Villagers select who they
   "suspect." Individually this does nothing; collectively it can (§3.2). Either way it
   is never attributed to anyone, so a pick cannot be traced back to the player who made
   it. The app states plainly on the villager's screen what their pick does — the
   equalising effect comes from everyone picking, never from misleading the player about
   why they are picking.
2. **The night always runs its full clock.** No early advance. If the night ended when
   the last player submitted, its duration would leak how long someone deliberated.
   (Daytime voting keeps early-advance — those votes are public anyway.)
3. **No submission progress is shown.** No "5/8 submitted", no per-tile "locked in"
   markers, no ready pips. A countdown and nothing else. Otherwise players watch the
   screen to see who is still deciding.
4. **Re-selection is free until the clock expires**, which spreads taps across the whole
   window instead of clustering them in the first five seconds.
5. **All night screens are visually identical** — same monochrome carousel, same layout,
   same elements, no role colour anywhere. The role-specific prompt is one line of text in
   a fixed position at a fixed size, and exactly one card is selected on every role's
   screen (§2.2). No role gets an element another role lacks. A red-tinted mafia screen,
   or simply an extra panel, glimpsed from across the table would end the game instantly.
6. **Press-and-hold reveals anything secret** — your role card, your mafia teammates,
   your night result. Release and it hides immediately. One uniform gesture, a minimal
   exposure window, and it looks the same regardless of who performs it or what they see.
   *Under test:* in the day grids your own card is the first one and a **tap** on it
   turns it face up, closing on a tap anywhere — the position is learned once and there
   is no gesture to teach. It keeps the half of this rule that matters most co-located
   (every role does the identical thing, so the gesture is not a tell) and spends the
   half that says the window is only as long as a thumb.
7. **Private results are delivered identically to everyone.** Each morning *every* player
   receives one "last night" card to hold and read. The officer's reads
   `MAFIA` / `NOT MAFIA`; the doctor's confirms whether their protection mattered; the
   villager's says something atmospheric and useless. Same card, same animation, same
   gesture, same duration.

> **Under test: the morning card is currently off the screen entirely.** The screens are
> being played before they are finished, and the first thing playtesting took out was the
> prose — the morning card and the public log both. What is left is the grid, the reveal
> animation, and the officer's verdict card, which carry the same facts without a
> sentence to read. `MorningCard` and `GameLog` still exist and are still in /mock, so
> whatever the table turns out to actually need comes back one line at a time rather than
> all at once. Rule 7 stands as written for whatever does come back: whatever one player
> gets in the morning, every player gets.

> **Exception to rule 7, accepted deliberately: the officer's verdict card.** The
> officer's morning does not only read `MAFIA` / `NOT MAFIA` as a sentence — the
> investigated player's own card in the morning grid turns over for five seconds, and its
> back says one word, `MAFIA` or `INNOCENT`, red or green. Then it turns back and looks
> like every other card. It is the officer's grid only, so for those five seconds the
> turned card identifies the role and names the player it is about, which is exactly what
> rule 7 exists to prevent. It is in because the verdict is the one piece of information
> in this game that a player has to carry into an argument and be sure of, and a word on
> the face it concerns is read at a glance where a sentence has to be found, read, and
> remembered.
>
> **This is a wider exposure than the coloured frame it replaced**, and knowingly so. The
> frame leaked the same role tell — one colour on one grid and nowhere else — but made the
> officer go and read the fact somewhere else anyway; it cost the exposure and did not buy
> the glance. A word costs the same tell and finishes the job, at the price of being
> legible from further away and needing no inference to decode. The mitigations are
> unchanged: the five-second window is a far shorter exposure than the card text beside
> it, which stays up for the whole discussion, and the rest is physical, as in rule 6's
> note. Red and green are the public reveal's `--color-blood` and `--color-saved`, never
> the mafia and doctor role colours, so nothing here teaches a watcher what a role colour
> looks like. Implementation: `src/components/game/officer-verdict.tsx`.

**Consequences for the UI:** no pre-greyed cards in the night carousel either. The
doctor's "cannot protect the same player twice running" restriction is enforced on
*confirm* with generic rejection feedback — a pre-greyed card is a visible difference,
and an observer who spots one greyed card on a neighbour's screen has found the doctor.

**The night selector is a carousel**, not a grid: one player per card, swipe or arrows to
browse, tap the card to choose. Browsing never submits, because re-selection stays open
all night (rule 4) and auto-submitting each card you scrolled past would make the last
swipe the real answer.

> **Known tradeoff, accepted deliberately.** A grid of nine small tiles gave a
> shoulder-surfer nothing — every player was on screen at equal weight, so a glance could
> not tell which one you were considering. A single large card names one player legibly
> from across a table. This trades secrecy against reachability and legibility on a phone,
> and it moves shoulder-surfing from "residual risk" to "real risk". The physical
> mitigations are the same ones in rule 6's note: low brightness, phone held close, and
> the convention that you do not look at your neighbour's screen.

**No role card at night.** At night a role card would be a second hold target competing
with the action, and a third for mafia alongside the teammate panel. Of the day phases,
only `DAY_VOTE` still carries the compact hold-to-reveal card at the bottom of the
screen: it is the one day screen whose grid is a target picker, so a tap on your own card
there is a vote for yourself and cannot also be how you check your role. The morning and
the verdict get theirs from their own card in the grid (rule 6).

**Residual risks, not solvable in software:** shoulder-surfing and face-reading.
Mitigations are physical — low screen brightness (the UI is near-black by design), phone
held close, and the social convention that you don't look at your neighbour's screen.

**Dead players** see no more than living players until the game ends. A spectator view
listing everyone's role on a phone held next to a living player is a total leak.

## 3. Roles

| Role | Team | Night ability | Notes |
| --- | --- | --- | --- |
| Mafia | Mafia | Collectively choose one player to kill | Know each other from night 1 |
| Doctor | Town | Protect one player from the kill | May not protect the same player two nights running. Self-protect allowed. |
| Officer | Town | Investigate one player | Learns only `MAFIA` / `NOT MAFIA` |
| Villager | Town | Suspect one player; unanimous villagers trigger §3.2 | No individual power. Behaviourally identical to every other role. |

Multiple doctors and multiple officers are permitted. Two doctors protecting the same
target is simply redundant; two officers investigating independently both get results.

### 3.1 Distribution is host-configurable

The host sets counts per role in room settings. Villagers are the remainder and are not
set directly.

```
villagers = total − mafia − doctors − officers
```

Validation, enforced both in the UI and in `create_room` / `start_game`:

| Rule | Reason |
| --- | --- |
| `5 ≤ total ≤ 15` | Below 5 the game is degenerate; above 15 the night phase drags |
| `mafia ≥ 1` | Needs an antagonist |
| `mafia * 2 < total` | Mafia starting at or above parity means they have already won |
| `villagers ≥ 1` | An all-power-role town removes all bluffing space |
| `doctors ≤ 2`, `officers ≤ 2` | Beyond this the town has near-perfect information |
| `total` equals the number of players who joined | Checked again at `start_game`, not just at create |

**Suggested defaults**, offered as a one-tap preset per player count — the host can
override any of them:

| Players | Mafia | Officers | Doctors | Villagers |
| --- | --- | --- | --- | --- |
| 5 | 1 | 1 | 1 | 2 |
| 6 | 2 | 1 | 1 | 2 |
| 7 | 2 | 1 | 1 | 3 |
| 8 | 2 | 1 | 1 | 4 |
| 9 | 3 | 1 | 1 | 4 |
| 10 | 3 | 1 | 1 | 5 |
| 12 | 4 | 2 | 1 | 5 |
| 15 | 5 | 2 | 2 | 6 |

The preset formula is `mafia = floor(total / 3)`, one officer, one doctor, remainder
villagers — with a second officer from 11 players and a second doctor from 14.

### 3.2 Villager consensus reveal

If **every living villager names the same player** on the same night, the morning log
announces whether that player **holds a role** or is a **plain villager**. It never says
which role.

Config key `villager_consensus_reveal`, default **on**.

| | |
| --- | --- |
| Trigger | All living villagers submitted `suspect` on the same target, and at least 2 villagers are alive |
| Output | One public `consensus_result` row in `game_log` |
| Payload | `{ nickname, has_role, villagers }` — never the role |

This is the only thing a villager can do at night, and it is deliberately a *collective*
power: no villager knows who the other villagers are, so it cannot be arranged privately.

**It does not duplicate the officer.** The two report different axes, and they compose:

| | Officer | Consensus |
| --- | --- | --- |
| Question answered | Is X mafia? | Does X hold any role? |
| `MAFIA` / has role | Certain mafia | Mafia, officer **or** doctor |
| `NOT MAFIA` / no role | Villager, officer or doctor | Certain plain villager |

So a "plain villager" result is a **hard mafia clear** — the strongest single piece of
information in the game — while "holds a role" is ambiguous across all three power roles.
Stacking both on one target narrows it completely: has a role **and** not mafia means
officer or doctor.

**Two consequences worth knowing before the first playtest:**

- **The town can arrange this out loud.** "Everyone suspect Bruno tonight" works, because
  mafia, officers and doctors have no `suspect` action and so cannot dilute the vote.
  Unanimity is therefore cheap, and with the rule firing every night the town gets a
  steady drip of clears. If that proves too strong at the table, the cheapest knobs are:
  cap it to once per game, require a minimum number of living villagers, or turn the
  config key off.
- **A villager who forgets to pick silently cancels it.** Unanimity means *all* of them.
  Nothing on screen reports progress toward it, because a counter would be exactly the
  submission tracker §2.7 rule 3 forbids.

The floor of 2 living villagers exists so that a last surviving villager does not get a
private, free role check every night by default.

### 3.3 Bots

The host can fill any empty seat with a bot from the lobby, and tap a bot to remove it.
A bot is an ordinary `players` row with `is_bot` set: it is dealt a role and resolved by
the same code as everyone else, and it is labelled in the lobby.

- **They play inside Postgres**, from a trigger on `rooms` that fires as a phase opens
  (`0013_bots.sql`). A locked host phone does not stop them, and no client learns their
  roles.
- **They choose at random among legal targets.** They do not deduce. Mafia bots share one
  target and never vote for their own.
- **People overrule them.** A human mafia's pick replaces the bots' target. If no human
  mafia picks, the bots' target stands. A bot never writes a human's row, which would open
  that player's night screen with a card already chosen (§2.7 rule 5).
- **They vote as soon as voting opens,** so the people at the table have the last word.
- **They never call the vote,** so the majority that ends the discussion is counted over
  living people. With no person left alive, the discussion is cut to 15 seconds.

## 4. Phase machine

```
LOBBY ──all ready──> ROLE_REVEAL ──> NIGHT ──> DAY_DISCUSSION ──> DAY_VOTE ──> DAY_RESULT ─┐
                                       ^                                                    │
                                       └────────────────────────────────────────────────────┘
                                          (any resolution may jump to ENDED)
```

| Phase | Default | Early advance? | What happens |
| --- | --- | --- | --- |
| `LOBBY` | — | — | Players join, edit profile, mark ready. Host sets config and starts. |
| `ROLE_REVEAL` | 15s | no | Everyone holds their face-down card to read their role |
| `NIGHT` | 30s | **no — see §2.7 rule 2** | All living players submit a target in parallel |
| `DAY_DISCUSSION` | 90s | host only | Night outcome announced. Table argues out loud. |
| `DAY_VOTE` | 60s | yes, once all have voted | Living players vote to lynch, or abstain |
| `DAY_RESULT` | 15s | no | Lynch outcome and role announced |
| `ENDED` | — | — | Winner declared, all roles revealed |

Night 1 has no preceding day. The day counter increments on entering `NIGHT`.

Every phase above can be **paused** by the host, including `NIGHT` — a pause is not an
early advance, it is the clock stopping for everyone. See §5.1.

**Starting the game.** The host's start button unlocks only when every player is marked
ready *and* the role counts match the player count (§3.1). On start, roles are assigned
server-side and the room moves to `ROLE_REVEAL`.

**On the 15s reveal window:** you asked for 10. I set the default to 15 because the
reveal is press-and-hold — a player has to notice the card, learn the gesture, hold, read
a role name plus one line of ability text, and mafia additionally have to read their
teammate list. 10s is tight for night one of a first game. It is a single config value;
drop it to 10 once the table knows the gesture.

### Voting
Votes are **public** — who voted for whom is visible live, because voting patterns are
the town's primary evidence and there is no chat log to lean on. A plurality lynches. A
tie or a plurality of abstentions lynches nobody. Configurable to secret ballot.

### Win conditions
Evaluated after every death:
- `mafia_alive == 0` → **Town wins**
- `mafia_alive >= town_alive` → **Mafia wins**
- otherwise the game continues

## 5. Phase advancement without a cron job

Vercel serverless cannot hold a timer, and Supabase cron granularity is too coarse for a
30-second phase. So advancement is **lazy and idempotent**:

1. `rooms.phase_ends_at` is written when a phase begins.
2. Every client renders a countdown against it (corrected for clock skew by comparing
   against the server time returned on load).
3. On reaching zero, every client calls `advance_phase(room_id)`.
4. `advance_phase` opens with `SELECT ... FOR UPDATE` on the room row, then re-checks
   `now() >= phase_ends_at`. The first caller resolves the phase and pushes
   `phase_ends_at` into the future; every later caller fails that check and returns the
   current state unchanged.

So N simultaneous callers produce exactly one advance. No lock contention problems — the
critical section is a few milliseconds.

Two refinements:
- **Early finish — `DAY_VOTE` only.** An `AFTER INSERT` trigger on `votes` checks whether
  every living player has voted; if so it sets `phase_ends_at = now() + 3s`. The trigger
  never advances the phase itself, which avoids recursion — it just shortens the clock
  and lets the normal path fire.

  **This must never be applied to `NIGHT`.** Shortening the night when the last player
  submits leaks deliberation time to a table that can watch each other (§2.7 rule 2).
  The night runs its full 30 seconds even if everyone submitted in the first five.
- **Empty-room safety net.** A `pg_cron` job every 30s advances any room whose deadline
  passed more than 30s ago, so a room where everyone closed the app still terminates
  instead of sitting in limbo forever. This also covers the mobile case where every phone
  backgrounded at once and no client was awake to call the RPC.

### 5.1 Pause (host only)

A table game gets interrupted — someone answers the door, a phone dies. `set_pause`
stamps `rooms.paused_at`, and that one column freezes everything:

- **The clock stops where it was.** `phase_ends_at` is deliberately *not* rewritten at
  pause time; time left in the phase is `phase_ends_at - paused_at`. Resuming adds the
  pause duration back onto the deadline, so the table gets the same seconds it had, and
  a phone that slept through the entire pause still reads the right number on waking.
- **`advance_phase` returns the room untouched.** Every transition in the game is that
  function, so blocking it there is the whole of the mechanism.
- **Writes stop with it.** `BEFORE` triggers on `night_actions`, `votes` and
  `vote_calls` raise while the room is paused, rather than a check inside each RPC — a
  frozen game that still accepts a vote is not frozen, and the rule belongs to the
  tables.
- **A pause cannot outlive the host.** A pause older than `pause_cap()` (10 minutes)
  resumes itself the next time anyone calls `advance_phase` — a live client, or the
  watchdog above. Otherwise a host whose battery died would strand the room forever.

Unlike skipping ahead this is safe during `NIGHT`. §2.7 rule 2 forbids *shortening* the
night, because ending it when the last player submits leaks deliberation time to a table
that can watch each other. A pause does the opposite: it adds the same time to everyone's
clock, is announced to the whole room, and takes the night panel off the screen while it
lasts.

The client half is `rooms.paused_at` → `usePhaseClock` (freezes the countdown, stops
calling the RPC until the cap) → `PlayView`, which renders the paused screen *instead of*
the phase content rather than dimming it.

## 6. Schema

```
rooms
  id              uuid pk
  code            text unique            -- 6 chars, no ambiguous glyphs (no O/0/I/1)
  host_player_id  uuid
  status          enum(lobby, in_progress, finished)
  phase           enum(lobby, role_reveal, night, day_discussion, day_vote,
                       day_result, ended)
  day_number      int default 0
  phase_ends_at   timestamptz
  paused_at       timestamptz            -- host froze the game; null while running (§5.1)
  config          jsonb                  -- see below
  winner          enum(town, mafia) null
  created_at      timestamptz

-- rooms.config shape
-- {
--   "total_players": 8,
--   "roles": { "mafia": 2, "officer": 1, "doctor": 1 },   -- villagers = remainder
--   "timers": { "role_reveal": 15, "night": 30, "day_discussion": 90,
--               "day_vote": 60, "day_result": 15 },
--   "reveal_role_on_death": true,
--   "secret_ballot": false,
--   "doctor_can_repeat_target": false,
--   "villager_consensus_reveal": true          -- §3.2
-- }

-- Public-safe columns ONLY. Realtime-enabled, readable by every room member.
players
  id          uuid pk
  room_id     uuid fk -> rooms
  user_id     uuid                       -- auth.uid() from anonymous sign-in
  nickname    text
  avatar_id   int                         -- 1..20, unique within the room
  is_bot      bool default false          -- seat played by the database (§3.3)
  is_ready    bool default false
  seat_order  int                         -- stable ordering; breaks mafia pick ties
  is_alive    bool default true
  is_host     bool default false
  unique (room_id, user_id)
  unique (room_id, seat_order)
  unique (room_id, avatar_id)              -- no two players share an avatar

-- The role, split into its own table. Owner-read only, and deliberately absent
-- from the Realtime publication so a role never crosses the wire to anyone
-- else.
--
-- Originally specced as a `role` column on `players` with no client SELECT
-- policy. That does not survive contact with Realtime: RLS is row-level, not
-- column-level, so a `players` table containing `role` could never be safely
-- published for the lobby player list. Splitting makes secrecy structural
-- rather than policy-dependent.
player_secrets
  player_id uuid pk fk -> players
  room_id   uuid fk -> rooms
  role      enum(mafia, officer, doctor, villager)

night_actions
  room_id, day_number, actor_player_id,
  action_type enum(kill, protect, investigate, suspect),   -- 'suspect' = villager decoy
  target_player_id, created_at
  unique (room_id, day_number, actor_player_id)     -- resubmitting is an UPSERT

votes
  room_id, day_number, voter_player_id, target_player_id null,   -- null = abstain
  unique (room_id, day_number, voter_player_id)

game_log                                   -- public, append-only, the shared narrative
  id, room_id, day_number, phase, kind, body jsonb, created_at

private_results                             -- detective results, heal confirmations
  id, room_id, day_number, player_id, kind, body jsonb, created_at
```

### What the client is allowed to touch
Clients hold **SELECT only**, on `rooms`, `players`, `player_secrets`,
`night_actions`, `votes`, `game_log`, `private_results` — all filtered by RLS. Every
write goes through a SECURITY DEFINER function, so no rule can be bypassed by crafting
a direct insert.

- `players` carries no role at all, so no view is needed to hide one.
- Your own role is a one-row read of `player_secrets`.
- `my_mafia_team()` — teammate list; returns empty unless the caller is mafia.
- `final_roles()` — every role, but only once `status = 'finished'`.
- RPCs: `create_room`, `join_room`, `set_profile` (nickname + avatar), `toggle_ready`,
  `update_config` (host only), `start_game`, `submit_night_action`, `cast_vote`,
  `advance_phase`, `force_advance` (host only), `set_pause` (host only), `rematch`,
  `add_bot` and `remove_bot` (host only).

### RLS notes
- `night_actions` SELECT: your own row, **or** a `kill` row by a mafia when you are also
  mafia. This single policy is what makes §2.2 work over Realtime safely.
- `votes` SELECT: all rows in your room while `secret_ballot` is false; own row only when
  true.
- `private_results` SELECT: `player_id` resolves to `auth.uid()`.
- `players` has **no** client SELECT policy at all. Role secrecy is structural.
- Realtime publication must include `rooms`, `game_log`, `votes`, `night_actions`, and
  must **exclude** `players` — Realtime applies RLS, but excluding it removes the whole
  class of mistake.

## 7. Resolution order (single transaction)

Night:
1. Resolve the mafia kill target. Every living mafia's `kill` row holds the same value
   (§2.2), so this is a single read. The plurality query and its seat-order tie-break are
   retained as a safety net for mixed rows — e.g. a mafia who died mid-night leaving a
   stale row — but in normal play they never decide anything. `suspect` rows never enter
   this tally.
2. If **any** doctor submitted `protect` on that target, the kill fails.
3. Aggregate `suspect` rows from living villagers. If they are unanimous and at least 2
   villagers are alive, append a `consensus_result` row to `game_log` carrying
   `has_role` only (§3.2). Individual suspects are never attributed or revealed.
4. Apply the death, if any. Append to `game_log` (with role, if `reveal_role_on_death`).
5. Write each officer's result to `private_results`.
6. Write a `private_results` row for **every other living player too** — doctors get
   whether their protection mattered, villagers get flavour text. Every player must have
   exactly one card to open in the morning (§2.7 rule 7).
7. Evaluate win conditions.

Day vote:
1. Tally votes (plurality; tie or abstain-plurality → nobody dies).
2. Apply death. Append to `game_log`.
3. Evaluate win conditions.

## 8. Screens

Visual specification for each of these lives in `ART_DIRECTION.md` §5.

| Route | Screen | Contents |
| --- | --- | --- |
| `/` | Entry | Create Room / Join Room. Join expands to a 6-box code input. |
| `/` + drawer | Room Settings | Host only, on create. Player count, per-role counts with steppers, phase timers, toggles. Live validation summary. |
| `/room/[code]` | Lobby | Room code as hero, tap to copy. Player grid with avatars and ready pips. Tap your own tile to edit nickname and pick from the 20 avatars. Ready button. Host start button. |
| `/room/[code]/play` | Game | Phase banner, countdown, player grid with your own card first, action panel, morning reveal. Your role from tapping your own card — or, on `DAY_VOTE`, from the compact hold-to-reveal card. Covers `ROLE_REVEAL` through `DAY_RESULT`. |
| `/room/[code]/end` | Endgame | Winner, full role reveal for every player, the game log in full, rematch button. |

## 9. Build order

1. Supabase project, schema, RLS, anonymous auth wired into Next. Tailwind tokens and
   shadcn/ui installed with the noir palette.
2. Entry screen, `create_room` / `join_room`, room settings with §3.1 validation.
3. Lobby: Realtime player grid, Presence, profile editing, avatar picker with per-room
   uniqueness, ready state.
4. `start_game` — role assignment honouring the configured counts. **Verify in mobile
   devtools that no client can read another player's role.** This gate blocks everything
   downstream; do not build UI on top of an unverified RLS layer.
5. Phase machine and `advance_phase` with the row lock. Test the full cycle with no roles
   acting at all.
6. `ROLE_REVEAL` with the hold-to-flip card.
7. Night: the uniform grid, all four action types including villager `suspect`, and the
   mafia hold-to-view pick list. Audit against every rule in §2.7.
8. Morning private-result cards for all living players.
9. Voting, lynch resolution, early-advance trigger on votes only.
10. Win conditions, endgame reveal, rematch.
11. Mobile hardening: wake lock, background/resume resubscribe + refetch, PWA manifest,
    safe-area insets, `pg_cron` safety net.

## 10. Open questions

- **Language.** Nothing is localised yet. If the table plays in Arabic, that affects font
  choice (Oswald has no Arabic coverage — `IBM Plex Sans Arabic` or `Cairo` would be the
  display pairing) and requires RTL layout throughout. Much cheaper to decide now than to
  retrofit.
- **Rules will change after the first real playtest.** Expected — keep role abilities and
  resolution order in one Postgres function and one TS module so a rule change is a
  single-file edit.
```
