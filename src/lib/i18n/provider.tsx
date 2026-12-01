"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { ar } from "@/lib/i18n/ar";
import { en, type Dictionary } from "@/lib/i18n/en";
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  directionOf,
  isLocale,
  type Direction,
  type Locale,
} from "@/lib/i18n/locales";
import { translateServerMessage } from "@/lib/i18n/server-messages";
import { errorMessage } from "@/lib/supabase/client";

const DICTIONARIES: Record<Locale, Dictionary> = { en, ar };

/* ---------------------------------------------------------------------------
   The store
   ---------------------------------------------------------------------------
   A module-level store read through useSyncExternalStore rather than
   useState + useEffect.

   The locale is one value for the whole app, it lives in localStorage, and it
   has to be readable during the very first client render. useSyncExternalStore
   is the one hook that models exactly that: `getServerSnapshot` keeps the
   prerendered HTML and the hydration pass agreeing on the default, then React
   checks the real store immediately after hydrating and re-renders if the
   stored locale differs. No hydration mismatch, and no effect that lands a
   frame late.

   The inline script in src/app/layout.tsx has already set <html lang/dir> from
   the same key before first paint, so direction and font are correct from the
   first frame even though the strings swap at hydration.
   --------------------------------------------------------------------------- */

let current: Locale | null = null;
const listeners = new Set<() => void>();

function read(): Locale {
  if (current !== null) return current;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    current = isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    // Private mode, or storage disabled. Not worth failing a render over.
    current = DEFAULT_LOCALE;
  }
  return current;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Server and hydration both see the default, so the two passes agree. */
function readServer(): Locale {
  return DEFAULT_LOCALE;
}

function write(locale: Locale): void {
  if (current === locale) return;
  current = locale;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Non-fatal: the choice just will not survive a reload.
  }
  applyToDocument(locale);
  for (const listener of listeners) listener();
}

/**
 * `lang` and `dir` live on <html>, which React does not own after hydration —
 * the inline script sets them on load and this keeps them in step on change.
 *
 * `lang` is what the Arabic font and letter-spacing rules in globals.css hang
 * off, and `dir` is what flips every logical-property utility in the app.
 */
function applyToDocument(locale: Locale): void {
  const root = document.documentElement;
  root.lang = locale;
  root.dir = directionOf(locale);
}

/* ---------------------------------------------------------------------------
   Context
   --------------------------------------------------------------------------- */

interface LocaleContextValue {
  locale: Locale;
  dir: Direction;
  isRtl: boolean;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

/**
 * Wraps the app in <body>. Holds no state of its own — the store above is the
 * single source of truth, which is why /mock can force a locale by rendering a
 * second provider without the two fighting.
 */
export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const stored = useSyncExternalStore(subscribe, read, readServer);
  const value = useLocaleValue(stored, write);

  // Belt and braces. The inline script in the root layout has normally already
  // done this before first paint, and `write` keeps it current afterwards — but
  // if the script was blocked (a strict CSP, an extension) the document would
  // be left claiming English while the strings rendered Arabic, which means no
  // RTL and no Arabic font. Re-asserting it after hydration costs nothing when
  // the attributes already agree.
  useEffect(() => applyToDocument(stored), [stored]);

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

/**
 * Pins its subtree to one locale, ignoring the store.
 *
 * For the /mock gallery, which shows the same screen in both languages side by
 * side. `setLocale` is a no-op inside it: a toggle rendered in a pinned subtree
 * must not move the whole app.
 */
export function FixedLocaleProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const value = useLocaleValue(locale, undefined);

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

function useLocaleValue(
  locale: Locale,
  setter: ((locale: Locale) => void) | undefined,
): LocaleContextValue {
  const setLocale = useCallback(
    (next: Locale) => setter?.(next),
    [setter],
  );

  return useMemo(() => {
    const dir = directionOf(locale);
    return {
      locale,
      dir,
      isRtl: dir === "rtl",
      setLocale,
      t: DICTIONARIES[locale],
    };
  }, [locale, setLocale]);
}

function useLocaleContext(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error("useLocale must be used inside <LocaleProvider>");
  }
  return value;
}

/** The locale itself, its direction, and the setter. */
export function useLocale(): Omit<LocaleContextValue, "t"> {
  const { locale, dir, isRtl, setLocale } = useLocaleContext();
  return { locale, dir, isRtl, setLocale };
}

/** The dictionary. By far the most-used of the three hooks. */
export function useT(): Dictionary {
  return useLocaleContext().t;
}

/**
 * Turns anything thrown by an RPC into a localised line for a toast.
 *
 * Every call site previously read `errorMessage(e)` straight from the Supabase
 * client; this wraps it so a Postgres `raise exception` lands in the player's
 * language. See src/lib/i18n/server-messages.ts for why the map is keyed by
 * the English sentence.
 */
export function useErrorText(): (error: unknown) => string {
  const { locale, t } = useLocaleContext();

  return useCallback(
    (error: unknown) => {
      if (!error) return t.errors.generic;
      const raw = errorMessage(error);
      // errorMessage falls back to this exact English sentence when it cannot
      // find anything better, so it has to be localised rather than looked up.
      if (raw === "Something went wrong") return t.errors.generic;
      return translateServerMessage(raw, locale);
    },
    [locale, t],
  );
}
