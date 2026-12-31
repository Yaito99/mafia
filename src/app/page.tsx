"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  cleanCode,
  EntryView,
  type EntryActions,
} from "@/components/entry/entry-view";
import { ensureSession, supabase } from "@/lib/supabase/client";
import type { RoomConfig } from "@/lib/game/config";

/**
 * The query string is only known in the browser, so reading it suspends the
 * prerender. The fallback is the same screen without a code, which is what
 * everyone who did not follow an invite link should get anyway.
 */
export default function EntryPage() {
  return (
    <Suspense fallback={<Entry invite="" />}>
      <InvitedEntry />
    </Suspense>
  );
}

/** `/?join=ABC234`, where the lobby sends anyone who is not seated in it. */
function InvitedEntry() {
  return <Entry invite={cleanCode(useSearchParams().get("join") ?? "")} />;
}

/** Data wrapper for the entry screen. All rendering lives in EntryView. */
function Entry({ invite }: { invite: string }) {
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

  return (
    <EntryView
      actions={actions}
      initialCode={invite}
      initialMode={invite ? "joining" : "idle"}
    />
  );
}
