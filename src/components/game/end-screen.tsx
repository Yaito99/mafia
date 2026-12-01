"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenLoader } from "@/components/shared/screen-loader";
import { EndView, type EndActions } from "@/components/game/end-view";
import { useRoom } from "@/lib/hooks/use-room";
import { supabase } from "@/lib/supabase/client";

/** Data wrapper for the endgame. All rendering lives in EndView. */
export function EndScreen() {
  // See the note in the lobby screen: reading the `params` promise during
  // render blocks prerendering, and this screen is entirely client-driven.
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { room, players, logs, finalRoles, me, loading } = useRoom(code);

  // The host's rematch resets the room to lobby; everyone follows.
  useEffect(() => {
    if (room?.status === "lobby") router.replace(`/room/${code}`);
    if (room?.status === "in_progress") router.replace(`/room/${code}/play`);
  }, [room?.status, code, router]);

  useEffect(() => {
    if (!loading && !room) router.replace("/");
  }, [loading, room, router]);

  if (loading || !room || !me) return <ScreenLoader />;

  const roomId = room.id;

  const actions: EndActions = {
    rematch: async () => {
      const { error } = await supabase().rpc("rematch", { p_room_id: roomId });
      if (error) throw error;
    },
    exit: () => router.replace("/"),
  };

  return (
    <EndView
      room={room}
      players={players}
      logs={logs}
      finalRoles={finalRoles}
      me={me}
      actions={actions}
    />
  );
}
