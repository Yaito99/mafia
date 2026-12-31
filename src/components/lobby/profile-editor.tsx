"use client";

import { useState } from "react";
import { Check, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlayerAvatar } from "@/components/shared/player-avatar";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { AVATAR_COUNT } from "@/lib/game/config";
import { useErrorText, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

export function ProfileEditor({
  open,
  onOpenChange,
  me,
  players,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: Player;
  players: Player[];
  onSave: (nickname: string, avatarId: number) => Promise<void>;
}) {
  const t = useT();

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader className="text-start">
          <DrawerTitle className="font-display text-xl tracking-widest uppercase">
            {t.profile.title}
          </DrawerTitle>
          <DrawerDescription>{t.profile.hint}</DrawerDescription>
        </DrawerHeader>

        {/* Mounted only while open, and keyed on the saved values, so the form
            seeds itself from props in useState. Discarding an abandoned edit
            needs no reset effect. */}
        {open ? (
          <ProfileForm
            key={`${me.nickname}:${me.avatar_id}`}
            me={me}
            players={players}
            onSave={onSave}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function ProfileForm({
  me,
  players,
  onSave,
  onDone,
}: {
  me: Player;
  players: Player[];
  onSave: (nickname: string, avatarId: number) => Promise<void>;
  onDone: () => void;
}) {
  const [nickname, setNickname] = useState(me.nickname);
  const [avatarId, setAvatarId] = useState(me.avatar_id);
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  const taken = new Map(
    players.filter((p) => p.id !== me.id).map((p) => [p.avatar_id, p.nickname]),
  );

  async function save() {
    setBusy(true);
    try {
      await onSave(nickname.trim(), avatarId);
      onDone();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="space-y-5 overflow-y-auto px-4 pb-2">
        <div className="space-y-2">
          <Label
            htmlFor="edit-nickname"
            className="text-bone-300 text-xs uppercase"
          >
            {t.profile.name}
          </Label>
          <Input
            id="edit-nickname"
            value={nickname}
            onChange={(e) => setNickname(e.target.value.slice(0, 20))}
            className="h-14 rounded-sm px-4 text-base"
            autoComplete="off"
          />
        </div>

        <div className="space-y-2">
          <Label className="text-bone-300 text-xs uppercase">
            {t.profile.avatar}
          </Label>
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: AVATAR_COUNT }, (_, i) => i + 1).map((id) => {
              const takenBy = taken.get(id);
              const selected = id === avatarId;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={Boolean(takenBy)}
                  onClick={() => setAvatarId(id)}
                  aria-label={
                    takenBy
                      ? t.profile.avatarTaken(takenBy)
                      : t.profile.avatarLabel(id)
                  }
                  aria-pressed={selected}
                  className={cn(
                    "relative flex items-center justify-center rounded-xl border p-1.5 transition-colors",
                    "border-ink-700 bg-ink-900",
                    selected &&
                      "border-brass-500 bg-brass-500/10 ring-brass-500/30 ring-2",
                    takenBy && "opacity-25",
                  )}
                >
                  <PlayerAvatar
                    avatarId={id}
                    nickname={takenBy ?? ""}
                    className="size-14"
                  />
                  {selected ? (
                    <Check className="text-brass-500 absolute top-1 inset-e-1 size-3.5" />
                  ) : null}
                  {takenBy ? (
                    <Lock className="text-bone-300 absolute top-1 inset-e-1 size-3.5" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* The language switch, once a player is past the entry screen.
            Deliberately here rather than in Room settings: that drawer is
            host-only, and the interface language is a per-player choice —
            one table can have an Arabic host and an English guest. Saved
            on tap, so it is outside the form's Save. */}
        <div className="space-y-2">
          <Label className="text-bone-300 text-xs uppercase">
            {t.language.label}
          </Label>
          <LanguageToggle className="w-full justify-center" />
        </div>
      </div>

      <DrawerFooter>
        <Button
          size="lg"
          className="h-14 w-full rounded-sm text-[17px]"
          disabled={busy || nickname.trim().length === 0}
          onClick={save}
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t.common.save}
        </Button>
      </DrawerFooter>
    </>
  );
}
