"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { PlayerAvatar } from "@/components/shared/player-avatar";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { GameLogEntry, Player } from "@/types/database";

/**
 * Being killed, as a screen — and then as the rest of your game.
 *
 * Two things, deliberately in one file because they are one idea:
 *
 *   1. The curtain. A full grey page over everything, once the table has
 *      watched it happen. It names what happened and nothing else, and it waits
 *      for a tap — no timer, because a phone face-down on a table must not
 *      swallow the one screen the player has been waiting all game for.
 *   2. The grey. Once dismissed, the game is still there and still readable,
 *      with the colour gone out of it for good. `.dead-view` in globals.css.
 *
 * The curtain plays only on the *transition* from alive to dead. Reload
 * mid-game and you get the grey screen with no ceremony, because the ceremony
 * is the moment, and the moment has passed.
 *
 * Nothing here is a leak. Who is dead is public the instant the morning or the
 * verdict lands (docs/GAME_DESIGN.md §2.7), so a grey screen tells a
 * neighbour only what the table has already been told. For the same reason
 * there is no vibration on death: a buzz of a different length on one phone
 * would name the victim a beat *before* the reveal does, which is the one
 * thing that would matter.
 */

/** How the log says you died, or null while you are alive. */
export type DeathCause = "night" | "vote" | null;

export function deathCause(me: Player, logs: GameLogEntry[]): DeathCause {
  if (me.is_alive) return null;

  // From the end, so the newest mention of this player wins. `died` carries the
  // player id whether or not the room reveals roles on death, so this works
  // with reveal_on_death off.
  for (let i = logs.length - 1; i >= 0; i--) {
    const entry = logs[i];
    if (entry.body.died !== me.id) continue;
    return entry.kind === "lynch_result" ? "vote" : "night";
  }

  // Out, but the log row has not arrived yet, or arrived before this client
  // did. The curtain still has something to say.
  return null;
}

/**
 * True from the moment `is_alive` goes false until the player taps the curtain
 * away. Already-dead on mount is not a moment, so it opens nothing.
 */
export function useDeathMoment(alive: boolean): {
  open: boolean;
  dismiss: () => void;
} {
  const wasAlive = useRef(alive);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (wasAlive.current && !alive) setOpen(true);
    wasAlive.current = alive;
  }, [alive]);

  return {
    // `&& !alive` so a rematch — which puts everyone back on their feet — takes
    // the curtain with it rather than leaving it over the new game.
    open: open && !alive,
    dismiss: useCallback(() => setOpen(false), []),
  };
}

/**
 * Wraps an in-game screen and owns everything about being dead: the grey field
 * behind the column, the grey column, and the curtain on top of it.
 *
 * Renders the screen's own `<main>`, so there is exactly one place that decides
 * what a dead screen looks like and the live screens stay unaware of it.
 */
export function DeathFrame({
  me,
  logs,
  className,
  hold = false,
  curtain = true,
  footer,
  children,
}: {
  me: Player;
  logs: GameLogEntry[];
  /** The shell classes the screen would use alive. Greyed when it is not. */
  className: string;
  /**
   * The table has not been shown this death yet. Until it has, the player who
   * died sees what everybody sees: no curtain, and no grey.
   */
  hold?: boolean;
  /** False once the game is over, when the end screen says it instead. */
  curtain?: boolean;
  /**
   * Fixed chrome pinned to the screen rather than laid out in the column — the
   * host's pause button. Rendered as a sibling of <main> for the same reason
   * the curtain is: `.dead-view`'s filter makes <main> the containing block for
   * anything fixed inside it, so on a dead player's tall day column a
   * bottom-pinned control would end up at the foot of the *column*. Anything
   * passed here must position itself; this slot adds no box of its own, which
   * is the point — it costs the column no height.
   */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const dead = !me.is_alive && !hold;
  const { open, dismiss } = useDeathMoment(me.is_alive);

  return (
    <>
      {/* Behind the column rather than on it: `body` paints a warm glow under
          <main>, and a filter on <main> cannot reach behind itself. See the
          note on `.dead-page` in globals.css. */}
      {dead ? (
        <div aria-hidden className="dead-page fixed inset-0 -z-10" />
      ) : null}

      <main className={cn(className, dead && "dead-view")}>{children}</main>

      {footer}

      {/* Outside <main>, because `.dead-view`'s filter would make <main> the
          containing block for it and a tall day column would carry it off the
          top of the screen. */}
      <DeathCurtain
        me={me}
        cause={deathCause(me, logs)}
        open={open && !hold && curtain}
        onDismiss={dismiss}
      />
    </>
  );
}

function DeathCurtain({
  me,
  cause,
  open,
  onDismiss,
}: {
  me: Player;
  cause: DeathCause;
  open: boolean;
  onDismiss: () => void;
}) {
  const t = useT();
  const reduced = useReducedMotion();

  const line =
    cause === "vote"
      ? t.death.byVote
      : cause === "night"
        ? t.death.byNight
        : t.death.unknown;

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="death-curtain"
          role="dialog"
          aria-modal="true"
          aria-label={t.death.title}
          // Under the grain (z-50) like every other surface, over the morning
          // reveal (z-40), which has finished by the time this opens.
          className="dead-page fixed inset-0 z-45 flex flex-col items-center justify-center gap-10 px-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          // Slow in, so it arrives while the colour is still draining out of
          // the screen behind it; quicker out, because by then it is in the
          // way. The exit transition has to ride on the exit target —
          // AnimatePresence replays this element with the props it had when it
          // was last rendered open, so a `duration` branched on `open` here
          // would never see false.
          exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.35 } }}
          transition={{ duration: reduced ? 0 : 0.9, ease: "easeOut" }}
        >
          <div className="flex flex-col items-center gap-4">
            <PlayerAvatar
              avatarId={me.avatar_id}
              nickname={me.nickname}
              dead
              className="size-28"
              sizes="112px"
              quality={90}
            />
            <p className="text-dead text-base line-through">{me.nickname}</p>
          </div>

          <div className="space-y-4">
            <h1 className="font-display text-bone-300 text-4xl tracking-[0.25em] uppercase">
              {t.death.title}
            </h1>
            <p className="text-bone-500 text-sm">{line}</p>
          </div>

          {/* The one instruction that matters, and the reason the screen stays
              on the game instead of ending here. */}
          <p className="text-dead max-w-70 text-xs leading-relaxed">
            {t.death.rule}
          </p>

          <Button
            variant="outline"
            size="lg"
            className="h-14 w-full max-w-70 rounded-sm text-[17px]"
            onClick={onDismiss}
          >
            {t.death.watch}
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
