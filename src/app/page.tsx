"use client";

import { useRouter } from "next/navigation";
import { EntryView, type EntryActions } from "@/components/entry/entry-view";
import { ensureSession, supabase } from "@/lib/supabase/client";
import type { RoomConfig } from "@/lib/game/config";

/** Data wrapper for the entry screen. All rendering lives in EntryView. */
export default function EntryPage() {
  const router = useRouter();

  const actions: EntryActions = {
    create: async (nickname: string, config: RoomConfig) => {
      await ensureSession();
      const { data, error } = await supabase().rpc("create_room", {
        p_nickname: nickname,
        p_avatar_id: 1,
        p_config: config,
      });
      if (error) throw error;
      router.push(`/room/${data.code}`);
    },
    join: async (nickname: string, code: string) => {
      await ensureSession();
      const { error } = await supabase().rpc("join_room", {
        p_code: code,
        p_nickname: nickname,
      });
      if (error) throw error;
      router.push(`/room/${code}`);
    },
  };

  return <EntryView actions={actions} />;
}
