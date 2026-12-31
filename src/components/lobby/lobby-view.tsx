"use client";

import { useState } from "react";
import { Check, Copy, Link2, Loader2, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PlayerTile } from "@/components/shared/player-tile";
import { meFirst } from "@/components/shared/player-grid";
import { ProfileEditor } from "@/components/lobby/profile-editor";
import { LobbySettings } from "@/components/lobby/lobby-settings";
import type { RoomConfig } from "@/lib/game/config";
import { copyText } from "@/lib/clipboard";
import { useSoundUnlock } from "@/lib/sound";
import { useErrorText, useT } from "@/lib/i18n/provider";
import type { Player, Room } from "@/types/database";

export interface LobbyActions {
  toggleReady: () => Promise<void>;
  start: () => Promise<void>;
  leave: () => Promise<void>;
  addBot: (nickname: string) => Promise<void>;
  removeBot: (playerId: string) => Promise<void>;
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
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const t = useT();
  const errorText = useErrorText();

  // Your own card first, as in every in-game grid — and here it is already the
  // tappable one, so the position you learn in the lobby is the position your
  // card keeps all game.
  const players = meFirst(seated, me.id);

  const isHost = me.id === room.host_player_id;
  // From the lobby on, so the tap that starts the game is also the one that
  // lets the first night be heard.
  useSoundUnlock(isHost);
  const readyCount = players.filter((p) => p.is_ready).length;
  const seatsFilled = players.length === room.config.total_players;
  const everyoneReady = readyCount === players.length;
  const canStart = isHost && seatsFilled && everyoneReady;

  /** The next bot name nobody at the table is using. */
  function nextBotName() {
    const taken = new Set(players.map((p) => p.nickname));
    return (
      t.lobby.botNames.find((name) => !taken.has(name)) ?? t.lobby.botNames[0]
    );
  }

