"use client";

import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { PlayerAvatar } from "@/components/shared/player-avatar";
import { RoleEmblem } from "@/components/shared/role-emblem";
import { GameLog } from "@/components/game/game-log";
import { roleMeta } from "@/lib/game/roles";
import { useErrorText, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { FinalRole, GameLogEntry, Player, Room } from "@/types/database";

export interface EndActions {
  rematch: () => Promise<void>;
  exit: () => void;
}

/** The endgame reveal, as a function of state alone. */
export function EndView({
  room,
  players,
  logs,
  finalRoles,
  me,
  actions,
}: {
  room: Room;
  players: Player[];
  logs: GameLogEntry[];
  finalRoles: FinalRole[];
  me: Player;
  actions: EndActions;
}) {
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  const roleFor = new Map(finalRoles.map((r) => [r.player_id, r.role]));
  const isHost = me.id === room.host_player_id;
  const winner = room.winner;

  async function again() {
    setBusy(true);
    try {
      await actions.rematch();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-10 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="text-center">
        <p className="text-bone-500 text-xs tracking-widest uppercase">
          {room.day_number > 0
            ? t.end.afterNights(room.day_number)
            : t.end.over}
        </p>
        <h1
          className="font-display mt-1 text-4xl tracking-widest uppercase"
          style={{
            color:
              winner === "mafia"
                ? "var(--color-role-mafia)"
                : "var(--color-brass-500)",
          }}
        >
          {winner ? t.end.win(t.teams[winner]) : t.end.gameOver}
        </h1>
      </div>

      <Separator className="my-6" />

      {/* Full reveal. The second and last place role colour is permitted. */}
      <ul className="space-y-2">
        {players.map((p) => {
          const role = roleFor.get(p.id);
          const meta = role ? roleMeta(role) : null;
          return (
            <li
              key={p.id}
              className={cn(
                "border-ink-700 bg-ink-900 flex items-center gap-3 rounded-xl border p-2.5",
                !p.is_alive && "opacity-70",
              )}
            >
              <PlayerAvatar
                avatarId={p.avatar_id}
                nickname={p.nickname}
                dead={!p.is_alive}
                className="size-11"
              />

              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "truncate text-sm",
                    p.is_alive ? "text-bone-50" : "text-dead line-through",
                  )}
                >
                  {p.nickname}
                </p>
                <p className="text-bone-500 text-xs">
                  {p.is_alive ? t.end.survived : t.end.died}
                </p>
              </div>

              {meta ? (
                <div className="flex items-center gap-2">
                  <span
                    className="font-display text-sm tracking-widest uppercase"
                    style={{ color: meta.color }}
                  >
                    {t.roles[meta.role].label}
                  </span>
                  <RoleEmblem
                    role={meta.role}
                    className="size-7"
                    style={{ color: meta.color }}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <Separator className="my-6" />

      <GameLog logs={logs} />

      <div className="flex-1" />

      <div className="mt-6 space-y-3">
        {isHost ? (
          <Button
            size="lg"
            className="h-13 w-full text-base"
            disabled={busy}
            onClick={again}
          >
            {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />}
            {t.end.playAgain}
          </Button>
        ) : (
          <p className="text-bone-500 text-center text-sm">
            {t.end.waitingForHost}
          </p>
        )}

        <Button
          variant="ghost"
          className="text-bone-500 h-11 w-full"
          onClick={actions.exit}
        >
          {t.end.backToStart}
        </Button>
      </div>
    </main>
  );
}
