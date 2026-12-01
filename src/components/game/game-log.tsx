"use client";

import { useT } from "@/lib/i18n/provider";
import type { Dictionary } from "@/lib/i18n/en";
import type { GameLogEntry } from "@/types/database";

/**
 * The shared public narrative — identical on every phone. This is what replaces
 * a human moderator reading out the night's events.
 *
 * The branching stays here rather than moving into the dictionary: which
 * sentence an entry deserves is a game rule, and a translator should be able to
 * reword any one line without having to understand `body.died` versus
 * `body.protected`. The dictionary supplies the sentences; this picks.
 */
export function GameLog({ logs }: { logs: GameLogEntry[] }) {
  const t = useT();
  const entries = logs.filter((l) => l.kind !== "game_started").reverse();

  if (entries.length === 0) {
    return <p className="text-bone-500 text-sm italic">{t.log.empty}</p>;
  }

  return (
    <ol className="space-y-2.5">
      {entries.map((entry) => (
        // Logical border and padding: the rule sits on the inline-start edge,
        // which is the right in Arabic.
        <li key={entry.id} className="border-ink-800 border-s-2 ps-3">
          <p className="text-bone-500 text-[10px] tracking-widest uppercase">
            {header(entry, t)}
          </p>
          <p className="text-bone-300 text-sm leading-snug">
            {describe(entry, t)}
          </p>
        </li>
      ))}
    </ol>
  );
}

function header(entry: GameLogEntry, t: Dictionary): string {
  switch (entry.kind) {
    case "night_result":
      return t.log.headerNight(entry.day_number);
    case "consensus_result":
      return t.log.headerConsensus(entry.day_number);
    case "lynch_result":
      return t.log.headerDay(entry.day_number);
    default:
      return t.log.headerFinal;
  }
}

function describe(entry: GameLogEntry, t: Dictionary): string {
  const { kind, body } = entry;

  if (kind === "night_result") {
    if (!body.died) {
      return body.protected ? t.log.nightProtected : t.log.nightNobody;
    }
    const who = body.nickname ?? t.common.someone;
    return body.role
      ? t.log.nightKilledAs(who, t.roles[body.role].label)
      : t.log.nightKilled(who);
  }

  // §3.2. Says whether they hold a role, never which one — so the "has a role"
  // line has to stay vague enough to cover mafia, officer and doctor alike in
  // every language, and the other is a hard mafia clear.
  if (kind === "consensus_result") {
    const who = body.nickname ?? t.common.someone;
    return body.has_role
      ? t.log.consensusHasRole(who)
      : t.log.consensusPlain(who);
  }

  if (kind === "lynch_result") {
    if (body.tied) {
      return t.log.lynchTied;
    }
    if (!body.died) {
      return t.log.lynchNoAgreement;
    }
    const who = body.nickname ?? t.common.someone;
    const count = body.votes ?? 0;
    return body.role
      ? t.log.lynchOutAs(who, count, t.roles[body.role].label)
      : t.log.lynchOut(who, count);
  }

  if (kind === "game_over") {
    return body.winner === "mafia" ? t.log.overMafia : t.log.overTown;
  }

  return "";
}
