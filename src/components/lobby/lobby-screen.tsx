"use client";

import { useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { ScreenLoader } from "@/components/shared/screen-loader";
import { LobbyView, type LobbyActions } from "@/components/lobby/lobby-view";
import { useRoom } from "@/lib/hooks/use-room";
import { supabase } from "@/lib/supabase/client";
import type { RoomConfig } from "@/lib/game/config";

/**
 * Data wrapper for the lobby: reads the room, owns routing, and supplies the
 * write callbacks. All rendering lives in LobbyView, which /mock also uses.
 */
export function LobbyScreen() {
  // useParams rather than the `params` promise: this screen is entirely
  // client-driven, and reading the promise during render counts as uncached
  // runtime data, which blocks Next from prerendering the route shell.
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { room, players, me, loading, reload } = useRoom(code);
  const leaving = useRef(false);

  // The host pressing start moves everyone. Driven by the room row over
  // Realtime rather than by a response to a button, so a phone that was asleep
  // still lands on the right screen when it wakes.
  useEffect(() => {
    if (room && room.status !== "lobby") {
      router.replace(`/room/${code}/play`);
    }
  }, [room, room?.status, code, router]);

  // Not seated here: someone has opened an invite link. Send them to give a
  // name, with the code already filled in. Not when you have just left, which
  // looks the same from here.
  useEffect(() => {
    if (!loading && !room && !leaving.current) {
      router.replace(`/?join=${encodeURIComponent(code)}`);
    }
  }, [loading, room, router, code]);

  if (loading || !room || !me) return <ScreenLoader />;

  const roomId = room.id;

  async function rpc(
    fn: "toggle_ready" | "start_game" | "leave_room",
  ): Promise<void> {
    const { error } = await supabase().rpc(fn, { p_room_id: roomId });
    if (error) throw error;
  }

  const actions: LobbyActions = {
    toggleReady: () => rpc("toggle_ready"),
    start: () => rpc("start_game"),
    leave: async () => {
      leaving.current = true;
      try {
        await rpc("leave_room");
      } catch (e) {
        leaving.current = false;
        throw e;
      }
      router.replace("/");
    },
    addBot: async (nickname: string) => {
      const { error } = await supabase().rpc("add_bot", {
        p_room_id: roomId,
        p_nickname: nickname,
      });
      if (error) throw error;
      reload();
    },
    removeBot: async (playerId: string) => {
      const { error } = await supabase().rpc("remove_bot", {
        p_room_id: roomId,
        p_player_id: playerId,
      });
      if (error) throw error;
      reload();
    },
    saveProfile: async (nickname: string, avatarId: number) => {
      const { error } = await supabase().rpc("set_profile", {
        p_room_id: roomId,
        p_nickname: nickname,
        p_avatar_id: avatarId,
      });
      if (error) throw error;
    },
    saveConfig: async (next: RoomConfig) => {
      const { error } = await supabase().rpc("update_config", {
        p_room_id: roomId,
        p_config: next,
      });
      if (error) throw error;
    },
  };

  return <LobbyView room={room} players={players} me={me} actions={actions} />;
}
