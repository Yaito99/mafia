# Mafia — Art Direction & Avatar Generation

## 1. Visual direction

**Theme: gaslight noir.** 1920s–30s prohibition-era crime fiction. Near-black
backgrounds, heavy contrast, warm brass light as the only real warmth on screen. The
table is lit by a single hanging bulb; everything else recedes.

Why it fits: the game is about hidden information, so the UI should feel like it is
withholding something. Dark surfaces, light that falls off fast, text that emerges from
shadow rather than sitting on a panel.

**Portraits under one lamp.** The twenty portraits are the picture on every screen, so
they are never shrunk into circles beside a label. A player is a card: the portrait, cropped
at the shoulders, with the nickname set under it in the display face like a caption on a
wanted poster. Light is state. A player who is ready, voted for, or chosen has the lamp on
them (`.lamp`); one who is not ready sits in the dark. Every lit state also has a tick, a
count, or a word, because light alone does not survive a dim phone.

The lamp only ever shows what the whole table may know, or what is identical on every role's
screen. It never carries anything about a role. `src/components/shared/portrait-plate.tsx`.

### Palette

Built as Tailwind 4 `@theme` tokens in `globals.css`. Compatible with shadcn/ui's dark
theme variables.

```css
@theme {
  /* Surfaces — near-black, barely separated */
  --color-ink-950: #09090b; /* page background */
  --color-ink-900: #121214; /* card */
  --color-ink-850: #18181b; /* elevated card, popover */
  --color-ink-800: #1f1f23; /* input, hover */
  --color-ink-700: #27272a; /* border */
  --color-ink-600: #3f3f46; /* border strong, disabled text */

  /* Text */
  --color-bone-50: #fafaf9; /* primary text */
  --color-bone-300: #a1a1aa; /* muted text */
  --color-bone-500: #8a8a93; /* small print / placeholder, 5.8:1 on ink-950 */

  /* Brand accent — brass gaslight. The only warm colour in the chrome. */
  --color-brass-400: #e3be78;
  --color-brass-500: #d4a24c; /* primary actions, focus rings, active phase */
  --color-brass-600: #a87c32;

  /* Role colours — NEVER used in night UI. Role cards and endgame reveal only. */
  --color-role-mafia: #9b1c1c; /* deep arterial crimson */
  --color-role-officer: #3f6fa8; /* cold steel blue */
  --color-role-doctor: #2f7d63; /* oxidised copper green */
  --color-role-villager: #6b6b74; /* warm grey, deliberately plain */

  /* The same four for small text on ink, where the ones above are too dark to read */
  --color-role-mafia-ink: #e07a7a;
  --color-role-officer-ink: #8db4e2;
  --color-role-doctor-ink: #6cc0a1;
  --color-role-villager-ink: #a1a1aa;

  /* State */
  --color-danger: #dc2626; /* elimination, destructive actions */
  --color-alive: #d4a24c;
  --color-dead: #52525b; /* dead players render desaturated + 40% opacity */
}
```

**Hard rule:** role colours appear on exactly two surfaces — your own role card, and the
end-of-game reveal. Night and day screens are strictly `ink` + `bone` + `brass`, because
co-located players can see each other's screens from across the table. See
`GAME_DESIGN.md` §2.7.

### Typography

- **Display** — `Oswald` (condensed, uppercase). Phase banners, room codes, headings.
  Reads like a wanted poster or a newspaper headline.
- **UI / body** — `Inter`. Everything else.
- **Numerals** — `Inter` with `font-variant-numeric: tabular-nums` so countdown timers
  don't jitter.

Loaded via `next/font/google`, self-hosted automatically.

Room codes: Oswald, uppercase, `letter-spacing: 0.12em`, brass, very large. The code is the
single most-read string in the app — it gets read aloud across a table.

### Arabic

The game ships in English and Arabic (`src/lib/i18n/`). Arabic is not a font swap — it
changes three things in the type system, all handled by the `[lang="ar"]` block at the
foot of `globals.css`:

