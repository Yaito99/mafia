"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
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
import {
  configProblem,
  defaultConfig,
  type RoomConfig,
} from "@/lib/game/config";
import { useT } from "@/lib/i18n/provider";

/** Host-only, shown on create. */
export function RoomSettings({
  open,
  onOpenChange,
  onCreate,
  busy,
  /** Seeds the form once. /mock uses it to show the invalid state. */
  initialConfig,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (config: RoomConfig) => void;
  busy: boolean;
  initialConfig?: RoomConfig;
}) {
  const [config, setConfig] = useState<RoomConfig>(
    () => initialConfig ?? defaultConfig(8),
  );
  const problem = configProblem(config);
  const t = useT();

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader className="text-start">
          <DrawerTitle className="font-display text-xl tracking-widest uppercase">
            {t.config.title}
          </DrawerTitle>
          <DrawerDescription>{t.config.createHint}</DrawerDescription>
        </DrawerHeader>

        <div className="overflow-y-auto px-4 pb-2">
          <ConfigForm config={config} onChange={setConfig} />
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
            onClick={() => onCreate(config)}
            className="h-14 w-full rounded-sm text-[17px]"
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t.entry.create}
          </Button>

          <DrawerClose asChild>
            <Button variant="ghost" className="h-11 w-full">
              {t.common.cancel}
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
