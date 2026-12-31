import Image from "next/image";
import { PortraitFallback, avatarSrc } from "@/components/shared/player-avatar";
import { cn } from "@/lib/utils";

/** How much of the lamp a portrait is standing in. Public state only. */
export type PlateLight = "lit" | "plain" | "dim";

/**
 * The portrait half of a card: a bust standing at the foot of its box, with the
 * lamp behind it.
 *
 * Square inside whatever shape the card is, and cropped at the sides rather
 * than scaled — a six-player table gets cards three times as tall as they are
 * wide, and the alternative is a small square floating in a tall box. The 170%
 * ceiling is where the crop starts cutting into faces.
 *
 * Sized in container units, so the caller only has to give it a box. `size`
 * containment means it contributes no height of its own: that box needs a
 * floor, which is what `GridScale.cell` is.
 *
 * No role ever reaches this component. `light` carries things the whole table
 * can already see (ready, voted for), never anything from the night.
 * docs/GAME_DESIGN.md §2.7 rule 5.
 */
export function PortraitPlate({
  avatarId,
  nickname,
  dead = false,
  light = "plain",
  sizes,
  quality,
  className,
}: {
  avatarId: number;
  nickname: string;
  dead?: boolean;
  light?: PlateLight;
  sizes: string;
  quality?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative block min-h-0 w-full flex-1 overflow-hidden [container-type:size]",
        light === "lit" && "lamp",
        className,
      )}
    >
      <span
        className={cn(
          "absolute bottom-0 left-1/2 block size-[min(max(100cqw,100cqh),170cqw)] -translate-x-1/2 transition-[filter] duration-300",
          light === "dim" && "brightness-45 saturate-50",
          dead && "is-dead",
        )}
      >
        <PortraitFallback
          key={avatarId}
          avatarId={avatarId}
          nickname={nickname}
          className="text-3xl"
        >
          {(onError) => (
            <Image
              src={avatarSrc(avatarId)}
              alt=""
              fill
              sizes={sizes}
              quality={quality}
              className="object-cover"
              onError={onError}
            />
          )}
        </PortraitFallback>
      </span>
    </span>
  );
}
