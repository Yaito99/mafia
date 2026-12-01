"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoomSettings } from "@/components/entry/room-settings";
import { LanguageToggle } from "@/components/shared/language-toggle";
import type { RoomConfig } from "@/lib/game/config";
import { useErrorText, useT } from "@/lib/i18n/provider";

/** Matches gen_room_code() in supabase/migrations/0002_helpers.sql. */
const CODE_ALPHABET = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;

export interface EntryActions {
  create: (nickname: string, config: RoomConfig) => Promise<void>;
  join: (nickname: string, code: string) => Promise<void>;
}

/**
 * The entry screen, as a function of state alone.
 *
 * `initialNickname` / `initialCode` / `initialMode` seed the local form state
 * once. /mock uses them to show each step without clicking through, and a
 * shared join link would use them too.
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
      <div className="flex justify-center pt-5">
        <LanguageToggle />
      </div>

      <div className="flex flex-1 flex-col justify-center py-10">
        <h1 className="font-display text-bone-50 text-center text-6xl leading-none tracking-widest uppercase">
          {t.app.name}
        </h1>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="nickname" className="text-bone-300 text-xs uppercase">
            {t.entry.nameLabel}
          </Label>
          <Input
            id="nickname"
            value={nickname}
            onChange={(e) => setNickname(e.target.value.slice(0, 20))}
            placeholder={t.entry.namePlaceholder}
            autoComplete="off"
            // 16px minimum, or iOS zooms the viewport on focus.
            className="h-13 text-base"
          />
        </div>

        {mode === "joining" ? (
          <div className="space-y-2">
            <Label htmlFor="code" className="text-bone-300 text-xs uppercase">
              {t.entry.codeLabel}
            </Label>
            <Input
              id="code"
              value={code}
              onChange={(e) =>
                setCode(
                  e.target.value
                    .toUpperCase()
                    .replace(CODE_ALPHABET, "")
                    .slice(0, 6),
                )
              }
              placeholder={t.entry.codePlaceholder}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              // `latin` pins the field left-to-right and keeps its tracking in
              // Arabic: the code alphabet is A–Z and 2–9 in every language.
              className="font-display text-brass-500 latin h-16 text-center text-3xl tracking-[0.35em] uppercase"
            />

            <Button
              size="lg"
              disabled={!nameOk || code.length !== 6 || busy}
              onClick={handleJoin}
              className="h-13 w-full text-base"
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
              className="h-13 w-full text-base"
            >
              {t.entry.create}
            </Button>
            <Button
              variant="outline"
              size="lg"
              disabled={!nameOk}
              onClick={() => setMode("joining")}
              className="h-13 w-full text-base"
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
