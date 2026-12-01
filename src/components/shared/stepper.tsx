"use client";

import { Minus, Plus } from "lucide-react";
import { useT } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

/**
 * Plus/minus counter.
 *
 * Steppers rather than a slider for role counts: the values are small integers
 * where every single one matters, and a thumb drag on a phone routinely
 * overshoots by one.
 */
export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled = false,
  className,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useT();
  const dec = () => onChange(Math.max(min, value - step));
  const inc = () => onChange(Math.min(max, value + step));

  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <div className="min-w-0">
        <p className="text-bone-50 text-sm">{label}</p>
        {hint ? <p className="text-bone-500 text-xs">{hint}</p> : null}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={t.stepper.decrease(label)}
          disabled={disabled || value <= min}
          onClick={dec}
          className="border-ink-700 bg-ink-850 text-bone-300 active:bg-ink-800 flex size-11 items-center justify-center rounded-lg border disabled:opacity-30"
        >
          <Minus className="size-4" />
        </button>

        <span className="font-display tabular text-bone-50 w-9 text-center text-xl">
          {value}
        </span>

        <button
          type="button"
          aria-label={t.stepper.increase(label)}
          disabled={disabled || value >= max}
          onClick={inc}
          className="border-ink-700 bg-ink-850 text-bone-300 active:bg-ink-800 flex size-11 items-center justify-center rounded-lg border disabled:opacity-30"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}
