"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { avatarSrc, PortraitFallback } from "@/components/shared/player-avatar";
import { useLocale, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

/** How far a pointer must travel before it is a swipe and not a tap. */
const DRAG_SLOP = 8;

/**
 * Pixels per millisecond past which a release counts as a flick and carries on
 * to the next card, however short the drag was.
 */
const FLICK_VELOCITY = 0.35;

/**
 * Backstop for re-arming scroll-snap if `scrollend` never arrives — either
 * because the browser is too old to fire it, or because the card was already
 * where it belonged and no scroll ever happened.
 */
const SETTLE_TIMEOUT_MS = 700;

/**
 * Nicknames run to 20 characters and the card is one line wide. Stepped down by
 * length rather than truncated: at night the name is the thing being chosen.
 */
function nameSize(nickname: string): string {
  if (nickname.length <= 8) return "text-6xl";
  if (nickname.length <= 12) return "text-4xl";
  return "text-2xl";
}

/**
 * One player at a time: swipe, or use the arrows.
 *
 * Browsing and choosing are deliberately separate. Swiping past a card must
 * never submit it — with re-selection open all night (§2.7 rule 4), an
 * accidental submit on every card you scroll past would make the last swipe
 * the real answer. That is also why a drag that moved past DRAG_SLOP eats the
 * click it would otherwise end in.
 *
 * Built on CSS scroll-snap rather than a drag handler: native momentum, native
 * rubber-banding at the ends, and it keeps working if JS is busy. The arrows
 * just scroll the same container.
 *
 * A mouse or pen gets a drag handler on top of that, because a native scroller
 * only follows a *finger* — with a cursor the cards could be reached only by
 * the arrows. Touch is deliberately left alone so it keeps the real momentum.
 *
 * Still no role colour and no role variant, same as the grid it replaced —
 * every role's night screen must stay identical (§2.7 rule 5).
 */
export function NightCarousel({
  players,
  selectedId,
  disabled = false,
  onChoose,
}: {
  players: Player[];
  /**
   * For mafia this is the team's shared target, not a private one (§2.2), so
   * exactly one card is selected on every role's screen — there is no "marked
   * by a teammate" state to render, and no variant markup that could give a
   * mafia screen away at a glance.
   */
  selectedId: string | null;
  disabled?: boolean;
  onChoose: (player: Player) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const t = useT();
  const { isRtl } = useLocale();

  /**
   * Live state of a cursor drag. `offset` is the signed distance travelled
   * along the list — positive means towards the later cards — which is what
   * keeps the flick test free of any right-to-left special case.
   */
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startScroll: number;
    lastOffset: number;
    lastAt: number;
    velocity: number;
    moved: boolean;
  } | null>(null);

  /** Set by a drag that moved, read and cleared by the click it swallows. */
  const swallowClick = useRef(false);

  /** Re-arms scroll-snap once the smooth scroll after a drag has landed. */
  const settle = useRef<(() => void) | null>(null);

  /**
   * Scroll-snap has to come off for the whole gesture — not just the drag.
   *
   * Re-arming `scroll-snap-type: mandatory` makes the browser re-snap *then
   * and there*, instantly and unanimated, from wherever the drag left the
   * track. Do that at the moment of release and the card visibly jumps to its
   * neighbour before the smooth scroll that was supposed to carry it there
   * even begins — the right card, arrived at the wrong way.
   */
  function suspendSnap(track: HTMLDivElement) {
    settle.current?.();
    track.style.scrollSnapType = "none";
  }

  /**
   * Gives snap back only once the scroll has come to rest, so the re-snap it
   * triggers has nothing left to correct and stays invisible.
   */
  function resumeSnapWhenSettled(track: HTMLDivElement) {
    const finish = () => {
      track.removeEventListener("scrollend", finish);
      window.clearTimeout(timer);
      if (settle.current === finish) settle.current = null;
      track.style.scrollSnapType = "";
    };
    const timer = window.setTimeout(finish, SETTLE_TIMEOUT_MS);
    track.addEventListener("scrollend", finish);
    settle.current = finish;
  }

  // A pending settle outlives the component otherwise, and its timer would
  // fire against a detached node.
  useEffect(() => () => settle.current?.(), []);

  /**
   * Distance between two card origins, gap included. Measured rather than
   * computed from the width classes, so changing the card width or the gap
   * cannot silently desynchronise the arrows from the snap points.
   *
   * Absolute, because in a right-to-left track the second card sits to the
   * *left* of the first and the raw difference is negative.
   */
  function stride(track: HTMLDivElement): number {
    const first = track.firstElementChild as HTMLElement | null;
    if (!first) return track.clientWidth;
    const second = first.nextElementSibling as HTMLElement | null;
    return second
      ? Math.abs(second.offsetLeft - first.offsetLeft)
      : first.offsetWidth;
  }

  /**
   * In a `direction: rtl` scroll container the origin is the right edge:
   * `scrollLeft` starts at 0 and goes *negative* as you scroll towards the
   * later cards. So the distance travelled is the magnitude, and a programmatic
   * scroll has to be given a negative offset.
   */
  function onScroll() {
    const track = trackRef.current;
    if (!track) return;
    const i = Math.round(Math.abs(track.scrollLeft) / stride(track));
    setIndex(Math.max(0, Math.min(players.length - 1, i)));
  }

  function settleOn(next: number) {
    const track = trackRef.current;
    if (!track) return;
    const clamped = Math.max(0, Math.min(players.length - 1, next));
    const offset = clamped * stride(track);
    track.scrollTo({ left: isRtl ? -offset : offset, behavior: "smooth" });
  }

  function go(delta: number) {
    settleOn(index + delta);
  }

  /**
   * Touch is handed straight back to the browser: the native scroller already
   * swipes, and taking it over would cost the momentum and the rubber-banding
   * that make it feel like a phone.
   */
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    swallowClick.current = false;
    if (e.pointerType === "touch" || e.button !== 0 || disabled) return;
    const track = trackRef.current;
    if (!track) return;
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startScroll: track.scrollLeft,
      lastOffset: Math.abs(track.scrollLeft),
      lastAt: e.timeStamp,
      velocity: 0,
      moved: false,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const track = trackRef.current;
    if (!d || !track || d.pointerId !== e.pointerId) return;

    const travelled = e.clientX - d.startX;
    if (!d.moved) {
      if (Math.abs(travelled) < DRAG_SLOP) return;
      d.moved = true;
      setDragging(true);
      // Mandatory snapping fights every imperative scrollLeft write, so it
      // comes off here and goes back on only once the release has settled.
      // Set on the node rather than through state: the write below has to see
      // it immediately, not after a render.
      suspendSnap(track);
      track.setPointerCapture(e.pointerId);
      // The clock starts at the first real movement. Timing from the
      // pointerdown would divide by however long the cursor sat still before
      // the drag began and read every flick as a crawl.
      d.lastAt = e.timeStamp;
    }

    // Content follows the cursor. This is correct in both directions without
    // a branch — in a right-to-left track scrollLeft simply runs negative.
    track.scrollLeft = d.startScroll - travelled;

    // Measured from the scroller, not from clientX, so `velocity` is already
    // in list order and a drag that hit an end reads as the standstill it is.
    const offset = Math.abs(track.scrollLeft);
    const elapsed = e.timeStamp - d.lastAt;
    if (elapsed > 0) {
      d.velocity = (offset - d.lastOffset) / elapsed;
      d.lastAt = e.timeStamp;
    }
    d.lastOffset = offset;
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    const track = trackRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (!d.moved || !track) return;

    setDragging(false);
    swallowClick.current = true;
    if (track.hasPointerCapture(e.pointerId)) {
      track.releasePointerCapture(e.pointerId);
    }

    // A flick carries on to the neighbour however short it was; anything
    // slower settles on whichever card it is already closest to.
    const position = Math.abs(track.scrollLeft) / stride(track);
    settleOn(
      d.velocity > FLICK_VELOCITY
        ? Math.floor(position) + 1
        : d.velocity < -FLICK_VELOCITY
          ? Math.ceil(position) - 1
          : Math.round(position),
    );

    // Only now, and only once that scroll has arrived.
    resumeSnapWhenSettled(track);
  }

  const current = players[index];

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div
        ref={trackRef}
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        // Capture, so the card never sees the click that ended a swipe. A
        // swipe past a card must not submit it (§2.7 rule 4).
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        // Otherwise the avatar's <img> starts a native image drag the moment
        // the cursor moves, and the swipe dies on its first pixel.
        onDragStart={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          // The arrow keys follow the screen, not the list: in Arabic the
          // cards run right-to-left, so Left is forwards.
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            go(isRtl ? 1 : -1);
          }
          if (e.key === "ArrowRight") {
            e.preventDefault();
            go(isRtl ? -1 : 1);
          }
        }}
        tabIndex={0}
        role="listbox"
        aria-label={t.night.chooseAPlayer}
        // px-[14%] leaves both neighbours peeking, which is what tells a
        // first-time player there is more to swipe. The padding is what sizes
        // the card: a percentage width on a flex item resolves against the
        // container's *content* box, so the cards are plain `w-full` and come
        // out at 72% of the track with 14% clear on each side — exactly where
        // snap-center puts them. Widening the card means shrinking this,
        // nothing else.
        //
        // flex-1: the track claims whatever height the night screen has spare
        // and the cards stretch into it (default align-items), so one card at
        // a time gets the whole phone.
        //
        // min-h-fit is load-bearing. An overflow-x container is a scroll
        // container in both axes, and a scroll container's automatic minimum
        // size is zero — on a short phone flex-1 would shrink the track under
        // its own card and hide the bottom of it behind a vertical scrollbar.
        // fit-content puts that floor back: the page grows instead.
        className={cn(
          "hold-target flex min-h-fit flex-1 snap-x snap-mandatory gap-3 overflow-x-auto px-[14%] pb-1 [-ms-overflow-style:none] scrollbar-none [&::-webkit-scrollbar]:hidden",
          // The cursor is the only thing that advertises the drag, since a
          // mouse gets no rubber-band to discover it with.
          !disabled && (dragging ? "cursor-grabbing" : "cursor-grab"),
        )}
      >
        {players.map((p) => {
          const selected = selectedId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={disabled}
              onClick={() => onChoose(p)}
              // @container so the portrait below can be measured against this
              // card rather than the viewport. overflow-hidden is not
              // decoration: it zeroes the flex item's automatic minimum size,
              // so an oversized child can never push the card past w-full and
              // desynchronise the snap points from stride().
              //
              // min-h-80 because everything inside is absolutely placed: the
              // track's min-h-fit has nothing else to measure on a short phone.
              className={cn(
                "@container relative min-h-80 w-full shrink-0 snap-center overflow-hidden rounded-xl border transition-colors duration-200",
                "border-ink-700 bg-ink-900",
                // Choosing somebody puts the lamp on them. Every other card
                // stays in the dark — on every role's screen alike.
                selected && "lamp border-brass-500 ring-brass-500 ring-1",
                // The card covers most of the track, so it has to carry the
                // drag cursor too or the affordance is only visible in the
                // sliver of padding either side of it.
                dragging ? "cursor-grabbing" : "cursor-pointer",
                disabled && "cursor-not-allowed",
              )}
            >
              {/* Wider than the card on purpose, and cropped by it: shoulders
                  run off both edges so the face can be as large as it goes.
                  Masked out at the foot, because on a tall phone the card is
                  longer than the portrait and the bust would end in a line. */}
              <span
                className={cn(
                  "absolute top-[5%] left-1/2 block size-[140cqw] -translate-x-1/2 mask-b-from-65% mask-b-to-98% transition-[filter] duration-300",
                  !selected && "brightness-[0.62] grayscale",
                )}
              >
                <PortraitFallback
                  avatarId={p.avatar_id}
                  nickname={p.nickname}
                  className="text-7xl"
                >
                  {(onError) => (
                    <Image
                      src={avatarSrc(p.avatar_id)}
                      alt=""
                      fill
                      // 140% of a card that is 72% of the screen; the column
                      // stops growing at max-w-md.
                      sizes="(max-width: 448px) 101vw, 452px"
                      quality={90}
                      className="object-cover"
                      onError={onError}
                    />
                  )}
                </PortraitFallback>
              </span>

              {/* Name and prompt over the foot of the portrait. Both sit at the
                  same height on every card. */}
              <span className="from-ink-950 via-ink-950/95 absolute inset-x-0 bottom-0 flex flex-col items-center gap-1 bg-linear-to-t via-55% to-transparent px-4 pt-28 pb-8">
                <span
                  className={cn(
                    "font-display text-bone-50 w-full truncate text-center leading-tight font-semibold tracking-[0.03em] uppercase",
                    nameSize(p.nickname),
                  )}
                >
                  {p.nickname}
                </span>

                <span
                  className={cn(
                    "flex h-6 items-center gap-2 text-base font-medium",
                    selected ? "text-brass-500" : "text-bone-300",
                  )}
                >
                  {selected ? (
                    <>
                      <Check className="size-4.5" strokeWidth={3} />
                      {t.night.chosen}
                    </>
                  ) : (
                    t.night.tapToChoose
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3 px-5">
        {/* Previous first in the DOM. The row is a flex container, so in Arabic
            it reverses on its own and Previous lands on the right — which is
            where "back" belongs in a right-to-left reading order. Only the
            chevron has to be told which way to point. */}
        <ArrowButton
          direction="prev"
          rtl={isRtl}
          label={t.night.previousPlayer}
          disabled={disabled || index === 0}
          onClick={() => go(-1)}
        />

        {/* Position, not progress. Nothing here says who has submitted —
            that would be §2.7 rule 3. */}
        <div className="flex items-center gap-1.5" aria-hidden>
          {players.map((p, i) => (
            <span
              key={p.id}
              className={cn(
                "size-1.5 rounded-full transition-colors",
                i === index ? "bg-bone-300" : "bg-ink-700",
                selectedId === p.id && "bg-brass-500",
              )}
            />
          ))}
        </div>

        <ArrowButton
          direction="next"
          rtl={isRtl}
          label={t.night.nextPlayer}
          disabled={disabled || index === players.length - 1}
          onClick={() => go(1)}
        />
      </div>

      {current ? (
        <p className="text-bone-500 sr-only" aria-live="polite">
          {current.nickname}
        </p>
      ) : null}
    </div>
  );
}

/**
 * `direction` is where it takes you in the list, not which way the glyph
 * points — those come apart in Arabic, where going back means pointing right.
 */
function ArrowButton({
  direction,
  rtl,
  label,
  disabled,
  onClick,
}: {
  direction: "prev" | "next";
  rtl: boolean;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const pointsLeft = rtl ? direction === "next" : direction === "prev";
  const Icon = pointsLeft ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="border-ink-600 text-bone-50 active:bg-ink-800 flex size-14 shrink-0 items-center justify-center rounded-sm border disabled:opacity-35"
    >
      <Icon className="size-6" />
    </button>
  );
}
