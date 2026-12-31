import type { RoomConfig } from "@/lib/game/config";
import type { GamePhase, RoomStatus } from "@/lib/game/phases";
import type { NightActionType, PlayerRole, Team } from "@/lib/game/roles";

/**
 * Row types are `type` aliases, not `interface`s, and must stay that way.
 *
 * supabase-js constrains every Row to `Record<string, unknown>`. A type alias
 * for an object literal gets an implicit index signature and satisfies that; an
 * `interface` does not, so the schema silently fails the `GenericSchema`
 * constraint and every query collapses to `never`.
 */
export type Room = {
  id: string;
  code: string;
  host_player_id: string | null;
  status: RoomStatus;
  phase: GamePhase;
  day_number: number;
  phase_ends_at: string | null;
  /**
   * When the host froze the game, or null while it runs. Time left in the
   * phase is `phase_ends_at - paused_at`, so the clock resumes where it
   * stopped. See supabase/migrations/0011_pause.sql.
   */
  paused_at: string | null;
  config: RoomConfig;
  winner: Team | null;
  created_at: string;
}

/** Public-safe columns only. The role lives in `player_secrets`. */
export type Player = {
  id: string;
  room_id: string;
  user_id: string;
  nickname: string;
  avatar_id: number;
  is_ready: boolean;
  seat_order: number;
  is_alive: boolean;
  is_host: boolean;
  /** Played by the database. See supabase/migrations/0013_bots.sql. */
  is_bot: boolean;
  joined_at: string;
}

export type PlayerSecret = {
  player_id: string;
  room_id: string;
  role: PlayerRole;
}

export type NightAction = {
  id: string;
  room_id: string;
  day_number: number;
  actor_player_id: string;
  action_type: NightActionType;
  target_player_id: string;
  created_at: string;
  updated_at: string;
}

export type Vote = {
  id: string;
  room_id: string;
  day_number: number;
  voter_player_id: string;
  target_player_id: string | null;
  created_at: string;
  updated_at: string;
}

export type LogKind =
  | "game_started"
  | "night_result"
  | "consensus_result"
  | "lynch_result"
  | "game_over";

export type GameLogEntry = {
  id: number;
  room_id: string;
  day_number: number;
  phase: GamePhase;
  kind: LogKind;
  body: {
    died?: string | null;
    nickname?: string | null;
    role?: PlayerRole | null;
    protected?: boolean;
    votes?: number;
    abstain?: number;
    tied?: boolean;
    winner?: Team;
    players?: number;
    /**
     * consensus_result only (§3.2). Whether the unanimously suspected player
     * holds any role at all. Never which role — that is the whole point.
     */
    has_role?: boolean;
    /** How many living villagers it took to agree. */
    villagers?: number;
    /**
     * night_result only. Whom the mafia went for, killed or not — the morning
     * reveal lands its highlight here. Null when they reached no agreement, in
     * which case there is nothing to animate.
     *
     * When the target died this duplicates `died`. When the doctor saved them
     * it is new public information; see supabase/migrations/0009_night_reveal.sql.
     */
    attacked?: string | null;
    attacked_name?: string | null;
  };
  created_at: string;
}

export type ResultKind =
  | "investigation"
  | "protection"
  | "mafia_night"
  | "quiet";

export type PrivateResult = {
  id: number;
  room_id: string;
  day_number: number;
  player_id: string;
  kind: ResultKind;
  body: {
    acted?: boolean;
    target?: string | null;
    /**
     * Officer only: the investigated player's `players.id`, so the morning
     * grid can frame that player's card rather than match on `target`, which
     * is a nickname and not unique within a room.
     * See supabase/migrations/0012_officer_verdict_target.sql.
     */
    target_id?: string | null;
    is_mafia?: boolean;
    saved?: boolean;
    outcome?: "killed" | "saved" | "none";
    text?: string;
  };
  created_at: string;
}

/** One living player asking to end the discussion early (§4, day only). */
export type VoteCall = {
  room_id: string;
  day_number: number;
  player_id: string;
  created_at: string;
}

