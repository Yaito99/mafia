"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Deterministic placeholder tint, used for any avatar whose portrait has not
 * been generated yet. Hue derives from the id so a given choice looks the same
 * on every phone.
 *
 * These tints are deliberately desaturated and unrelated to the role palette —
 * an avatar must never hint at a role. docs/ART_DIRECTION.md §2.
 */
function placeholderTint(avatarId: number): string {
  const hue = (avatarId * 37) % 360;
  return `hsl(${hue} 14% 24%)`;
}

export function avatarSrc(avatarId: number): string {
  return `/avatars/${avatarId}.png`;
}

/**
 * Rendered through next/image rather than a plain <img> so the source PNGs can
 * stay high-resolution: Next downscales and re-encodes per request size, which
 * matters because the originals are 1254² and ~1.8MB each.
 *
 * `sizes` is the whole ballgame for sharpness and MUST be kept honest with the
 * CSS width the caller passes, because it is the only thing Next has to pick a
 * srcset entry from. It is a CSS-pixel figure; the browser multiplies by the
 * device ratio itself, so a 224px circle on a 3x phone really does want a
 * ~672px file. Understate it and the portrait renders visibly soft — which is
 * exactly what a flat "128px" did to the night carousel.
 *
 * Falls back to initials on a tint when a portrait is missing, so the app is
 * fully playable before all 20 exist.
 */
export function PlayerAvatar({
  avatarId,
  nickname,
  className,
  sizes = "64px",
  quality,
  dead = false,
}: {
  avatarId: number;
  nickname: string;
  className?: string;
  /** CSS-pixel render width. Default suits the grid tiles (44–64px). */
  sizes?: string;
  /** Must be listed in `images.qualities` in next.config.ts. */
  quality?: number;
  dead?: boolean;
}) {
  return (
    <span
      className={cn(
        "ring-ink-700 relative block size-16 shrink-0 overflow-hidden rounded-full ring-1",
        dead && "is-dead",
        className,
      )}
    >
      <PortraitFallback
        avatarId={avatarId}
        nickname={nickname}
        className="text-base"
      >
        {(onError) => (
          <Image
            src={avatarSrc(avatarId)}
            alt=""
            fill
            sizes={sizes}
            quality={quality}
            className="object-cover"
            onError={onError}
          />
        )}
      </PortraitFallback>
    </span>
  );
}

/**
 * The portrait, or initials on a tint once it has failed to load. Shared by the
 * round avatar above and the portrait cards in portrait-plate.tsx, so a player
 * without art looks like the same player in both.
 */
export function PortraitFallback({
  avatarId,
  nickname,
  className,
  children,
}: {
  avatarId: number;
  nickname: string;
  className?: string;
  children: (onError: () => void) => React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (!failed) return children(() => setFailed(true));

  return (
    <span
      className={cn(
        "text-bone-300 font-display flex size-full items-center justify-center tracking-wide",
        className,
      )}
      style={{ background: placeholderTint(avatarId) }}
    >
      {nickname.trim().slice(0, 2).toUpperCase() || "??"}
    </span>
  );
}
