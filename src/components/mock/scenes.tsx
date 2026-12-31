"use client";

import { useState } from "react";
import { EntryView } from "@/components/entry/entry-view";
import { RoomSettings } from "@/components/entry/room-settings";
import { LobbyView, type LobbyActions } from "@/components/lobby/lobby-view";
import { ProfileEditor } from "@/components/lobby/profile-editor";
import { LobbySettings } from "@/components/lobby/lobby-settings";
import { PlayView, type PlayActions, type PlayViewProps } from "@/components/game/play-view";
import { EndView, type EndActions } from "@/components/game/end-view";
import { RoleCard } from "@/components/game/role-card";
import { MorningCard } from "@/components/game/morning-card";
import { KILL_KINDS } from "@/components/game/kill-scene";
import { NightReveal } from "@/components/game/night-reveal";
import { GameLog } from "@/components/game/game-log";
import { Button } from "@/components/ui/button";
import { PhaseBanner } from "@/components/shared/phase-banner";
import { PlayerTile } from "@/components/shared/player-tile";
import { RoleEmblem } from "@/components/shared/role-emblem";
import { Stepper } from "@/components/shared/stepper";
import { ScreenLoader } from "@/components/shared/screen-loader";
import { defaultConfig } from "@/lib/game/config";
import { PHASES, type GamePhase } from "@/lib/game/phases";
import { ROLES, roleMeta, type PlayerRole } from "@/lib/game/roles";
import { useT } from "@/lib/i18n/provider";
import {
  INERT,
  LOGS_AFTER_LYNCH,
  LOGS_AFTER_NIGHT_1,
  LOGS_CONSENSUS_CLEAR,
  LOGS_CONSENSUS_HIT,
  LOGS_FULL_GAME,
  LOGS_NO_ATTACK,
  LOGS_PROTECTED,
  LOGS_TIED,
  mockAction,
  mockFinalRoles,
  mockInvestigation,
  mockPlayers,
  mockResult,
  mockRoom,
  mockTeam,
  mockVoteCalls,
  mockVotes,
  playerId,
  roleAt,
} from "@/lib/mock/fixtures";
import type {
  GameLogEntry,
  NightAction,
  Player,
  Vote,
} from "@/types/database";

export interface Scene {
  id: string;
  group: string;
  title: string;
  render: () => React.ReactNode;
}

const PLAYERS = mockPlayers();

const INERT_PLAY: PlayActions = {
  choose: INERT.noop,
  vote: INERT.noop,
  callVote: INERT.noop,
  setPaused: INERT.noop,
};

const INERT_LOBBY: LobbyActions = {
  toggleReady: INERT.noop,
  start: INERT.noop,
  leave: INERT.noop,
  addBot: INERT.noop,
  removeBot: INERT.noop,
  saveProfile: INERT.noop,
  saveConfig: INERT.noop,
};

const INERT_END: EndActions = { rematch: INERT.noop, exit: () => {} };

const INERT_ENTRY = { create: INERT.noop, join: INERT.noop };

/** PlayView with every prop defaulted, so a scene states only what it changes. */
function Play({
  seat,
  ...rest
}: { seat: number } & Partial<Omit<PlayViewProps, "me">>) {
  const players = rest.players ?? PLAYERS;
  const me = players.find((p) => p.seat_order === seat);
  if (!me) return <p className="text-destructive p-5">No seat {seat}</p>;

  return (
    <PlayView
      room={rest.room ?? mockRoom()}
      players={players}
      me={me}
      role={rest.role ?? roleAt(seat)}
      logs={rest.logs ?? []}
      votes={rest.votes ?? []}
      myAction={rest.myAction ?? null}
      myResult={rest.myResult ?? null}
      mafiaTeam={rest.mafiaTeam ?? []}
      voteCalls={rest.voteCalls ?? []}
      remaining={rest.remaining ?? 28}
      pausedFor={rest.pausedFor ?? null}
      actions={rest.actions ?? INERT_PLAY}
    />
  );
}

