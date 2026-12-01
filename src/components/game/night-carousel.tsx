"use client";

import { useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { PlayerAvatar } from "@/components/shared/player-avatar";
import { useLocale, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/database";

/**
 * One player at a time: swipe, or use the arrows.
 *
 * Browsing and choosing are deliberately separate. Swiping past a card must
 * never submit it — with re-selection open all night (§2.7 rule 4), an
 * accidental submit on every card you scroll past would make the last swipe
 * the real answer.
 *
 * Built on CSS scroll-snap rather than a drag handler: native momentum, native
 * rubber-banding at the ends, and it keeps working if JS is busy. The arrows
 * just scroll the same container.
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
  const t = useT();
  const { isRtl } = useLocale();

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

  function go(delta: number) {
    const track = trackRef.current;
    if (!track) return;
    const next = Math.max(0, Math.min(players.length - 1, index + delta));
    const offset = next * stride(track);
    track.scrollTo({ left: isRtl ? -offset : offset, behavior: "smooth" });
  }

  const current = players[index];

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div
        ref={trackRef}
        onScroll={onScroll}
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
        className="hold-target flex min-h-fit flex-1 snap-x snap-mandatory gap-3 overflow-x-auto px-[14%] pb-1 [-ms-overflow-style:none] scrollbar-none [&::-webkit-scrollbar]:hidden"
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
              // @container so the avatar below can be measured against this
              // card rather than the viewport. overflow-hidden is not
              // decoration: it zeroes the flex item's automatic minimum size,
              // so an oversized child can never push the card past w-full and
              // desynchronise the snap points from stride().
              className={cn(
                "@container flex w-full shrink-0 snap-center flex-col items-center justify-center gap-5 overflow-hidden rounded-2xl border p-6 transition-colors duration-200",
                "border-ink-700 bg-ink-900",
                selected &&
                  "border-brass-500 bg-brass-500/8 ring-brass-500/30 ring-2",
                disabled && "cursor-not-allowed",
              )}
            >
              {/* 100cqw is this card's content box, so the circle physically
                  cannot be wider than the card it sits in — the viewport-based
                  cap it replaces (55vw) had no idea the track was padded and
                  overflowed the border on a narrow phone. The other two caps
                  bind elsewhere: 14rem on a large phone, 30dvh on a short one
                  where the card is wide but there is no height to spend. */}
              <PlayerAvatar
                avatarId={p.avatar_id}
                nickname={p.nickname}
                dead={!p.is_alive}
                className="size-[min(100cqw,14rem,30dvh)]"
                // Tracks that cap. 62vw covers the phones where 100cqw wins
                // (72% of the screen, less padding); 224px is the 14rem ceiling
                // everywhere above them.
                sizes="(max-width: 480px) 62vw, 224px"
                quality={90}
              />

              {/* Name and prompt are one block, so the gap above the pair
                  scales with the card and the gap between them never does.
                  Both lines then sit at the same height on every card. */}
              <span className="flex w-full flex-col items-center gap-1.5">
                <span className="text-bone-50 w-full truncate text-center text-lg">
                  {p.nickname}
                </span>

                <span
                  className={cn(
                    "flex h-5 items-center gap-1.5 text-xs tracking-widest uppercase",
                    selected ? "text-brass-500" : "text-bone-500",
                  )}
                >
                  {selected ? (
                    <>
                      <Check className="size-3.5" strokeWidth={3} />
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

      <div className="flex items-center justify-between gap-3">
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
      // 44px, the floor for a thumb target on a phone.
      className="border-ink-700 bg-ink-850 text-bone-300 active:bg-ink-800 flex size-11 shrink-0 items-center justify-center rounded-xl border disabled:opacity-25"
    >
      <Icon className="size-5" />
    </button>
  );
}