- **Display** — `Noto Kufi Arabic` stands in for Oswald, which has no Arabic coverage at
  all. Geometric and flat-sided: the closest thing in Arabic to the wanted-poster weight
  the display face is there for.
- **UI / body** — `Cairo` stands in for Inter.
- **Letter-spacing comes off.** Arabic is a joined script, and `tracking-widest` pries
  the glyphs apart at the joins until the word stops reading as a word. The display type
  leans on tracking everywhere, so every one of those has to be undone.

Two strings keep their Latin treatment in both languages, marked with the `.latin`
utility: the room code and the field it is typed into. The code alphabet is `A–Z` and
`2–9` whatever the interface language is, so it stays left-to-right, keeps its wide
tracking, and stays the string that gets read aloud. Countdowns (`.tabular`) keep their
Western digits and tabular figures for the same reason — and because Arabic-Indic digits
would break `tabular-nums` and make the timer jitter.

**Hard rule, inherited from §2.7 rule 5:** a translated night prompt is still one short
line. Every role's night screen must stay the same shape in every language — if the
Arabic prompt wraps to two lines where the English fits on one, the screens are no
longer identical and a glance can tell them apart.

### Texture and motion

- A fixed, very subtle film-grain overlay (`opacity: 0.025`, SVG `feTurbulence`,
  `pointer-events: none`) over the whole app. Stops large black fields looking flat.
- One radial vignette behind the player grid — the hanging-bulb pool of light.
- Motion is slow and heavy: `cubic-bezier(0.4, 0, 0.2, 1)`, 200–300ms. No bounce, no
  spring. The card flip is the one exception and gets 500ms.
- Phase transitions fade through black. Never slide.

### shadcn/ui components used

`button`, `card`, `dialog`, `drawer`, `input`, `label`, `slider`, `badge`, `avatar`,
`separator`, `tabs`, `sonner`, `progress`, `tooltip`, `alert`, `skeleton`,
`alert-dialog`, `scroll-area`.

Install with the dark/zinc base theme, then override the CSS variables above.

---

## 2. Avatar set — 20 player portraits

### CRITICAL CONSTRAINT: avatars must be role-neutral

Not one of the 20 may suggest a role. No white coats or stethoscopes. No badges,
uniforms, or handcuffs. No guns, no violin cases, no pinstripe-and-tommy-gun gangsters.

If one avatar reads as "the doctor," the player who picks it is marked before night one —
and the player who _avoids_ it is signalling too. All 20 are ordinary 1920s civilians.
Distinction between them comes from silhouette, not profession.

### Generation notes

- **1:1 square, 1024×1024**, exported as **transparent PNG**, downscaled to 256px for
  delivery (they render at 48–64px in the lobby grid, 96px on a profile).
- **Shoulders-up bust, centred, facing the viewer.** Consistent crop matters more than
  any single image — mismatched zoom across a grid looks broken.
- **Generate all 20 with the same model and the same style block.** Produce #1 first,
  then pass it back as a style reference for the remaining 19. Do not mix models.
- Each character's identifier must survive at 48px, which means **hat shape and hair
  shape** — not fine facial detail. That's why the set is heavy on distinct headwear.

### The style block

Append this verbatim to every one of the 20 prompts:

> flat vector portrait illustration, shoulders-up bust, centred, facing viewer, 1920s
> prohibition-era film noir, limited palette of desaturated charcoal grey and deep warm
> brown with a single brass-gold accent, soft rim light from the upper left, thick
> confident linework, subtle film grain, calm neutral expression, no text, no logos, no
> badges, no uniforms, no weapons, transparent background, square composition,
> consistent art style across the set

### The 20 prompts

