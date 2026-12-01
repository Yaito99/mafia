"use client";

import { useState } from "react";
import { toast } from "sonner";
import { NightCarousel } from "@/components/game/night-carousel";
import type { PlayerRole } from "@/lib/game/roles";
import { useErrorText, useT } from "@/lib/i18n/provider";
import type { NightAction, Player } from "@/types/database";

/**
 * The night screen.
 *
 * Every rule in docs/GAME_DESIGN.md §2.7 lands here, so read that before
 * changing anything in this file:
 *
 *   1. EVERY living player selects a target, villagers included. There is no
 *      "you have nothing to do tonight" state. A villager's pick is not inert
 *      either — see §3.2 — though the screen no longer explains that.
 *   3. No submission counter, no per-card "locked in" marker, no ready pips.
 *      Nothing on screen reveals who has acted — otherwise players watch the
 *      room instead of the game.
 *   4. Re-selection stays open until the clock expires, which spreads taps
 *      across the window instead of bunching them at the start.
 *   5. Monochrome, and structurally identical for every role. The only thing
 *      that differs between two players' night screens is the prompt text.
 *
 * On rule 5 in particular: the mafia used to get an extra hold-to-reveal panel
 * listing teammate picks, which no other role had — so the screens were not
 * actually identical and a glance could spot the difference. The mafia now
 * share a single target (§2.2), so their selected card *is* the team's choice
 * and there is nothing extra to render. One selected card, every role.
 */
export function NightPanel({
  role,
  players,
  myAction,
  onChoose,
}: {
  role: PlayerRole;
  players: Player[];
  myAction: NightAction | null;
  /** Rejects to show the generic refusal toast. The caller owns the write. */
  onChoose: (target: Player) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();
  const living = players.filter((p) => p.is_alive);
  const selected = myAction?.target_player_id ?? null;

  async function choose(target: Player) {
    if (busy) return;
    setBusy(true);
    try {
      await onChoose(target);
      navigator.vibrate?.(8);
    } catch (e) {
      // Rejection text is deliberately vague about *why* — a specific reason
      // would be a role tell if a neighbour glimpsed it.
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="min-h-12">
        <p className="text-bone-50 text-base">{t.roles[role].nightPrompt}</p>
      </div>

      {/* Bleeds past the screen's px-5 so the neighbouring cards peek from the
          very edge. The carousel itself stays padding-agnostic, and takes the
          rest of the screen's height — one card at a time deserves all of it. */}
      <div className="-mx-5 flex flex-1 flex-col">
        <NightCarousel
          players={living}
          selectedId={selected}
          disabled={busy}
          onChoose={choose}
        />
      </div>
    </div>
  );
}
