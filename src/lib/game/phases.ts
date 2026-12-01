export type GamePhase =
  | "lobby"
  | "role_reveal"
  | "night"
  | "day_discussion"
  | "day_vote"
  | "day_result"
  | "ended";

export type RoomStatus = "lobby" | "in_progress" | "finished";

/**
 * The structural half of a phase. The banner label lives in the dictionaries
 * under `phases` (src/lib/i18n/en.ts) — it is the one piece of a phase that is
 * prose, and it has to read in the host's language.
 */
interface PhaseMeta {
  /** Host may cut this phase short. Never true for `night` — see below. */
  hostSkippable: boolean;
}

export const PHASES: Record<GamePhase, PhaseMeta> = {
  lobby: {
    hostSkippable: false,
  },
  role_reveal: {
    hostSkippable: false,
  },
  night: {
    // Deliberately false. Ending the night the moment the last player submits
    // leaks deliberation time to a table that can watch each other.
    // docs/GAME_DESIGN.md §2.7 rule 2.
    hostSkippable: false,
  },
  day_discussion: {
    hostSkippable: true,
  },
  day_vote: {
    hostSkippable: false,
  },
  day_result: {
    hostSkippable: false,
  },
  ended: {
    hostSkippable: false,
  },
};

export const PHASE_ORDER: GamePhase[] = [
  "lobby",
  "role_reveal",
  "night",
  "day_discussion",
  "day_vote",
  "day_result",
  "ended",
];

/**
 * How long a pause may last before the room resumes without the host.
 *
 * Mirrors `pause_cap()` in supabase/migrations/0011_pause.sql, which is the
 * copy that is actually enforced — this one is here so the pause panel can say
 * so out loud. Keep the two in sync.
 */
export const PAUSE_CAP_SECONDS = 600;

export function isNight(phase: GamePhase): boolean {
  return phase === "night";
}

export function isPlayable(phase: GamePhase): boolean {
  return phase !== "lobby" && phase !== "ended";
}

/**
 * Western digits on purpose, in every locale. The clock sits next to a room
 * code that is read aloud across a table, and Arabic-Indic digits in a
 * countdown would also break `font-variant-numeric: tabular-nums`, which is
 * what stops the timer jittering as it ticks.
 */
export function formatClock(secondsRemaining: number): string {
  const s = Math.max(0, Math.ceil(secondsRemaining));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}:${String(rem).padStart(2, "0")}` : String(rem);
}
