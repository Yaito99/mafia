"use client";

import { cn } from "@/lib/utils";
import type { KillSound } from "@/lib/sound";

/**
 * The ways to die in the night.
 *
 * All six play inside the same moment of night-reveal.tsx: the card is at the
 * centre, something happens to it, and it goes grey. This file is only the
 * something. The blade is drawn by RevealCard itself, because it cuts the card
 * in two; the rest are drawn over and around a card that stays in one piece.
 *
 * Which one it is means nothing. It comes from the room and the day, never from
 * who did it or to whom, so it gives nothing away — and every phone works out
 * the same answer without being told.
 */
export type KillKind =
  | "blade"
  | "electric"
  | "poison"
  | "collapse"
  | "car"
  | "shot";

/**
 * `strikeMs` is how long the thing itself takes; at the end of it they are
 * dead. The animations in globals.css (`.kill-*`) and the recordings in
 * scripts/make-sounds.mjs are cut to these, so change all three together.
 */
export const KILLS: Record<KillKind, { strikeMs: number; sound: KillSound }> = {
  blade: { strikeMs: 520, sound: "kill" },
  electric: { strikeMs: 1400, sound: "electric" },
  poison: { strikeMs: 1900, sound: "poison" },
  collapse: { strikeMs: 1900, sound: "collapse" },
  car: { strikeMs: 1300, sound: "car" },
  shot: { strikeMs: 1000, sound: "shot" },
};

export const KILL_KINDS = Object.keys(KILLS) as KillKind[];

/**
 * Starts somewhere different in each room and then goes round in order, so no
 * game sees the same one twice until it has seen all six.
 */
