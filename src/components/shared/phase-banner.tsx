"use client";

import { Pause } from "lucide-react";
import { formatClock, type GamePhase } from "@/lib/game/phases";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * Phase label and countdown.
 *
 * Built from the phase alone, never from the player's role — two players in
 * different roles see a byte-identical banner.
 */
export function PhaseBanner({
  phase,
  day,
  remaining,
  total,
  paused,
  className,
}: {
  phase: GamePhase;
  day: number;
  /** Seconds left, from rooms.phase_ends_at. Null when the phase has no clock. */
  remaining: number | null;
  /** Phase length in seconds, for the progress rule. */
  total?: number;
  /** Host has the game frozen: the clock stops rather than disappearing. */
  paused?: boolean;
  className?: string;
}) {
  const t = useT();
  const secs = remaining ?? 0;
  const pct = total && total > 0 ? Math.max(0, Math.min(1, secs / total)) : 0;
  // A frozen clock is never urgent. Ten seconds left is alarming because it is
  // running out; held at ten seconds it is just the number you get back.
  const urgent = !paused && remaining !== null && secs <= 10;

  return (
    <header className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="font-display text-bone-50 text-3xl leading-tight font-medium tracking-[0.04em] uppercase">
          {t.phases[phase](day)}
        </h1>

        {remaining !== null && (
          <span
            className={cn(
              "font-display tabular flex items-center gap-1.5 text-3xl leading-none font-medium transition-colors",
              urgent
                ? "text-destructive"
                : paused
                  ? "text-bone-500"
                  : "text-brass-500",
            )}
            aria-label={
              paused ? t.play.timeRemainingPaused : t.play.timeRemaining
            }
          >
            {/* The glyph, not just a colour change: a dimmer clock on a dark
                phone across a table is not a signal. */}
            {paused ? <Pause className="size-4" strokeWidth={2.5} /> : null}
            {formatClock(secs)}
          </span>
        )}
      </div>

      {remaining !== null && (
        <div className="bg-ink-700 h-0.5 w-full overflow-hidden">
          <div
            className={cn(
              // The rule drains from the inline-start edge, so in Arabic it has
              // to shrink towards the right instead of the left.
              "h-full origin-left transition-transform duration-200 ease-linear rtl:origin-right",
              urgent
                ? "bg-destructive"
                : paused
                  ? "bg-ink-600"
                  : "bg-brass-500",
            )}
            style={{ transform: `scaleX(${pct})` }}
          />
        </div>
      )}
    </header>
  );
}
