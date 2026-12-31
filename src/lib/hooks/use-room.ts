"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureSession, errorMessage, supabase } from "@/lib/supabase/client";
import type { PlayerRole } from "@/lib/game/roles";
import type {
  FinalRole,
  GameLogEntry,
  MafiaTeammate,
  NightAction,
  Player,
  PrivateResult,
  Room,
  Vote,
  VoteCall,
} from "@/types/database";

export interface Snapshot {
  room: Room;
  players: Player[];
  me: Player | null;
  role: PlayerRole | null;
  logs: GameLogEntry[];
  votes: Vote[];
  myAction: NightAction | null;
  myResult: PrivateResult | null;
  mafiaTeam: MafiaTeammate[];
  voteCalls: VoteCall[];
  finalRoles: FinalRole[];
}

export interface RoomState {
  loading: boolean;
  error: string | null;
  /** Null once loaded means: signed in, but not a member of this room. */
  room: Room | null;
  players: Player[];
  me: Player | null;
  role: PlayerRole | null;
  logs: GameLogEntry[];
  votes: Vote[];
  myAction: NightAction | null;
  myResult: PrivateResult | null;
  mafiaTeam: MafiaTeammate[];
  /** Who has asked to end the discussion early, this day only. */
  voteCalls: VoteCall[];
  finalRoles: FinalRole[];
  /** serverNow - clientNow, in ms. Added to Date.now() for every comparison. */
  clockOffsetMs: number;
  reload: () => void;
}

/**
 * Reads everything this client is allowed to know about a room.
 *
 * One query set, not a patch stream. Realtime is treated purely as an
 * *invalidation signal* — every event schedules a refetch rather than being
 * applied to local state. That costs a round trip but means a phone that slept
 * through three events still converges, which matters because iOS Safari
 * suspends websockets whenever the app backgrounds.
 */
