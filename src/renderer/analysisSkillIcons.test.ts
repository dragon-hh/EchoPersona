import { describe, expect, it } from "vitest";

import {
  renderAnalysisSkillIcon,
  resolveAnalysisSkillIcon,
  type AnalysisSkillIconName,
  type AnalysisSkillIconTheme
} from "./analysisSkillIcons";

const RESERVED_ICONS: AnalysisSkillIconName[] = [
  "target",
  "trend-up",
  "messages",
  "network",
  "shield-check",
  "evidence-search"
];

const FALLBACK_THEMES: AnalysisSkillIconTheme[] = [
  "green",
  "blue",
  "violet",
  "amber"
];

describe("analysis skill icons", () => {
  it("assigns distinct fixed presentations to the three current choices", () => {
    expect(resolveAnalysisSkillIcon(null)).toEqual({
      name: "sparkles",
      theme: "green"
    });
    expect(
      resolveAnalysisSkillIcon({
        id: "built-in:analysis:purchase-intent",
        slug: "purchase-intent"
      })
    ).toEqual({ name: "shopping-bag", theme: "green" });
    expect(
      resolveAnalysisSkillIcon({
        id: "built-in:analysis:relationship-affection",
        slug: "relationship-affection"
      })
    ).toEqual({ name: "heart-pulse", theme: "violet" });
  });

  it("uses the ID-derived fallback when a custom skill reuses a fixed slug", () => {
    const presentation = resolveAnalysisSkillIcon({
      id: "custom:analysis:purchase-intent",
      slug: "purchase-intent"
    });

    expect(RESERVED_ICONS).toContain(presentation.name);
    expect(presentation).toEqual(
      resolveAnalysisSkillIcon({
        id: "custom:analysis:purchase-intent",
        slug: "custom-purchase-intent"
      })
    );
  });

  it("keeps a non-fixed skill presentation unchanged when its slug changes", () => {
    const id = "built-in:analysis:future-skill";

    expect(resolveAnalysisSkillIcon({ id, slug: "purchase-intent" })).toEqual(
      resolveAnalysisSkillIcon({ id, slug: "relationship-affection" })
    );
  });

  it("keeps an imported custom skill presentation stable", () => {
    const skill = {
      id: "custom:analysis:customer-voice",
      slug: "customer-voice"
    };

    expect(resolveAnalysisSkillIcon(skill)).toEqual(
      resolveAnalysisSkillIcon(skill)
    );
    expect(RESERVED_ICONS).toContain(resolveAnalysisSkillIcon(skill).name);
  });

  it("uses multiple prepared icons across representative future skills", () => {
    const names = [
      "customer-voice",
      "topic-map",
      "risk-review",
      "timeline",
      "decision-process",
      "sentiment"
    ].map((slug) =>
      resolveAnalysisSkillIcon({
        id: `custom:analysis:${slug}`,
        slug
      }).name
    );

    expect(new Set(names).size).toBeGreaterThanOrEqual(4);
    expect(names.every((name) => RESERVED_ICONS.includes(name))).toBe(true);
  });

  it("makes all four fallback tones reachable from stable skill IDs", () => {
    const presentations = Array.from({ length: 512 }, (_, index) =>
      resolveAnalysisSkillIcon({
        id: `custom:analysis:tone-probe-${index}`,
        slug: "shared-slug"
      })
    );
    const reachedThemes = [...new Set(presentations.map(({ theme }) => theme))];

    expect(reachedThemes.sort()).toEqual([...FALLBACK_THEMES].sort());
    expect(
      presentations.every(({ theme }) => FALLBACK_THEMES.includes(theme))
    ).toBe(true);
  });

  it("uses the reserved pool for an unknown future built-in skill", () => {
    const presentation = resolveAnalysisSkillIcon({
      id: "built-in:analysis:topic-map",
      slug: "topic-map"
    });

    expect(RESERVED_ICONS).toContain(presentation.name);
  });

  it("renders accessible decorative markup with a stable test hook", () => {
    const html = renderAnalysisSkillIcon({
      id: "custom:analysis:risk-review",
      slug: "risk-review"
    });

    expect(html).toContain('class="analysis-skill-icon is-blue"');
    expect(html).toContain('data-analysis-skill-icon="target"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('<svg viewBox="0 0 24 24" focusable="false">');
  });

  it("rejects an empty skill id instead of hiding the contract error", () => {
    expect(() =>
      resolveAnalysisSkillIcon({ id: "   ", slug: "custom" })
    ).toThrow("Analysis Skill icon resolution requires a non-empty skill id.");
  });
});
