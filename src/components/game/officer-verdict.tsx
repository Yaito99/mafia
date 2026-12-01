"use client";

import { useEffect, useState } from "react";
import type { PrivateResult } from "@/types/database";

/**
 * The officer's verdict, drawn on the investigated player's own card in the
 * morning grid: a red frame for mafia, a green one for not mafia. It holds for
 * five seconds and then the card goes back to looking like every other card.
 *
 * The red and green are --color-blood and --color-saved — the same two tokens
 * the public night reveal uses, deliberately NOT the mafia and doctor role
 * colours. docs/ART_DIRECTION.md §1.
 *
 * KNOWN EXPOSURE TRADEOFF, same family as the one morning-card.tsx already
 * documents. §2.7 rule 7 wants every player's morning to look alike, and its
 * remaining guarantee after the hold gesture was dropped was that *having* a
 * card says nothing. A coloured frame breaks that: for those five seconds, a
 * neighbour who glances over sees a colour on the officer's grid and nowhere
 * else, which identifies the role and names a cleared or accused player
 * without reading a word. The five-second window is the mitigation — it is a
 * much shorter exposure than the card text beside it, which stays on screen
 * for the whole discussion. The rest is physical, as in rule 6's note: low
 * brightness, phone held close.
 *
 * Nothing here decides anything. resolve_night computed the verdict server
 * side and the row is readable only by its owner; this is presentation.
 */

/** How long the frame stays up. Mirrored by the CSS animation in globals.css. */
export const VERDICT_MS = 5000;

export interface OfficerVerdict {
  /** The investigated player. */
  targetId: string;
  isMafia: boolean;
}

/**
 * The verdict to draw, or null for every other role, for an officer who
 * abstained, and for a result that predates migration 0012 and so carries no
 * `target_id`. The morning card's sentence is unaffected either way.
 */
export function officerVerdict(
  result: PrivateResult | null,
): OfficerVerdict | null {
  if (!result || result.kind !== "investigation") return null;
  const { acted, target_id, is_mafia } = result.body;
  if (!acted || !target_id) return null;
  return { targetId: target_id, isMafia: is_mafia === true };
}

/**
 * True for VERDICT_MS after `armed` turns true, then false for good — until
 * `armed` cycles again, which in the game it does not.
 *
 * Armed rather than shown-on-mount because the morning grid may be busy: when
 * the night reveal is playing, the table is behind a dimmed backdrop and a
 * frame in the grid would burn its five seconds where nobody can see it. The
 * caller arms this once the grid is the thing on screen.
 */
export function useVerdictWindow(armed: boolean): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Both edges go through a timer rather than a setState in the effect
    // body, which cascades an extra render before paint and which the React
    // Compiler lint rejects. Same mechanism as night-reveal.tsx.
    //
    // Disarming schedules a close too, so a window that is interrupted —
    // /mock replaying the reveal — shuts immediately and can open again.
    const start = window.setTimeout(() => setOpen(armed), 0);
    const close = window.setTimeout(() => setOpen(false), VERDICT_MS);

    return () => {
      window.clearTimeout(start);
      window.clearTimeout(close);
    };
  }, [armed]);

  return open;
}

/**
 * Frame classes for one card, or undefined when this is not the card.
 *
 * Returned as a `className` so it lands last in the target's `cn(...)` call and
 * tailwind-merge drops the neutral `border-ink-700` underneath it.
 */
export function verdictFrame(
  verdict: OfficerVerdict | null,
  open: boolean,
  playerId: string,
): string | undefined {
  if (!verdict || !open || verdict.targetId !== playerId) return undefined;
  return verdict.isMafia
    ? "verdict-frame verdict-mafia"
    : "verdict-frame verdict-clear";
}
