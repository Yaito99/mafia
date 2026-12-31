"use client";

import { HoldToReveal } from "@/components/shared/hold-to-reveal";
import { PortraitPlate } from "@/components/shared/portrait-plate";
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
        compact ? "h-16" : "min-h-110 flex-1",
      )}
    >
      {(revealed) => (
        <div
          className={cn(
            "absolute inset-0 transition-transform duration-500 transform-3d",
            "ease-in-out",
            revealed && "transform-[rotateY(180deg)]",
          )}
        >
          {/* Back */}
          <div
            className={cn(
              "border-ink-600 bg-ink-900 absolute inset-0 flex items-center justify-center border backface-hidden",
              compact ? "gap-3.5 rounded-sm" : "flex-col gap-9 rounded-xl",
            )}
          >
            {compact ? null : (
              <span
                className="border-brass-600/60 pointer-events-none absolute inset-3 rounded-md border"
                aria-hidden
              />
            )}
            <Filigree compact={compact} />
            <p
              className={cn(
                "text-bone-50 font-medium",
                compact ? "text-[15px]" : "text-lg",
              )}
            >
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

  // Between the role colour and its ink: bright enough to carry a silhouette,
  // still unmistakably the role's own colour.
  const emblem = `color-mix(in oklab, ${meta.color} 60%, ${meta.ink})`;
  const surface = {
    borderColor: meta.color,
    background: `radial-gradient(ellipse 90% 56% at 50% 36%, color-mix(in oklab, ${meta.color} 42%, var(--color-ink-900)), color-mix(in oklab, ${meta.color} 9%, var(--color-ink-900)) 78%)`,
  };

  if (compact) {
    return (
      <div
        className={cn(
          "flex items-center justify-center gap-3.5 rounded-sm border",
          className,
        )}
        style={surface}
      >
        <RoleEmblem role={role} className="size-9" style={{ color: emblem }} />
        <h2 className="font-display text-bone-50 text-2xl font-medium tracking-[0.05em] uppercase">
          {t.roles[role].label}
        </h2>
      </div>
    );
  }

  // Everyone on your side but you is not something the card can work out — it
  // is given the whole team, as it always was.
  const team =
    role === "mafia" && mafiaTeam && mafiaTeam.length > 1 ? mafiaTeam : null;

  return (
    <div
      className={cn(
        "@container flex flex-col items-center justify-center gap-6 overflow-hidden rounded-xl border-2 px-5 py-14 text-center",
        className,
      )}
      style={surface}
    >
      {/* Playing-card indices. */}
      <RoleEmblem
        role={role}
        className="absolute inset-s-4 top-3.5 size-10"
        style={{ color: emblem }}
      />
      <RoleEmblem
        role={role}
        className="absolute inset-e-4 bottom-3.5 size-10 rotate-180"
        style={{ color: emblem }}
      />

      <RoleEmblem
        role={role}
        className="size-[min(60cqw,13rem)]"
        style={{ color: emblem }}
      />

      <div className="space-y-2">
        <h2 className="font-display text-bone-50 text-[min(4.75rem,20cqw)] leading-none font-semibold tracking-[0.04em] uppercase">
          {t.roles[role].label}
        </h2>
        <p className="text-bone-50/85 text-base">{t.roles[role].nightPrompt}</p>
      </div>

      {team ? (
        <div className="space-y-2">
          <p className="text-bone-300 text-sm">{t.card.withYou}</p>
          <ul className="flex flex-wrap justify-center gap-2">
            {team.map((m) => (
              <li key={m.player_id} className="flex w-16 flex-col">
                <span className="flex h-16 overflow-hidden rounded-sm">
                  <PortraitPlate
                    avatarId={m.avatar_id}
                    nickname={m.nickname}
                    sizes="64px"
                  />
                </span>
                <span className="font-display text-bone-50 truncate text-base leading-normal tracking-[0.03em] uppercase">
                  {m.nickname}
                </span>
              </li>
            ))}
          </ul>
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
      className={cn("text-brass-600", compact ? "size-9" : "size-52")}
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
