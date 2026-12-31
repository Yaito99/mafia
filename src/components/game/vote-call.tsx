"use client";

import { useState } from "react";
import { Gavel } from "lucide-react";
import { toast } from "sonner";
import { useErrorText, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * "Call the vote" — a petition, not a host button.
 *
 * Sits directly under the phase clock, because that is what it acts on: it is
 * the one control that shortens the discussion. Any living player may ask, and
 * the tally is public and live, so the table can watch the room turn without
 * anyone having to say "shall we vote?" out loud. A strict majority of the
 * living ends the discussion.
 *
 * The count is deliberately always visible rather than revealed on press. It
 * is the whole point of the control, and hiding it would mean pressing just to
 * find out — which also commits you.
 *
 * Day only. There is no night equivalent, and must not be: ending the night
 * early leaks deliberation time. docs/GAME_DESIGN.md §2.7 rule 2.
 */
export function VoteCall({
  count,
  living,
  mine,
  disabled = false,
  onToggle,
}: {
  count: number;
  /** Living people, i.e. how many could call it. Bots never do. */
  living: number;
  /** Whether this player is one of the callers. */
  mine: boolean;
  disabled?: boolean;
  onToggle: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  // Strict majority, matching toggle_vote_call() in SQL. A tie must not cut
  // the discussion short.
  const needed = Math.floor(living / 2) + 1;

  async function toggle() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await onToggle();
      navigator.vibrate?.(8);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled || busy}
      aria-pressed={mine}
      className={cn(
        "hold-target flex h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 transition-colors",
        "border-ink-700 bg-ink-900 active:bg-ink-850",
        mine && "border-brass-500 bg-brass-500/8",
        disabled && "opacity-40",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-2 text-sm",
          mine ? "text-brass-400" : "text-bone-300",
        )}
      >
        <Gavel className="size-4" />
        {mine ? t.voteCall.called : t.voteCall.call}
      </span>

      <span className="flex items-center gap-2">
        {/* Dots rather than "3/7": it reads at a glance from across a table,
            which is how this will actually be used. */}
        <span className="flex items-center gap-1" aria-hidden>
          {Array.from({ length: living }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 w-1.5 rounded-full transition-colors",
                i < count ? "bg-brass-500" : "bg-ink-700",
              )}
            />
          ))}
        </span>
        <span className="font-display tabular text-bone-500 text-xs">
          {count}/{needed}
        </span>
      </span>
    </button>
  );
}
