import type { AnalysisSkillSummary } from "../shared/types";

export type AnalysisSkillIconName =
  | "sparkles"
  | "shopping-bag"
  | "heart-pulse"
  | "target"
  | "trend-up"
  | "messages"
  | "network"
  | "shield-check"
  | "evidence-search";

export type AnalysisSkillIconTheme = "green" | "blue" | "violet" | "amber";

export interface AnalysisSkillIconPresentation {
  name: AnalysisSkillIconName;
  theme: AnalysisSkillIconTheme;
}

type AnalysisSkillIconInput = Pick<AnalysisSkillSummary, "id" | "slug"> | null;

const ICON_BODY: Record<AnalysisSkillIconName, string> = {
  sparkles:
    '<path d="m14 3 1.3 3.5L19 8l-3.7 1.5L14 13l-1.3-3.5L9 8l3.7-1.5L14 3Z"></path><path d="m6 13 .9 2.2L9 16l-2.1.8L6 19l-.9-2.2L3 16l2.1-.8L6 13Z"></path><path d="m18.5 15 .6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6.6-1.4Z"></path>',
  "shopping-bag":
    '<path d="M5 7h14l-1.3 11H6.3L5 7Z"></path><path d="M8 7a4 4 0 0 1 8 0"></path><path d="M9 12h6"></path>',
  "heart-pulse":
    '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.8A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"></path><path d="M7.5 12h2l1-2 2 4 1.2-2H16"></path>',
  target:
    '<circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M22 12h-3M12 22v-3M2 12h3"></path>',
  "trend-up":
    '<path d="m4 18 5-5 3 3 7-9"></path><path d="M14 7h5v5"></path>',
  messages:
    '<path d="M6 5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H10l-5 4v-4a2 2 0 0 1-1-2V7a2 2 0 0 1 2-2Z"></path><path d="M8 9h8M8 12h5"></path>',
  network:
    '<circle cx="7" cy="7" r="2.5"></circle><circle cx="17" cy="8" r="2.5"></circle><circle cx="12" cy="17" r="2.5"></circle><path d="m9.4 7.3 5.1.4M8.2 9.2l2.6 5.5m4.7-4.5-2.2 4.6"></path>',
  "shield-check":
    '<path d="M12 3 5 6v5c0 4.5 2.7 7.7 7 10 4.3-2.3 7-5.5 7-10V6l-7-3Z"></path><path d="m9 12 2 2 4-5"></path>',
  "evidence-search":
    '<circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m15.5 15.5 5 5M8 9h5M8 12h3"></path>'
};

const RESERVED_ICON_NAMES: readonly AnalysisSkillIconName[] = [
  "target",
  "trend-up",
  "messages",
  "network",
  "shield-check",
  "evidence-search"
];

const FALLBACK_THEMES: readonly AnalysisSkillIconTheme[] = [
  "green",
  "blue",
  "violet",
  "amber"
];

const FIXED_BY_ID: Record<string, AnalysisSkillIconPresentation> = {
  "built-in:analysis:purchase-intent": {
    name: "shopping-bag",
    theme: "green"
  },
  "built-in:analysis:relationship-affection": {
    name: "heart-pulse",
    theme: "violet"
  }
};

export function resolveAnalysisSkillIcon(
  skill: AnalysisSkillIconInput
): AnalysisSkillIconPresentation {
  if (skill === null) {
    return { name: "sparkles", theme: "green" };
  }

  if (skill.id.trim().length === 0) {
    throw new Error("Analysis Skill icon resolution requires a non-empty skill id.");
  }

  const fixed = FIXED_BY_ID[skill.id];
  if (fixed) {
    return fixed;
  }

  const hash = stableStringHash(skill.id);
  return {
    name: RESERVED_ICON_NAMES[hash % RESERVED_ICON_NAMES.length]!,
    theme:
      FALLBACK_THEMES[
        Math.floor(hash / RESERVED_ICON_NAMES.length) % FALLBACK_THEMES.length
      ]!
  };
}

export function renderAnalysisSkillIcon(skill: AnalysisSkillIconInput): string {
  const presentation = resolveAnalysisSkillIcon(skill);
  const body = ICON_BODY[presentation.name];

  if (!body) {
    throw new Error(`Analysis Skill icon is not registered: ${presentation.name}`);
  }

  return `<span class="analysis-skill-icon is-${presentation.theme}" data-analysis-skill-icon="${presentation.name}" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">${body}</svg></span>`;
}

function stableStringHash(value: string): number {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}
