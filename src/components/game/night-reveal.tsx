"use client";

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { PlateName } from "@/components/shared/player-tile";
import { PortraitPlate } from "@/components/shared/portrait-plate";
import {
  gridScale,
  PlayerGrid,
  type GridScale,
} from "@/components/shared/player-grid";
import {
  useVerdictWindow,
  verdictCard,
  VerdictFace,
  type OfficerVerdict,
} from "@/components/game/officer-verdict";
import {
  KILLS,
  KillScene,
  type KillKind,
} from "@/components/game/kill-scene";
import { useT } from "@/lib/i18n/provider";
import { playSound } from "@/lib/sound";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

/**
 * The morning reveal, told entirely in motion. No caption anywhere.
 *
 * In the game it plays once, on arrival. In /mock it waits for the gallery's
 * own trigger — see MockManualReveal below, because a gallery where every
 * morning scene launches an animation the moment you select it is unusable.
 *
 *   1. A highlight walks randomly across the table and slows to a stop.
 *   2. The chosen card lifts out of the grid and grows to the centre of the
 *      screen over a dimmed backdrop.
 *   3. Something kills them — a blade, a car, any of the six in
 *      kill-scene.tsx — and they fall: grey, struck through.
 *   4. If the doctor got there first, the grey lifts: green light sweeps up
 *      through the card and the cut heals shut.
 *   5. The card settles back into its slot in the grid.
 *
 * A save is not a different ending, it is the same ending undone — the table
 * watches the kill land before it sees it reversed.
 *
 * Steps 2 and 5 are one shared-layout transition: the grid card and the centred
 * card are the same `layoutId`, and only ever one of them is mounted, so Framer
 * Motion interpolates position and size in both directions. That is why there
 * is no AnimatePresence around the card itself — an exit animation would fight
 * the layout projection. The backdrop fades separately.
 *
 * Public and byte-identical on every screen, which is why it may use colour at
 * all: a mafia and a villager watch the same thing, so it leaks nothing
 * behavioural. The red and green are their own tokens, deliberately NOT the
 * mafia and doctor role colours. docs/ART_DIRECTION.md §1.
 *
 * Nothing here decides anything. The outcome already resolved server-side;
 * this only paces how the table finds out.
 */

type Phase =
  | "idle"
  | "cycling"
  | "focus"
  | "slash"
  | "fallen"
  | "revived"
  | "done";

/** Highlight hops, ramping fast to slow so it reads as "settling". */
const STEPS = 20;
/** Beat on the target before it lifts, so the landing registers. */
const SETTLE_MS = 300;
const GROW_MS = 440;
/** Long enough that the death lands before it is taken back. */
const FALLEN_MS = 850;
const REVIVE_MS = 1250;
/** Hold the finished state centred before dropping back into the grid. */
const LINGER_MS = 900;

function hopDelay(i: number): number {
  const t = i / (STEPS - 1);
  return 40 + 240 * t * t;
}

/**
 * Holds the reveal until the gallery asks for it, instead of playing it on
 * mount.
 *
 * /mock only. Selecting a morning scene would otherwise launch a two-second
 * animation every time, and the contact sheet would launch all of them at
 * once — you could never look at the grid underneath.
 *
 * The trigger itself lives in the gallery chrome, outside the phone frame, and
 * reaches the reveal by bumping `run`. Nothing may be added to the inside of a
 * phone that a player would not see: the frame has to be exactly their screen.
 *
 * A provider rather than a prop, for the same reason as MockForceReveal: the
 * game screens never wrap anything in a component called `MockManualReveal`,
 * so the real reveal cannot be accidentally disarmed while editing game UI.
 */
interface ManualReveal {
  manual: boolean;
  /** Each bump plays the sequence once. */
  run: number;
}

/** Shared with lynch-reveal.tsx, so one button in /mock drives both. */
export const ManualRevealContext = createContext<ManualReveal>({
  manual: false,
  run: 0,
});

export function MockManualReveal({
  run,
  children,
}: {
  run: number;
  children: React.ReactNode;
}) {
  const value = useMemo(() => ({ manual: true, run }), [run]);

  return (
    <ManualRevealContext.Provider value={value}>
      {children}
    </ManualRevealContext.Provider>
  );
}

