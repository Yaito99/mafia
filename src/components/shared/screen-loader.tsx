"use client";

import { Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n/provider";

/**
 * Prerendered shell for the room routes.
 *
 * The room screens are entirely client-driven and read the room code from the
 * URL, which Next can only resolve at runtime. Each route segment therefore
 * prerenders this and streams the real screen in behind it.
 */
export function ScreenLoader() {
  const t = useT();

  return (
    <main className="flex flex-1 items-center justify-center">
      <Loader2
        className="text-brass-500 size-6 animate-spin"
        aria-label={t.common.loading}
      />
    </main>
  );
}