  async function copy(what: "code" | "link") {
    try {
      // The link is this room's own address. Anyone not yet seated who opens it
      // is sent to the entry screen with the code filled in (lobby-screen.tsx).
      await copyText(
        what === "code"
          ? room.code
          : `${window.location.origin}/room/${room.code}`,
      );
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1500);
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
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <button
        type="button"
        onClick={() => copy("code")}
        className="hold-target group flex flex-col items-center gap-1"
        aria-label={t.lobby.copyCode}
      >
        <span className="text-bone-300 text-sm font-medium">
          {t.lobby.roomCode}
        </span>
        {/* `latin` keeps the code left-to-right and keeps its wide tracking in
            Arabic — it is A–Z and 2–9 whatever the interface language is, and
            this is the string the table reads aloud. */}
        <span className="font-display text-brass-500 latin flex h-20 items-center gap-3 text-[min(4.25rem,17vw)] leading-none font-medium tracking-[0.12em]">
          {room.code}
          {copied === "code" ? (
            <Check className="text-brass-500 size-5.5" />
          ) : (
            <Copy className="text-bone-300 size-5.5" />
          )}
        </span>
      </button>

      <p className="text-bone-300 text-center text-sm">
        {t.config.describe(room.config)}
      </p>

      <Button
        variant="outline"
        className="mt-3 h-11 w-full rounded-sm"
        onClick={() => copy("link")}
      >
        {copied === "link" ? <Check className="text-brass-500" /> : <Link2 />}
        <span aria-live="polite">
          {copied === "link" ? t.lobby.linkCopied : t.lobby.copyLink}
        </span>
      </Button>

      <div className="mt-4 flex items-baseline justify-between text-sm">
        <p className="text-bone-50 font-semibold">
          {t.lobby.playerCount(players.length, room.config.total_players)}
        </p>
        <p className="text-bone-300">
          {t.lobby.readyCount(readyCount)}
        </p>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {players.map((p) => (
          <PlayerTile
            key={p.id}
            player={p}
            // Your own card opens your profile. The host may also tap a bot to
            // send it away; nobody can do that to a person.
            onSelect={
              p.id === me.id
                ? () => setProfileOpen(true)
                : isHost && p.is_bot
                  ? () => run(() => actions.removeBot(p.id))
                  : undefined
            }
            disabled={busy && p.is_bot}
            // The lamp comes on over each player as they ready up, so the
            // host reads the table by who is still sitting in the dark. The
            // tick says the same thing to anyone who cannot see the light.
            light={p.is_ready ? "lit" : "dim"}
            marker={
              p.is_bot ? (
                <span className="bg-ink-950/85 text-bone-300 rounded-ee-sm px-2 py-1 text-xs font-medium">
                  {t.lobby.bot}
                </span>
              ) : p.is_host ? (
                <span className="bg-ink-950/85 text-bone-50 rounded-ee-sm px-2 py-1 text-xs font-medium">
                  {t.common.host}
                </span>
              ) : undefined
            }
            trailing={
              <>
                {p.id === me.id ? (
                  <Pencil className="text-bone-50 size-3.5 shrink-0" />
                ) : null}
                {/* A bot is always ready, so for the host its tick gives way to
                    the one thing they can do about it. */}
                {isHost && p.is_bot ? (
                  <>
                    <X className="text-bone-300 size-4 shrink-0" aria-hidden />
                    <span className="sr-only">{t.lobby.removeBot}</span>
                  </>
                ) : p.is_ready ? (
                  <Check
                    className="text-brass-500 size-4 shrink-0"
                    strokeWidth={3}
                  />
                ) : null}
              </>
            }
            className={p.id === me.id ? "border-bone-300" : undefined}
          />
        ))}

        {Array.from(
          { length: Math.max(0, room.config.total_players - players.length) },
          (_, i) =>
            isHost ? (
              <button
                key={`empty-${i}`}
                type="button"
                disabled={busy}
                onClick={() => run(() => actions.addBot(nextBotName()))}
                className="hold-target border-ink-600 text-bone-300 active:bg-ink-850 flex min-h-35 flex-col items-center justify-center gap-1.5 rounded-sm border border-dashed px-2 text-center text-sm transition-colors"
              >
                <Plus className="size-5" aria-hidden />
                {t.lobby.addBot}
              </button>
            ) : (
              <div
                key={`empty-${i}`}
                className="border-ink-600 text-bone-500 flex min-h-35 items-center justify-center rounded-sm border border-dashed text-sm"
              >
                {t.lobby.emptySeat}
              </div>
            ),
        )}
      </div>

      <div className="flex-1" />

      <div className="mt-4 space-y-2">
        {isHost && !canStart ? (
          <p className="text-bone-300 pb-1 text-center text-sm">
            {!seatsFilled
              ? t.lobby.waitingForSeats(
                  room.config.total_players - players.length,
                )
              : t.lobby.waitingForReady(players.length - readyCount)}
          </p>
        ) : null}

        {/* One primary button, and it is always the next thing you have to do:
            ready up, then — if the table is yours — start. */}
        {!me.is_ready ? (
          <Button
            size="lg"
            className="h-14 w-full rounded-sm text-[17px]"
            disabled={busy}
            onClick={() => run(actions.toggleReady)}
          >
            {t.lobby.ready}
          </Button>
        ) : isHost ? (
          <Button
            size="lg"
            className="h-14 w-full rounded-sm text-[17px]"
            disabled={!canStart || busy}
            onClick={() => run(actions.start)}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t.lobby.start}
          </Button>
        ) : (
          <Button
            size="lg"
            variant="outline"
            className="h-14 w-full rounded-sm text-[17px]"
            disabled={busy}
            onClick={() => run(actions.toggleReady)}
          >
            {t.lobby.notReady}
          </Button>
        )}

        <div className="flex flex-wrap justify-center gap-x-1">
          {isHost && me.is_ready ? (
            <Button
              variant="ghost"
              className="h-11 flex-1"
              disabled={busy}
              onClick={() => run(actions.toggleReady)}
            >
              {t.lobby.notReady}
            </Button>
          ) : null}
          {isHost ? (
            <Button
              variant="ghost"
              className="h-11 flex-1"
              onClick={() => setSettingsOpen(true)}
            >
              {t.lobby.settings}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            className="text-bone-300 h-11 flex-1"
            disabled={busy}
            onClick={() => run(actions.leave)}
          >
            {t.lobby.leave}
          </Button>
        </div>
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