/**
 * Tells the screen whether a reveal is still to come or under way, so that
 * nothing else gives the ending away first. `idle` is /mock waiting for its
 * trigger, where the grid already shows the truth.
 */
export function useReportSettled(
  settled: boolean,
  onSettled?: (settled: boolean) => void,
): void {
  // An effect event, because the callback is a new one on every tick.
  const report = useEffectEvent((value: boolean) => onSettled?.(value));
  useEffect(() => report(settled), [settled]);
}

export function NightReveal({
  players,
  /** Whoever the mafia chose. The highlight lands here. */
  targetId,
  outcome,
  kill,
  played = false,
  onSettled,
  verdict,
  meId,
  onSelectMe,
  className,
}: {
  players: Player[];
  targetId: string;
  outcome: "killed" | "saved";
  /** How. See killFor() in kill-scene.tsx. */
  kill: KillKind;
  /**
   * This phone has already watched it, so start from the end. A pause takes
   * the grid off the screen and puts it back, which must not kill them twice.
   */
  played?: boolean;
  onSettled?: (settled: boolean) => void;
  /**
   * The officer's own result, framed on the investigated player's card once
   * the reveal is out of the way. Null for every other role — this grid is
   * otherwise byte-identical on every phone.
   */
  verdict?: OfficerVerdict | null;
  /**
   * Your own card is tappable here too, for your role — the morning grid is
   * this component most days, so the gesture cannot live only in the plain
   * grid. Ignored while the reveal is running: a tap then would open a card
   * over the kill, and the cards are moving anyway.
   */
  meId?: string;
  onSelectMe?: () => void;
  className?: string;
}) {
  const { manual, run } = useContext(ManualRevealContext);
  // `played` changes the moment the reveal ends, and only its first value counts.
  const [skip] = useState(played && !manual);
  const [phase, setPhase] = useState<Phase>(
    manual ? "idle" : skip ? "done" : "cycling",
  );
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const t = useT();

  // What arms the sequence, and what replays it: the effect keys off `run`
  // rather than off `phase`, which it also sets. In the game it is armed from
  // the first render. In /mock it waits for the gallery's trigger — and waits
  // again for the *next* press when a scene is selected after an earlier one,
  // which is what the mount-time baseline is for. Without it, every morning
  // scene would autoplay as soon as the trigger had been pressed once.
  const [mountedAtRun] = useState(run);
  const armed = manual ? run > mountedAtRun : !skip;

  // Who is at the table, as a value. The effect below must not depend on the
  // `players` array itself: PlayView re-renders with the clock four times a
  // second and hands over a freshly sorted array each time, and every refetch
  // brings another. Depending on it restarted the sequence on each tick, so the
  // highlight shuffled forever and never landed.
  const seats = players.map((p) => p.id).join(",");

  // With reduced motion there is no centred card, so there is nowhere for a car
  // to come from. The cut is the one that can be drawn on a tile.
  const kind: KillKind = reduced ? "blade" : kill;

  useEffect(() => {
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) =>
      timers.push(window.setTimeout(fn, ms));
    const clear = () => {
      // Named `timer`, not `t` — `t` is the dictionary in this component.
      for (const timer of timers) window.clearTimeout(timer);
    };

    // Nothing happens until asked — /mock only; in the game `armed` is true
    // from the start.
    if (!armed) return clear;

    // Reduced motion gets the ending immediately: no shuffle, no modal, and no
    // fake death it did not ask for. It stops at the outcome rather than at
    // "done" so the slash and the green frame stay visible in the grid — the
    // result still has to be legible without any animation.
    if (reduced) {
      // Scheduled rather than set inline: a synchronous setState in an effect
      // body cascades an extra render before paint, which the React Compiler
      // lint rightly rejects. One mechanism for every transition.
      at(0, () => {
        setHighlightId(targetId);
        playSound(KILLS[kind].sound);
        setPhase(outcome === "saved" ? "revived" : "fallen");
      });
      return clear;
    }

    const ids = seats.split(",");

    // Back to the top of the sequence. Only does anything on a /mock replay —
    // on the first run the phase is already "cycling" — and it is what lets the
    // gallery's trigger interrupt a reveal that is still playing.
    at(0, () => {
      setHighlightId(null);
      setPhase("cycling");
    });

    // Built here, not in a useMemo: picking at random during render would
    // differ between the server and client pass and break hydration.
    let elapsed = 0;
    for (let i = 0; i < STEPS; i++) {
      elapsed += hopDelay(i);
      // The last hop is the real one. Everything before it is noise.
      const id =
        i === STEPS - 1
          ? targetId
          : (ids[Math.floor(Math.random() * ids.length)] ?? targetId);
      at(elapsed, () => setHighlightId(id));
    }

    const focusAt = elapsed + SETTLE_MS;
    const slashAt = focusAt + GROW_MS;
    const fallenAt = slashAt + KILLS[kind].strikeMs;

    at(focusAt, () => {
      setPhase("focus");
      // Starts with the lift, not the strike: the first GROW_MS of every
      // recording is the breath in, and what follows lands with the picture.
      playSound(KILLS[kind].sound);
    });
    at(slashAt, () => setPhase("slash"));
    at(fallenAt, () => setPhase("fallen"));

    if (outcome === "saved") {
      const revivedAt = fallenAt + FALLEN_MS;
      at(revivedAt, () => {
        setPhase("revived");
        playSound("saved");
      });
      at(revivedAt + REVIVE_MS, () => setPhase("done"));
    } else {
      at(fallenAt + FALLEN_MS + LINGER_MS, () => setPhase("done"));
    }

    return clear;
  }, [seats, targetId, outcome, kind, reduced, armed, run]);

  useReportSettled(
    phase === "idle" ||
      phase === "done" ||
      // Where reduced motion stops.
      (Boolean(reduced) && (phase === "fallen" || phase === "revived")),
    onSettled,
  );

  const revived = phase === "revived";
  const struck = phase === "slash" || phase === "fallen" || revived;
  const cut = struck && kind === "blade";
  const fallen = phase === "fallen" || revived;
  const focused =
    !reduced &&
    (phase === "focus" || phase === "slash" || phase === "fallen" || revived);

  /** While running, the animation owns the target's appearance. Otherwise the
      real row does — so before it starts, and after it finishes, the grid
      simply tells the truth. */
  const animating = phase !== "idle" && phase !== "done";

  // Held back until the reveal is not running: while it is, the table sits
  // behind a dimmed backdrop and the attacked card carries the reveal's own
  // red or green, so a card turning over would either be unseen or be read as
  // part of the killing. In /mock the reveal waits to be triggered, so the
  // verdict shows on arrival and again after each replay.
  //
  // Reduced motion never leaves its outcome phase — there is no animation to
  // wait out — so it arms immediately. On the one card that is both the
  // attacked player and the investigated one, the verdict's back face then
  // covers the kill for its five seconds rather than following it. Accepted:
  // the card turns back and the outcome is in the grid for the rest of the
  // morning, so it arrives late rather than not at all.
  const verdictOpen = useVerdictWindow(
    Boolean(verdict) && (reduced || !animating),
  );

  const target = players.find((p) => p.id === targetId);

  // Cards grow to fill the morning screen, so a six-player table does not play
  // its reveal out on thumbnails. See src/components/shared/player-grid.tsx.
  const scale = gridScale(players.length);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <PlayerGrid>
        {players.map((p) => {
          const isTarget = p.id === targetId;

          // The server already flipped is_alive, so mid-animation the victim
          // would render grey before the slash lands. Let the animation drive
          // the target while it runs, and the real row the rest of the time.
          // Anyone who died on an earlier night stays grey throughout.
          const dead =
            isTarget && animating ? fallen && !revived : !p.is_alive;

          const mine = Boolean(onSelectMe) && p.id === meId;

          // The cell keeps its footprint while the card is away at the centre,
          // so the grid does not reflow under the modal. Yours is the cell that
          // is also a button — nothing inside RevealCard is interactive, so it
          // nests legally.
          const card =
            isTarget && focused ? null : (
              <RevealCard
                layoutId={`night-reveal-${p.id}`}
                player={p}
                dead={dead}
                highlighted={highlightId === p.id && phase === "cycling"}
                cut={isTarget && cut}
                revived={isTarget && revived}
                scale={scale}
                className={verdictCard(verdict ?? null, verdictOpen, p.id)}
              />
            );

          // The back of the card, over the cell rather than inside the card —
          // the card is a shared-layout element and must not sit under a
          // rotating ancestor. `relative` on the cell is what positions it.
          const face = (
            <VerdictFace
              verdict={verdict}
              open={verdictOpen}
              playerId={p.id}
            />
          );

          return mine ? (
            <button
              key={p.id}
              type="button"
              disabled={animating}
              onClick={onSelectMe}
              className={cn("hold-target relative h-full", scale.cell)}
            >
              {card}
              {face}
            </button>
          ) : (
            <div key={p.id} className={cn("relative h-full", scale.cell)}>
              {card}
              {face}
            </div>
          );
        })}
      </PlayerGrid>

      <AnimatePresence>
        {focused ? (
          <motion.div
            key="backdrop"
            className="bg-ink-950/85 fixed inset-0 z-30 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          />
        ) : null}
      </AnimatePresence>

      {phase === "cycling" && target ? <PreloadFace player={target} /> : null}

      {/* Deliberately outside AnimatePresence — see the note above. */}
      {focused && target ? (
        <div className="@container-size pointer-events-none fixed inset-0 z-40 flex items-center justify-center overflow-hidden">
          <KillScene kind={kind} struck={struck} revived={revived}>
            <RevealCard
              layoutId={`night-reveal-${target.id}`}
              player={target}
              dead={fallen && !revived}
              cut={cut}
              split={fallen && kind === "blade"}
              revived={revived}
              scale={scale}
              big
            />
          </KillScene>
        </div>
      ) : null}

      {/* Not rendered visually — the animation is the message. Present so a
          screen reader still gets the outcome, since the reveal is otherwise
          pure motion. */}
      <p className="sr-only" aria-live="polite">
        {phase === "idle" || phase === "cycling"
          ? ""
          : revived || (phase === "done" && outcome === "saved")
            ? t.reveal.srSurvived(target?.nickname ?? t.common.someone)
            : fallen || phase === "done"
              ? t.reveal.srKilled(target?.nickname ?? t.common.someone)
              : ""}
      </p>
    </div>
  );
}

