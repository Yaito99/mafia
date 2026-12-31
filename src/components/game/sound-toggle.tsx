"use client";

import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/provider";
import { setSoundEnabled, useSoundEnabled } from "@/lib/sound";

/**
 * This phone's sound, on or off. On every phone, in the strip at the foot of
 * the screen, and the same for everyone. See src/lib/sound.ts for why only the
 * host's starts on.
 */
export function SoundToggle() {
  const t = useT();
  const on = useSoundEnabled();
  const Icon = on ? Volume2 : VolumeX;

  return (
    <Button
      variant="ghost"
      className="text-bone-500 pointer-events-auto ms-auto h-10 w-11 shrink-0"
      aria-label={t.sound.label}
      aria-pressed={on}
      onClick={() => setSoundEnabled(!on)}
    >
      <Icon />
    </Button>
  );
}