/** Night where tapping a tile really moves the selection ring. */
function LiveNight({ seat, ...rest }: { seat: number } & Partial<PlayViewProps>) {
  const [action, setAction] = useState<NightAction | null>(null);
  return (
    <Play
      seat={seat}
      myAction={action}
      actions={{
        ...INERT_PLAY,
        choose: async (t: Player) => setAction(mockAction(seat, t.seat_order)),
      }}
      {...rest}
    />
  );
}

/** Vote where casting really updates the tally badges. */
function LiveVote({
  seat,
  secretBallot = false,
  dead = [],
}: {
  seat: number;
  secretBallot?: boolean;
  dead?: number[];
}) {
  const [votes, setVotes] = useState<Vote[]>(() =>
    mockVotes([
      [2, 1],
      [5, 1],
      [7, 3],
      [6, null],
    ]),
  );

  // No wall clock, even in a handler: these fixtures stay reproducible, and
  // nothing in the gallery reads a timestamp. See FIXED_NOW in fixtures.ts.
  async function onVote(targetId: string | null) {
    setVotes((prev) => [
      ...prev.filter((v) => v.voter_player_id !== playerId(seat)),
      {
        ...mockVotes([[seat, null]])[0],
        id: `v-own-${seat}`,
        target_player_id: targetId,
      },
    ]);
  }

  return (
    <Play
      seat={seat}
      players={mockPlayers({ dead })}
      room={mockRoom({
        phase: "day_vote",
        remaining: 44,
        config: { secret_ballot: secretBallot },
      })}
      votes={votes}
      logs={LOGS_AFTER_NIGHT_1}
      actions={{ ...INERT_PLAY, vote: onVote }}
    />
  );
}

/** Discussion where the call-the-vote tally really moves. */
function LiveVoteCall() {
  const [calls, setCalls] = useState(() => mockVoteCalls([2, 5]));
  const mine = calls.some((c) => c.player_id === playerId(0));

  return (
    <Play
      seat={0}
      players={mockPlayers({ dead: [6] })}
      room={mockRoom({ phase: "day_discussion", day: 1, remaining: 96 })}
      remaining={96}
      logs={LOGS_AFTER_NIGHT_1}
      voteCalls={calls}
      myResult={mockResult("quiet", { text: "You slept, more or less." })}
      actions={{
        ...INERT_PLAY,
        callVote: async () =>
          setCalls((prev) =>
            mine
              ? prev.filter((c) => c.player_id !== playerId(0))
              : [...prev, ...mockVoteCalls([0])],
          ),
      }}
    />
  );
}

/**
 * Your own death, played for real.
 *
 * The death curtain fires on the transition from alive to dead and on nothing
 * else, so a fixture of a dead player cannot show it — this flips `is_alive`
 * the way a Realtime update does, and the log arrives with it.
 *
 * The trigger sits outside the screen and above the curtain so the scene can be
 * replayed without dismissing anything, and so it does not itself go grey.
 */
function LiveDeath({
  seat,
  phase,
  remaining,
  logs,
  /** Seats already dead before this one. Keeps the grid honest about the log. */
  alsoDead = [],
}: {
  seat: number;
  phase: "day_discussion" | "day_result";
  remaining: number;
  logs: GameLogEntry[];
  alsoDead?: number[];
}) {
  const [dead, setDead] = useState(false);

  return (
    <>
      <Play
        seat={seat}
        players={mockPlayers({ dead: dead ? [...alsoDead, seat] : alsoDead })}
        room={mockRoom({ phase, day: 1, remaining })}
        remaining={remaining}
        logs={dead ? logs : []}
      />

      <div className="fixed inset-x-0 bottom-3 z-60 flex justify-center">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setDead((d) => !d)}
        >
          {dead ? "Put them back on their feet" : "Kill this player"}
        </Button>
      </div>
    </>
  );
}

/** Plain centred column, for the component-level scenes. */
function Pieces({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex w-full flex-1 flex-col gap-4 px-5 py-8">
      <p className="text-bone-500 text-xs tracking-widest uppercase">{title}</p>
      {children}
    </main>
  );
}

