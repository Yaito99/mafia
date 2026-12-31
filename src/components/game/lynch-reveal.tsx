"use client";

import { useContext, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { gridScale, PlayerGrid } from "@/components/shared/player-grid";
import {
  ManualRevealContext,
  PreloadFace,
  RevealCard,
  useReportSettled,
} from "@/components/game/night-reveal";
import { useT } from "@/lib/i18n/provider";
import { playSound } from "@/lib/sound";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

/**
 * The verdict, carried out: whoever the table voted out goes down the well.
 *
 *   1. Their card lifts out of the grid to the centre, and a well rises from
 *      the foot of the screen.
 *   2. The card is kicked, tumbles up and over, and drops in.
 *   3. A beat of nothing. Then the splash.
 *   4. The well sinks away, and their card is back in the grid, grey.
 *
 * No shuffle at the start, unlike the morning. The table chose this in the
 * open and already knows who it is; pretending to look for them would be a lie.
 *
 * Shares its card, its flight to the centre and its /mock trigger with
 * night-reveal.tsx. What it does not share is the way back: the card is at the
 * bottom of a well, so it must not fly home. The grid card that replaces it has
 * no `layoutId`, and simply fades in.
 *
 * Public and identical on every screen, like the morning. No blood: that red
 * belongs to the mafia's kill, and this one is the town's.
 */

type Phase = "idle" | "waiting" | "lifted" | "thrown" | "sunk" | "done";

/** Long enough to see the verdict screen before it starts moving. */
const WAIT_MS = 700;
/** The flight to the centre, and a moment to look them in the face. */
const LIFT_MS = 1150;
/** `.lynch-throw` in globals.css. The splash is another 450ms behind it. */
const THROW_MS = 1500;
const SPLASH_MS = 1700;

export function LynchReveal({
  players,
  targetId,
  played = false,
  onSettled,
  meId,
  onSelectMe,
}: {
  players: Player[];
  /** Whoever was voted out. */
  targetId: string;
  /** As in NightReveal: already watched on this phone, so start from the end. */
  played?: boolean;
  onSettled?: (settled: boolean) => void;
  meId: string;
  onSelectMe: () => void;
}) {
  const { manual, run } = useContext(ManualRevealContext);
  const [skip] = useState(played && !manual);
  const [phase, setPhase] = useState<Phase>(
    manual ? "idle" : skip ? "done" : "waiting",
  );
  const reduced = useReducedMotion();
  const t = useT();

  // As in NightReveal: in /mock, wait for a press made after this mounted.
  const [mountedAtRun] = useState(run);
  const armed = manual ? run > mountedAtRun : !skip;

  // Nothing here may depend on `players`: it is a new array on every tick of
  // the clock, and would restart the throw four times a second.
  useEffect(() => {
    if (!armed) return;

    const timers: number[] = [];
    const at = (ms: number, fn: () => void) =>
      timers.push(window.setTimeout(fn, ms));

    if (reduced) {
      at(0, () => {
        setPhase("done");
        playSound("thrown");
      });
    } else {
      const thrownAt = WAIT_MS + LIFT_MS;
      at(0, () => setPhase("waiting"));
      at(WAIT_MS, () => setPhase("lifted"));
      at(thrownAt, () => {
        setPhase("thrown");
        playSound("thrown");
      });
      at(thrownAt + THROW_MS, () => setPhase("sunk"));
      at(thrownAt + THROW_MS + SPLASH_MS, () => setPhase("done"));
    }

    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [targetId, reduced, armed, run]);

  const away = phase === "lifted" || phase === "thrown" || phase === "sunk";
  const settled = phase === "idle" || phase === "done";
  useReportSettled(settled, onSettled);
  const target = players.find((p) => p.id === targetId);
  const scale = gridScale(players.length);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <PlayerGrid>
        {players.map((p) => {
          const isTarget = p.id === targetId;

          // The server has already flipped is_alive. Until the card is down the
          // well, the one being voted out still has their colour.
          const card =
            isTarget && away ? null : (
              <RevealCard
                key={isTarget && settled ? "after" : "before"}
                layoutId={
                  isTarget && !settled ? `lynch-reveal-${p.id}` : undefined
                }
                player={p}
                dead={isTarget && !settled ? false : !p.is_alive}
                cut={false}
                revived={false}
                scale={scale}
                className={
                  isTarget && phase === "done"
                    ? "animate-in fade-in duration-700"
                    : undefined
                }
              />
            );

          return p.id === meId ? (
            <button
              key={p.id}
              type="button"
              disabled={!settled}
              onClick={onSelectMe}
              className={cn("hold-target relative h-full", scale.cell)}
            >
              {card}
            </button>
          ) : (
            <div key={p.id} className={cn("relative h-full", scale.cell)}>
              {card}
            </div>
          );
        })}
      </PlayerGrid>

      <AnimatePresence>
        {away ? (
          <motion.div
            key="backdrop"
            className="bg-ink-950/85 fixed inset-0 z-30 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
          />
        ) : null}
      </AnimatePresence>

      {phase === "waiting" && target ? <PreloadFace player={target} /> : null}

      {/* Back to front: the far side of the well, the card, the water it throws
          up, and the near wall that hides them. A size container because the
          fall is measured against this box: it is the phone's screen in the
          game and the frame in /mock, and `dvh` is only ever the first. */}
      <div className="@container-size pointer-events-none fixed inset-0 z-40 overflow-hidden">
        <AnimatePresence>
          {away ? (
            <Well key="far">
              <WellFar />
            </Well>
          ) : null}
        </AnimatePresence>

        {(phase === "lifted" || phase === "thrown") && target ? (
          <div className="absolute inset-0 flex items-center justify-center pb-40">
            <div className={cn(phase === "thrown" && "lynch-throw")}>
              <RevealCard
                layoutId={`lynch-reveal-${target.id}`}
                player={target}
                dead={false}
                cut={false}
                revived={false}
                scale={scale}
                big
              />
            </div>
          </div>
        ) : null}

        <AnimatePresence>
          {away ? (
            <Well key="near">
              {phase === "sunk" ? <Splash /> : null}
              <WellNear />
            </Well>
          ) : null}
        </AnimatePresence>
      </div>

      {/* The animation is the message; this is the message for anyone who
          cannot see it. */}
      <p className="sr-only" aria-live="polite">
        {phase === "sunk" || phase === "done"
          ? t.reveal.srLynched(target?.nickname ?? t.common.someone)
          : ""}
      </p>
    </div>
  );
}

/** Both halves of the well ride up and sink together, so they share one box. */
function Well({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      className="absolute inset-x-0 bottom-0 mx-auto aspect-2/1 w-full max-w-105"
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ duration: 0.6, ease: [0.4, 0, 0.2, 1] }}
      aria-hidden
    >
      {children}
    </motion.div>
  );
}

