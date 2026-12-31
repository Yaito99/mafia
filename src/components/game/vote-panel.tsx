"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { gridScale, PlayerGrid } from "@/components/shared/player-grid";
import { PlayerTile } from "@/components/shared/player-tile";
import { useErrorText, useT } from "@/lib/i18n/provider";
import type { Player, Vote } from "@/types/database";

/**
 * Daytime voting.
 *
 * Unlike the night, this is loud on purpose: tallies update live and are
 * visible to everyone, because with no chat log the voting pattern is the
 * town's primary evidence. Hosts who want it hidden can turn on secret_ballot.
 */
export function VotePanel({
  me,
  players,
  votes,
  secretBallot,
  onVote,
}: {
  me: Player;
  players: Player[];
  votes: Vote[];
  secretBallot: boolean;
  /** null abstains. The caller owns the write. */
  onVote: (targetId: string | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const t = useT();
  const errorText = useErrorText();

  const living = players.filter((p) => p.is_alive);
  const myVote = votes.find((v) => v.voter_player_id === me.id);

  const tally = new Map<string, string[]>();
  for (const v of votes) {
    if (!v.target_player_id) continue;
    const voter = players.find((p) => p.id === v.voter_player_id);
    const list = tally.get(v.target_player_id) ?? [];
    list.push(voter?.nickname ?? "?");
    tally.set(v.target_player_id, list);
  }

  const abstained = votes.filter((v) => v.target_player_id === null).length;

  async function vote(targetId: string | null) {
    if (busy || !me.is_alive) return;
    setBusy(true);
    try {
      await onVote(targetId);
      navigator.vibrate?.(8);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const scale = gridScale(living.length);
  // Two lines of voters while there is room for them; on a full table the
  // portraits need the height more.
  const tall = !secretBallot && living.length <= 9;

  /** Everything about a tile that is public: who is in the frame, and by whom. */
  function ballot(p: Player) {
    const voters = tally.get(p.id) ?? [];
    return {
      player: p,
      scale,
      light: voters.length > 0 ? ("lit" as const) : ("plain" as const),
      marker: <VoteCount count={voters.length} />,
      caption: secretBallot ? undefined : voters.join(", "),
      tallCaption: tall,
    };
  }

  if (!me.is_alive) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <p className="text-bone-300 text-base">{t.play.youAreOut}</p>
        <PlayerGrid>
          {living.map((p) => (
            <PlayerTile key={p.id} {...ballot(p)} />
          ))}
        </PlayerGrid>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <PlayerGrid>
        {living.map((p) => (
          <PlayerTile
            key={p.id}
            {...ballot(p)}
            selected={myVote?.target_player_id === p.id}
            onSelect={() => vote(p.id)}
            disabled={busy}
          />
        ))}
      </PlayerGrid>

      <Button
        variant={myVote && myVote.target_player_id === null ? "default" : "outline"}
        size="lg"
        className="h-14 w-full rounded-sm text-[17px]"
        disabled={busy}
        onClick={() => vote(null)}
      >
        {t.vote.abstain}
        {abstained > 0 ? ` · ${abstained}` : ""}
      </Button>
    </div>
  );
}

function VoteCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="bg-brass-500 text-primary-foreground font-display tabular flex h-9 min-w-8 items-center justify-center rounded-ee-sm px-2 text-xl leading-none font-semibold">
      {count}
    </span>
  );
}
