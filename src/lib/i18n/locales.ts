/**
 * The locale list, and the few constants that both the React provider and the
 * pre-hydration script in the root layout have to agree on.
 *
 * Deliberately free of React and of the dictionaries, so the inline script can
 * be generated from the same `STORAGE_KEY` the provider writes.
 */

export type Locale = "en" | "ar";
export type Direction = "ltr" | "rtl";

export interface LocaleMeta {
  code: Locale;
  /** Always written in the language itself — a toggle is read by the person who cannot read the other side. */
  label: string;
  /** Two-or-three letters for the compact toggle. */
  short: string;
  dir: Direction;
}

export const LOCALES: LocaleMeta[] = [
  { code: "en", label: "English", short: "EN", dir: "ltr" },
  { code: "ar", label: "العربية", short: "ع", dir: "rtl" },
];

export const DEFAULT_LOCALE: Locale = "en";

/** localStorage key. Mirrored in the inline script in src/app/layout.tsx. */
export const LOCALE_STORAGE_KEY = "mafia.locale";

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((l) => l.code === value);
}

export function localeMeta(locale: Locale): LocaleMeta {
  return LOCALES.find((l) => l.code === locale) ?? LOCALES[0];
}

export function directionOf(locale: Locale): Direction {
  return localeMeta(locale).dir;
}
