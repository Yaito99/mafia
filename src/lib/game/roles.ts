export type PlayerRole = "mafia" | "officer" | "doctor" | "villager";
export type Team = "town" | "mafia";
export type NightActionType = "kill" | "protect" | "investigate" | "suspect";

/**
 * The structural half of a role: team, colour, and the action it writes at
 * night.
 *
 * The prose half — the label and the night prompt — lives in the dictionaries
 * under `roles` (src/lib/i18n/en.ts). Keeping it out of here is what lets the
 * night screen read in Arabic while the rules stay in one place: nothing in the
 * game logic has ever needed the English wording.
 *
 * The prompt is still subject to §2.7 rule 5 in every language — one line, same
 * position, same size, no colour — so a translated prompt must stay a single
 * short sentence.
 */
export interface RoleMeta {
  role: PlayerRole;
  team: Team;
  /** CSS custom property. Only legal on the role card and the endgame reveal. */
  color: string;
  /** `color`, light enough for small text on ink. Same rule. */
  ink: string;
  /** The action this role writes at night. */
  action: NightActionType;
}

export const ROLES: Record<PlayerRole, RoleMeta> = {
  mafia: {
    role: "mafia",
    team: "mafia",
    color: "var(--color-role-mafia)",
    ink: "var(--color-role-mafia-ink)",
    action: "kill",
  },
  officer: {
    role: "officer",
    team: "town",
    color: "var(--color-role-officer)",
    ink: "var(--color-role-officer-ink)",
    action: "investigate",
  },
  doctor: {
    role: "doctor",
    team: "town",
    color: "var(--color-role-doctor)",
    ink: "var(--color-role-doctor-ink)",
    action: "protect",
  },
  villager: {
    role: "villager",
    team: "town",
    color: "var(--color-role-villager)",
    ink: "var(--color-role-villager-ink)",
    action: "suspect",
  },
};

/** Display order wherever all four are shown together. */
export const ROLE_ORDER: PlayerRole[] = [
  "mafia",
  "officer",
  "doctor",
  "villager",
];

export function roleMeta(role: PlayerRole): RoleMeta {
  return ROLES[role];
}
