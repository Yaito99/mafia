"use client";

import { useState } from "react";
import { DrawerPortalContainer } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";

/**
 * A phone-sized viewport for the /mock gallery.
 *
 * `transform: translateZ(0)` makes the shell a containing block, so the
 * `position: fixed` drawers and overlays inside a screen resolve against the
 * frame instead of the browser window. Combined with DrawerPortalContainer,
 * a drawer opens inside the phone, which is the only way to judge how it
 * actually looks.
 *
 * The inner element mirrors what `body` gives a real screen — a full-height
 * flex column on ink — because every screen's <main> is `flex-1`.
 */
export function PhoneFrame({
  children,
  label,
}: {
  children: React.ReactNode;
  label?: string;
}) {
  // State, not a ref: the container has to be known during the render that
  // mounts the children, or a drawer opened on first paint portals to body.
  const [shell, setShell] = useState<HTMLDivElement | null>(null);

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={setShell}
        style={{ transform: "translateZ(0)" }}
        className={cn(
          "border-ink-700 bg-ink-950 relative h-211 w-97.5 shrink-0 overflow-hidden rounded-[2.25rem] border-2 shadow-2xl shadow-black/60",
          // The drawers cap themselves in dvh, which still means the browser
          // window even inside the frame — on a tall monitor a drawer would
          // grow past the phone and get clipped. Re-cap it in px against the
          // frame's own 844 (h-211).
          "**:data-[slot=drawer-content]:max-h-195",
        )}
      >
        <div className="bg-ink-950 flex h-full flex-col overflow-y-auto">
          <DrawerPortalContainer container={shell ?? undefined}>
            {children}
          </DrawerPortalContainer>
        </div>
      </div>

      {label ? (
        <p className="text-bone-500 font-mono text-[11px]">{label}</p>
      ) : null}
    </div>
  );
}