async function fetchSnapshot(code: string): Promise<Snapshot | null> {
  const sb = supabase();
  const uid = await ensureSession();

  // RLS only exposes rooms we are a member of, so a miss here means
  // "not joined", not "no such room".
  const { data: room, error } = await sb
    .from("rooms")
    .select("*")
    .eq("code", code.toUpperCase())
    .maybeSingle();

  if (error) throw error;
  if (!room) return null;

  const [playersRes, secretRes, logsRes, votesRes, callsRes] = await Promise.all([
    sb.from("players").select("*").eq("room_id", room.id).order("seat_order"),
    sb.from("player_secrets").select("*").eq("room_id", room.id).maybeSingle(),
    sb
      .from("game_log")
      .select("*")
      .eq("room_id", room.id)
      .order("id", { ascending: true }),
    sb.from("votes").select("*").eq("room_id", room.id),
    sb
      .from("vote_calls")
      .select("*")
      .eq("room_id", room.id)
      .eq("day_number", room.day_number),
  ]);

  const players = playersRes.data ?? [];
  const me = players.find((p) => p.user_id === uid) ?? null;
  const role = secretRes.data?.role ?? null;

  const [actionRes, resultRes, teamRes, finalRes] = await Promise.all([
    me
      ? sb
          .from("night_actions")
          .select("*")
          .eq("room_id", room.id)
          .eq("day_number", room.day_number)
          .eq("actor_player_id", me.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // The morning card, written for the night that just ended — still
    // rooms.day_number during the following day.
    me
      ? sb
          .from("private_results")
          .select("*")
          .eq("room_id", room.id)
          .eq("day_number", room.day_number)
          .eq("player_id", me.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    role === "mafia"
      ? sb.rpc("my_mafia_team", { p_room_id: room.id })
      : Promise.resolve({ data: [] }),
    room.status === "finished"
      ? sb.rpc("final_roles", { p_room_id: room.id })
      : Promise.resolve({ data: [] }),
  ]);

  return {
    room,
    players,
    me,
    role,
    logs: logsRes.data ?? [],
    votes: votesRes.data ?? [],
    myAction: actionRes.data ?? null,
    myResult: resultRes.data ?? null,
    mafiaTeam: teamRes.data ?? [],
    voteCalls: callsRes.data ?? [],
    finalRoles: finalRes.data ?? [],
  };
}

const WATCHED_TABLES = [
  "players",
  "game_log",
  "votes",
  "night_actions",
  "private_results",
  "vote_calls",
] as const;

export function useRoom(code: string): RoomState {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  // Set by the effect below; lets callers trigger a refetch without the effect
  // having to depend on a memoized callback.
  const scheduleRef = useRef<() => void>(() => {});
  const reload = useCallback(() => scheduleRef.current(), []);

  useEffect(() => {
    // Empty during the prerendered shell of a dynamic route, before the client
    // knows its own params. Nothing to fetch yet.
    if (!code) return;

    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    let coalesce: number | null = null;

    async function refresh(): Promise<Snapshot | null> {
      try {
        const next = await fetchSnapshot(code);
        if (cancelled) return null;
        setSnap(next);
        setError(null);
        return next;
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
        return null;
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    // A single resolution writes players, game_log and private_results in one
    // transaction, so events arrive in bursts. Collapse each burst into one
    // refetch.
    function schedule() {
      if (coalesce !== null) return;
      coalesce = window.setTimeout(() => {
        coalesce = null;
        void refresh();
      }, 80);
    }

    scheduleRef.current = schedule;

    async function syncClock() {
      const sentAt = Date.now();
      const { data } = await supabase().rpc("server_now");
      if (cancelled || !data) return;
      const roundTrip = Date.now() - sentAt;
      // Assume the response was generated halfway through the round trip.
      setClockOffsetMs(Date.parse(data) - (sentAt + roundTrip / 2));
    }

    function subscribe(roomId: string) {
      const sb = supabase();
      if (channel) {
        void sb.removeChannel(channel);
        channel = null;
      }

      let ch = sb.channel(`room:${roomId}`).on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
        schedule,
      );

      for (const table of WATCHED_TABLES) {
        ch = ch.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `room_id=eq.${roomId}`,
          },
          schedule,
        );
      }

      // Read once more when the channel is actually open. Anything that changed
      // between the first read and this moment was announced to nobody.
      ch.subscribe((status) => {
        if (status === "SUBSCRIBED" && !cancelled) schedule();
      });
      channel = ch;
    }

    function onResume() {
      if (document.visibilityState !== "visible") return;
      // Do not trust the channel. iOS Safari may have torn the socket down
      // without telling us, so rebuild it and refetch from scratch.
      void (async () => {
        const next = await refresh();
        if (cancelled) return;
        if (next) subscribe(next.room.id);
        void syncClock();
      })();
    }

    void (async () => {
      const next = await refresh();
      if (cancelled || !next) return;
      subscribe(next.room.id);
      void syncClock();
    })();

    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("online", onResume);

    return () => {
      cancelled = true;
      if (coalesce !== null) window.clearTimeout(coalesce);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("online", onResume);
      if (channel) void supabase().removeChannel(channel);

      // Forget the room. With cacheComponents, Next hides a screen you leave
      // instead of unmounting it, and shows the same one, state and all, when
      // you come back. The screens redirect on what they find here, so an old
      // answer sends people away again: a guest who had just joined from an
      // invite link was returned to the join screen by the "not in this room"
      // from before they joined.
      setSnap(null);
      setLoading(true);
    };
  }, [code]);

  return {
    loading,
    error,
    room: snap?.room ?? null,
    players: snap?.players ?? [],
    me: snap?.me ?? null,
    role: snap?.role ?? null,
    logs: snap?.logs ?? [],
    votes: snap?.votes ?? [],
    myAction: snap?.myAction ?? null,
    myResult: snap?.myResult ?? null,
    mafiaTeam: snap?.mafiaTeam ?? [],
    voteCalls: snap?.voteCalls ?? [],
    finalRoles: snap?.finalRoles ?? [],
    clockOffsetMs,
    reload,
  };
}