/**
 * Also the card in lynch-reveal.tsx.
 *
 * One card, rendered either in the grid or centred and enlarged. Shared so the
 * two states cannot drift, and so `layoutId` has an identical subtree to
 * interpolate between.
 */
export function RevealCard({
  layoutId,
  player,
  dead,
  highlighted = false,
  cut,
  split = false,
  revived,
  scale,
  big = false,
  className,
}: {
  /** Omit for a card that should not fly to or from anywhere. */
  layoutId?: string;
  player: Player;
  dead: boolean;
  /** Where the roulette is right now, during the cycling phase only. */
  highlighted?: boolean;
  cut: boolean;
  /**
   * The cut has finished drawing and the card is in two pieces. Centred card
   * only — at grid size the offset would be most of a tile.
   */
  split?: boolean;
  revived: boolean;
  /** Grid geometry. Ignored while `big` — the centred card has its own size. */
  scale: GridScale;
  big?: boolean;
  /** Last, so the officer verdict's fade-out wins over the card's own state. */
  className?: string;
}) {
  // While the card is in pieces the shards carry the whole of it — face,
  // panel and border alike — so the element they sit in has to get out of the
  // way: no fill, no frame, and no clipping, or the halves would slide out
  // over an intact card and be clipped doing it.
  //
  // A save puts it back: the shards fade as they close, so the card underneath
  // has to be whole again by then, green frame and all.
  const broken = split && big;
  const apart = broken && !revived;

  return (
    <motion.div
      layoutId={layoutId}
      // Scale via Framer rather than a CSS class: layoutId already owns this
      // element's transform, and a Tailwind `scale-*` would be overwritten by
      // the layout projection mid-animation.
      animate={{ scale: highlighted ? 1.06 : 1 }}
      // Per property: the flight to centre is a long ease, but the roulette
      // pops between cards every 40ms at the start and must not lag behind it.
      transition={{
        layout: { duration: GROW_MS / 1000, ease: [0.3, 0.9, 0.25, 1] },
        scale: { duration: 0.1 },
      }}
      className={cn(
        "bg-ink-900 border-ink-700 relative flex flex-col overflow-hidden border text-start",
        big
          ? "h-80 w-64 rounded-xl"
          : cn("h-full rounded-sm", scale.cell),
        highlighted && "lamp border-brass-500",
        cut && !revived && "border-blood",
        revived && "night-revive-frame",
        broken && "overflow-visible",
        apart && "border-transparent bg-transparent",
        className,
      )}
    >
      {/* `layout` on both halves so Framer undoes the card's own scaling on
          them: a grid cell and the centred card are different shapes, and
          without it the face would be squashed all the way to the middle. */}
      <motion.div
        layout
        className={cn("flex min-h-0 w-full flex-1", apart && "opacity-0")}
      >
        <PortraitPlate
          avatarId={player.avatar_id}
          nickname={player.nickname}
          dead={dead}
          sizes={big ? "264px" : scale.portraitSizes}
          quality={big ? 90 : scale.portraitQuality}
        />
      </motion.div>

      <motion.div
        layout
        className={cn(
          "bg-ink-950 w-full shrink-0",
          // Rounded itself: a card that has been in pieces no longer clips.
          big ? "rounded-b-xl px-4 py-2" : "px-2 py-1",
          apart && "opacity-0",
        )}
      >
        <PlateName dead={dead} className={big ? "text-3xl" : scale.nickname}>
          {player.nickname}
        </PlateName>
      </motion.div>

      {broken ? (
        <>
          <span
            className={cn(
              "night-shard night-shard-high",
              revived && "night-shard-heal",
            )}
            aria-hidden
          >
            <ShardFace player={player} dead={dead} />
          </span>
          <span
            className={cn(
              "night-shard night-shard-low",
              revived && "night-shard-heal",
            )}
            aria-hidden
          >
            <ShardFace player={player} dead={dead} />
          </span>
        </>
      ) : null}

      {cut ? (
        <span
          className={cn("night-slash", revived && "night-slash-heal")}
          aria-hidden
        />
      ) : null}

      {revived ? <span className="night-revive" aria-hidden /> : null}
    </motion.div>
  );
}

