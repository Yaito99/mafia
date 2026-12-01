/**
 * Room configuration: the shape, the presets, and the validation rules.
 *
 * The validation here mirrors `config_error()` in
 * supabase/migrations/0002_helpers.sql. This copy exists for instant feedback
 * while the host fiddles with steppers; the SQL copy is the one that is
 * actually trusted. If you change a rule, change both.
 * Rules are documented in docs/GAME_DESIGN.md §3.1.
 */

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 15;
export const MAX_OFFICERS = 2;
export const MAX_DOCTORS = 2;
export const AVATAR_COUNT = 20;

export interface RoomTimers {
  role_reveal: number;
  night: number;
  day_discussion: number;
  day_vote: number;
  day_result: number;
}

export interface RoomConfig {
  total_players: number;
  roles: {
    mafia: number;
    officer: number;
    doctor: number;
  };
  timers: RoomTimers;
  reveal_role_on_death: boolean;
  secret_ballot: boolean;
  doctor_can_repeat_target: boolean;
  /** §3.2. Unanimous villager suspicion reports role / no role. */
  villager_consensus_reveal: boolean;
}

export const DEFAULT_TIMERS: RoomTimers = {
  // 15 rather than 10: the reveal is press-and-hold, and a first-time player
  // has to notice the card, learn the gesture, and read a role plus an ability
  // line. Mafia also read a teammate list. docs/GAME_DESIGN.md §4.
  role_reveal: 15,
  night: 45,
  day_discussion: 180,
  day_vote: 60,
  day_result: 15,
};

export const TIMER_BOUNDS: Record<keyof RoomTimers, [number, number]> = {
  role_reveal: [5, 60],
  night: [15, 180],
  day_discussion: [30, 600],
  day_vote: [15, 180],
  day_result: [5, 60],
};

/**
 * Form order for the timer steppers. The labels themselves are localised —
 * see `config.timerLabels` in src/lib/i18n/en.ts.
 */
export const TIMER_KEYS: (keyof RoomTimers)[] = [
  "role_reveal",
  "night",
  "day_discussion",
  "day_vote",
  "day_result",
];

/** Suggested split for a given table size. The host can override any of it. */
export function presetRoles(total: number): RoomConfig["roles"] {
  return {
    mafia: Math.max(1, Math.floor(total / 3)),
    officer: total >= 11 ? 2 : 1,
    doctor: total >= 14 ? 2 : 1,
  };
}

export function defaultConfig(total = 8): RoomConfig {
  return {
    total_players: total,
    roles: presetRoles(total),
    timers: { ...DEFAULT_TIMERS },
    reveal_role_on_death: true,
    secret_ballot: false,
    doctor_can_repeat_target: false,
    villager_consensus_reveal: true,
  };
}

export function villagerCount(config: RoomConfig): number {
  const { mafia, officer, doctor } = config.roles;
  return config.total_players - mafia - officer - doctor;
}

/**
 * Why a configuration is unplayable, as a code rather than a sentence.
 *
 * The wording lives in the dictionaries (`config.problem` in
 * src/lib/i18n/en.ts) so the same rule reads in whichever language the host
 * picked. The bounds travel with the code because they are the numbers the
 * sentence has to quote.
 */
export type ConfigProblem =
  | { code: "player_range"; min: number; max: number }
  | { code: "needs_mafia" }
  | { code: "negative_roles" }
  | { code: "mafia_majority" }
  | { code: "max_officers"; max: number }
  | { code: "max_doctors"; max: number }
  | { code: "needs_villager" };

/** Returns the first broken rule, or null when the config is playable. */
export function configProblem(config: RoomConfig): ConfigProblem | null {
  const { total_players: total } = config;
  const { mafia, officer, doctor } = config.roles;

  if (!Number.isInteger(total) || total < MIN_PLAYERS || total > MAX_PLAYERS) {
    return { code: "player_range", min: MIN_PLAYERS, max: MAX_PLAYERS };
  }
  if (mafia < 1) {
    return { code: "needs_mafia" };
  }
  if (officer < 0 || doctor < 0) {
    return { code: "negative_roles" };
  }
  // At parity the mafia have already won before the first night.
  if (mafia * 2 >= total) {
    return { code: "mafia_majority" };
  }
  if (officer > MAX_OFFICERS) {
    return { code: "max_officers", max: MAX_OFFICERS };
  }
  if (doctor > MAX_DOCTORS) {
    return { code: "max_doctors", max: MAX_DOCTORS };
  }
  // An all-power-role town removes every bluff worth making.
  if (villagerCount(config) < 1) {
    return { code: "needs_villager" };
  }
  return null;
}

export function clampTimer(key: keyof RoomTimers, value: number): number {
  const [min, max] = TIMER_BOUNDS[key];
  return Math.min(max, Math.max(min, Math.round(value)));
}
