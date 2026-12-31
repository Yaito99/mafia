"use client";

import { useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatClock, PAUSE_CAP_SECONDS } from "@/lib/game/phases";
import { useErrorText, useT } from "@/lib/i18n/provider";

/**
 * What the table looks at while the host has the game frozen.
 *
 * It *replaces* the phase content rather than sitting over it. Partly because
 * a dimmed night panel is still a night panel — the cards would stay legible
 * and tappable-looking, and a pause that lets you keep deliberating over your
 * target is not a pause. Partly because unmounting the panel is the cheapest
 * guarantee that nothing can be submitted: the write is rejected server-side
 * too (supabase/migrations/0011_pause.sql), but a control that cannot be
 * pressed never needs the rejection.
 *
 * Identical for every role and every player, bar the host's button — the same
 * rule the phase banner follows. Two players holding different cards see the
 * same screen here.
 */
export function PauseOverlay({
  /**
   * The host's nickname, or null if they are somehow not in the player list.
   * Used only to open a sentence, so the fallback still reads as a sentence.
   * The host themselves gets the second person instead.
   */
  hostName,
  isHost,
  /** Seconds the game has been frozen, from the server clock. */
  pausedFor,
  onResume,
}: {
  hostName: string | null;
  isHost: boolean;
  pausedFor: number | null;
  onResume: () => Promise<void>;
}) {
  const t = useT();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);

  async function resume() {
    if (busy) return;
    setBusy(true);
    try {
      await onResume();
      navigator.vibrate?.(8);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-10 text-center">
      {/* Brass, because a pause is the one interruption that is nobody's bad
          news. The ring is static: motion here would read as progress, and
          nothing is progressing. */}
      <span className="border-brass-600/40 bg-brass-500/8 flex size-20 items-center justify-center rounded-full border">
        <Pause className="text-brass-500 size-8" strokeWidth={1.5} />
      </span>

      <div className="space-y-2">
        <h2 className="font-display text-bone-50 text-3xl tracking-[0.12em] uppercase">
          {t.pause.paused}
        </h2>
        <p className="text-bone-300 text-sm">
          {isHost
            ? t.pause.stoppedByYou
            : t.pause.stoppedBy(hostName ?? t.pause.theHost)}
        </p>
      </div>

      {pausedFor !== null ? (
        <p
          className="font-display tabular text-bone-500 text-xl"
          aria-label={t.pause.elapsed}
        >
          {formatClock(pausedFor)}
        </p>
      ) : null}

      <div className="w-full space-y-3 px-2">
        {isHost ? (
          <Button
            size="lg"
            className="h-14 w-full rounded-sm text-[17px]"
            disabled={busy}
            onClick={resume}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Play />}
            {t.pause.resume}
          </Button>
        ) : (
          <p className="text-bone-500 text-sm">{t.pause.waiting}</p>
        )}

        {/* Said out loud because the alternative is a room that looks broken.
            If the host's phone dies mid-pause, the game comes back on its own
            with everyone's time intact — see pause_cap() in 0011_pause.sql. */}
        <p className="text-ink-600 text-xs">
          {t.pause.cap(Math.round(PAUSE_CAP_SECONDS / 60))}
        </p>
      </div>
    </div>
  );
}

/**
 * The strip at the foot of every in-game screen: the host's pause button, and
 * everyone's sound switch.
 *
 * Fixed rather than the last row of the column: on a full table, where the
 * column does scroll, the one control that stops the world is the one that must
 * not be below the fold. The strip it sits in is reserved on every phone
 * (SHELL in play-view.tsx), so nobody's cards are smaller than anyone else's.
 *
 * Mount it OUTSIDE <main>: `.dead-view`'s filter makes <main> the containing
 * block for anything fixed inside it, so a dead host with a tall day column
 * would find this pinned to the bottom of the *column* rather than the screen.
 * Same reason the death curtain lives outside — see globals.css.
 */
export function PlayFooter({ children }: { children: React.ReactNode }) {
  return (
    // z-20 puts it over the column but under the morning reveal (z-30/z-40),
    // the curtain (z-45) and the grain (z-50): it is chrome, and those are the
    // screen. The column's own max-w-md and px-5 are repeated here so the
    // controls line up with the content they used to sit under.
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center">
      {/* The fade is what lets this float over a scrolling column instead of
          colliding with it. Opaque up to the top of the button, then out —
          content dissolves into the page rather than running into a bar.
          Pointer events stay off everywhere but the buttons themselves, so a
          card under the fade is still tappable while you can still see it. */}
      <div className="from-ink-950 flex w-full max-w-md bg-linear-to-t from-65% to-transparent px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}

/**
 * The host's way in, on every in-game phase. Goes inside PlayFooter.
 *
 * Deliberately the dimmest control on the phone. It is needed perhaps once a
 * game, it stops the world when it is pressed, and at night it shares the
 * screen with the one tap that actually matters — so it sits below everything,
 * reads as chrome, and never competes for the thumb.
 *
 * Host-only, which does make the host's screen differ from the table's. That
 * costs nothing: who is host is public from the lobby onwards, so the button
 * gives away only something everyone already knows (unlike anything keyed to a
 * role — docs/GAME_DESIGN.md §2.7 rule 5).
 */
export function PauseButton({ onPause }: { onPause: () => Promise<void> }) {
  const t = useT();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);

  async function pause() {
    if (busy) return;
    setBusy(true);
    try {
      await onPause();
      navigator.vibrate?.(8);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="ghost"
      className="text-bone-500 pointer-events-auto h-10 flex-1"
      disabled={busy}
      onClick={pause}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Pause />}
      {t.pause.action}
    </Button>
  );
}