/**
 * Fetches the centred card's portrait before the card is there to show it. It
 * is a larger file than the grid's, and without this a slow phone lifts out an
 * empty frame.
 */
export function PreloadFace({ player }: { player: Player }) {
  return (
    <span
      className="pointer-events-none invisible fixed inset-0 flex"
      aria-hidden
    >
      <PortraitPlate
        avatarId={player.avatar_id}
        nickname={player.nickname}
        sizes="264px"
        quality={90}
      />
    </span>
  );
}

/**
 * A still copy of the centred card, drawn inside each shard. Both shards hold
 * the whole card and are masked down to opposite sides of the cut, so between
 * them they show exactly what the intact card showed — which is why the real
 * face is hidden underneath while they are up.
 *
 * Hard-coded to the `big` geometry rather than taking a GridScale: only the
 * centred card ever breaks, and it is always this size.
 *
 * Deliberately not `motion` elements. They mount after the flight to centre
 * has landed, so there is no layout left to animate, and a second element
 * claiming `layout` would only give Framer a third subtree to project.
 */
function ShardFace({ player, dead }: { player: Player; dead: boolean }) {
  return (
    <span className="bg-ink-900 border-blood absolute inset-0 flex flex-col overflow-hidden rounded-xl border">
      <PortraitPlate
        avatarId={player.avatar_id}
        nickname={player.nickname}
        dead={dead}
        sizes="264px"
        quality={90}
      />
      <span className="bg-ink-950 block w-full shrink-0 px-4 py-2">
        <PlateName dead={dead} className="text-3xl">
          {player.nickname}
        </PlateName>
      </span>
    </span>
  );
}
