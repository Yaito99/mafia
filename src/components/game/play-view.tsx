"use client";

import { useEffect, useState } from "react";
import { PhaseBanner } from "@/components/shared/phase-banner";
import { PlayerTile } from "@/components/shared/player-tile";
import { gridScale, meFirst, PlayerGrid } from "@/components/shared/player-grid";
import { RoleCard } from "@/components/game/role-card";
import { RolePeek } from "@/components/game/role-peek";
import { NightPanel } from "@/components/game/night-panel";
import { VotePanel } from "@/components/game/vote-panel";
import { VoteCall } from "@/components/game/vote-call";
import { NightReveal } from "@/components/game/night-reveal";
import { LynchReveal } from "@/components/game/lynch-reveal";
import { PauseButton, PauseOverlay, PlayFooter } from "@/components/game/pause-overlay";
import { SoundToggle } from "@/components/game/sound-toggle";
import { killFor } from "@/components/game/kill-scene";
import { DeathFrame } from "@/components/game/death-curtain";
import {
  officerVerdict,
  useVerdictWindow,
  verdictCard,
  VerdictFace,
  type OfficerVerdict,
} from "@/components/game/officer-verdict";
import { useT } from "@/lib/i18n/provider";
import { useSoundUnlock } from "@/lib/sound";
import { cn } from "@/lib/utils";
import type { PlayerRole } from "@/lib/game/roles";
import type {
  GameLogEntry,
  MafiaTeammate,
  NightAction,
  Player,
  PrivateResult,
  Room,
  Vote,
  VoteCall as VoteCallRow,
} from "@/types/database";

export interface PlayActions {
  choose: (target: Player) => Promise<void>;
  vote: (targetId: string | null) => Promise<void>;
  /** Join or withdraw from the "call the vote" petition. */
  callVote: () => Promise<void>;
  /**
   * Host only: freeze or unfreeze the game. Explicit rather than a toggle so a
   * double tap cannot land the room in the state nobody asked for.
   */
  setPaused: (paused: boolean) => Promise<void>;
}

export interface PlayViewProps {
  room: Room;
  players: Player[];
  me: Player;
  role: PlayerRole;
  logs: GameLogEntry[];
  votes: Vote[];
  myAction: NightAction | null;
  myResult: PrivateResult | null;
  mafiaTeam: MafiaTeammate[];
  /** Who has asked to end the discussion early, this day only. */
  voteCalls: VoteCallRow[];
  /** Seconds left. Null when the phase has no clock. */
  remaining: number | null;
  /** Seconds the host has had the game frozen. Null while it runs. */
  pausedFor: number | null;
  /** The reveal on screen has finished, with the log entry it was playing. */
  onRevealed?: (entryId: number) => void;
  actions: PlayActions;
}

/**
 * Shared by the live screen and the paused one, which is its own screen rather
 * than a scrim over this one — see the early return below. Handed to DeathFrame
 * rather than applied here, because <main> is greyed for good once you are out.
 *
 * The foot of the column is kept clear for the footer on EVERY phone, though
 * only the host's has a pause button in it. The cards run to the bottom of the column now, so
 * without it the button sits on their names; and padding only the host's would
 * give them smaller cards than the rest of the table all game.
 */
const SHELL =
  "mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-6 pb-[calc(max(1.25rem,env(safe-area-inset-bottom))+2.75rem)]";

/**
 * Every in-game phase, as a function of state alone — role_reveal through
 * day_result. No Supabase, no routing, no clock of its own, so /mock can drive
 * it with fixtures and see exactly what a player sees.
 */