export type MafiaTeammate = {
  player_id: string;
  nickname: string;
  avatar_id: number;
  seat_order: number;
  is_alive: boolean;
}

export type FinalRole = {
  player_id: string;
  role: PlayerRole;
}

/**
 * A table the client may read but never write.
 *
 * Clients hold no write grants at all — every mutation goes through a
 * SECURITY DEFINER RPC so the rules cannot be bypassed by crafting a direct
 * insert (supabase/migrations/0005_rls.sql). `Insert`/`Update` are therefore
 * empty object types.
 *
 * They have to be `Record<string, never>` rather than bare `never`, and
 * `Relationships` has to be present, because supabase-js constrains the
 * generic to `GenericSchema`. Fail that constraint in any way and the generic
 * silently falls back: every `.rpc()` arg becomes `undefined` and every row
 * becomes `never`.
 */
type ReadOnlyTable<Row> = {
  Row: Row;
  Insert: Record<string, never>;
  Update: Record<string, never>;
  Relationships: [];
};

/**
 * `Views` and `CompositeTypes` use `{ [_ in never]: never }` rather than
 * `Record<string, never>` — the latter would make *every* string a valid view
 * name, so `from("rooms")` would resolve against the view branch and collapse
 * to `never`.
 */
export interface Database {
  public: {
    Tables: {
      rooms: ReadOnlyTable<Room>;
      players: ReadOnlyTable<Player>;
      player_secrets: ReadOnlyTable<PlayerSecret>;
      night_actions: ReadOnlyTable<NightAction>;
      votes: ReadOnlyTable<Vote>;
      game_log: ReadOnlyTable<GameLogEntry>;
      private_results: ReadOnlyTable<PrivateResult>;
      vote_calls: ReadOnlyTable<VoteCall>;
    };
    Views: { [_ in never]: never };
    Functions: {
      server_now: { Args: Record<PropertyKey, never>; Returns: string };
      create_room: {
        Args: { p_nickname: string; p_avatar_id: number; p_config: RoomConfig };
        Returns: Room;
      };
      join_room: {
        Args: { p_code: string; p_nickname: string };
        Returns: Room;
      };
      set_profile: {
        Args: { p_room_id: string; p_nickname: string; p_avatar_id: number };
        Returns: void;
      };
      toggle_ready: { Args: { p_room_id: string }; Returns: boolean };
      update_config: {
        Args: { p_room_id: string; p_config: RoomConfig };
        Returns: Room;
      };
      leave_room: { Args: { p_room_id: string }; Returns: void };
      /** Host only, lobby only. See 0013_bots.sql. */
      add_bot: {
        Args: { p_room_id: string; p_nickname: string };
        Returns: void;
      };
      remove_bot: {
        Args: { p_room_id: string; p_player_id: string };
        Returns: void;
      };
      start_game: { Args: { p_room_id: string }; Returns: Room };
      rematch: { Args: { p_room_id: string }; Returns: Room };
      submit_night_action: {
        Args: { p_room_id: string; p_target_player_id: string };
        Returns: void;
      };
      cast_vote: {
        Args: { p_room_id: string; p_target_player_id: string | null };
        Returns: void;
      };
      toggle_vote_call: { Args: { p_room_id: string }; Returns: number };
      advance_phase: { Args: { p_room_id: string }; Returns: Room };
      force_advance: { Args: { p_room_id: string }; Returns: Room };
      /** Host only. Explicit rather than a toggle — see 0011_pause.sql. */
      set_pause: {
        Args: { p_room_id: string; p_paused: boolean };
        Returns: Room;
      };
      my_mafia_team: {
        Args: { p_room_id: string };
        Returns: MafiaTeammate[];
      };
      final_roles: { Args: { p_room_id: string }; Returns: FinalRole[] };
    };
    Enums: {
      game_phase: GamePhase;
      player_role: PlayerRole;
      room_status: RoomStatus;
      night_action_type: NightActionType;
      team: Team;
    };
    CompositeTypes: { [_ in never]: never };
  };
}
