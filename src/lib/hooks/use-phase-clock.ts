"use client";

import { useEffect, useRef, useState } from "react";
import { PAUSE_CAP_SECONDS } from "@/lib/game/phases";
import { supabase } from "@/lib/supabase/client";
import type { Room } from "@/types/database";

export interface PhaseClock {
  /** Seconds left in the phase. Null when the phase has no clock. */
  remaining: number | null;
  /** Seconds the host has had the game frozen. Null while it runs. */
  pausedFor: number | null;
}

/**
 * Derives the countdown from rooms.phase_ends_at and drives advancement.
 *
 * Nothing here decides anything about the game. When the deadline passes every
 * client calls advance_phase(); that function takes a row lock and re-checks
 * the deadline, so the first call resolves the phase and all the rest are
 * no-ops. Ten phones firing at once produce exactly one advance.
 * See docs/GAME_DESIGN.md §5.
 *
 * `remaining` is derived during render from a ticking clock rather than stored,
 * so there is no state to get out of step with the room row.
 */
export function usePhaseClock(
  room: Room | null,
  clockOffsetMs: number,
): PhaseClock {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const serverNow = now + clockOffsetMs;
  const endsAt = room?.phase_ends_at ? Date.parse(room.phase_ends_at) : null;
  const pausedAt = room?.paused_at ? Date.parse(room.paused_at) : null;

  // While paused the countdown is measured from the moment it stopped rather
  // than from now, which freezes it where the host caught it. Both ends are
  // server timestamps, so the skew correction does not belong in that
  // subtraction. The deadline itself is left alone until the resume, so a
  // client that slept through the whole pause still reads the right number.
  const remaining =
    endsAt === null ? null : (endsAt - (pausedAt ?? serverNow)) / 1000;

  const pausedFor = pausedAt === null ? null : (serverNow - pausedAt) / 1000;

  // Guards against hammering the RPC while waiting for the resolved state to
  // arrive over Realtime. Keyed by the deadline and the pause as well as the
  // phase, so a resume — which pushes the deadline forward — is allowed to
  // fire again even though the phase never changed.
  const attemptedRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);

  const roomId = room?.id ?? null;
  const key = roomId
    ? `${roomId}:${room?.phase}:${room?.day_number}:${endsAt}:${pausedAt}`
    : null;

  // A pause stops advancement dead — except once it outlives its cap, which is
  // what rescues a room whose host never came back. The RPC owns that decision;
  // all we do is start asking again. See supabase/migrations/0011_pause.sql.
  const due =
    pausedFor !== null
      ? pausedFor >= PAUSE_CAP_SECONDS
      : remaining !== null && remaining <= 0;

  useEffect(() => {
    if (!roomId || !key || !due) return;
    if (inFlightRef.current) return;
    if (attemptedRef.current === key) return;

    attemptedRef.current = key;
    inFlightRef.current = true;

    // PostgrestFilterBuilder is only a PromiseLike, so there is no .catch to
    // chain — use the two-callback form of .then.
    void supabase()
      .rpc("advance_phase", { p_room_id: roomId })
      .then(
        ({ error }) => {
          inFlightRef.current = false;
          // Let a later tick retry; the pg_cron watchdog is the final backstop.
          if (error) attemptedRef.current = null;
        },
        () => {
          inFlightRef.current = false;
          attemptedRef.current = null;
        },
      );
  }, [roomId, key, due]);

  return { remaining, pausedFor };
}
