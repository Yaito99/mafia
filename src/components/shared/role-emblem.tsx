import type { PlayerRole } from "@/lib/game/roles";
import { cn } from "@/lib/utils";

/**
 * Flat emblems for the four roles.
 *
 * Inline SVG rather than generated art so the app is complete without waiting
 * on assets, and so they recolour with `currentColor`. If you generate the
 * emblems in docs/ART_DIRECTION.md §3, swap these for <img> and keep the sizes.
 *
 * Legal on the role card and the endgame reveal only.
 */

function Fedora() {
  // Brim shadow hides the face entirely — the whole point of the silhouette.
  return (
    <>
      <path d="M19 35c0-12 3-20 13-20s13 8 13 20z" fill="currentColor" />
      <path
        d="M19 27c4 3 9 4 13 4s9-1 13-4"
        stroke="var(--color-ink-950)"
        strokeWidth="3"
        fill="none"
      />
      <ellipse cx="32" cy="36" rx="25" ry="6" fill="currentColor" />
    </>
  );
}

function Magnifier() {
  return (
    <>
      <circle
        cx="29"
        cy="27"
        r="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        d="M38 37 L50 49"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
      />
      {/* art-deco rays */}
      <path
        d="M29 8v-5M14 13l-3-4M44 13l3-4"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  );
}

function Caduceus() {
  return (
    <>
      <circle
        cx="32"
        cy="32"
        r="22"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <path
        d="M32 14v36"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M32 19c-7 3-7 9 0 12s7 9 0 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M32 19c7 3 7 9 0 12s-7 9 0 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  );
}

function Candle() {
  // Deliberately humble next to the other three.
  return (
    <>
      <path
        d="M32 9c5 7 6 12 0 18-6-6-5-11 0-18z"
        fill="currentColor"
      />
      <rect x="27" y="29" width="10" height="23" fill="currentColor" />
      <rect x="20" y="51" width="24" height="5" rx="2.5" fill="currentColor" />
    </>
  );
}

const SHAPES: Record<PlayerRole, () => React.JSX.Element> = {
  mafia: Fedora,
  officer: Magnifier,
  doctor: Caduceus,
  villager: Candle,
};

export function RoleEmblem({
  role,
  className,
  style,
}: {
  role: PlayerRole;
  className?: string;
  style?: React.CSSProperties;
}) {
  const Shape = SHAPES[role];
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("size-16", className)}
      style={style}
      aria-hidden
      role="presentation"
    >
      <Shape />
    </svg>
  );
}
