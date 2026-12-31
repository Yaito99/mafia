"use client";

import Image from "next/image";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoomSettings } from "@/components/entry/room-settings";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { avatarSrc } from "@/components/shared/player-avatar";
import type { RoomConfig } from "@/lib/game/config";
import { useErrorText, useT } from "@/lib/i18n/provider";

/** Matches gen_room_code() in supabase/migrations/0002_helpers.sql. */
const CODE_ALPHABET = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

/** Whatever was typed, pasted or linked, as far as it could be a room code. */
export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(CODE_ALPHABET, "").slice(0, 6);
}

/** Left, right, then the one in front. Three of the twenty, no more than that. */
const LINEUP = { left: 7, right: 2, front: 3 };

/**
 * Three faces under one lamp, and the name of the game across their chests.
 *
 * Takes whatever height the form below leaves, and every portrait is a
 * percentage of it — so on a short phone, or once the room-code field opens,
 * the three of them get smaller instead of losing their heads.
 *
 * Percentages of an absolutely placed box, not container units: this column
 * hangs off a `min-height` body, and there `cqh` resolves against zero.
 */
function Lineup({ name }: { name: string }) {
  return (
    <div className="relative -mx-5 mb-7 min-h-56 flex-1 overflow-hidden">
      <div className="absolute inset-x-0 top-0 bottom-28" aria-hidden>
        <div className="absolute bottom-0 left-1/2 aspect-square h-full max-h-80 -translate-x-1/2 scale-130 bg-[radial-gradient(closest-side,rgb(212_162_76/0.32),rgb(212_162_76/0.08)_65%,transparent)]" />
        <Image
          src={avatarSrc(LINEUP.left)}
          alt=""
          width={256}
          height={256}
          className="absolute bottom-0 left-1/2 aspect-square h-4/5 max-h-64 w-auto max-w-none -translate-x-[107%] object-cover brightness-[0.42] saturate-[0.7]"
        />
        <Image
          src={avatarSrc(LINEUP.right)}
          alt=""
          width={256}
          height={256}
          className="absolute right-1/2 bottom-0 aspect-square h-4/5 max-h-64 w-auto max-w-none translate-x-[105%] object-cover brightness-[0.42] saturate-[0.7]"
        />
        <Image
          src={avatarSrc(LINEUP.front)}
          alt=""
          width={320}
          height={320}
          quality={90}
          preload
          className="absolute bottom-0 left-1/2 aspect-square h-full max-h-80 w-auto max-w-none -translate-x-1/2 object-cover"
        />
        <div className="to-ink-950 absolute inset-x-0 -bottom-4 h-2/5 max-h-38 bg-linear-to-b from-transparent to-90%" />
      </div>

      <h1 className="font-display text-bone-50 absolute inset-x-0 bottom-0 text-center text-[clamp(5rem,29vw,7.25rem)] leading-none font-semibold tracking-[0.05em] uppercase">
        {name}
      </h1>
    </div>
  );
}

export interface EntryActions {
  create: (nickname: string, config: RoomConfig) => Promise<void>;
  join: (nickname: string, code: string) => Promise<void>;
}

/**
 * The entry screen, as a function of state alone.
 *
 * `initialNickname` / `initialCode` / `initialMode` seed the local form state
 * once. /mock uses them to show each step without clicking through, and an
 * invite link uses them to arrive with the code filled in.
 */
export function EntryView({
  actions,
  initialNickname = "",
  initialCode = "",
  initialMode = "idle",
}: {
  actions: EntryActions;
  initialNickname?: string;
  initialCode?: string;
  initialMode?: "idle" | "joining";
}) {
  const [nickname, setNickname] = useState(initialNickname);
  const [code, setCode] = useState(initialCode);
  const [mode, setMode] = useState<"idle" | "joining">(initialMode);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  const nameOk = nickname.trim().length > 0;

  async function handleCreate(config: RoomConfig) {
    setBusy(true);
    try {
      await actions.create(nickname.trim(), config);
      setSettingsOpen(false);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin() {
    if (code.length !== 6) {
      toast.error(t.entry.codeLength);
      return;
    }
    setBusy(true);
    try {
      await actions.join(nickname.trim(), code);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* The only screen that offers the language switch without opening
          anything — it is the one screen every player passes through before
          they are committed to a room. After this it lives in the profile
          drawer, which any player can reach from the lobby. */}
      <div className="relative z-10 flex justify-center pt-5">
        <LanguageToggle />
      </div>

      <Lineup name={t.app.name} />

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="nickname" className="text-bone-300 text-sm">
            {t.entry.nameLabel}
          </Label>
          <Input
            id="nickname"
            value={nickname}
            onChange={(e) => setNickname(e.target.value.slice(0, 20))}
            placeholder={t.entry.namePlaceholder}
            autoComplete="off"
            // 16px minimum, or iOS zooms the viewport on focus.
            className="h-14 rounded-sm px-4 text-base"
          />
        </div>

        {mode === "joining" ? (
          <div className="space-y-2">
            <Label htmlFor="code" className="text-bone-300 text-sm">
              {t.entry.codeLabel}
            </Label>
            <Input
              id="code"
              value={code}
              onChange={(e) => setCode(cleanCode(e.target.value))}
              placeholder={t.entry.codePlaceholder}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              // `latin` pins the field left-to-right and keeps its tracking in
              // Arabic: the code alphabet is A–Z and 2–9 in every language.
              className="font-display text-brass-500 latin h-16 rounded-sm text-center text-3xl tracking-[0.35em] uppercase"
            />

            <Button
              size="lg"
              disabled={!nameOk || code.length !== 6 || busy}
              onClick={handleJoin}
              className="h-14 w-full rounded-sm text-[17px]"
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.entry.join}
            </Button>
            <Button
              variant="ghost"
              className="h-11 w-full"
              onClick={() => {
                setMode("idle");
                setCode("");
              }}
            >
              {t.common.back}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              size="lg"
              disabled={!nameOk || busy}
              onClick={() => setSettingsOpen(true)}
              className="h-14 w-full rounded-sm text-[17px]"
            >
              {t.entry.create}
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={!nameOk}
              onClick={() => setMode("joining")}
              className="h-14 w-full rounded-sm text-[17px]"
            >
              {t.entry.join}
            </Button>
          </div>
        )}
      </div>

      <RoomSettings
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onCreate={handleCreate}
        busy={busy}
      />
    </main>
  );
}
