"use client";

import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { PlateName } from "@/components/shared/player-tile";
import { PortraitPlate } from "@/components/shared/portrait-plate";
import { GameLog } from "@/components/game/game-log";
import { roleMeta, type PlayerRole } from "@/lib/game/roles";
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

  const onWinningSide = (p: Player) => {
    const role = roleFor.get(p.id);
    return Boolean(role && winner && roleMeta(role).team === winner);
  };
  const winners = players.filter(onWinningSide);
  const others = players.filter((p) => !onWinningSide(p));
  // One or two winners get the wide cards; a whole town would not fit.
  const wide = winners.length <= 2;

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
        <p className="text-bone-300 text-[15px]">
          {room.day_number > 0
            ? t.end.afterNights(room.day_number)
            : t.end.over}
        </p>
        <h1 className="font-display text-bone-50 mt-1 text-5xl leading-tight font-semibold tracking-[0.02em] uppercase">
          {winner ? t.end.win(t.teams[winner]) : t.end.gameOver}
        </h1>
      </div>

      {/* Full reveal. The second and last place role colour is permitted.
          Winners first and in colour, whoever they are; then everyone else. */}
      {winners.length > 0 ? (
        <ul
          className={cn(
            "mt-5 grid gap-2",
            wide ? "grid-cols-2" : "grid-cols-3",
          )}
        >
          {winners.map((p) => (
            <RolePlate
              key={p.id}
              player={p}
              role={roleFor.get(p.id)}
              won
              wide={wide}
            />
          ))}
        </ul>
      ) : null}

      <ul className={cn("grid grid-cols-3 gap-2", winners.length > 0 ? "mt-2" : "mt-5")}>
        {others.map((p) => (
          <RolePlate key={p.id} player={p} role={roleFor.get(p.id)} />
        ))}
      </ul>

      <Separator className="my-6" />

      <GameLog logs={logs} />

      <div className="flex-1" />

      <div className="mt-6 space-y-3">
        {isHost ? (
          <Button
            size="lg"
            className="h-14 w-full rounded-sm text-[17px]"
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

/** A player's card with the role finally written on it. */
function RolePlate({
  player,
  role,
  won = false,
  wide = false,
}: {
  player: Player;
  /** Missing until final_roles has arrived. */
  role: PlayerRole | undefined;
  won?: boolean;
  wide?: boolean;
}) {
  const t = useT();
  const meta = role ? roleMeta(role) : null;
  const dead = !player.is_alive;

  return (
    <li
      className={cn(
        "bg-ink-900 border-ink-700 flex flex-col overflow-hidden rounded-sm border",
        wide ? "h-59" : "h-40",
      )}
      style={
        won && meta
          ? {
              borderColor: meta.color,
              background: `radial-gradient(ellipse 84% 60% at 50% 38%, color-mix(in oklab, ${meta.color} 55%, var(--color-ink-900)), var(--color-ink-900) 94%)`,
            }
          : undefined
      }
    >
      <PortraitPlate
        avatarId={player.avatar_id}
        nickname={player.nickname}
        dead={dead}
        sizes={wide ? "180px" : "120px"}
        quality={wide ? 90 : undefined}
      />
      <div
        className={cn("bg-ink-950 shrink-0", wide ? "px-3 py-1.5" : "px-2 py-1")}
      >
        <PlateName dead={dead} className={wide ? "text-2xl" : "text-base"}>
          {player.nickname}
        </PlateName>
        <p className="truncate text-sm" style={{ color: meta?.ink }}>
          {role ? t.roles[role].label : null}
          <span className="sr-only">
            {", "}
            {dead ? t.end.died : t.end.survived}
          </span>
        </p>
      </div>
    </li>
  );
}