export function PlayView({
  room,
  players: seated,
  me,
  role,
  logs,
  votes,
  myAction,
  myResult,
  mafiaTeam,
  voteCalls,
  remaining,
  pausedFor,
  onRevealed,
  actions,
}: PlayViewProps) {
  const t = useT();

  // Your own card first in every grid. One position is always yours, which is
  // what makes tapping it for your role learnable. The night carousel is the
  // exception — see below.
  const players = meFirst(seated, me.id);

  // Open while you are looking at your own card. Tap it, tap anywhere to close.
  const [peeking, setPeeking] = useState(false);

  // Mark the change of phase with a pulse. Identical for every role — a
  // different pattern per role would be audible in a quiet room.
  useEffect(() => {
    if (room.phase) navigator.vibrate?.(14);
  }, [room.phase, room.day_number]);

  // The night just resolved: animate it across the table instead of only
  // writing it into the log. Absent when the mafia agreed on nobody, since
  // then there is no target to land on.
  const nightEntry = logs.find(
    (l) => l.kind === "night_result" && l.day_number === room.day_number,
  );
  const attackedId = nightEntry?.body.attacked ?? null;
  const nightReveal = attackedId
    ? {
        targetId: attackedId,
        outcome: nightEntry?.body.died ? ("killed" as const) : ("saved" as const),
      }
    : null;
  // Whoever today's vote put out. Null on a tie or a table that could not agree.
  const lynchEntry = logs.find(
    (l) => l.kind === "lynch_result" && l.day_number === room.day_number,
  );
  const lynchedId = lynchEntry?.body.died ?? null;

  // The last reveal this phone has watched to the end, by its log entry. By
  // entry and not by day, because a rematch in the same room starts at day 1
  // again on a screen that may still be mounted.
  const [watchedId, setWatchedId] = useState<number | null>(null);
  function settled(entryId: number, done: boolean) {
    setWatchedId(done ? entryId : null);
    if (done) onRevealed?.(entryId);
  }

  // My own death, for as long as the table has not been shown it. The server
  // flips `is_alive` as the phase ends, and a refetch can bring that here ahead
  // of the new phase or of the log, so both of those count as not shown.
  const myDeath = me.is_alive
    ? undefined
    : logs.find((l) => l.body.died === me.id);
  const deathHidden =
    !me.is_alive &&
    (myDeath
      ? myDeath.day_number === room.day_number &&
        (myDeath.kind === "lynch_result"
          ? room.phase === "day_vote" ||
            (room.phase === "day_result" && watchedId !== myDeath.id)
          : room.phase === "night" ||
            (room.phase === "day_discussion" && watchedId !== myDeath.id))
      : room.phase === "night" || room.phase === "day_vote");
  const phaseTotal =
    room.phase === "night"
      ? room.config.timers.night
      : room.phase === "day_discussion"
        ? room.config.timers.day_discussion
        : room.phase === "day_vote"
          ? room.config.timers.day_vote
          : room.phase === "day_result"
            ? room.config.timers.day_result
            : room.config.timers.role_reveal;

  // People, not seats: bots never ask for the vote, so the majority that ends
  // the discussion is of the living humans. Mirrors toggle_vote_call() in
  // supabase/migrations/0013_bots.sql.
  const callersCount = players.filter((p) => p.is_alive && !p.is_bot).length;

  const paused = room.paused_at !== null;
  const isHost = me.id === room.host_player_id;
  useSoundUnlock(isHost);
  const hostName =
    players.find((p) => p.id === room.host_player_id)?.nickname ?? null;

  // The officer's verdict, drawn on the investigated player's card in the
  // morning grid for five seconds. Null for every other role, so their grid
  // is the one it has always been. See officer-verdict.tsx for the exposure
  // tradeoff this accepts.
  const verdict =
    room.phase === "day_discussion" && me.is_alive
      ? officerVerdict(myResult)
      : null;

  // The paused screen is a screen, not a scrim: the phase content is not
  // dimmed, it is gone. A dimmed night panel is still a night panel — legible,
  // and still a thing to deliberate over. The banner stays because the frozen
  // clock is the reassurance that nobody lost their time.
  if (paused) {
    return (
      <DeathFrame
        me={me}
        logs={logs}
        className={SHELL}
        hold={deathHidden}
      >
        <PhaseBanner
          phase={room.phase}
          day={room.day_number}
          remaining={remaining}
          total={phaseTotal}
          paused
        />

        <PauseOverlay
          hostName={hostName}
          isHost={isHost}
          pausedFor={pausedFor}
          onResume={() => actions.setPaused(false)}
        />
      </DeathFrame>
    );
  }

  // Every screen below goes through DeathFrame, including the paused one above:
  // being out does not pause and a pause does not bring you back, so the one
  // thing that must not happen is a screen that forgets which it is.
  return (
    <DeathFrame
      me={me}
      logs={logs}
      className={SHELL}
      hold={deathHidden}
      curtain={room.status === "in_progress"}
      // Pinned to the screen, not laid out at the foot of the column, so a
      // full table that scrolls cannot carry it below the fold. SHELL keeps
      // its strip clear on everyone's phone. See pause-overlay.tsx.
      footer={
        <PlayFooter>
          {isHost && room.status === "in_progress" ? (
            <PauseButton onPause={() => actions.setPaused(true)} />
          ) : null}
          <SoundToggle />
        </PlayFooter>
      }
    >
      <PhaseBanner
        phase={room.phase}
        day={room.day_number}
        remaining={remaining}
        total={phaseTotal}
      />

      {/* Directly under the clock, because the clock is what it acts on. */}
      {/* Not on the finale, which borrows this phase after the game is over
          (play-screen.tsx). */}
      {room.phase === "day_discussion" &&
      room.status === "in_progress" &&
      callersCount > 0 ? (
        <div className="mt-3">
          <VoteCall
            count={voteCalls.length}
            living={callersCount}
            mine={voteCalls.some((c) => c.player_id === me.id)}
            // Greying it out would tell them before the reveal does.
            disabled={!me.is_alive && !deathHidden}
            onToggle={actions.callVote}
          />
        </div>
      ) : null}

      {/* A flex column, not a plain block: the night and morning screens hand
          their player cards the leftover height, so the grid is as tall as the
          phone allows instead of a strip under the banner. Min-height stays
          auto throughout, so a full table on a short screen scrolls the page
          rather than crushing the cards. */}
      <div className="mt-5 flex flex-1 flex-col">
        {room.phase === "role_reveal" && (
          <RoleCard role={role} mafiaTeam={mafiaTeam} />
        )}

        {/* Seat order, not `players`: the carousel opens on its first card, and
            putting yourself there would make targeting yourself the one action
            a hurried tap can reach. The night is the one screen where the
            front of the list is a loaded position. */}
        {room.phase === "night" &&
          (me.is_alive ? (
            <NightPanel
              role={role}
              players={seated}
              myAction={myAction}
              onChoose={actions.choose}
            />
          ) : (
            <SpectatorGrid players={players} note={t.play.youAreOut} />
          ))}

        {room.phase === "day_discussion" && (
          <div className="flex flex-1 flex-col gap-4">
            {/* The reveal replaces the player grid while it is on screen —
                it IS a player grid, with the night played out across it.
                Keyed by its log entry so each morning animates once; a re-render from a
                Realtime refetch must not restart it. */}
            {nightReveal && nightEntry ? (
              <NightReveal
                key={nightEntry.id}
                players={players}
                targetId={nightReveal.targetId}
                outcome={nightReveal.outcome}
                kill={killFor(room.id, room.day_number)}
                played={watchedId === nightEntry.id}
                onSettled={(done) => settled(nightEntry.id, done)}
                verdict={verdict}
                meId={me.id}
                onSelectMe={() => setPeeking(true)}
                className="flex-1"
              />
            ) : null}

            {/* No reveal to wait for — nobody was attacked — so the verdict
                frame starts as soon as the grid is up. */}
            {nightReveal ? null : (
              <SpectatorGrid
                players={players}
                verdict={verdict}
                meId={me.id}
                onSelectMe={() => setPeeking(true)}
              />
            )}
          </div>
        )}

        {room.phase === "day_vote" && (
          <VotePanel
            me={me}
            players={players}
            votes={votes.filter((v) => v.day_number === room.day_number)}
            secretBallot={room.config.secret_ballot}
            onVote={actions.vote}
          />
        )}

        {room.phase === "day_result" &&
          (lynchedId && lynchEntry ? (
            <LynchReveal
              key={lynchEntry.id}
              players={players}
              targetId={lynchedId}
              played={watchedId === lynchEntry.id}
              onSettled={(done) => settled(lynchEntry.id, done)}
              meId={me.id}
              onSelectMe={() => setPeeking(true)}
            />
          ) : (
            <SpectatorGrid
              players={players}
              meId={me.id}
              onSelectMe={() => setPeeking(true)}
            />
          ))}
      </div>

      {/* Your own card, face up, from tapping it in the grid above. */}
      <RolePeek
        role={role}
        mafiaTeam={mafiaTeam}
        open={peeking}
        onClose={() => setPeeking(false)}
      />

      {/* The vote screen is the one day screen whose grid is a target picker:
          a tap on your own card there is a vote for yourself, so it cannot
          also be the way to check your role. That screen keeps the compact
          card; the morning and the verdict get theirs by tapping their own
          card, and carry nothing down here.

          Not at night either: the role card is already the whole of
          role_reveal, and at night it would compete with the action itself.
          The night screen stays as bare as it can be. */}
      {room.phase === "day_vote" ? (
        <div className="mt-5">
          <RoleCard role={role} mafiaTeam={mafiaTeam} compact />
        </div>
      ) : null}
    </DeathFrame>
  );
}

