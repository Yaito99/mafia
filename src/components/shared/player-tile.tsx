"use client";

import { COMPACT_SCALE, type GridScale } from "@/components/shared/player-grid";
import {
  PortraitPlate,
  type PlateLight,
} from "@/components/shared/portrait-plate";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

interface PlayerTileProps {
  player: Player;
  selected?: boolean;
  disabled?: boolean;
  onSelect?: (player: Player) => void;
  /** Set into the top inline-start corner: vote tally, host tag. */
  marker?: React.ReactNode;
  /** At the end of the name line: ready tick, edit pencil. */
  trailing?: React.ReactNode;
  /** Small print under the nickname. */
  caption?: React.ReactNode;
  /** Reserve two lines for the caption, so a row of tiles stays aligned. */
  tallCaption?: boolean;
  /** Public state only — ready in the lobby, voted for by day. */
  light?: PlateLight;
  /**
   * Cell geometry, from `gridScale(playerCount)`. Defaults to the compact tile,
   * so a grid that is not filling the screen keeps the size it always had.
   */
  scale?: GridScale;
  className?: string;
}

/**
 * One cell of the player grid, used by every screen: the portrait, and the name
 * under it like a caption on a wanted poster.
 *
 * Styling is intentionally invariant across phases and roles — there is no
 * `variant` prop and no role colour anywhere in here.
 * docs/GAME_DESIGN.md §2.7 rule 5.
 */
export function PlayerTile({
  player,
  selected = false,
  disabled = false,
  onSelect,
  marker,
  trailing,
  caption,
  tallCaption = false,
  light = "plain",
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
        // Fills its row, so the portrait grows with the cell the grid gives it.
        // `scale.cell` keeps it above the 88px tap floor in
        // docs/ART_DIRECTION.md §4.
        "hold-target relative flex h-full w-full min-w-0 flex-col overflow-hidden rounded-sm border text-start transition-colors duration-200",
        scale.cell,
        "bg-ink-900 border-ink-700",
        interactive && "active:bg-ink-850",
        selected && "border-brass-500 ring-brass-500 ring-1",
        disabled && "cursor-not-allowed",
        className,
      )}
    >
      <PortraitPlate
        avatarId={player.avatar_id}
        nickname={player.nickname}
        dead={dead}
        light={light}
        sizes={scale.portraitSizes}
        quality={scale.portraitQuality}
      />

      <span className="bg-ink-950 block w-full shrink-0 px-2 py-1">
        <span className="flex items-center gap-1">
          <PlateName dead={dead} className={scale.nickname}>
            {player.nickname}
          </PlateName>
          {trailing}
        </span>

        {caption || tallCaption ? (
          <span
            className={cn(
              "text-bone-300 block text-[13px] leading-4.5",
              tallCaption ? "line-clamp-2 h-9" : "truncate",
            )}
          >
            {caption}
          </span>
        ) : null}
      </span>

      {marker ? (
        <span className="absolute inset-s-0 top-0 flex">{marker}</span>
      ) : null}
    </button>
  );
}

/** A nickname in the display face. Shared with the morning reveal's cards. */
export function PlateName({
  dead,
  className,
  children,
}: {
  dead: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "font-display block min-w-0 flex-1 truncate leading-normal font-medium tracking-[0.03em] uppercase transition-colors duration-500",
        className,
        dead ? "text-bone-500 line-through" : "text-bone-50",
      )}
    >
      {children}
    </span>
  );
}