| # | Prompt (prepend to the style block) |
| --- | --- |
| 1 | A young man with slicked-back black hair and a thin moustache, loose unbuttoned collar over a pinstripe waistcoat |
| 2 | A woman with a short black finger-waved bob, a beaded headband across her forehead, holding a long thin cigarette holder |
| 3 | An older man with a full grey beard under a flat newsboy cap, heavy wool overcoat with the collar turned up |
| 4 | A woman in a deep red cloche hat pulled low over her brow, a long strand of pearls, sharply arched eyebrows |
| 5 | A young woman with tight dark curls and round tortoiseshell glasses, wearing a chunky knitted cardigan |
| 6 | A bald man with a dark pointed goatee and small round wire-rimmed glasses, stiff high collar and a bow tie |
| 7 | A woman with long auburn hair falling from under a wide-brimmed felt hat, fur-trimmed coat collar |
| 8 | A freckled teenage boy with messy sandy hair, oversized suspenders over a rolled-sleeve work shirt |
| 9 | A man with a scar through one eyebrow and closely buzzed hair, thick ribbed turtleneck sweater |
| 10 | An elderly woman with silver hair in a tight high bun, delicate lace shawl, pince-nez spectacles on a chain |
| 11 | A dark-skinned man with close-cropped hair and a neat trimmed moustache, three-piece suit with a folded pocket square |
| 12 | A dark-skinned woman with voluminous natural curls, large gold hoop earrings, a silk scarf knotted at her neck |
| 13 | An East Asian man with a round face and neatly side-parted hair, round glasses, buttoned wool vest |
| 14 | An East Asian woman with straight shoulder-length hair and a blunt fringe, high-necked blouse with a jade brooch |
| 15 | A South Asian man with thick black hair and a full groomed beard, richly embroidered waistcoat |
| 16 | A South Asian woman with a long braid over one shoulder, a small gold nose stud, draped shawl |
| 17 | A Middle Eastern man with dark wavy hair and heavy stubble, a chequered keffiyeh scarf loose around his neck |
| 18 | A Middle Eastern woman in a muted charcoal silk hijab, thin gold-rimmed glasses |
| 19 | A heavy-set man with a waxed handlebar moustache under a bowler hat, loudly checked jacket |
| 20 | A woman with a sharp jaw and platinum-blonde finger-waved hair, dark lipstick, fur stole over one shoulder |

Save as `public/avatars/1.png` … `20.png` (no zero padding).

Any id without a file falls back to initials on a deterministic tint, so the
game is fully playable before all 20 exist. The app renders these through
`next/image`, which downscales and re-encodes per request size — so large
source PNGs are fine functionally, though exporting at 512px keeps the repo
sane.

---

## 3. Role emblems

Four emblems, shown on the role card and on a player's profile after death or at
endgame. Not avatars — these are flat symbols, like a stamped seal or a brand mark.

Shared style block for all four:

> flat vector emblem, single-colour silhouette on transparent background, centred,
> heavy weight, slight letterpress texture, circular containment, 1920s art-deco
> engraving sensibility, no text, square composition, 512×512

| Role     | Prompt                                                                                            | Colour    |
| -------- | ------------------------------------------------------------------------------------------------- | --------- |
| Mafia    | A black fedora seen from the front, its brim casting a hard shadow that hides the face entirely   | `#9B1C1C` |
| Officer  | An art-deco magnifying glass crossed over a lantern, geometric and symmetrical                    | `#3F6FA8` |
| Doctor   | An art-deco caduceus simplified to two mirrored strokes around a central line, enclosed in a ring | `#2F7D63` |
| Villager | A plain lit candle with a single straight flame, deliberately humble                              | `#6B6B74` |

The villager emblem should look _unremarkable_ next to the other three. That's the point
— and it means a dead villager's reveal carries the right emotional weight.

---

## 4. Mobile is the only target

Designed for a phone in portrait, held one-handed, at low brightness, in a room with
other people. Desktop gets a centred max-width column and is otherwise an afterthought.

**Layout**

