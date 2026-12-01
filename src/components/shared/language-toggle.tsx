"use client";

import { LOCALES } from "@/lib/i18n/locales";
import { useLocale, useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * The language switch: a segmented control, both options always visible.
 *
 * Not a dropdown and not a single cycling button. Someone who has landed in the
 * wrong language cannot read the label telling them how to leave it, so the way
 * out has to be the word "العربية" or "English" itself, sitting in the open.
 * Each option is written in its own language for the same reason.
 *
 * Deliberately quiet chrome — ink and bone, brass only on the active segment —
 * so it reads as a setting rather than as part of the game.
 */
export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale } = useLocale();
  const t = useT();

  return (
    <div
      role="group"
      aria-label={t.language.aria}
      className={cn(
        "border-ink-700 bg-ink-900 inline-flex items-center gap-0.5 rounded-lg border p-0.5",
        className,
      )}
    >
      {LOCALES.map((option) => {
        const active = option.code === locale;
        return (
          <button
            key={option.code}
            type="button"
            lang={option.code}
            // The label is already the language's own name, so it is the
            // accessible name too — no aria-label to go stale beside it.
            aria-pressed={active}
            onClick={() => setLocale(option.code)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs transition-colors",
              active
                ? "bg-brass-500/12 text-brass-400"
                : "text-bone-500 active:bg-ink-850",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
