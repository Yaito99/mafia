"use client";

import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Stepper } from "@/components/shared/stepper";
import {
  clampTimer,
  MAX_DOCTORS,
  MAX_OFFICERS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  presetRoles,
  TIMER_BOUNDS,
  TIMER_KEYS,
  villagerCount,
  type RoomConfig,
  type RoomTimers,
} from "@/lib/game/config";
import { useT } from "@/lib/i18n/provider";

/**
 * The room configuration form. Shared by the create flow and the host's
 * in-lobby editor so the two can never drift apart.
 *
 * Validation rules live in src/lib/game/config.ts and are mirrored in
 * config_error() in SQL. Rules: docs/GAME_DESIGN.md §3.1.
 */
export function ConfigForm({
  config,
  onChange,
  /** Players already seated. The total cannot drop below this. */
  seated = 0,
}: {
  config: RoomConfig;
  onChange: (next: RoomConfig) => void;
  seated?: number;
}) {
  const villagers = villagerCount(config);
  const t = useT();

  function setTotal(total: number) {
    // Re-preset the split with the count — otherwise changing the player count
    // leaves an invalid configuration for the host to repair by hand.
    onChange({ ...config, total_players: total, roles: presetRoles(total) });
  }

  function setRole(key: keyof RoomConfig["roles"], value: number) {
    onChange({ ...config, roles: { ...config.roles, [key]: value } });
  }

  function setTimer(key: keyof RoomTimers, value: number) {
    onChange({
      ...config,
      timers: { ...config.timers, [key]: clampTimer(key, value) },
    });
  }

  return (
    <div className="space-y-5">
      <Stepper
        label={t.config.players}
        hint={
          seated > 0
            ? t.config.seatedHint(seated)
            : t.config.rangeHint(MIN_PLAYERS, MAX_PLAYERS)
        }
        value={config.total_players}
        min={Math.max(MIN_PLAYERS, seated)}
        max={MAX_PLAYERS}
        onChange={setTotal}
      />

      <Separator />

      <div className="space-y-4">
        <Stepper
          label={t.config.mafia}
          value={config.roles.mafia}
          min={1}
          // Parity means the mafia have already won, so stop one short of it.
          max={Math.max(1, Math.ceil(config.total_players / 2) - 1)}
          onChange={(v) => setRole("mafia", v)}
        />
        <Stepper
          label={t.config.officers}
          value={config.roles.officer}
          min={0}
          max={MAX_OFFICERS}
          onChange={(v) => setRole("officer", v)}
        />
        <Stepper
          label={t.config.doctors}
          value={config.roles.doctor}
          min={0}
          max={MAX_DOCTORS}
          onChange={(v) => setRole("doctor", v)}
        />

        <div className="text-bone-500 flex items-center justify-between text-sm">
          <span>{t.config.villagers}</span>
          <span className="font-display tabular text-bone-300 text-xl">
            {villagers}
          </span>
        </div>
      </div>

      <Separator />

      <div className="space-y-4">
        <p className="text-bone-300 text-xs tracking-widest uppercase">
          {t.config.timers}
        </p>
        {TIMER_KEYS.map((key) => {
          const [min, max] = TIMER_BOUNDS[key];
          const step = max > 120 ? 30 : max > 60 ? 15 : 5;
          return (
            <Stepper
              key={key}
              label={t.config.timerLabels[key]}
              hint={t.config.seconds(config.timers[key])}
              value={config.timers[key]}
              min={min}
              max={max}
              step={step}
              onChange={(v) => setTimer(key, v)}
            />
          );
        })}
      </div>

      <Separator />

      <div className="space-y-4">
        <Toggle
          label={t.config.revealOnDeath}
          checked={config.reveal_role_on_death}
          onChange={(v) => onChange({ ...config, reveal_role_on_death: v })}
        />
        <Toggle
          label={t.config.secretBallot}
          checked={config.secret_ballot}
          onChange={(v) => onChange({ ...config, secret_ballot: v })}
        />
        <Toggle
          label={t.config.consensusReveal}
          checked={config.villager_consensus_reveal}
          onChange={(v) =>
            onChange({ ...config, villager_consensus_reveal: v })
          }
        />
        <Toggle
          label={t.config.doctorRepeat}
          checked={config.doctor_can_repeat_target}
          onChange={(v) =>
            onChange({ ...config, doctor_can_repeat_target: v })
          }
        />
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span className="text-bone-50 min-w-0 text-sm">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}