export function killFor(roomId: string, day: number): KillKind {
  let hash = 0;
  for (const char of roomId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return KILL_KINDS[(hash + day) % KILL_KINDS.length];
}

/**
 * Wraps the centred card and does it to them.
 *
 * `struck` holds from the moment it starts until the card goes home. `revived`
 * is the doctor: whatever position the card was left in, it gets up again, and
 * whatever was done to it fades.
 */
export function KillScene({
  kind,
  struck,
  revived,
  children,
}: {
  kind: KillKind;
  struck: boolean;
  revived: boolean;
  children: React.ReactNode;
}) {
  if (kind === "blade") return children;

  return (
    <>
      <div
        className={cn(
          "relative",
          struck && (kind === "car" ? "kill-run-over" : `kill-${kind}`),
          revived && "kill-heal",
        )}
      >
        {children}

        {struck ? (
          <span
            className={cn(
              "pointer-events-none absolute inset-0",
              revived && "kill-fade",
            )}
            aria-hidden
          >
            {kind === "electric" ? <Electric /> : null}
            {kind === "poison" ? <Poison /> : null}
            {kind === "car" ? <TyreTracks /> : null}
            {kind === "shot" ? <BulletHoles /> : null}
          </span>
        ) : null}
      </div>

      {/* Outside the card, so they do not move with it. */}
      {struck && !revived && kind === "car" ? <Car /> : null}
      {struck && !revived && kind === "collapse" ? <Dust /> : null}
    </>
  );
}

const delay = (ms: number): React.CSSProperties => ({
  animationDelay: `${ms}ms`,
});

/** Jagged paths down and across the card, in its own 256×320. */
const BOLTS: [path: string, at: number][] = [
  ["M40 -34L78 40L50 62L104 138L74 158L132 250L108 268L150 348", 0],
  ["M232 -26L186 58L214 82L150 150L182 176L122 262L148 284L96 344", 180],
  ["M-30 96L48 118L38 146L122 150L116 182L206 178L200 206L288 214", 420],
  ["M286 60L210 96L222 122L136 134L142 164L58 190L64 214L-28 238", 700],
];

function Electric() {
  return (
    <>
      <span className="absolute inset-0 overflow-hidden rounded-xl">
        <span className="kill-volt" />
      </span>
      <svg
        viewBox="0 0 256 320"
        className="absolute inset-0 size-full overflow-visible"
      >
        {BOLTS.map(([d, at]) => (
          <g key={d} className="kill-bolt" style={delay(at)}>
            <path d={d} className="stroke-[#8fc7ff]/40" strokeWidth="11" />
            <path d={d} className="stroke-[#eaf6ff]" strokeWidth="3" />
          </g>
        ))}
      </svg>
      {[62, 128, 190].map((x, i) => (
        <span
          key={x}
          className="kill-smoke"
          style={{ left: x, ...delay(1250 + i * 160) }}
        />
      ))}
    </>
  );
}

function Poison() {
  return (
    <span className="absolute inset-0 overflow-hidden rounded-xl">
      <span className="kill-venom">
        {[28, 74, 118, 160, 206, 232].map((x, i) => (
          <span
            key={x}
            className="kill-bubble"
            style={{
              left: x,
              scale: 0.6 + ((i * 7) % 5) / 5,
              ...delay(300 + ((i * 370) % 1100)),
            }}
          />
        ))}
      </span>
    </span>
  );
}

/** Where each round lands and when, in the card's own 256×320. */
const SHOTS: [x: number, y: number, at: number][] = [
  [78, 92, 0],
  [170, 66, 130],
  [128, 158, 260],
  [58, 206, 390],
  [196, 188, 520],
];

function BulletHoles() {
  return (
    <svg viewBox="0 0 256 320" className="absolute inset-0 size-full">
      {SHOTS.map(([x, y, at]) => (
        <g key={at} transform={`translate(${x} ${y})`}>
          <g className="kill-hole" style={delay(at)}>
            <path
              d="M0 0L-30 -14M0 0L-12 -32M0 0L20 -26M0 0L34 -4M0 0L24 24M0 0L-2 34M0 0L-26 20"
              className="stroke-bone-50/70"
              strokeWidth="1.5"
            />
            <circle r="13" className="fill-bone-300/60" />
            <circle r="9" className="fill-ink-950" />
          </g>
          <circle r="26" className="kill-spark" style={delay(at)} />
        </g>
      ))}
    </svg>
  );
}

function TyreTracks() {
  return (
    <span className="absolute inset-0 overflow-hidden rounded-xl">
      <span className="kill-tracks" />
    </span>
  );
}

function Dust() {
  return (
    <span
      className="pointer-events-none absolute top-1/2 left-1/2"
      aria-hidden
    >
      {[-150, -84, 78, 146].map((x) => (
        <span
          key={x}
          className="kill-dust"
          style={{ "--dust-x": `${x}px` } as React.CSSProperties}
        />
      ))}
    </span>
  );
}

/** A saloon of about 1930, side on, going left in every language. */
function Car() {
  return (
    <span className="kill-car" aria-hidden>
      <span className="kill-beam" />
      <svg viewBox="0 0 420 180" className="relative block w-full">
        <g className="stroke-bone-500" strokeWidth="3" strokeLinejoin="round">
          <path
            d="M34 118C30 92 44 80 70 78L154 72L186 22C190 15 196 12 204 12H334C346 12 354 18 357 28L370 80C388 84 396 96 396 120V136H34Z"
            className="fill-ink-800"
          />
          <path
            d="M176 70L200 30H252V70ZM264 30H330C337 30 340 33 342 39L350 70H264Z"
            className="fill-ink-950"
          />
          <path d="M258 72V134M154 72V134M70 92H142M70 104H142" fill="none" />
          <path
            d="M20 138C22 96 118 92 134 138H282C296 92 390 96 400 138"
            className="fill-ink-700"
          />
          <path d="M14 124H36V142H14Z" className="fill-bone-500" />
          {[78, 340].map((x) => (
            <g key={x}>
              <circle cx={x} cy="140" r="33" className="fill-ink-950" />
              <circle cx={x} cy="140" r="15" className="fill-ink-600" />
            </g>
          ))}
        </g>
        <circle cx="38" cy="96" r="13" className="fill-brass-400" />
      </svg>
    </span>
  );
}
