"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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

  if (!me.is_alive) {
    return (
      <div className="space-y-4">
        <p className="text-bone-500 text-sm">{t.play.youAreOut}</p>
        <div className="grid grid-cols-3 gap-2">
          {living.map((p) => (
            <PlayerTile
              key={p.id}
              player={p}
              marker={<VoteCount count={tally.get(p.id)?.length ?? 0} />}
              caption={
                secretBallot ? undefined : tally.get(p.id)?.join(", ")
              }
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {living.map((p) => (
          <PlayerTile
            key={p.id}
            player={p}
            selected={myVote?.target_player_id === p.id}
            onSelect={() => vote(p.id)}
            disabled={busy}
            marker={<VoteCount count={tally.get(p.id)?.length ?? 0} />}
            caption={secretBallot ? undefined : tally.get(p.id)?.join(", ")}
          />
        ))}
      </div>

      <Button
        variant={myVote && myVote.target_player_id === null ? "default" : "outline"}
        size="lg"
        className="h-13 w-full text-base"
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
    <span className="bg-brass-500 text-ink-950 ring-ink-950 font-display tabular flex size-5 items-center justify-center rounded-full text-xs ring-2">
      {count}
    </span>
  );
}
