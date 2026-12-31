"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ScreenLoader } from "@/components/shared/screen-loader";
import { PlayView, type PlayActions } from "@/components/game/play-view";
import { useRoom } from "@/lib/hooks/use-room";
import { usePhaseClock } from "@/lib/hooks/use-phase-clock";
import { useNightMusic } from "@/lib/sound";
import { useWakeLock } from "@/lib/hooks/use-wake-lock";
import { supabase } from "@/lib/supabase/client";
import { useT } from "@/lib/i18n/provider";
import type { GamePhase } from "@/lib/game/phases";
import type { GameLogEntry, Player } from "@/types/database";

/** A moment to take in how it ended, once the last reveal is over. */
const FINALE_LINGER_MS = 1200;
/** In case it never reports back. Longer than any reveal takes. */
const FINALE_CAP_MS = 12000;

/**
 * The death that decided the game and the phase that shows it, or null if there
 * is nothing to show.
 *
 * The death that ends a game takes the room straight to `ended`, past the
 * screen that would have played it, and it is the one the table most wants to
 * see.
 */
function finaleOf(
  logs: GameLogEntry[],
): { id: number; phase: GamePhase } | null {
  const last = logs.findLast(
    (l) => l.kind === "night_result" || l.kind === "lynch_result",
  );
  if (!last?.body.died) return null;
  return {
    id: last.id,
    phase: last.kind === "lynch_result" ? "day_result" : "day_discussion",
  };
}

/**
 * Data wrapper for the in-game screens: room snapshot, phase clock, wake lock,
 * routing, and the write callbacks. All rendering lives in PlayView.
 */
export function PlayScreen() {
  // See the note in the lobby screen: reading the `params` promise during
  // render blocks prerendering, and this screen is entirely client-driven.
  const { code } = useParams<{ code: string }>();
  const router = useRouter();

  const state = useRoom(code);
  const { room, me, role, loading } = state;
  const t = useT();

  const { remaining, pausedFor } = usePhaseClock(room, state.clockOffsetMs);
  useWakeLock(Boolean(room) && room?.status === "in_progress");
  // Here rather than in PlayView, so /mock does not play it.
  useNightMusic(room?.phase === "night" && room.paused_at === null);

  const finale = room?.status === "finished" ? finaleOf(state.logs) : null;
  const finaleId = finale?.id ?? null;
  const [revealedId, setRevealedId] = useState<number | null>(null);
  const finaleOver = finaleId !== null && revealedId === finaleId;
  // Only for a phone that was here when it happened. One that reloads later, or
  // comes back to this screen, goes straight on.
  const sawPlay = useRef(false);

  useEffect(() => {
    if (room?.status === "in_progress") sawPlay.current = true;
    if (room?.status === "lobby") router.replace(`/room/${code}`);
    if (room?.status !== "finished") return;

    const timer = window.setTimeout(
      () => {
        sawPlay.current = false;
        router.replace(`/room/${code}/end`);
      },
      finaleId === null || !sawPlay.current
        ? 0
        : finaleOver
          ? FINALE_LINGER_MS
          : FINALE_CAP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [room?.status, finaleId, finaleOver, code, router]);

  useEffect(() => {
    if (!loading && !room) {
      toast.error(t.lobby.notInRoom);
      router.replace("/");
    }
  }, [loading, room, router, t]);

  if (loading || !room || !me || !role) return <ScreenLoader />;

  const roomId = room.id;

  const actions: PlayActions = {
    choose: async (target: Player) => {
      const { error } = await supabase().rpc("submit_night_action", {
        p_room_id: roomId,
        p_target_player_id: target.id,
      });
      if (error) throw error;
    },
    vote: async (targetId: string | null) => {
      const { error } = await supabase().rpc("cast_vote", {
        p_room_id: roomId,
        p_target_player_id: targetId,
      });
      if (error) throw error;
    },
    callVote: async () => {
      const { error } = await supabase().rpc("toggle_vote_call", {
        p_room_id: roomId,
      });
      if (error) throw error;
    },
    setPaused: async (paused: boolean) => {
      const { error } = await supabase().rpc("set_pause", {
        p_room_id: roomId,
        p_paused: paused,
      });
      if (error) throw error;
    },
  };

  return (
    <PlayView
      room={finale ? { ...room, phase: finale.phase } : room}
      players={state.players}
      me={me}
      role={role}
      logs={state.logs}
      votes={state.votes}
      myAction={state.myAction}
      myResult={state.myResult}
      mafiaTeam={state.mafiaTeam}
      voteCalls={state.voteCalls}
      remaining={remaining}
      pausedFor={pausedFor}
      onRevealed={setRevealedId}
      actions={actions}
    />
  );
}
