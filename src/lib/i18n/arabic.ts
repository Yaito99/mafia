/**
 * Arabic number agreement.
 *
 * Arabic inflects a counted noun by the size of the count, and it is not a
 * two-form singular/plural split like English:
 *
 *   1        singular            لاعب واحد
 *   2        dual                لاعبان
 *   3–10     plural (genitive)   ٣ لاعبين
 *   11+      singular (accus.)   ١١ لاعبًا
 *   0        plural              ٠ لاعبين
 *
 * `arabicCount` returns the whole phrase rather than just the noun, because
 * where the numeral goes is part of the rule: for one and two the number is
 * carried by the noun's own form and writing the digit as well ("2 لاعبان")
 * reads like a typo. From three up the digit leads.
 *
 * Digits stay Western throughout the app — see the note on `formatClock` in
 * src/lib/game/phases.ts.
 */

export interface ArabicForms {
  /** Exactly one, numeral included if the phrase wants one: "لاعب واحد". */
  one: string;
  /** Exactly two, in the dual: "لاعبان". */
  two: string;
  /** Three to ten, genitive plural. Rendered after the digit. */
  few: string;
  /** Eleven and up, accusative singular. Rendered after the digit. */
  many: string;
}

export function arabicCount(n: number, forms: ArabicForms): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  const noun = n === 0 || (n >= 3 && n <= 10) ? forms.few : forms.many;
  return `${n} ${noun}`;
}

export const PLAYERS: ArabicForms = {
  one: "لاعب واحد",
  two: "لاعبان",
  few: "لاعبين",
  many: "لاعبًا",
};

export const MAFIOSI: ArabicForms = {
  one: "فرد واحد من المافيا",
  two: "فردان من المافيا",
  few: "أفراد من المافيا",
  many: "فردًا من المافيا",
};

export const OFFICERS: ArabicForms = {
  one: "محقق واحد",
  two: "محققان",
  few: "محققين",
  many: "محققًا",
};

export const DOCTORS: ArabicForms = {
  one: "طبيب واحد",
  two: "طبيبان",
  few: "أطباء",
  many: "طبيبًا",
};

export const VILLAGERS: ArabicForms = {
  one: "قروي واحد",
  two: "قرويان",
  few: "قرويين",
  many: "قرويًا",
};

export const NIGHTS: ArabicForms = {
  one: "ليلة واحدة",
  two: "ليلتان",
  few: "ليالٍ",
  many: "ليلة",
};

export const VOTES: ArabicForms = {
  one: "صوت واحد",
  two: "صوتان",
  few: "أصوات",
  many: "صوتًا",
};

/** The pause cap, which is a round number of minutes. */
export const MINUTES: ArabicForms = {
  one: "دقيقة واحدة",
  two: "دقيقتان",
  few: "دقائق",
  many: "دقيقة",
};
