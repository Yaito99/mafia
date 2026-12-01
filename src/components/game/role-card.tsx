"use client";

import { HoldToReveal } from "@/components/shared/hold-to-reveal";
import { RoleEmblem } from "@/components/shared/role-emblem";
import { roleMeta, type PlayerRole } from "@/lib/game/roles";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { MafiaTeammate } from "@/types/database";

/**
 * The role card. Face-down back is IDENTICAL for every player — brass filigree
 * on ink, no hint of what is underneath. Hold to flip, release to hide.
 *
 * This and the endgame reveal are the only two places role colour is allowed.
 * docs/ART_DIRECTION.md §1.
 */
export function RoleCard({
  role,
  mafiaTeam,
  compact = false,
}: {
  role: PlayerRole;
  mafiaTeam?: MafiaTeammate[];
  compact?: boolean;
}) {
  const t = useT();

  return (
    <HoldToReveal
      showProgress={false}
      className={cn(
        "w-full perspective-distant",
        compact ? "h-20" : "aspect-3/4 max-h-[58dvh]",
      )}
    >
      {(revealed) => (
        <div
          className={cn(
            "relative size-full transition-transform duration-500 transform-3d",
            "ease-in-out",
            revealed && "transform-[rotateY(180deg)]",
          )}
        >
          {/* Back */}
          <div className="border-ink-700 bg-ink-900 absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl border backface-hidden">
            <Filigree compact={compact} />
            <p className="text-bone-500 text-xs tracking-widest uppercase">
              {t.card.holdToReveal}
            </p>
          </div>

          <RoleFace
            role={role}
            mafiaTeam={mafiaTeam}
            compact={compact}
            className="absolute inset-0 backface-hidden transform-[rotateY(180deg)]"
          />
        </div>
      )}
    </HoldToReveal>
  );
}

/**
 * The face-up side: emblem, name, and the mafia's teammates. Shared with the
 * tap-your-own-card peek in role-peek.tsx so the two cannot drift — whatever a
 * player's role looks like, it looks the same wherever they see it.
 */
export function RoleFace({
  role,
  mafiaTeam,
  compact = false,
  className,
}: {
  role: PlayerRole;
  mafiaTeam?: MafiaTeammate[];
  compact?: boolean;
  className?: string;
}) {
  const meta = roleMeta(role);
  const t = useT();

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border p-5 text-center",
        className,
      )}
      style={{
        borderColor: meta.color,
        background: `radial-gradient(ellipse at 50% 0%, color-mix(in oklab, ${meta.color} 22%, transparent), var(--color-ink-900) 70%)`,
      }}
    >
      <RoleEmblem
        role={role}
        className={compact ? "size-8" : "size-20"}
        style={{ color: meta.color }}
      />

      <h2
        className={cn(
          "font-display tracking-widest uppercase",
          compact ? "text-lg" : "text-3xl",
        )}
        style={{ color: meta.color }}
      >
        {t.roles[role].label}
      </h2>

      {!compact && role === "mafia" && mafiaTeam && mafiaTeam.length > 1 ? (
        <div className="mt-1">
          <p className="text-bone-500 text-xs tracking-widest uppercase">
            {t.card.withYou}
          </p>
          <p className="text-bone-50 text-sm">
            {mafiaTeam.map((m) => m.nickname).join(t.card.teamSeparator)}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Art-deco corner marks. Same on every card, by definition. */
function Filigree({ compact }: { compact: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("text-brass-600", compact ? "size-8" : "size-24")}
      aria-hidden
    >
      <circle
        cx="32"
        cy="32"
        r="22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.6"
      />
      <circle
        cx="32"
        cy="32"
        r="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        opacity="0.4"
      />
      <path
        d="M32 10v8M32 46v8M10 32h8M46 32h8"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.7"
      />
      <circle cx="32" cy="32" r="3" fill="currentColor" opacity="0.8" />
    </svg>
  );
}