- Portrait only. Lock orientation via the manifest.
- `100dvh`, never `100vh` — iOS Safari's collapsing toolbar makes `vh` wrong.
- Respect `env(safe-area-inset-bottom)` so primary buttons clear the home indicator.
- Primary actions live in the **bottom third**, within thumb reach. Confirm buttons are
  full-width and at least 52px tall.
- Player grid is 3 columns on phones. Tile = portrait card with the nickname beneath,
  104px tall at the very least. Never horizontally scrolling.
- Body text minimum 16px, otherwise iOS zooms the viewport on input focus.

**Touch**

- No hover-dependent anything. No tooltips — inline helper text instead.
- Settings and the avatar picker are bottom-sheet `drawer`s, not centred `dialog`s.
- Press-and-hold fights the browser. On every hold target set
  `user-select: none`, `-webkit-touch-callout: none`, `touch-action: manipulation`,
  and `preventDefault` on `contextmenu`. Hold threshold 180ms, with a brass progress
  ring so the gesture is discoverable.
- Haptics on phase change via `navigator.vibrate` — **the same pattern for every role**,
  or the buzz itself becomes a tell in a quiet room.

**Staying alive on a phone**

- `navigator.wakeLock` during active play. A 3-minute discussion phase must not let the
  screen sleep, and re-request it on `visibilitychange`.
- iOS Safari suspends websockets when the app backgrounds. On resume, do not trust the
  Realtime channel: re-subscribe _and_ refetch full room state, then reconcile. Treat
  Realtime as an invalidation signal, never as the only source of truth.
- Because phase advancement is deadline-based and server-authoritative
  (`GAME_DESIGN.md` §5), a player whose phone slept for 40s recovers correctly on its own
  — the countdown is derived from `phase_ends_at`, not from a local timer.
- Ship as an installable PWA: `display: standalone`, dark theme-color, maskable icon.
  Removes the URL bar, which is worth roughly 90px of vertical space.

## 5. Screen-by-screen design notes

### Screen 1 — Entry (`/`)

Three portraits under the lamp, the middle one lit and the outer two in shadow, with the
wordmark in Oswald across their chests. Two actions only: **Create Room** (brass,
filled) and **Join Room** (ghost, bordered). Join expands inline into a 6-character code
input — one box per character, auto-advancing, uppercase, monospaced-feel.
No ambiguous glyphs: the alphabet excludes `O`, `0`, `I`, `1`.

### Screen 1b — Room Settings (host only, on create)

A `drawer` on mobile, `dialog` on desktop. Player count, then per-role counts with
steppers, then the phase timers. Live validation strip at the bottom:
`8 players — 2 Mafia, 1 Officer, 1 Doctor, 4 Villagers`. Invalid configurations disable
the create button and say why. See `GAME_DESIGN.md` §3.1.

### Screen 2 — Lobby (`/room/[code]`)

The room code is the hero element, large and brass, tappable to copy. Below it, the
player grid: portrait, nickname, a ready tick, and the lamp on everyone who is ready. Tapping your own tile opens profile editing —
nickname field plus the 20-avatar picker in a 4×5 grid, taken avatars dimmed and locked.
There is one primary button and it is always your next step: ready up, then, for the host,
start, which stays disabled until every player is ready and the count is legal.

### Screen 3 — Role reveal

Full-bleed black. A single face-down card, centred, brass filigree on its back —
**identical for every player**. Press and hold to flip; release and it flips back. Role
colour, emblem, name, and one line of ability text live on the face. A 10-second
countdown runs underneath, then the screen fades to black and night one begins.

### Night

Monochrome. Phase banner, countdown, and the player grid. Your prompt sits above the
grid and is the only thing that differs by role — one line of text, same position, same
size, no colour. Select a tile, confirm. Both are reversible until the clock runs out.
No submission counter anywhere on screen.

### Day

Same grid, lit warmer. The night's outcome appears as a log entry at the top. During
discussion the grid is inert. During voting, tiles become vote targets and accumulate
a visible count and the names of their voters, since daytime votes are public.
