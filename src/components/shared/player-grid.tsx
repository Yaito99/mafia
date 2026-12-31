"use client";

import { cn } from "@/lib/utils";

/**
 * The player grid: three columns, as many rows as the table needs, filling
 * whatever height the screen has left.
 *
 * Two rules decide the geometry, and they pull against each other:
 *
 *   - Three columns on a phone, never horizontally scrolling, 88px minimum tap
 *     target. docs/ART_DIRECTION.md §4.
 *   - The grid should use the whole screen. A five-player table leaving two
 *     thirds of the phone empty wastes the one screen each phase gets.
 *
 * So the cell size is a function of the player count: five players get rows
 * twice as tall as fifteen do, and the portrait inside scales with them. The
 * stretching itself is CSS — the grid is a flex child that grows, and its rows
 * are `minmax(min-content, 1fr)` so they split the leftover space evenly but
 * never collapse under their own content on a short screen.
 *
 * `gridScale` only picks the *floor* and the type size. The rows grow past
 * `cell` on a tall phone; `cell` is what stops them shrinking on a small one.
 */

export const GRID_COLUMNS = 3;

export interface GridScale {
  /**
   * `sizes` for the portrait, in CSS pixels. The portrait is square and as tall
   * as its card allows (portrait-plate.tsx), so on a small table it is far
   * wider than the third of a phone it is cropped to. This is what next/image
   * picks a srcset entry from — understate it and the portrait renders soft.
   */
  portraitSizes: string;
  /** 90 where the portrait is big enough for quality-75 gradients to band. */
  portraitQuality?: number;
  /** Nickname type size. */
  nickname: string;
  /** Floor for one cell, before the rows stretch to fill the screen. */
  cell: string;
}

/** What a tile looks like outside a height-filling grid — the lobby. */
export const COMPACT_SCALE: GridScale = {
  portraitSizes: "120px",
  nickname: "text-base",
  cell: "min-h-35",
};

/** By row count, since that is what the available height is divided by. */
const BY_ROWS: Record<number, GridScale> = {
  1: {
    portraitSizes: "200px",
    portraitQuality: 90,
    nickname: "text-lg",
    cell: "min-h-44",
  },
  2: {
    portraitSizes: "200px",
    portraitQuality: 90,
    nickname: "text-lg",
    cell: "min-h-40",
  },
  3: {
    portraitSizes: "180px",
    portraitQuality: 90,
    nickname: "text-lg",
    cell: "min-h-35",
  },
  4: {
    portraitSizes: "130px",
    nickname: "text-base",
    cell: "min-h-30",
  },
  // A full table. The floor is what lets five rows share a phone with the
  // banner; portraits are cropped to head and shoulders here.
  5: {
    portraitSizes: "120px",
    nickname: "text-base",
    cell: "min-h-26",
  },
};

/**
 * Cell geometry for a table of `playerCount`. 5–15 players is 2–5 rows.
 */
export function gridScale(playerCount: number): GridScale {
  const rows = Math.ceil(Math.max(playerCount, 1) / GRID_COLUMNS);
  return BY_ROWS[rows] ?? COMPACT_SCALE;
}

/**
 * You first, then everyone else in seat order.
 *
 * Fixes one spot on every screen as yours — first cell of the grid, first card
 * in the night carousel — so finding yourself is never a scan, and tapping your
 * own card is a position you learn once. See RolePeek.
 *
 * It leaks nothing: seat order is public, and the only difference between two
 * players' grids is which card is pulled to the front — the one card whose
 * owner already knows whose it is.
 */
export function meFirst<T extends { id: string }>(
  players: T[],
  meId: string,
): T[] {
  const me = players.find((p) => p.id === meId);
  return me ? [me, ...players.filter((p) => p.id !== meId)] : players;
}

/**
 * `flex-1` with no `min-h-0`: the grid takes the leftover height of a flex
 * column, and in a plain block parent it simply sizes to its content — so the
 * same component works on the screens that fill the viewport and the ones that
 * stack. Leaving min-height at `auto` is what keeps a 15-player table from
 * being squeezed into a space too short for it.
 */
export function PlayerGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid flex-1 grid-cols-3 gap-2 auto-rows-[minmax(min-content,1fr)]",
        className,
      )}
    >
      {children}
    </div>
  );
}
