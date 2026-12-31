/**
 * Fixtures for the /mock gallery. Dev-only — nothing here is imported by the
 * real game.
 *
 * Everything is deterministic: fixed ids, fixed names, fixed roles, fixed
 * avatars. A scene must look identical on every reload, or it is useless for
 * comparing a design change against what was there before.
 */

import { defaultConfig, type RoomConfig } from "@/lib/game/config";
import type { GamePhase } from "@/lib/game/phases";
import type { PlayerRole } from "@/lib/game/roles";
import type {
  FinalRole,
  GameLogEntry,
  MafiaTeammate,
  NightAction,
  Player,
  PrivateResult,
  ResultKind,
  Room,
  Vote,
  VoteCall,
} from "@/types/database";

export const ROOM_ID = "room-0000";
export const ROOM_CODE = "KPZ472";

/**
 * A frozen wall clock. Nothing in here reads `Date.now()` during render.
 *
 * Partly so a scene looks identical on every reload — otherwise it is useless
 * for comparing a design change against what was there before. Partly because
 * this route has no Suspense boundary, and under Cache Components the wall
 * clock is the kind of uncached runtime data that a prerender can object to.
 * It is cheap to simply not depend on it: no view here reads `phase_ends_at`,
 * because PlayView and PhaseBanner take `remaining` as a prop.
 */
const FIXED_NOW = Date.parse("2026-01-01T20:05:00.000Z");

/** Avatars 1–18 are generated; 19 and 20 fall back to initials on purpose. */
const TABLE: { name: string; avatar: number; role: PlayerRole }[] = [
  { name: "Vince", avatar: 3, role: "officer" },
  { name: "Rosa", avatar: 7, role: "mafia" },
  { name: "Nico", avatar: 11, role: "villager" },
  { name: "Ida", avatar: 2, role: "doctor" },
  { name: "Bruno", avatar: 14, role: "mafia" },
  { name: "Vera", avatar: 5, role: "villager" },
  { name: "Otto", avatar: 9, role: "villager" },
  { name: "Lena", avatar: 17, role: "villager" },
];

export const SEAT_COUNT = TABLE.length;

export function playerId(seat: number): string {
  return `p-${seat}`;
}

export function roleAt(seat: number): PlayerRole {
  return TABLE[seat % SEAT_COUNT].role;
}

export interface TableOptions {
  /** How many of the eight seats are occupied. */
  count?: number;
  /** Seats marked ready. Defaults to all of them. */
  ready?: number[];
  /** Seats that have died. */
  dead?: number[];
  /** Seats played by the database. */
  bots?: number[];
}

export function mockPlayers({
  count = SEAT_COUNT,
  ready,
  dead = [],
  bots = [],
}: TableOptions = {}): Player[] {
  return TABLE.slice(0, count).map((entry, seat) => ({
    id: playerId(seat),
    room_id: ROOM_ID,
    user_id: `u-${seat}`,
    nickname: entry.name,
    avatar_id: entry.avatar,
    is_ready: ready ? ready.includes(seat) : true,
    seat_order: seat,
    is_alive: !dead.includes(seat),
    is_host: seat === 0,
    is_bot: bots.includes(seat),
    joined_at: "2026-01-01T20:00:00.000Z",
  }));
}

export function mockRoom({
  phase = "night",
  day = 1,
  status,
  winner = null,
  config,
  /**
   * Seconds left. Only shapes `phase_ends_at`, which no view actually reads —
   * PlayView and PhaseBanner take `remaining` as a prop, so the gallery never
   * depends on a live countdown.
   */
  remaining = 30,
  /**
   * Host has frozen the game. Only its null-ness is read — how long the pause
   * has run reaches PlayView as the `pausedFor` prop, for the same reason the
   * countdown does.
   */
  paused = false,
}: {
  phase?: GamePhase;
  day?: number;
  status?: Room["status"];
  winner?: Room["winner"];
  config?: Partial<RoomConfig>;
  remaining?: number | null;
  paused?: boolean;
} = {}): Room {
  const base = defaultConfig(SEAT_COUNT);
  return {
    id: ROOM_ID,
    code: ROOM_CODE,
    host_player_id: playerId(0),
    status:
      status ??
      (phase === "lobby"
        ? "lobby"
        : phase === "ended"
          ? "finished"
          : "in_progress"),
    phase,
    day_number: day,
    phase_ends_at:
      remaining === null
        ? null
        : new Date(FIXED_NOW + remaining * 1000).toISOString(),
    paused_at: paused ? new Date(FIXED_NOW).toISOString() : null,
    config: { ...base, ...config },
    winner,
    created_at: "2026-01-01T19:58:00.000Z",
  };
}

export function mockAction(
  actorSeat: number,
  targetSeat: number,
  day = 1,
): NightAction {
  return {
    id: `a-${actorSeat}-${day}`,
    room_id: ROOM_ID,
    day_number: day,
    actor_player_id: playerId(actorSeat),
    action_type: "suspect",
    target_player_id: playerId(targetSeat),
    created_at: "2026-01-01T20:05:00.000Z",
    updated_at: "2026-01-01T20:05:00.000Z",
  };
}

