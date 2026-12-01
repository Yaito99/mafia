"use client";

import { PlayerAvatar } from "@/components/shared/player-avatar";
import { COMPACT_SCALE, type GridScale } from "@/components/shared/player-grid";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

interface PlayerTileProps {
  player: Player;
  selected?: boolean;
  disabled?: boolean;
  onSelect?: (player: Player) => void;
  /** Overlay on the top outer corner: vote tally, pick marker, host pip. */
  marker?: React.ReactNode;
  /** One short line under the nickname. */
  caption?: React.ReactNode;
  /**
   * Cell geometry, from `gridScale(playerCount)`. Defaults to the compact tile,
   * so a grid that is not filling the screen keeps the size it always had.
   */
  scale?: GridScale;
  className?: string;
}

/**
 * One cell of the player grid, used by every screen.
 *
 * Styling is intentionally invariant across phases and roles — the night grid
 * must look the same on a mafia's phone as on a villager's, so there is no
 * `variant` prop and no role colour anywhere in here.
 * docs/GAME_DESIGN.md §2.7 rule 5.
 */
export function PlayerTile({
  player,
  selected = false,
  disabled = false,
  onSelect,
  marker,
  caption,
  scale = COMPACT_SCALE,
  className,
}: PlayerTileProps) {
  const interactive = Boolean(onSelect) && !disabled;
  const dead = !player.is_alive;

  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={() => onSelect?.(player)}
      aria-pressed={selected}
      className={cn(
        // Fills its row and centres on it, so the tile grows with the cell the
        // grid gives it. `scale.cell` is the 88px-or-larger floor per
        // docs/ART_DIRECTION.md §4.
        "hold-target relative flex h-full flex-col items-center justify-center gap-1.5 rounded-xl border p-2 transition-colors duration-200",
        scale.cell,
        "bg-ink-900 border-ink-700",
        interactive && "active:bg-ink-850",
        selected && "border-brass-500 bg-brass-500/8 ring-brass-500/30 ring-2",
        !interactive && !selected && "opacity-90",
        disabled && "cursor-not-allowed",
        className,
      )}
    >
      <PlayerAvatar
        avatarId={player.avatar_id}
        nickname={player.nickname}
        dead={dead}
        className={scale.avatar}
        sizes={scale.avatarSizes}
        quality={scale.avatarQuality}
      />

      <span
        className={cn(
          "w-full truncate text-center leading-tight",
          scale.nickname,
          dead ? "text-dead line-through" : "text-bone-50",
        )}
      >
        {player.nickname}
      </span>

      {caption ? (
        <span className="text-bone-500 w-full truncate text-center text-[10px] leading-none">
          {caption}
        </span>
      ) : null}

      {marker ? (
        <span className="absolute -top-1.5 -inset-e-1.5 flex">{marker}</span>
      ) : null}
    </button>
  );
}
