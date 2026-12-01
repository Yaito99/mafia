"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const HOLD_MS = 180;

/**
 * Forces every HoldToReveal underneath it to render its revealed branch.
 *
 * Exists so the /mock gallery can show the four role-card faces and the six
 * morning-card variants side by side without holding a finger on each one.
 *
 * Deliberately a provider rather than a prop: the game screens never wrap
 * anything in a component called `MockForceReveal`, so there is no way to turn
 * a secret face-up by accident while editing real UI. Never use it outside
 * src/app/mock.
 */
const ForceRevealContext = createContext(false);

export function MockForceReveal({
  on,
  children,
}: {
  on: boolean;
  children: React.ReactNode;
}) {
  return (
    <ForceRevealContext.Provider value={on}>
      {children}
    </ForceRevealContext.Provider>
  );
}

/**
 * Press and hold to reveal, release to hide.
 *
 * The one gesture for every secret in the game: your role, your mafia
 * teammates, your morning result. Uniform on purpose — the exposure window is
 * only as long as the player's own finger, and from across a table one person
 * holding their phone looks exactly like any other.
 * docs/GAME_DESIGN.md §2.7 rule 6.
 *
 * Render-prop rather than two slots so callers can animate across the
 * transition (the role card flips) instead of hard-swapping subtrees.
 */
export function HoldToReveal({
  children,
  className,
  disabled = false,
  onReveal,
  showProgress = true,
}: {
  children: (revealed: boolean) => React.ReactNode;
  className?: string;
  disabled?: boolean;
  onReveal?: () => void;
  showProgress?: boolean;
}) {
  const [held, setHeld] = useState(false);
  const [progress, setProgress] = useState(0);
  const forced = useContext(ForceRevealContext);
  const revealed = held || forced;
  const t = useT();

  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setProgress(0);
    setHeld(false);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;
      // Hold survives the finger drifting off the element.
      e.currentTarget.setPointerCapture?.(e.pointerId);
      startRef.current = performance.now();

      const animate = () => {
        const elapsed = performance.now() - startRef.current;
        setProgress(Math.min(1, elapsed / HOLD_MS));
        if (elapsed < HOLD_MS) rafRef.current = requestAnimationFrame(animate);
      };
      rafRef.current = requestAnimationFrame(animate);

      timerRef.current = window.setTimeout(() => {
        setHeld(true);
        setProgress(1);
        onReveal?.();
        // Identical for every role, so the buzz is not itself a tell.
        navigator.vibrate?.(8);
      }, HOLD_MS);
    },
    [disabled, onReveal],
  );

  return (
    <div
      className={cn(
        "hold-target relative cursor-pointer",
        disabled && "pointer-events-none opacity-60",
        className,
      )}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      role="button"
      tabIndex={0}
      aria-pressed={revealed}
      aria-label={revealed ? t.card.revealed : t.card.holdToReveal}
    >
      {children(revealed)}

      {showProgress && !revealed && progress > 0 && (
        <div className="bg-ink-800 absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-full">
          <div
            className="bg-brass-500 h-full origin-left rtl:origin-right"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      )}
    </div>
  );
}
