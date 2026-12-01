"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Pencil, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { PlayerTile } from "@/components/shared/player-tile";
import { meFirst } from "@/components/shared/player-grid";
import { ProfileEditor } from "@/components/lobby/profile-editor";
import { LobbySettings } from "@/components/lobby/lobby-settings";
import type { RoomConfig } from "@/lib/game/config";
import { useErrorText, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { Player, Room } from "@/types/database";

export interface LobbyActions {
  toggleReady: () => Promise<void>;
  start: () => Promise<void>;
  leave: () => Promise<void>;
  saveProfile: (nickname: string, avatarId: number) => Promise<void>;
  saveConfig: (next: RoomConfig) => Promise<void>;
}

/**
 * The lobby, as a function of state alone.
 *
 * Deliberately knows nothing about Supabase, routing, or loading — those live
 * in lobby-screen.tsx. Keeping the view pure is what lets /mock render the
 * real thing against fixtures instead of a lookalike that drifts out of date.
 */
export function LobbyView({
  room,
  players: seated,
  me,
  actions,
}: {
  room: Room;
  players: Player[];
  me: Player;
  actions: LobbyActions;
}) {
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  // Your own card first, as in every in-game grid — and here it is already the
  // tappable one, so the position you learn in the lobby is the position your
  // card keeps all game.
  const players = meFirst(seated, me.id);

  const isHost = me.id === room.host_player_id;
  const readyCount = players.filter((p) => p.is_ready).length;
  const seatsFilled = players.length === room.config.total_players;
  const everyoneReady = readyCount === players.length;
  const canStart = isHost && seatsFilled && everyoneReady;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error(t.lobby.copyFailed);
    }
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <button
        type="button"
        onClick={copyCode}
        className="hold-target group flex flex-col items-center gap-1"
        aria-label={t.lobby.copyCode}
      >
        <span className="text-bone-500 text-xs tracking-widest uppercase">
          {t.lobby.roomCode}
        </span>
        {/* `latin` keeps the code left-to-right and keeps its wide tracking in
            Arabic — it is A–Z and 2–9 whatever the interface language is, and
            this is the string the table reads aloud. */}
        <span className="font-display text-brass-500 latin flex items-center gap-3 text-5xl leading-none tracking-[0.25em]">
          {room.code}
          {copied ? (
            <Check className="text-brass-600 size-5" />
          ) : (
            <Copy className="text-ink-600 size-5" />
          )}
        </span>
      </button>

      <p className="text-bone-500 mt-4 text-center text-sm">
        {t.config.describe(room.config)}
      </p>

      <Separator className="my-5" />

      <div className="flex items-center justify-between">
        <p className="text-bone-300 text-xs tracking-widest uppercase">
          {t.lobby.playerCount(players.length, room.config.total_players)}
        </p>
        <p className="text-bone-500 text-xs">
          {t.lobby.readyCount(readyCount)}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {players.map((p) => (
          <PlayerTile
            key={p.id}
            player={p}
            onSelect={p.id === me.id ? () => setProfileOpen(true) : undefined}
            caption={p.is_host ? t.common.host : undefined}
            marker={
              p.is_ready ? (
                <span className="bg-brass-500 ring-ink-950 flex size-5 items-center justify-center rounded-full ring-2">
                  <Check className="text-ink-950 size-3" strokeWidth={3} />
                </span>
              ) : p.id === me.id ? (
                <span className="bg-ink-800 ring-ink-950 flex size-5 items-center justify-center rounded-full ring-2">
                  <Pencil className="text-bone-300 size-2.5" />
                </span>
              ) : undefined
            }
          />
        ))}

        {Array.from(
          { length: Math.max(0, room.config.total_players - players.length) },
          (_, i) => (
            <div
              key={`empty-${i}`}
              className="border-ink-800 text-ink-600 flex min-h-22 items-center justify-center rounded-xl border border-dashed text-xs"
            >
              {t.lobby.emptySeat}
            </div>
          ),
        )}
      </div>

      <div className="flex-1" />

      <div className="mt-6 space-y-3">
        <Button
          size="lg"
          variant={me.is_ready ? "outline" : "default"}
          className="h-13 w-full text-base"
          disabled={busy}
          onClick={() => run(actions.toggleReady)}
        >
          {me.is_ready ? t.lobby.notReady : t.lobby.ready}
        </Button>

        {isHost ? (
          <>
            <Button
              size="lg"
              className={cn("h-13 w-full text-base", !canStart && "opacity-40")}
              disabled={!canStart || busy}
              onClick={() => run(actions.start)}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.lobby.start}
            </Button>

            {!canStart ? (
              <p className="text-bone-500 text-center text-xs">
                {!seatsFilled
                  ? t.lobby.waitingForSeats(
                      room.config.total_players - players.length,
                    )
                  : t.lobby.waitingForReady(players.length - readyCount)}
              </p>
            ) : null}

            <Button
              variant="ghost"
              className="h-11 w-full"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 />
              {t.lobby.settings}
            </Button>
          </>
        ) : null}

        <Button
          variant="ghost"
          className="text-bone-500 h-11 w-full"
          disabled={busy}
          onClick={() => run(actions.leave)}
        >
          {t.lobby.leave}
        </Button>
      </div>

      <ProfileEditor
        open={profileOpen}
        onOpenChange={setProfileOpen}
        me={me}
        players={players}
        onSave={actions.saveProfile}
      />

      {isHost ? (
        <LobbySettings
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          config={room.config}
          seated={players.length}
          onSave={actions.saveConfig}
        />
      ) : null}
    </main>
  );
}