function SpectatorGrid({
  players,
  note,
  verdict,
  meId,
  onSelectMe,
}: {
  players: Player[];
  note?: string;
  /** Officer only, morning only. Null everywhere else. */
  verdict?: OfficerVerdict | null;
  /** Together with `onSelectMe`, makes your own card the one tappable one. */
  meId?: string;
  onSelectMe?: () => void;
}) {
  const scale = gridScale(players.length);
  const verdictOpen = useVerdictWindow(Boolean(verdict));

  return (
    <div className="flex flex-1 flex-col gap-3">
      {note ? <p className="text-bone-500 text-sm">{note}</p> : null}
      <PlayerGrid>
        {players.map((p) => (
          // The cell, so the verdict's back face has something to cover. The
          // tile keeps its own `scale.cell` floor and fills this.
          <div key={p.id} className={cn("relative h-full", scale.cell)}>
            <PlayerTile
              player={p}
              scale={scale}
              // Only yours does anything. Every other card on this grid is
              // inert, which is also what keeps the one tap unambiguous.
              onSelect={p.id === meId && onSelectMe ? onSelectMe : undefined}
              className={verdictCard(verdict ?? null, verdictOpen, p.id)}
            />
            <VerdictFace
              verdict={verdict}
              open={verdictOpen}
              playerId={p.id}
            />
          </div>
        ))}
      </PlayerGrid>
    </div>
  );
}
