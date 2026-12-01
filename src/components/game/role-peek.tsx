"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { RoleFace } from "@/components/game/role-card";
import type { PlayerRole } from "@/lib/game/roles";
import { useT } from "@/lib/i18n/provider";
import type { MafiaTeammate } from "@/types/database";

/**
 * Your role, from tapping your own card in the grid.
 *
 * Your card is always the first one (see `meFirst` in player-grid.tsx), so one
 * position on the screen is always "you", and tapping it turns it face-up. That
 * is the whole gesture: no press-and-hold, no separate card to find.
 *
 * It closes on a tap anywhere, which is the fast exit when someone leans over —
 * the whole overlay is the dismiss target, so you do not have to hit a button.
 * This trades away the minimal-exposure half of docs/GAME_DESIGN.md §2.7 rule 6
 * exactly as the morning card did: open for as long as you leave it open rather
 * than for as long as your thumb is down. What rule 6 still buys is that the
 * gesture is identical for every role, so from across the table a mafia
 * checking their card looks like a villager checking theirs.
 */
export function RolePeek({
  role,
  mafiaTeam,
  open,
  onClose,
}: {
  role: PlayerRole;
  mafiaTeam?: MafiaTeammate[];
  open: boolean;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();
  const t = useT();

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          // Over the morning reveal (z-40), under the death curtain (z-45) and
          // the grain (z-50) — the same stack night-reveal.tsx documents.
          className="bg-ink-950/90 fixed inset-0 z-44 flex items-center justify-center p-8 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.18 }}
          onClick={onClose}
          role="button"
          tabIndex={0}
          aria-label={t.card.revealed}
        >
          <RoleFace
            role={role}
            mafiaTeam={mafiaTeam}
            className="aspect-3/4 max-h-[58dvh] w-full max-w-72"
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
