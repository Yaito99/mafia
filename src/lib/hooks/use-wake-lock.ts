"use client";

import { useEffect, useRef } from "react";

interface WakeLockSentinel {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

/**
 * Keeps the screen on during active play.
 *
 * A three-minute discussion phase will otherwise let the phone sleep mid-game,
 * and the lock is dropped automatically whenever the page is hidden — so it has
 * to be re-acquired on resume rather than taken once.
 *
 * Unsupported on iOS Safari at the time of writing; it degrades to nothing.
 */
export function useWakeLock(active: boolean) {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> };
    };
    if (!nav.wakeLock) return;

    let cancelled = false;

    async function acquire() {
      if (!active || cancelled) return;
      if (sentinelRef.current && !sentinelRef.current.released) return;
      if (document.visibilityState !== "visible") return;
      try {
        sentinelRef.current = (await nav.wakeLock!.request("screen")) ?? null;
      } catch {
        // Denied by the platform, or the tab lost focus mid-request.
      }
    }

    function onVisible() {
      if (document.visibilityState === "visible") void acquire();
    }

    void acquire();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      const s = sentinelRef.current;
      sentinelRef.current = null;
      if (s && !s.released) void s.release().catch(() => {});
    };
  }, [active]);
}
