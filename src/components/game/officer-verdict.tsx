"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { PrivateResult } from "@/types/database";

/**
 * The officer's verdict, on the investigated player's own card in the morning
 * grid: the card turns over, and its back says one word — Mafia, or Innocent.
 * It holds for five seconds and then turns back.
 *
 * One word rather than a sentence because this is a card face, not a caption:
 * the officer takes it in at a glance and looks up, instead of reading their
 * phone through the start of the discussion. The sentence still exists on the
 * morning card beside it for anyone who wants it spelled out.
 *
 * The red and green are --color-blood and --color-saved — the same two tokens
 * the public night reveal uses, deliberately NOT the mafia and doctor role
 * colours. docs/ART_DIRECTION.md §1.
 *
 * KNOWN EXPOSURE TRADEOFF, same family as the one morning-card.tsx already
 * documents, and this version widens it. §2.7 rule 7 wants every player's
 * morning to look alike, and its remaining guarantee after the hold gesture
 * was dropped was that *having* a card says nothing. The coloured frame this
 * replaces already broke that — for five seconds a neighbour's glance found a
 * colour on the officer's grid and nowhere else, which identified the role and
 * named a cleared or accused player. A word is worse: it needs no inference,
 * only line of sight, and it is legible further away than a border is.
 *
 * Accepted deliberately, because the frame was not actually cheap either — it
 * cost the same role tell and paid for it with a fact the officer still had to
 * go and read elsewhere. The mitigations are unchanged and the window is still
 * the main one: five seconds, against a morning card that sits in the open for
 * the whole discussion. The rest is physical, as in rule 6's note: low
 * brightness, phone held close.
 *
 * Nothing here decides anything. resolve_night computed the verdict server
 * side and the row is readable only by its owner; this is presentation.
 */

/** How long the card stays turned. Mirrored by the CSS in globals.css. */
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

/** Whether this player's card is the one showing a verdict right now. */
function isTurned(
  verdict: OfficerVerdict | null | undefined,
  open: boolean,
  playerId: string,
): verdict is OfficerVerdict {
  return Boolean(verdict && open && verdict.targetId === playerId);
}

/**
 * Classes for the card *being* turned over — the front face — or undefined
 * when this is not that card.
 *
 * All it does is clear the front out of the way while the back is up. The
 * turn itself cannot live here: in the morning reveal this className lands on
 * a Framer Motion element whose `transform` is owned by the layout projection,
 * and a CSS rotation would be overwritten mid-animation. So the back face
 * carries the rotation and the front simply cross-fades under it — which is
 * also why the two animations have to stay in step. See VerdictFace.
 */
export function verdictCard(
  verdict: OfficerVerdict | null,
  open: boolean,
  playerId: string,
): string | undefined {
  return isTurned(verdict, open, playerId) ? "verdict-turning" : undefined;
}

/**
 * The back of the card, swinging in over the front and holding for the window.
 *
 * Absolutely positioned over the grid cell rather than nested in the card, so
 * that neither PlayerTile nor the reveal's card has to grow a second face or a
 * `preserve-3d` wrapper — a rotating ancestor would distort the box Framer
 * measures for the reveal's shared-layout cards and make any re-render during
 * the turn jump.
 *
 * The cell must be `relative`. Renders nothing on every other card, which is
 * what keeps every other phone's grid byte-identical.
 */
export function VerdictFace({
  verdict,
  open,
  playerId,
}: {
  verdict: OfficerVerdict | null | undefined;
  open: boolean;
  playerId: string;
}) {
  const t = useT();

  if (!isTurned(verdict, open, playerId)) return null;

  return (
    // aria-hidden: the morning card already states this in a sentence, and a
    // screen reader announcing a bare "Mafia" out of nowhere is worse than
    // the sentence it would be duplicating.
    <span
      aria-hidden
      className={cn(
        "verdict-face absolute inset-0 flex items-center justify-center rounded-sm border px-1",
        verdict.isMafia ? "verdict-mafia" : "verdict-clear",
      )}
    >
      {/* Condensed display face, because the cell is a third of a phone wide
          and "Innocent" has to fit on one line at a glance-able size. */}
      <span className="font-display text-center text-xl leading-none font-medium tracking-[0.06em] uppercase">
        {verdict.isMafia ? t.verdict.mafia : t.verdict.innocent}
      </span>
    </span>
  );
}
