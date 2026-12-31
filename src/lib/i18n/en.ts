/**
 * The English dictionary, and the shape every other locale must match.
 *
 * `Dictionary` is `typeof en`, so a missing or misspelled key in another locale
 * is a type error rather than a blank label discovered mid-game. Add a string
 * here first, then to every file in this directory.
 *
 * Conventions:
 *
 *   - Values are plain strings, or functions when something gets interpolated.
 *     No `{{placeholder}}` templating: a function gives the translator the
 *     arguments with names and types, and lets a language reorder or inflect
 *     around them, which a positional template cannot.
 *   - Nothing here reads React state. The dictionary is data, and the view
 *     decides which branch to render — so game rules stay in the components
 *     (see `log` below, which is pieces rather than one `describe(entry)`).
 */

import {
  villagerCount,
  type ConfigProblem,
  type RoomConfig,
  type RoomTimers,
} from "@/lib/game/config";
import type { PlayerRole, Team } from "@/lib/game/roles";

export const en = {
  app: {
    name: "Mafia",
  },

  common: {
    cancel: "Cancel",
    save: "Save",
    back: "Back",
    loading: "Loading",
    host: "Host",
    /** Stands in for a nickname the client never received. */
    someone: "Someone",
  },

  language: {
    /** Section label in the profile drawer. */
    label: "Language",
    /** aria-label on the compact toggle. */
    aria: "Change language",
  },

  entry: {
    nameLabel: "Your name",
    namePlaceholder: "What the table calls you",
    codeLabel: "Room code",
    codePlaceholder: "ABC234",
    create: "Create Room",
    join: "Join Room",
    codeLength: "Room codes are six characters",
  },

  config: {
    title: "Room Settings",
    createHint: "You can change these any time before the game starts.",
    lobbyHint: "Changing the player count re-presets the roles.",

    players: "Players",
    seatedHint: (seated: number) => `${seated} already seated`,
    rangeHint: (min: number, max: number) => `${min}–${max} at the table`,

    mafia: "Mafia",
    officers: "Officers",
    doctors: "Doctors",
    villagers: "Villagers",

    timers: "Timers",
    timerLabels: {
      role_reveal: "Role reveal",
      night: "Night",
      day_discussion: "Discussion",
      day_vote: "Voting",
      day_result: "Result",
    } satisfies Record<keyof RoomTimers, string>,
    /** Stepper hint under a timer. */
    seconds: (n: number) => `${n}s`,

    revealOnDeath: "Reveal role on death",
    secretBallot: "Secret ballot",
    consensusReveal: "Villager consensus reveal",
    doctorRepeat: "Doctor may repeat a target",

    /** "8 players — 2 Mafia, 1 Officer, 1 Doctor, 4 Villagers" */
    describe: (config: RoomConfig) => {
      const { mafia, officer, doctor } = config.roles;
      const villagers = villagerCount(config);
      const parts = [
        `${mafia} Mafia`,
        officer > 0 ? `${officer} Officer${officer > 1 ? "s" : ""}` : null,
        doctor > 0 ? `${doctor} Doctor${doctor > 1 ? "s" : ""}` : null,
        `${villagers} Villager${villagers === 1 ? "" : "s"}`,
      ].filter(Boolean);
      return `${config.total_players} players — ${parts.join(", ")}`;
    },

    problem: (problem: ConfigProblem): string => {
      switch (problem.code) {
        case "player_range":
          return `Player count must be between ${problem.min} and ${problem.max}`;
        case "needs_mafia":
          return "The game needs at least one mafia";
        case "negative_roles":
          return "Role counts cannot be negative";
        case "mafia_majority":
          return "Mafia must be fewer than half the players";
        case "max_officers":
          return `At most ${problem.max} officers`;
        case "max_doctors":
          return `At most ${problem.max} doctors`;
        case "needs_villager":
          return "The game needs at least one villager";
      }
    },
  },

  lobby: {
    roomCode: "Room code",
    copyCode: "Copy room code",
    copyFailed: "Could not copy",
    copyLink: "Copy invite link",
    linkCopied: "Link copied",
    playerCount: (seated: number, total: number) =>
      `Players ${seated}/${total}`,
    readyCount: (ready: number) => `${ready} ready`,
    emptySeat: "empty",
    bot: "Bot",
    addBot: "Add bot",
    removeBot: "Remove bot",
    /** Given out in order, skipping any already at the table. */
    botNames: [
      "Sal", "Rosa", "Nico", "Ida", "Bruno", "Vera", "Otto", "Lena",
      "Gus", "Mira", "Dov", "Esme", "Hank", "Ruth",
    ],
    ready: "I'm ready",
    notReady: "Not ready",
    start: "Start Game",
    waitingForSeats: (missing: number) => `Waiting for ${missing} more`,
    waitingForReady: (unready: number) =>
      `Waiting for ${unready} to be ready`,
    settings: "Room settings",
    leave: "Leave room",
    notInRoom: "You are not in that room",
  },

  profile: {
    title: "Your Profile",
    hint: "Nobody can take an avatar someone else is already using.",
    name: "Name",
    avatar: "Avatar",
    avatarLabel: (id: number) => `Avatar ${id}`,
    avatarTaken: (nickname: string) => `Taken by ${nickname}`,
  },

  roles: {
    mafia: { label: "Mafia", nightPrompt: "Choose tonight's victim." },
    officer: {
      label: "Officer",
      nightPrompt: "Choose someone to investigate.",
    },
    doctor: { label: "Doctor", nightPrompt: "Choose someone to protect." },
    villager: {
      label: "Villager",
      nightPrompt: "Choose someone you suspect.",
    },
  } satisfies Record<PlayerRole, { label: string; nightPrompt: string }>,

  teams: {
    town: "The Town",
    mafia: "The Mafia",
  } satisfies Record<Team, string>,

  phases: {
    lobby: () => "Lobby",
    role_reveal: () => "Your Role",
    night: (day: number) => `Night ${day}`,
    day_discussion: (day: number) => `Day ${day}`,
    day_vote: (day: number) => `Day ${day} — Vote`,
    day_result: (day: number) => `Day ${day} — Verdict`,
    ended: () => "Game Over",
  },

  card: {
    holdToReveal: "Hold to reveal",
    revealed: "Revealed",
    withYou: "With you",
    /** Joins the mafia teammate names. */
    teamSeparator: " · ",
  },

  play: {
    timeRemaining: "Time remaining",
    /** Same clock, held still by the host. */
    timeRemainingPaused: "Time remaining, paused",
    /**
     * Shown to the dead, at night and at the vote. One string for both, because
     * it is the same four words on both screens — a spectator is told they are
     * out, and nothing else.
     */
    youAreOut: "You are out.",
  },

  /**
   * The moment of being killed, full screen, once — then the screen stays grey
   * for the rest of the game. src/components/game/death-curtain.tsx.
   */
  death: {
    title: "You're dead",
    byNight: "They came for you in the night.",
    byVote: "The town voted you out.",
    /** Out, but the log has not said how — a reload before it arrives. */
    unknown: "You are out of the game.",
    rule: "Stay at the table. Watch, and say nothing — not a word, not a look.",
    /** Puts the curtain away. The game carries on underneath it, in grey. */
    watch: "Watch the rest",
  },

  /** The petition that ends the discussion early. Day only. */
  voteCall: {
    call: "Call the vote",
    called: "You called the vote",
  },

  /** A pressed button, so the label names the thing and not the action. */
  sound: {
    label: "Sound",
  },

  pause: {
    /** The host's control at the foot of every in-game screen. */
    action: "Pause game",
    paused: "Paused",
    stoppedByYou: "You stopped the clock.",
    stoppedBy: (host: string) => `${host} stopped the clock.`,
    /** Used where the host is not in the player list. Opens a sentence. */
    theHost: "The host",
    /** aria-label on the counter showing how long the pause has run. */
    elapsed: "Paused for",
    resume: "Resume",
    waiting: "Waiting for them to start it again.",
    /** Why an abandoned pause is not a dead room. See pause_cap() in SQL. */
    cap: (minutes: number) =>
      `The clock keeps its time. After ${minutes} minutes the game carries on by itself.`,
  },

  night: {
    chooseAPlayer: "Choose a player",
    chosen: "Chosen",
    tapToChoose: "Tap to choose",
    previousPlayer: "Previous player",
    nextPlayer: "Next player",
  },

  vote: {
    abstain: "Abstain",
  },

  morning: {
    didNotInvestigate: "You didn't look into anyone.",
    isMafia: (target: string) => `${target} is mafia.`,
    isNotMafia: (target: string) => `${target} is not mafia.`,
    protectedNobody: "You watched over nobody.",
    protectedSaved: (target: string) =>
      `They came for ${target}. You were there. ${target} lives.`,
    protectedQuiet: (target: string) =>
      `You sat with ${target} all night. Nobody came.`,
    mafiaNoAgreement: "No agreement was reached. Nobody was touched.",
    mafiaBlocked: (target: string) =>
      `You went for ${target}. Someone got there first — they survived.`,
    mafiaKilled: (target: string) => `${target} is dead.`,
    sleptFallback: "You slept, more or less.",
  },

  /**
   * The officer's verdict, as it reads on the back of the investigated card.
   * One word each, and they must stay one word: the card is a third of a phone
   * wide and whatever goes here is read at a glance, upper case, in a
   * condensed face. A phrase would wrap or shrink to nothing.
   */
  verdict: {
    mafia: "Mafia",
    innocent: "Innocent",
  },

  reveal: {
    /** Screen-reader only — the reveal is otherwise pure motion. */
    srSurvived: (name: string) => `${name} was attacked and survived.`,
    srKilled: (name: string) => `${name} was killed.`,
    srLynched: (name: string) => `${name} was thrown down the well.`,
  },

  log: {
    empty: "Nothing has happened yet. That won't last.",

    headerNight: (day: number) => `Night ${day}`,
    headerConsensus: (day: number) => `Night ${day} — The town agreed`,
    headerDay: (day: number) => `Day ${day}`,
    headerFinal: "Final",

    nightProtected:
      "Someone was attacked and lived. The doctor earned their keep.",
    nightNobody: "Nobody died. Nobody will say why.",
    nightKilled: (who: string) => `${who} was killed.`,
    nightKilledAs: (who: string, role: string) =>
      `${who} was killed. They were the ${role}.`,

    consensusHasRole: (who: string) =>
      `Every villager named ${who}. ${who} is not a plain villager — there is a role behind that face. Which one, nobody can say.`,
    consensusPlain: (who: string) =>
      `Every villager named ${who}. ${who} is a plain villager, and nothing more.`,

    lynchTied: "The vote was tied. Nobody was put out.",
    lynchNoAgreement: "The town could not agree. Nobody was put out.",
    lynchOut: (who: string, votes: number) =>
      `${who} was voted out, ${votes} to spare.`,
    lynchOutAs: (who: string, votes: number, role: string) =>
      `${who} was voted out, ${votes} to spare. They were the ${role}.`,

    overMafia: "The mafia hold the town.",
    overTown: "The town is clean.",
  },

  end: {
    afterNights: (nights: number) => `After ${nights} nights`,
    over: "Over",
    win: (team: string) => `${team} win`,
    gameOver: "Game over",
    survived: "Survived",
    died: "Died",
    playAgain: "Play again",
    waitingForHost: "Waiting for the host to deal again.",
    backToStart: "Back to start",
  },

  stepper: {
    decrease: (label: string) => `Decrease ${label}`,
    increase: (label: string) => `Increase ${label}`,
  },

  errors: {
    generic: "Something went wrong",
    noSession:
      "Could not start a session. Is anonymous sign-in enabled in Supabase?",
  },
};

export type Dictionary = typeof en;
