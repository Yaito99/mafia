"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { ConfigForm } from "@/components/shared/config-form";
import { configProblem, type RoomConfig } from "@/lib/game/config";
import { useErrorText, useT } from "@/lib/i18n/provider";

/** Host-only, for changing the setup after the room already exists. */
export function LobbySettings({
  open,
  onOpenChange,
  config,
  seated,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: RoomConfig;
  seated: number;
  onSave: (next: RoomConfig) => Promise<void>;
}) {
  const t = useT();

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader className="text-start">
          <DrawerTitle className="font-display text-xl tracking-widest uppercase">
            {t.config.title}
          </DrawerTitle>
          <DrawerDescription>{t.config.lobbyHint}</DrawerDescription>
        </DrawerHeader>

        {/* Mounted only while open and keyed on the saved config, so the form
            seeds from props and an abandoned edit is discarded without a
            reset effect. */}
        {open ? (
          <SettingsForm
            key={JSON.stringify(config)}
            saved={config}
            seated={seated}
            onSave={onSave}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function SettingsForm({
  saved,
  seated,
  onSave,
  onDone,
}: {
  saved: RoomConfig;
  seated: number;
  onSave: (next: RoomConfig) => Promise<void>;
  onDone: () => void;
}) {
  const [config, setConfig] = useState<RoomConfig>(saved);
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  const problem = configProblem(config);

  async function save() {
    setBusy(true);
    try {
      await onSave(config);
      onDone();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="overflow-y-auto px-4 pb-2">
        <ConfigForm config={config} onChange={setConfig} seated={seated} />
      </div>

      <DrawerFooter>
        <p
          className={
            problem
              ? "text-destructive text-center text-sm"
              : "text-bone-300 text-center text-sm"
          }
        >
          {problem ? t.config.problem(problem) : t.config.describe(config)}
        </p>

        <Button
          size="lg"
          disabled={Boolean(problem) || busy}
          onClick={save}
          className="h-14 w-full rounded-sm text-[17px]"
        >
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t.common.save}
        </Button>

        <DrawerClose asChild>
          <Button variant="ghost" className="h-11 w-full">
            {t.common.cancel}
          </Button>
        </DrawerClose>
      </DrawerFooter>
    </>
  );
}