/**
 * A role's name, from the dictionary.
 *
 * A component rather than a `t.roles[role].label` inline in a `render()`:
 * those run during the gallery's own render, so a hook called from one would
 * join the gallery's hook list and its order would change with the selected
 * scene. A component has its own.
 */
function RoleLabel({ role }: { role: PlayerRole }) {
  return useT().roles[role].label;
}

const ALL_ROLES: PlayerRole[] = ["mafia", "officer", "doctor", "villager"];
const ALL_PHASES = Object.keys(PHASES) as GamePhase[];

export const SCENES: Scene[] = [
  // --- Entry ---------------------------------------------------------------
  {
    id: "entry-empty",
    group: "Entry",
    title: "Nothing entered",
    render: () => <EntryView actions={INERT_ENTRY} />,
  },
  {
    id: "entry-named",
    group: "Entry",
    title: "Name entered",
    render: () => <EntryView actions={INERT_ENTRY} initialNickname="Vince" />,
  },
  {
    id: "entry-join-partial",
    group: "Entry",
    title: "Join — partial code",
    render: () => (
      <EntryView
        actions={INERT_ENTRY}
        initialNickname="Vince"
        initialMode="joining"
        initialCode="KPZ"
      />
    ),
  },
  {
    id: "entry-join-full",
    group: "Entry",
    title: "Join — full code",
    render: () => (
      <EntryView
        actions={INERT_ENTRY}
        initialNickname="Vince"
        initialMode="joining"
        initialCode="KPZ472"
      />
    ),
  },
  {
    id: "settings-create",
    group: "Entry",
    title: "Room settings — defaults",
    render: () => (
      <RoomSettings
        open
        onOpenChange={() => {}}
        onCreate={() => {}}
        busy={false}
      />
    ),
  },
  {
    id: "settings-invalid",
    group: "Entry",
    title: "Room settings — invalid",
    render: () => (
      <RoomSettings
        open
        onOpenChange={() => {}}
        onCreate={() => {}}
        busy={false}
        initialConfig={{
          ...defaultConfig(5),
          roles: { mafia: 2, officer: 2, doctor: 2 },
        }}
      />
    ),
  },

  // --- Lobby ---------------------------------------------------------------
  {
    id: "lobby-alone",
    group: "Lobby",
    title: "Host alone",
    render: () => (
      <LobbyView
        room={mockRoom({ phase: "lobby", day: 0, remaining: null })}
        players={mockPlayers({ count: 1, ready: [] })}
        me={mockPlayers({ count: 1, ready: [] })[0]}
        actions={INERT_LOBBY}
      />
    ),
  },
  {
    id: "lobby-filling",
    group: "Lobby",
    title: "Filling up",
    render: () => {
      const players = mockPlayers({ count: 5, ready: [0, 2, 3] });
      return (
        <LobbyView
          room={mockRoom({
            phase: "lobby",
            day: 0,
            remaining: null,
            config: defaultConfig(5),
          })}
          players={players}
          me={players[0]}
          actions={INERT_LOBBY}
        />
      );
    },
  },
  {
    id: "lobby-ready",
    group: "Lobby",
    title: "Full — start enabled",
    render: () => (
      <LobbyView
        room={mockRoom({ phase: "lobby", day: 0, remaining: null })}
        players={PLAYERS}
        me={PLAYERS[0]}
        actions={INERT_LOBBY}
      />
    ),
  },
  {
    id: "lobby-bots",
    group: "Lobby",
    title: "Host with bots",
    render: () => {
      const players = mockPlayers({ count: 5, ready: [2, 3, 4], bots: [2, 3, 4] });
      return (
        <LobbyView
          room={mockRoom({ phase: "lobby", day: 0, remaining: null })}
          players={players}
          me={players[0]}
          actions={INERT_LOBBY}
        />
      );
    },
  },
  {
    id: "lobby-guest",
    group: "Lobby",
    title: "Guest view",
    render: () => {
      const players = mockPlayers({ ready: [0, 1, 3, 5] });
      return (
        <LobbyView
          room={mockRoom({ phase: "lobby", day: 0, remaining: null })}
          players={players}
          me={players[2]}
          actions={INERT_LOBBY}
        />
      );
    },
  },
  {
    id: "lobby-profile",
    group: "Lobby",
    title: "Profile editor",
    render: () => (
      <ProfileEditor
        open
        onOpenChange={() => {}}
        me={PLAYERS[0]}
        players={PLAYERS}
        onSave={INERT.noop}
      />
    ),
  },
  {
    id: "lobby-settings",
    group: "Lobby",
    title: "Host settings in lobby",
    render: () => (
      <LobbySettings
        open
        onOpenChange={() => {}}
        config={defaultConfig(8)}
        seated={8}
        onSave={INERT.noop}
      />
    ),
  },

  // --- Role reveal ---------------------------------------------------------
  {
    id: "reveal-screen",
    group: "Role reveal",
    title: "Role reveal phase",
    render: () => (
      <Play
        seat={0}
        room={mockRoom({ phase: "role_reveal", day: 0, remaining: 12 })}
        remaining={12}
      />
    ),
  },
  {
    id: "reveal-mafia",
    group: "Role reveal",
    title: "Mafia card",
    render: () => (
      <Play
        seat={1}
        room={mockRoom({ phase: "role_reveal", day: 0, remaining: 12 })}
        remaining={12}
        mafiaTeam={mockTeam([1, 4])}
      />
    ),
  },
  {
    id: "reveal-all-cards",
    group: "Role reveal",
    title: "All four faces",
    render: () => (
      <Pieces title="Role cards">
        {ALL_ROLES.map((role) => (
          <div key={role} className="space-y-1">
            <p className="text-bone-500 text-[10px] tracking-widest uppercase">
              <RoleLabel role={role} /> — {roleMeta(role).team}
            </p>
            <RoleCard
              role={role}
              mafiaTeam={role === "mafia" ? mockTeam([1, 4]) : undefined}
            />
          </div>
        ))}
      </Pieces>
    ),
  },
  {
    id: "reveal-compact",
    group: "Role reveal",
    title: "Compact card",
    render: () => (
      <Pieces title="Compact role cards">
        {ALL_ROLES.map((role) => (
          <RoleCard
            key={role}
            role={role}
            mafiaTeam={role === "mafia" ? mockTeam([1, 4]) : undefined}
            compact
          />
        ))}
      </Pieces>
    ),
  },

  // --- Night ---------------------------------------------------------------
  {
    id: "night-villager",
    group: "Night",
    title: "Villager",
    render: () => (
      <LiveNight
        seat={2}
        room={mockRoom({ phase: "night", day: 1, remaining: 31 })}
        remaining={31}
      />
    ),
  },
  {
    id: "night-officer",
    group: "Night",
    title: "Officer",
    render: () => (
      <LiveNight
        seat={0}
        room={mockRoom({ phase: "night", day: 1, remaining: 31 })}
        remaining={31}
      />
    ),
  },
  {
    id: "night-doctor",
    group: "Night",
    title: "Doctor",
    render: () => (
      <LiveNight
        seat={3}
        room={mockRoom({ phase: "night", day: 2, remaining: 31 })}
        remaining={31}
      />
    ),
  },
  {
    id: "night-doctor-refused",
    group: "Night",
    title: "Doctor — refused",
    render: () => (
      <Play
        seat={3}
        room={mockRoom({ phase: "night", day: 2, remaining: 31 })}
        remaining={31}
        actions={{ ...INERT_PLAY, choose: INERT.reject }}
      />
    ),
  },
  {
    id: "night-mafia",
    group: "Night",
    title: "Mafia",
    render: () => (
      <LiveNight
        seat={1}
        room={mockRoom({ phase: "night", day: 1, remaining: 31 })}
        remaining={31}
        mafiaTeam={mockTeam([1, 4])}
      />
    ),
  },
  {
    id: "night-mafia-empty",
    group: "Night",
    title: "Mafia — nobody picked yet",
    render: () => (
      <LiveNight
        seat={1}
        room={mockRoom({ phase: "night", day: 1, remaining: 42 })}
        remaining={42}
        mafiaTeam={mockTeam([1, 4])}
      />
    ),
  },
  {
    id: "night-chosen",
    group: "Night",
    title: "Selection made",
    render: () => (
      <Play
        seat={2}
        room={mockRoom({ phase: "night", day: 1, remaining: 9 })}
        remaining={9}
        myAction={mockAction(2, 4)}
      />
    ),
  },
  {
    id: "night-dead",
    group: "Night",
    title: "Dead player",
    render: () => (
      <Play
        seat={6}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "night", day: 2, remaining: 31 })}
        remaining={31}
        logs={LOGS_AFTER_NIGHT_1}
      />
    ),
  },

  // --- Ways to die ----------------------------------------------------------
  // One each, to be played with the gallery's reveal button. In a game the room
  // and the day pick which (killFor in kill-scene.tsx).
  ...KILL_KINDS.flatMap((kill): Scene[] =>
    (["killed", "saved"] as const).map((outcome) => ({
      id: `kill-${kill}-${outcome}`,
      group: "Ways to die",
      title: `${kill}, ${outcome}`,
      render: () => (
        <main className="flex w-full flex-1 flex-col px-5 py-6">
          <NightReveal
            players={mockPlayers({ dead: outcome === "killed" ? [6] : [] })}
            targetId={playerId(6)}
            outcome={outcome}
            kill={kill}
            className="flex-1"
          />
        </main>
      ),
    })),
  ),

  // --- Morning -------------------------------------------------------------
  {
    id: "morning-officer",
    group: "Morning",
    title: "Discussion — officer",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_AFTER_NIGHT_1}
        myResult={mockInvestigation(1)}
      />
    ),
  },
  {
    // Rosa is mafia, so her card turns over on arrival and reads MAFIA in red
    // for five seconds. Nobody was attacked on this night, which is the branch
    // where the grid is up straight away and there is no reveal to wait for.
    // For the other branch see "Discussion — officer": the turn waits there
    // until the reveal has played, so in /mock it arrives with the grid, and
    // again after the Play button.
    id: "morning-verdict-mafia",
    group: "Morning",
    title: "Officer verdict — mafia",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_NO_ATTACK}
        myResult={mockInvestigation(1)}
      />
    ),
  },
  {
    // Nico is a villager: INNOCENT in green, same five seconds, same place.
    id: "morning-verdict-clear",
    group: "Morning",
    title: "Officer verdict — not mafia",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_NO_ATTACK}
        myResult={mockInvestigation(2)}
      />
    ),
  },
  {
    id: "morning-guest",
    group: "Morning",
    title: "Discussion — not host",
    render: () => (
      <Play
        seat={2}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_AFTER_NIGHT_1}
        myResult={mockResult("quiet", {
          text: "You heard a door, late. It was probably nothing.",
        })}
      />
    ),
  },
  {
    id: "morning-cards",
    group: "Morning",
    title: "All card variants",
    render: () => (
      <Pieces title="Last night">
        {[
          ["Officer — mafia", mockInvestigation(1)],
          ["Officer — not mafia", mockInvestigation(2)],
          ["Officer — abstained", mockResult("investigation", { acted: false })],
          ["Doctor — saved them", mockResult("protection", { acted: true, target: "Vera", saved: true })],
          ["Doctor — quiet night", mockResult("protection", { acted: true, target: "Lena", saved: false })],
          ["Mafia — killed", mockResult("mafia_night", { outcome: "killed", target: "Otto" })],
          ["Mafia — blocked", mockResult("mafia_night", { outcome: "saved", target: "Vera" })],
          ["Mafia — no agreement", mockResult("mafia_night", { outcome: "none" })],
          ["Villager — flavour", mockResult("quiet", { text: "You slept badly. Everyone did." })],
        ].map(([label, result]) => (
          <div key={label as string} className="space-y-1">
            <p className="text-bone-500 text-[10px] tracking-widest uppercase">
              {label as string}
            </p>
            <MorningCard result={result as ReturnType<typeof mockResult>} />
          </div>
        ))}
      </Pieces>
    ),
  },
  {
    id: "reveal-killed",
    group: "Morning",
    title: "Night reveal — killed",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_AFTER_NIGHT_1}
        myResult={mockInvestigation(1)}
      />
    ),
  },
  {
    id: "reveal-saved",
    group: "Morning",
    title: "Night reveal — saved",
    render: () => (
      <Play
        seat={3}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_PROTECTED}
        myResult={mockResult("protection", {
          acted: true,
          target: "Vera",
          saved: true,
        })}
      />
    ),
  },
  {
    id: "reveal-none",
    group: "Morning",
    title: "Night reveal — no attack",
    render: () => (
      <Play
        seat={2}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_NO_ATTACK}
        myResult={mockResult("quiet", { text: "You slept, more or less." })}
      />
    ),
  },
  {
    id: "morning-call-vote",
    group: "Morning",
    title: "Call the vote",
    render: () => <LiveVoteCall />,
  },
  {
    id: "morning-call-vote-mine",
    group: "Morning",
    title: "Call the vote — one short",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 96 })}
        remaining={96}
        logs={LOGS_AFTER_NIGHT_1}
        voteCalls={mockVoteCalls([0, 2, 5])}
        myResult={mockResult("quiet", { text: "You slept, more or less." })}
      />
    ),
  },
  {
    id: "morning-consensus",
    group: "Morning",
    title: "Villager consensus (§3.2)",
    render: () => (
      <Play
        seat={2}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_CONSENSUS_HIT}
        myResult={mockResult("quiet", {
          text: "You slept badly. Everyone did.",
        })}
      />
    ),
  },
  {
    id: "morning-consensus-clear",
    group: "Morning",
    title: "Consensus — plain villager",
    render: () => (
      <Play
        seat={2}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_CONSENSUS_CLEAR}
        myResult={mockResult("quiet", {
          text: "You slept badly. Everyone did.",
        })}
      />
    ),
  },
  {
    id: "morning-protected",
    group: "Morning",
    title: "Nobody died",
    render: () => (
      <Play
        seat={3}
        room={mockRoom({ phase: "day_discussion", day: 1, remaining: 152 })}
        remaining={152}
        logs={LOGS_PROTECTED}
        myResult={mockResult("protection", {
          acted: true,
          target: "Vera",
          saved: true,
        })}
      />
    ),
  },

  // --- Vote ----------------------------------------------------------------
  {
    id: "vote-fresh",
    group: "Vote",
    title: "Open, with a tally running",
    render: () => <LiveVote seat={0} dead={[6]} />,
  },
  {
    id: "vote-mine-cast",
    group: "Vote",
    title: "My vote cast",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_vote", day: 1, remaining: 23 })}
        remaining={23}
        logs={LOGS_AFTER_NIGHT_1}
        votes={mockVotes([
          [0, 1],
          [2, 1],
          [5, 1],
          [7, 3],
          [3, null],
        ])}
      />
    ),
  },
  {
    id: "vote-abstained",
    group: "Vote",
    title: "Abstained",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_vote", day: 1, remaining: 18 })}
        remaining={18}
        logs={LOGS_AFTER_NIGHT_1}
        votes={mockVotes([
          [0, null],
          [2, 1],
          [5, 3],
          [7, null],
        ])}
      />
    ),
  },
  {
    id: "vote-secret",
    group: "Vote",
    title: "Secret ballot",
    render: () => <LiveVote seat={0} dead={[6]} secretBallot />,
  },
  {
    id: "vote-urgent",
    group: "Vote",
    title: "Last ten seconds",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_vote", day: 1, remaining: 7 })}
        remaining={7}
        logs={LOGS_AFTER_NIGHT_1}
        votes={mockVotes([
          [0, 1],
          [2, 1],
          [5, 1],
        ])}
      />
    ),
  },
  {
    id: "vote-dead",
    group: "Vote",
    title: "Dead player",
    render: () => (
      <Play
        seat={6}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_vote", day: 1, remaining: 23 })}
        remaining={23}
        logs={LOGS_AFTER_NIGHT_1}
        votes={mockVotes([
          [2, 1],
          [5, 1],
          [7, 3],
        ])}
      />
    ),
  },

  // --- Verdict -------------------------------------------------------------
  {
    id: "verdict-lynch",
    group: "Verdict",
    title: "Voted out",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6, 1] })}
        room={mockRoom({ phase: "day_result", day: 1, remaining: 11 })}
        remaining={11}
        logs={LOGS_AFTER_LYNCH}
      />
    ),
  },
  {
    id: "verdict-tie",
    group: "Verdict",
    title: "Tied — nobody out",
    render: () => (
      <Play
        seat={0}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({ phase: "day_result", day: 1, remaining: 11 })}
        remaining={11}
        logs={LOGS_TIED}
      />
    ),
  },

  // --- Out -----------------------------------------------------------------
  // Dying, and then being dead. The curtain fires on the transition only, so
  // both scenes here are live — see LiveDeath. Every other dead-player scene in
  // this gallery (night-dead, vote-dead) is the standing grey with no curtain,
  // which is what a reload mid-game looks like.
  {
    id: "death-night",
    group: "Out",
    title: "Killed in the night",
    render: () => (
      <LiveDeath
        seat={6}
        phase="day_discussion"
        remaining={96}
        logs={LOGS_AFTER_NIGHT_1}
      />
    ),
  },
  {
    id: "death-vote",
    group: "Out",
    title: "Voted out",
    render: () => (
      <LiveDeath
        seat={1}
        phase="day_result"
        remaining={11}
        logs={LOGS_AFTER_LYNCH}
        alsoDead={[6]}
      />
    ),
  },

  // --- Paused --------------------------------------------------------------
  // The three cases worth looking at: the host who did it, the table waiting
  // on them, and a pause that has run long enough to look abandoned. The night
  // one matters most — it is the screen that has to prove the night panel is
  // really gone rather than dimmed.
  {
    id: "paused-night-host",
    group: "Paused",
    title: "Night — host",
    render: () => (
      <Play
        seat={0}
        room={mockRoom({ phase: "night", day: 1, remaining: 31, paused: true })}
        remaining={31}
        pausedFor={34}
      />
    ),
  },
  {
    id: "paused-night-player",
    group: "Paused",
    title: "Night — player",
    render: () => (
      <Play
        seat={2}
        room={mockRoom({ phase: "night", day: 1, remaining: 31, paused: true })}
        remaining={31}
        pausedFor={34}
      />
    ),
  },
  {
    id: "paused-discussion-long",
    group: "Paused",
    title: "Discussion — eight minutes in",
    render: () => (
      <Play
        seat={3}
        players={mockPlayers({ dead: [6] })}
        room={mockRoom({
          phase: "day_discussion",
          day: 1,
          remaining: 96,
          paused: true,
        })}
        remaining={96}
        pausedFor={8 * 60 + 12}
        logs={LOGS_AFTER_NIGHT_1}
      />
    ),
  },

  // --- Endgame -------------------------------------------------------------
  {
    id: "end-town",
    group: "Endgame",
    title: "Town wins",
    render: () => {
      const players = mockPlayers({ dead: [6, 1, 3, 4] });
      return (
        <EndView
          room={mockRoom({ phase: "ended", day: 2, winner: "town", remaining: null })}
          players={players}
          logs={LOGS_FULL_GAME}
          finalRoles={mockFinalRoles()}
          me={players[0]}
          actions={INERT_END}
        />
      );
    },
  },
  {
    id: "end-mafia",
    group: "Endgame",
    title: "Mafia win — guest",
    render: () => {
      const players = mockPlayers({ dead: [0, 2, 3, 6, 7] });
      return (
        <EndView
          room={mockRoom({ phase: "ended", day: 3, winner: "mafia", remaining: null })}
          players={players}
          logs={LOGS_FULL_GAME}
          finalRoles={mockFinalRoles()}
          me={players[2]}
          actions={INERT_END}
        />
      );
    },
  },

  // --- Pieces --------------------------------------------------------------
  {
    id: "pieces-banner",
    group: "Pieces",
    title: "Phase banners",
    render: () => (
      <Pieces title="Phase banner">
        {ALL_PHASES.map((phase) => (
          <PhaseBanner
            key={phase}
            phase={phase}
            day={2}
            remaining={phase === "lobby" || phase === "ended" ? null : 34}
            total={60}
          />
        ))}
        <PhaseBanner phase="day_vote" day={2} remaining={6} total={60} />
      </Pieces>
    ),
  },
  {
    id: "pieces-tiles",
    group: "Pieces",
    title: "Player tiles",
    render: () => (
      <Pieces title="Player tile states">
        <div className="grid grid-cols-3 gap-2">
          <PlayerTile player={PLAYERS[0]} />
          <PlayerTile player={PLAYERS[1]} selected />
          <PlayerTile player={PLAYERS[2]} onSelect={() => {}} />
          <PlayerTile player={PLAYERS[3]} onSelect={() => {}} disabled />
          <PlayerTile player={PLAYERS[4]} caption="Host" />
          <PlayerTile
            player={PLAYERS[5]}
            marker={
              <span className="bg-brass-500 text-primary-foreground font-display flex h-9 min-w-8 items-center justify-center rounded-ee-sm px-2 text-xl font-semibold">
                3
              </span>
            }
          />
          <PlayerTile player={mockPlayers({ dead: [6] })[6]} />
          <PlayerTile
            player={mockPlayers({ dead: [7] })[7]}
            caption="Villager"
          />
        </div>
        <p className="text-bone-500 text-xs">
          Bottom row: dead. Grayscale at 40%, name struck through. Avatar 17 has
          art; seat 8 falls back to initials.
        </p>
      </Pieces>
    ),
  },
  {
    id: "pieces-emblems",
    group: "Pieces",
    title: "Role emblems",
    render: () => (
      <Pieces title="Role emblems">
        <div className="grid grid-cols-2 gap-4">
          {ALL_ROLES.map((role) => (
            <div
              key={role}
              className="border-ink-700 bg-ink-900 flex flex-col items-center gap-2 rounded-xl border p-4"
            >
              <RoleEmblem
                role={role}
                className="size-16"
                style={{ color: ROLES[role].color }}
              />
              <span
                className="font-display text-sm tracking-widest uppercase"
                style={{ color: ROLES[role].color }}
              >
                <RoleLabel role={role} />
              </span>
            </div>
          ))}
        </div>
      </Pieces>
    ),
  },
  {
    id: "pieces-log",
    group: "Pieces",
    title: "Game log",
    render: () => (
      <Pieces title="Game log">
        <GameLog logs={LOGS_FULL_GAME} />
        <p className="text-bone-500 mt-6 text-[10px] tracking-widest uppercase">
          Empty
        </p>
        <GameLog logs={[]} />
      </Pieces>
    ),
  },
  {
    id: "pieces-stepper",
    group: "Pieces",
    title: "Stepper",
    render: () => <StepperDemo />,
  },
  {
    id: "pieces-loader",
    group: "Pieces",
    title: "Screen loader",
    render: () => <ScreenLoader />,
  },
];

function StepperDemo() {
  const [a, setA] = useState(8);
  const [b, setB] = useState(45);
  return (
    <Pieces title="Stepper">
      <Stepper
        label="Players"
        hint="5–15 at the table"
        value={a}
        min={5}
        max={15}
        onChange={setA}
      />
      <Stepper
        label="Night"
        hint={`${b}s`}
        value={b}
        min={15}
        max={180}
        step={15}
        onChange={setB}
      />
      <Stepper label="At minimum" value={5} min={5} max={15} onChange={() => {}} />
      <Stepper label="At maximum" value={15} min={5} max={15} onChange={() => {}} />
      <Stepper
        label="Disabled"
        value={1}
        min={0}
        max={2}
        onChange={() => {}}
        disabled
      />
    </Pieces>
  );
}

export const GROUPS = [...new Set(SCENES.map((s) => s.group))];
