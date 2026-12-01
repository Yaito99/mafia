"use client";

import type { Dictionary } from "@/lib/i18n/en";
import { useLocale, useT } from "@/lib/i18n/provider";
import { translateServerMessage } from "@/lib/i18n/server-messages";
import type { Locale } from "@/lib/i18n/locales";
import type { PrivateResult } from "@/types/database";

/**
 * "Last night" card.
 *
 * EVERY living player gets exactly one of these every morning, whatever their
 * role, and every one of them occupies the same box in the same place at the
 * same size. The officer's carries an investigation result; the villager's
 * carries a line of atmosphere and nothing else. docs/GAME_DESIGN.md §2.7
 * rule 7.
 *
 * No longer behind press-and-hold: the text is simply on screen. That trades
 * away the minimal-exposure half of rule 6 — an officer's "Rosa is mafia" is
 * now readable by anyone who looks at their phone, where before it was visible
 * only while their own thumb was down. What rule 7 still guarantees is that
 * every player has a card and they all look alike, so *having* one says
 * nothing. The remaining risk is shoulder-surfing, which is physical: the UI
 * is near-black by design, hold the phone close.
 *
 * To put the gesture back, wrap the body in <HoldToReveal> again — the card is
 * otherwise unchanged.
 */
export function MorningCard({ result }: { result: PrivateResult }) {
  const t = useT();
  const { locale } = useLocale();

  return (
    <div className="border-ink-700 bg-ink-900 flex min-h-20 items-center justify-center rounded-xl border p-4 text-center">
      <p className="text-bone-50 text-sm leading-relaxed">
        {describe(result, t, locale)}
      </p>
    </div>
  );
}

function describe(
  result: PrivateResult,
  t: Dictionary,
  locale: Locale,
): string {
  const { kind, body } = result;

  switch (kind) {
    case "investigation":
      if (!body.acted || !body.target) {
        return t.morning.didNotInvestigate;
      }
      return body.is_mafia
        ? t.morning.isMafia(body.target)
        : t.morning.isNotMafia(body.target);

    case "protection":
      if (!body.acted || !body.target) {
        return t.morning.protectedNobody;
      }
      return body.saved
        ? t.morning.protectedSaved(body.target)
        : t.morning.protectedQuiet(body.target);

    case "mafia_night":
      if (body.outcome === "none") {
        return t.morning.mafiaNoAgreement;
      }
      if (body.outcome === "saved") {
        return t.morning.mafiaBlocked(body.target ?? t.common.someone);
      }
      return t.morning.mafiaKilled(body.target ?? t.common.someone);

    case "quiet":
    default:
      // The only card whose sentence is written by the database: one of six
      // flavour lines chosen at random in resolve_night, stored as finished
      // English. Translated by lookup on the way out — see
      // src/lib/i18n/server-messages.ts.
      return body.text
        ? translateServerMessage(body.text, locale)
        : t.morning.sleptFallback;
  }
}
