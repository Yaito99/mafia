"use client";

import { useState } from "react";
import { Eye, EyeOff, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MockForceReveal } from "@/components/shared/hold-to-reveal";
import { MockManualReveal } from "@/components/game/night-reveal";
import { PhoneFrame } from "@/components/mock/phone-frame";
import { GROUPS, SCENES, type Scene } from "@/components/mock/scenes";
import { FixedLocaleProvider } from "@/lib/i18n/provider";
import { LOCALES, type Locale } from "@/lib/i18n/locales";
import { cn } from "@/lib/utils";

/** Which language(s) to render every frame in. */
type Preview = Locale | "both";

/**
 * The screen gallery.
 *
 * Every scene renders the real components the game renders — the screens were
 * split into pure views precisely so this cannot drift into a lookalike. If a
 * scene looks wrong here, it is wrong in the game.
 */
export function Gallery() {
  const [activeId, setActiveId] = useState(SCENES[0].id);
  const [reveal, setReveal] = useState(false);
  const [grid, setGrid] = useState(false);
  // Bumped by the header trigger; plays the morning reveal in whatever is on
  // stage. Lives out here rather than inside the frame — see MockManualReveal.
  const [revealRun, setRevealRun] = useState(0);
  const [preview, setPreview] = useState<Preview>("en");

  const active = SCENES.find((s) => s.id === activeId) ?? SCENES[0];
  const index = SCENES.findIndex((s) => s.id === active.id);

  return (
    <div className="flex min-h-dvh">
      {/* Scene list */}
      <nav className="border-ink-800 bg-ink-950/80 sticky top-0 h-dvh w-60 shrink-0 overflow-y-auto border-r px-3 py-4">
        <p className="font-display text-bone-50 px-2 text-lg tracking-widest uppercase">
          Mock
        </p>
        <p className="text-bone-500 mt-0.5 px-2 text-[11px]">
          {SCENES.length} scenes
        </p>

        <div className="mt-4 space-y-4">
          {GROUPS.map((group) => (
            <div key={group}>
              <p className="text-bone-500 px-2 text-[10px] tracking-widest uppercase">
                {group}
              </p>
              <ul className="mt-1">
                {SCENES.filter((s) => s.group === group).map((scene) => (
                  <li key={scene.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(scene.id);
                        setGrid(false);
                      }}
                      className={cn(
                        "w-full rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
                        scene.id === active.id && !grid
                          ? "bg-brass-500/12 text-brass-400"
                          : "text-bone-300 hover:bg-ink-850",
                      )}
                    >
                      {scene.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      {/* Stage */}
      <div className="min-w-0 flex-1">
        <header className="border-ink-800 bg-ink-950/90 sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b px-6 py-3 backdrop-blur">
          <div className="min-w-0 flex-1">
            <h1 className="text-bone-50 truncate text-sm">
              {grid ? "Contact sheet" : active.title}
              {!grid ? (
                <span className="text-bone-500">
                  {"  "}· {active.group}
                </span>
              ) : null}
            </h1>
          </div>

          <Button
            variant={reveal ? "default" : "outline"}
            size="sm"
            onClick={() => setReveal((v) => !v)}
            title="Force every hold-to-reveal open"
          >
            {reveal ? <Eye /> : <EyeOff />}
            Reveal secrets
          </Button>

          {/* The morning reveal's trigger. Outside the phone on purpose: the
              frame has to be exactly what a player sees, so it may not contain
              a control the game does not have. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRevealRun((r) => r + 1)}
            title="Play the morning reveal in the frames on stage"
          >
            {revealRun === 0 ? <Play /> : <RotateCcw />}
            {revealRun === 0 ? "Play the reveal" : "Play again"}
          </Button>

          <Button
            variant={grid ? "default" : "outline"}
            size="sm"
            onClick={() => setGrid((v) => !v)}
          >
            Contact sheet
          </Button>

          {/* Language. "Both" is the one that earns its place: Arabic is
              right-to-left, so the only way to catch a stray physical margin
              or a mirrored chevron is to see the two side by side. */}
          <div className="border-ink-700 bg-ink-900 inline-flex items-center gap-0.5 rounded-lg border p-0.5">
            {[...LOCALES.map((l) => l.code), "both" as const].map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setPreview(option)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs transition-colors",
                  preview === option
                    ? "bg-brass-500/12 text-brass-400"
                    : "text-bone-500 hover:bg-ink-850",
                )}
              >
                {option === "both" ? "Both" : option.toUpperCase()}
              </button>
            ))}
          </div>

          {!grid ? (
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={index === 0}
                onClick={() => setActiveId(SCENES[index - 1].id)}
              >
                Prev
              </Button>
              <span className="text-bone-500 tabular text-xs">
                {index + 1}/{SCENES.length}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={index === SCENES.length - 1}
                onClick={() => setActiveId(SCENES[index + 1].id)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </header>

        {/* MockManualReveal wraps everything in here: in the game the morning
            reveal plays itself, but a gallery that launched a two-second
            animation every time you selected a morning scene — and all of them
            at once in the contact sheet — would be unusable. The header's
            trigger is what plays it. */}
        <MockForceReveal on={reveal}>
          <MockManualReveal run={revealRun}>
            {grid ? (
            <div className="flex flex-wrap gap-8 p-8">
              {SCENES.map((scene) => (
                // The click target is an overlay, not a wrapper: every scene
                // contains buttons of its own, and a <button> cannot nest
                // inside a <button> — invalid HTML, and React says so loudly
                // on hydration. Overlaying also stops a stray tap in the sheet
                // from operating a scene's controls instead of opening it.
                <div key={scene.id} className="relative">
                  <SceneFrames
                    scene={scene}
                    preview={preview}
                    label={`${scene.group} · ${scene.title}`}
                  />

                  <button
                    type="button"
                    onClick={() => {
                      setActiveId(scene.id);
                      setGrid(false);
                    }}
                    aria-label={`Open ${scene.group} — ${scene.title}`}
                    className="ring-brass-500/50 absolute inset-0 z-10 cursor-pointer rounded-[2.25rem] transition hover:ring-2"
                  />
                </div>
              ))}
            </div>
          ) : (
            <div className="flex justify-center p-8">
              {/* Keyed on the scene: without it React reconciles the new scene
                  against the old one by component type and keeps its state, so
                  "Name entered" would inherit the empty field from "Nothing
                  entered" and a night selection would follow you between
                  scenes. Every scene must mount clean. */}
              <SceneFrames
                key={active.id}
                scene={active}
                preview={preview}
                label="390 × 844"
              />
            </div>
            )}
          </MockManualReveal>
        </MockForceReveal>
      </div>
    </div>
  );
}

/**
 * One scene, in one language or in both.
 *
 * Each frame carries its own `lang` and `dir`, which is what makes a side-by-
 * side comparison honest: `dir` flips every logical-property utility in the
 * subtree, and `lang` is what the Arabic font and letter-spacing rules in
 * globals.css hang off (they match a bare `[lang="ar"]` for exactly this
 * reason). FixedLocaleProvider supplies the matching dictionary and pins it, so
 * a LanguageToggle rendered inside a frame cannot move the gallery around it.
 *
 * `scene.render()` is called once per locale, so a scene with internal state
 * gets an independent copy in each — which is what you want when comparing a
 * carousel that has been swiped in one language and not the other.
 */
function SceneFrames({
  scene,
  preview,
  label,
}: {
  scene: Scene;
  preview: Preview;
  label: string;
}) {
  const locales: Locale[] = preview === "both" ? ["en", "ar"] : [preview];

  return (
    <div className="flex items-start gap-8">
      {locales.map((locale) => (
        <div
          key={locale}
          lang={locale}
          dir={locale === "ar" ? "rtl" : "ltr"}
          className="shrink-0"
        >
          <FixedLocaleProvider locale={locale}>
            <PhoneFrame
              label={preview === "both" ? `${label} · ${locale}` : label}
            >
              {scene.render()}
            </PhoneFrame>
          </FixedLocaleProvider>
        </div>
      ))}
    </div>
  );
}
