"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * The game's sound: a sting for each reveal, and the night music.
 *
 * Everything here is public. A sound plays because of something the whole table
 * is being shown, never because of a role or a tap — a phone that made a noise
 * of its own would name its owner (docs/GAME_DESIGN.md §2.7).
 *
 * The phones are in one room, so by default only the host's plays. Eight copies
 * of one sting, each a few hundred milliseconds apart, is noise. Anyone can
 * turn theirs on or off, and the choice is kept.
 *
 * Web Audio rather than <audio>: a sting has to land on a frame of animation,
 * and nobody has touched the phone at the moment it plays. A context that was
 * resumed by an earlier tap may play at any time; an <audio> element may not.
 */

const FILES = {
  kill: "/sounds/kill.wav",
  electric: "/sounds/electric.wav",
  poison: "/sounds/poison.wav",
  collapse: "/sounds/collapse.wav",
  car: "/sounds/car.wav",
  shot: "/sounds/shot.wav",
  saved: "/sounds/saved.wav",
  thrown: "/sounds/thrown.wav",
  night: "/sounds/night.wav",
} as const;

type Sound = keyof typeof FILES;
/** One for each way to die. See kill-scene.tsx. */
export type KillSound = Exclude<Sound, "saved" | "thrown" | "night">;

const STORAGE_KEY = "mafia.sound";
const NIGHT_GAIN = 0.4;

let ctx: AudioContext | null = null;
const buffers = new Map<Sound, AudioBuffer>();
const loading = new Set<Sound>();
const lastPlayed = new Map<Sound, number>();

let hostDefault = false;
/** Undefined until read; null when this phone has never chosen. */
let choice: boolean | null | undefined;

let nightWanted = false;
let night: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

const listeners = new Set<() => void>();

function readChoice(): boolean | null {
  if (choice === undefined) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      choice = raw === null ? null : raw === "on";
    } catch {
      choice = null;
    }
  }
  return choice;
}

function enabled(): boolean {
  return readChoice() ?? hostDefault;
}

function changed(): void {
  if (enabled()) load();
  syncNight();
  for (const notify of listeners) notify();
}

function load(): void {
  const audio = ctx;
  if (!audio) return;
  for (const name of Object.keys(FILES) as Sound[]) {
    if (buffers.has(name) || loading.has(name)) continue;
    loading.add(name);
    void fetch(FILES[name])
      .then((res) => {
        if (!res.ok) throw new Error(`${FILES[name]}: ${res.status}`);
        return res.arrayBuffer();
      })
      .then((raw) => audio.decodeAudioData(raw))
      .then((buffer) => {
        buffers.set(name, buffer);
        if (name === "night") syncNight();
      })
      // The game is complete without sound. Forget the attempt, so the next
      // tap tries again.
      .catch(() => {})
      .finally(() => loading.delete(name));
  }
}

/** Any tap counts, and iOS may need another one after a call or a lock. */
function unlock(): void {
  if (!enabled()) return;
  ctx ??= new AudioContext();
  if (ctx.state !== "running") void ctx.resume().then(syncNight, () => {});
  load();
}

function onVisibility(): void {
  if (!ctx) return;
  if (document.visibilityState === "hidden") void ctx.suspend();
  else void ctx.resume().catch(() => {});
}

function syncNight(): void {
  const wanted = nightWanted && enabled();
  const buffer = buffers.get("night");

  if (wanted && !night && ctx?.state === "running" && buffer) {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(NIGHT_GAIN, ctx.currentTime + 2);
    source.connect(gain).connect(ctx.destination);
    source.start();
    night = { source, gain };
  } else if (!wanted && night && ctx) {
    const { source, gain } = night;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.25);
    source.stop(now + 1.5);
    night = null;
  }
}

/** Plays now or not at all. A sting that arrives late is worse than none. */
export function playSound(name: Exclude<Sound, "night">): void {
  if (!enabled() || ctx?.state !== "running") return;
  const buffer = buffers.get(name);
  if (!buffer) return;
  // The /mock contact sheet plays every reveal on the page at once.
  const now = ctx.currentTime;
  if (now - (lastPlayed.get(name) ?? -1) < 0.2) return;
  lastPlayed.set(name, now);

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
}

export function setSoundEnabled(on: boolean): void {
  choice = on;
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Private mode. Holds until the page is closed.
  }
  // Called from a tap, so this is also a chance to start the audio.
  unlock();
  changed();
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export function useSoundEnabled(): boolean {
  return useSyncExternalStore(subscribe, enabled, () => false);
}

/** Listens for the tap that lets this phone make noise. */
export function useSoundUnlock(isHost: boolean): void {
  useEffect(() => {
    if (hostDefault !== isHost) {
      hostDefault = isHost;
      changed();
    }
    document.addEventListener("pointerup", unlock);
    document.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("pointerup", unlock);
      document.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isHost]);
}

/** The night loop, for as long as `active`. */
export function useNightMusic(active: boolean): void {
  useEffect(() => {
    nightWanted = active;
    syncNight();
    return () => {
      nightWanted = false;
      syncNight();
    };
  }, [active]);
}
