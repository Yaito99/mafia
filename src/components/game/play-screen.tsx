"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ScreenLoader } from "@/components/shared/screen-loader";
import { PlayView, type PlayActions } from "@/components/game/play-view";
import { useRoom } from "@/lib/hooks/use-room";
import { usePhaseClock } from "@/lib/hooks/use-phase-clock";
import { useWakeLock } from "@/lib/hooks/use-wake-lock";
import { supabase } from "@/lib/supabase/client";
import { useT } from "@/lib/i18n/provider";
import type { Player } from "@/types/database";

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

  useEffect(() => {
    if (room?.status === "finished") router.replace(`/room/${code}/end`);
    if (room?.status === "lobby") router.replace(`/room/${code}`);
  }, [room?.status, code, router]);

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
      room={room}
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
      actions={actions}
    />
  );
}