/** `[voterSeat, targetSeat | null]` pairs; null abstains. */
export function mockVotes(
  pairs: [number, number | null][],
  day = 1,
): Vote[] {
  return pairs.map(([voter, target], i) => ({
    id: `v-${day}-${i}`,
    room_id: ROOM_ID,
    day_number: day,
    voter_player_id: playerId(voter),
    target_player_id: target === null ? null : playerId(target),
    created_at: "2026-01-01T20:10:00.000Z",
    updated_at: "2026-01-01T20:10:00.000Z",
  }));
}

/** Seats that have asked to end the discussion early. */
export function mockVoteCalls(seats: number[], day = 1): VoteCall[] {
  return seats.map((seat) => ({
    room_id: ROOM_ID,
    day_number: day,
    player_id: playerId(seat),
    created_at: "2026-01-01T20:09:00.000Z",
  }));
}

export function mockTeam(seats: number[]): MafiaTeammate[] {
  return seats.map((seat) => ({
    player_id: playerId(seat),
    nickname: TABLE[seat].name,
    avatar_id: TABLE[seat].avatar,
    seat_order: seat,
    is_alive: true,
  }));
}

export function mockResult(
  kind: ResultKind,
  body: PrivateResult["body"],
  day = 1,
): PrivateResult {
  return {
    id: 1,
    room_id: ROOM_ID,
    day_number: day,
    player_id: playerId(0),
    kind,
    body,
    created_at: "2026-01-01T20:08:00.000Z",
  };
}

/**
 * An officer's morning card for whoever sits in `seat`.
 *
 * Built from the seating table rather than by hand so the three halves of the
 * result cannot disagree: the nickname on the card, the id the turned card
 * matches on, and the verdict itself, which is that seat's real role — the
 * same thing resolve_night would have written.
 */
export function mockInvestigation(seat: number, day = 1): PrivateResult {
  return mockResult(
    "investigation",
    {
      acted: true,
      target: TABLE[seat].name,
      target_id: playerId(seat),
      is_mafia: roleAt(seat) === "mafia",
    },
    day,
  );
}

let logSeq = 0;
function log(
  day: number,
  phase: GamePhase,
  kind: GameLogEntry["kind"],
  body: GameLogEntry["body"],
): GameLogEntry {
  logSeq += 1;
  return {
    id: logSeq,
    room_id: ROOM_ID,
    day_number: day,
    phase,
    kind,
    body,
    created_at: "2026-01-01T20:08:00.000Z",
  };
}

/** The mafia agreed on nobody, so there is no target and nothing to animate. */
export const LOGS_NO_ATTACK: GameLogEntry[] = [
  log(1, "day_discussion", "night_result", { died: null, protected: false }),
];

/** A night-one death plus a day-one lynch — enough to show the log's shape. */
export const LOGS_AFTER_NIGHT_1: GameLogEntry[] = [
  log(1, "day_discussion", "night_result", {
    died: playerId(6),
    nickname: "Otto",
    role: "villager",
    attacked: playerId(6),
    attacked_name: "Otto",
  }),
];

/** §3.2 — both outcomes of a unanimous villager suspicion. */
export const LOGS_CONSENSUS_HIT: GameLogEntry[] = [
  log(1, "night", "consensus_result", {
    nickname: "Bruno",
    has_role: true,
    villagers: 4,
  }),
  ...LOGS_AFTER_NIGHT_1,
];

export const LOGS_CONSENSUS_CLEAR: GameLogEntry[] = [
  log(1, "night", "consensus_result", {
    nickname: "Nico",
    has_role: false,
    villagers: 4,
  }),
  ...LOGS_AFTER_NIGHT_1,
];

export const LOGS_PROTECTED: GameLogEntry[] = [
  log(1, "day_discussion", "night_result", {
    died: null,
    protected: true,
    attacked: playerId(5),
    attacked_name: "Vera",
  }),
];

export const LOGS_AFTER_LYNCH: GameLogEntry[] = [
  ...LOGS_AFTER_NIGHT_1,
  log(1, "day_result", "lynch_result", {
    died: playerId(1),
    nickname: "Rosa",
    role: "mafia",
    votes: 4,
  }),
];

export const LOGS_TIED: GameLogEntry[] = [
  ...LOGS_AFTER_NIGHT_1,
  log(1, "day_result", "lynch_result", { tied: true, died: null }),
];

export const LOGS_FULL_GAME: GameLogEntry[] = [
  ...LOGS_AFTER_LYNCH,
  log(2, "day_discussion", "night_result", {
    died: playerId(3),
    nickname: "Ida",
    role: "doctor",
  }),
  log(2, "day_result", "lynch_result", {
    died: playerId(4),
    nickname: "Bruno",
    role: "mafia",
    votes: 3,
  }),
  log(2, "ended", "game_over", { winner: "town" }),
];

export function mockFinalRoles(count = SEAT_COUNT): FinalRole[] {
  return TABLE.slice(0, count).map((entry, seat) => ({
    player_id: playerId(seat),
    role: entry.role,
  }));
}

/** Every action callback resolves, so a scene can be clicked without a backend. */
export const INERT = {
  async noop() {},
  /** For showing the generic rejection toast on a night tile. */
  async reject() {
    throw new Error("You cannot choose that.");
  },
};