/** Rim and shaft. Shares its geometry with WellNear: one viewBox, one mouth. */
function WellFar() {
  return (
    <svg viewBox="0 0 400 200" className="absolute inset-0 size-full">
      <ellipse cx="200" cy="50" rx="172" ry="38" className="fill-ink-600" />
      <ellipse cx="200" cy="50" rx="146" ry="27" className="fill-ink-950" />
      {/* The far inside wall, just catching the lamp. */}
      <path
        d="M54 50A146 27 0 0 1 346 50A150 24 0 0 0 54 50Z"
        className="fill-ink-800"
      />
    </svg>
  );
}

/**
 * The near wall, starting exactly at the near edge of the mouth, which is what
 * makes the card go in rather than behind. It runs off the foot of the screen.
 */
function WellNear() {
  return (
    <svg viewBox="0 0 400 200" className="absolute inset-0 size-full">
      <path
        d="M28 50H54A146 27 0 0 0 346 50H372L362 200H38Z"
        className="fill-ink-800"
      />
      {/* Top of the rim, lit. */}
      <path
        d="M28 50H54A146 27 0 0 0 346 50H372A172 38 0 0 1 28 50Z"
        className="fill-ink-600"
      />
      <g className="stroke-ink-950 fill-none" strokeWidth="2.5">
        <path d="M28 50A172 38 0 0 0 372 50" />
        <path d="M30 86A171 38 0 0 0 370 86" />
        <path d="M33 122A169 38 0 0 0 367 122" />
        <path d="M35 158A167 38 0 0 0 365 158" />
        <path d="M84 78V114M150 86V123M222 88V125M292 82V118M348 68V104" />
        <path d="M56 105V141M116 118V155M188 124V161M258 121V157M322 111V147" />
        <path d="M86 150V186M152 158V196M224 160V198M292 153V190M346 141V177" />
      </g>
    </svg>
  );
}

/** Where each drop goes: sideways, up, and how late, off the same splash. */
const DROPS: [x: number, y: number, delay: number][] = [
  [-78, -96, 0],
  [-46, -150, 30],
  [-16, -118, 70],
  [12, -178, 10],
  [38, -126, 60],
  [66, -146, 20],
  [90, -88, 50],
];

function Splash() {
  return (
    <span className="absolute top-[28%] left-1/2">
      {DROPS.map(([x, y, delay]) => (
        <span
          key={x}
          className="lynch-drop"
          style={
            {
              "--drop-x": `${x}px`,
              "--drop-y": `${y}px`,
              "--drop-delay": `${450 + delay}ms`,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
}
