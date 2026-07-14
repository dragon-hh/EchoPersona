# Analysis Icons and Bright Surfaces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved Bright White workspace palette and a deterministic, extensible icon system for built-in and imported Analysis Skills.

**Architecture:** Keep the backend Analysis Skill contract unchanged. Add one pure renderer module that resolves a skill ID/slug to a validated icon-and-theme presentation, render its dependency-free inline SVG in the existing selector, and migrate the final effective renderer CSS rules from scattered grey literals to semantic light-surface variables. Extend the packaged Electron smoke path so visual structure and computed surface colors are executable acceptance criteria.

**Tech Stack:** TypeScript 6, Electron 43, Vite/electron-vite, Vitest 4, HTML template strings, CSS custom properties, packaged Electron smoke harness.

## Global Constraints

- Approved direction: **A: Bright White**.
- Canvas `#f7f9f7`; panel/elevated/input `#ffffff`; selected `#f1faf4`.
- Border `#e2e8e3`; soft border `#edf1ee`.
- Primary text `#151b17`; secondary text `#68736b`.
- Green `#118748`; soft green `#edf8f1`.
- Keep page layout, information architecture, runtime behavior, IPC, persistence, and Analysis Skill import format unchanged.
- Keep the navigation rail dark; do not add remote assets or third-party icon dependencies.
- Free Analysis, Purchase Intent, and Relationship/Affection must have distinct fixed icons.
- Unknown built-in and imported custom skills must receive deterministic presentations derived from `skill.id`.
- Fail fast if icon rendering requests a name absent from the closed registry.
- Preserve unrelated dirty-worktree changes and stage only files named by the active task.

---

## File Structure

- Create `src/renderer/analysisSkillIcons.ts`: closed SVG registry, stable hash, exact built-in mappings, custom/future fallback resolver, and icon HTML renderer.
- Create `src/renderer/analysisSkillIcons.test.ts`: unit coverage for exact mappings, deterministic custom mappings, reserved-pool diversity, markup, and invalid IDs.
- Modify `src/renderer/main.ts`: import the icon renderer and place an icon tile in each analysis-type row.
- Modify `src/renderer/styles.css`: add semantic Bright White variables, style icon tiles, and replace the final effective grey surface declarations, including the later `WeChat-style product shell` overrides.
- Modify `src/main/index.ts`: extend the existing packaged Electron renderer smoke script with distinct-icon and computed-background assertions.
- Reference only: `docs/superpowers/specs/2026-07-10-analysis-icons-bright-surfaces-design.md`.

---

### Task 1: Deterministic Analysis Skill Icon Registry

**Files:**
- Create: `src/renderer/analysisSkillIcons.test.ts`
- Create: `src/renderer/analysisSkillIcons.ts`

**Interfaces:**
- Consumes: `Pick<AnalysisSkillSummary, "id" | "slug"> | null` from `src/shared/types.ts`; `null` means Free Analysis.
- Produces: `resolveAnalysisSkillIcon(input): AnalysisSkillIconPresentation` and `renderAnalysisSkillIcon(input): string`.
- Produces types: `AnalysisSkillIconName`, `AnalysisSkillIconTheme`, and `AnalysisSkillIconPresentation`.

- [ ] **Step 1: Write the failing resolver and renderer tests**

Create `src/renderer/analysisSkillIcons.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import {
  renderAnalysisSkillIcon,
  resolveAnalysisSkillIcon,
  type AnalysisSkillIconName
} from "./analysisSkillIcons";

const RESERVED_ICONS: AnalysisSkillIconName[] = [
  "target",
  "trend-up",
  "messages",
  "network",
  "shield-check",
  "evidence-search"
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
```

- [ ] **Step 2: Run the new test and verify the RED state**

Run:

```powershell
npx vitest run src/renderer/analysisSkillIcons.test.ts
```

Expected: FAIL because `./analysisSkillIcons` does not exist.

- [ ] **Step 3: Implement the closed registry, exact mappings, stable fallback, and renderer**

Create `src/renderer/analysisSkillIcons.ts`:

```ts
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

const FIXED_BY_SLUG: Record<string, AnalysisSkillIconPresentation> = {
  "purchase-intent": { name: "shopping-bag", theme: "green" },
  "relationship-affection": { name: "heart-pulse", theme: "violet" }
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

  const fixed = FIXED_BY_SLUG[skill.slug];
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
```

- [ ] **Step 4: Run the focused test and verify the GREEN state**

Run:

```powershell
npx vitest run src/renderer/analysisSkillIcons.test.ts
```

Expected: 6 tests pass.

- [ ] **Step 5: Commit the registry and tests**

```powershell
git add -- src/renderer/analysisSkillIcons.ts src/renderer/analysisSkillIcons.test.ts
git diff --cached --check
git commit -m "feat: add deterministic analysis skill icons"
```

Expected: one commit containing only the registry and its unit test.

---

### Task 2: Render Distinct Icons in the Analysis Selector

**Files:**
- Modify: `src/main/index.ts:581-620`
- Modify: `src/renderer/main.ts:1-38,593-650`
- Modify: `src/renderer/styles.css:705-765`
- Test: `src/renderer/analysisSkillIcons.test.ts`

**Interfaces:**
- Consumes: `renderAnalysisSkillIcon(input)` from Task 1.
- Produces: one `.analysis-skill-icon` tile per selector row with a distinct `data-analysis-skill-icon` value for the three current choices.
- Preserves: existing radio inputs, labels, delete actions, selection state, and event delegation.

- [ ] **Step 1: Add a packaged smoke assertion before changing renderer markup**

In `verifyAnalysisSearch()` in `src/main/index.ts`, after the search focus/value assertions and before resolving, add:

```js
const iconTiles = Array.from(
  document.querySelectorAll('[data-analysis-skill-icon]')
);
const iconNames = iconTiles.map(
  (tile) => tile.dataset.analysisSkillIcon ?? ''
);

if (iconTiles.length !== 3) {
  fail('analysis skill icons did not render: ' + iconTiles.length);
  return;
}

if (new Set(iconNames).size !== 3) {
  fail('analysis skill icons were not distinct: ' + iconNames.join(','));
  return;
}
```

Add `analysisSkillIcons: iconNames` to the renderer result object.

- [ ] **Step 2: Build and run smoke to verify the RED state**

Run:

```powershell
npm run build
npm run smoke:electron
```

Expected: build passes; smoke fails with `analysis skill icons did not render: 0`.

- [ ] **Step 3: Render the icon tile for Free Analysis and catalog skills**

In `src/renderer/main.ts`, add the import:

```ts
import { renderAnalysisSkillIcon } from "./analysisSkillIcons";
```

In the Free Analysis row, insert this immediately after the radio input:

```ts
${renderAnalysisSkillIcon(null)}
```

In `renderAnalysisSkillRow(skill)`, insert this immediately after the radio input:

```ts
${renderAnalysisSkillIcon(skill)}
```

- [ ] **Step 4: Add the icon column and approved tile styling**

Update the `.analysis-skill-row` grid and add these rules in `src/renderer/styles.css` beside the existing analysis selector styles:

```css
.analysis-skill-row {
  grid-template-columns: 18px 38px minmax(0, 1fr) auto;
}

.analysis-skill-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  color: #ffffff;
  box-shadow: 0 5px 12px rgba(35, 65, 44, 0.14);
}

.analysis-skill-icon svg {
  width: 21px;
  height: 21px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.analysis-skill-icon.is-green {
  background: linear-gradient(145deg, #27a45f, #087a3f);
}

.analysis-skill-icon.is-blue {
  background: linear-gradient(145deg, #438bdd, #2865b2);
}

.analysis-skill-icon.is-violet {
  background: linear-gradient(145deg, #9b7adc, #7250b8);
}

.analysis-skill-icon.is-amber {
  background: linear-gradient(145deg, #d99a3d, #a96518);
}
```

- [ ] **Step 5: Run focused, type, build, and packaged smoke verification**

Run:

```powershell
npx vitest run src/renderer/analysisSkillIcons.test.ts
npm run typecheck
npm run build
npm run smoke:electron
```

Expected: all commands exit 0; smoke result includes three distinct names in `analysisSkillIcons`.

- [ ] **Step 6: Commit selector integration**

```powershell
git add -- src/renderer/main.ts src/renderer/styles.css src/main/index.ts
git diff --cached --check
git commit -m "feat: render distinct analysis skill icons"
```

Expected: one commit containing only selector markup, icon styles, and the smoke assertion.

---

### Task 3: Apply the Bright White Semantic Palette

**Files:**
- Modify: `src/main/index.ts:220-624`
- Modify: `src/renderer/styles.css:1-27,45-215,611-1040,1205-1625,1699-1936`

**Interfaces:**
- Consumes: existing renderer class names and navigation buttons.
- Produces: semantic CSS variables and exact computed surface colors for chat, analysis, and settings.
- Produces smoke result field: `brightPaletteVerified: true`.

- [ ] **Step 1: Add computed-color helpers and chat assertions to smoke**

Inside the `executeJavaScript` promise in `src/main/index.ts`, add:

```js
function expectBackground(selector, expected, label) {
  const element = document.querySelector(selector);

  if (!element) {
    fail(label + ' did not render');
    return false;
  }

  const actual = getComputedStyle(element).backgroundColor;
  if (actual !== expected) {
    fail(label + ' background mismatch: ' + actual + ' expected ' + expected);
    return false;
  }

  return true;
}

function verifyBrightChatPalette() {
  return (
    expectBackground('.chat-list', 'rgb(255, 255, 255)', 'chat list') &&
    expectBackground('.conversation-header', 'rgb(255, 255, 255)', 'conversation header') &&
    expectBackground('.message-pane', 'rgb(247, 249, 247)', 'message pane') &&
    expectBackground('.composer', 'rgb(255, 255, 255)', 'composer')
  );
}
```

Call `verifyBrightChatPalette()` at the beginning of `verifyComposerControls()` after `verifyShellChrome()`. Return immediately when it returns `false`.

- [ ] **Step 2: Add analysis and settings assertions before the smoke resolves**

Add:

```js
function verifyBrightAnalysisPalette() {
  return (
    expectBackground('.analysis-surface', 'rgb(247, 249, 247)', 'analysis surface') &&
    expectBackground('.settings-header', 'rgb(255, 255, 255)', 'analysis header') &&
    expectBackground('.analysis-compose', 'rgb(255, 255, 255)', 'analysis compose') &&
    expectBackground('.analysis-history', 'rgb(247, 249, 247)', 'analysis history')
  );
}

function verifyBrightSettingsPalette(result) {
  const settingsButton = document.querySelector('[data-app-view="settings"]');

  if (!settingsButton) {
    fail('settings rail button did not render');
    return;
  }

  settingsButton.click();
  setTimeout(() => {
    if (
      !expectBackground('.settings-surface', 'rgb(247, 249, 247)', 'settings surface') ||
      !expectBackground('.settings-header', 'rgb(255, 255, 255)', 'settings header')
    ) {
      return;
    }

    resolve({
      ...result,
      brightPaletteVerified: true
    });
  }, 50);
}
```

In `verifyAnalysisSearch()`, after icon validation, call `verifyBrightAnalysisPalette()`. Replace the direct `resolve(...)` with `verifyBrightSettingsPalette(...)`, passing the existing result plus `analysisSearchValue`, `analysisSearchKeptFocus`, and `analysisSkillIcons`.

- [ ] **Step 3: Build and run smoke to verify the RED state**

Run:

```powershell
npm run build
npm run smoke:electron
```

Expected: build passes; smoke fails first at `chat list background mismatch: rgb(240, 240, 240) expected rgb(255, 255, 255)`.

- [ ] **Step 4: Add the semantic palette at the root**

Update the top of `src/renderer/styles.css` to include:

```css
:root {
  --window-titlebar-height: 34px;
  --rail-width: 76px;
  --chat-list-width: 300px;
  --titlebar-name-width: 116px;
  --surface-canvas: #f7f9f7;
  --surface-panel: #ffffff;
  --surface-elevated: #ffffff;
  --surface-selected: #f1faf4;
  --border-default: #e2e8e3;
  --border-soft: #edf1ee;
  --text-primary: #151b17;
  --text-secondary: #68736b;
  --accent-green: #118748;
  --accent-green-soft: #edf8f1;
  --rail-surface: #121c25;
  --rail-chrome-bg: var(--surface-panel);
  --list-chrome-bg: var(--surface-panel);
  --chat-chrome-bg: var(--surface-panel);
  color: var(--text-primary);
  background: var(--surface-canvas);
  /* Keep the existing font-family and rendering declarations below. */
}
```

Retain the existing `font-family`, `font-synthesis`, and `text-rendering` declarations in the same rule; do not duplicate them.

- [ ] **Step 5: Replace the final effective workspace surface declarations**

Use the variables at the declarations that win the current cascade. Make these exact replacements in `src/renderer/styles.css`:

```css
.app-shell,
.settings-surface,
.analysis-surface,
.chat-surface,
.loading-view,
.error-view {
  background: var(--surface-canvas);
}

.chat-list,
.settings-header,
.analysis-compose,
.conversation-header,
.composer {
  background: var(--surface-panel);
}

.analysis-history,
.message-pane {
  background: var(--surface-canvas);
}

.analysis-target-list,
.analysis-skill-list,
.analysis-run-list,
.analysis-result,
.message-bubble,
.composer-attachment-chip,
.emoji-picker {
  background: var(--surface-elevated);
}
```

Replace component borders and selection surfaces in the existing rules, rather than adding a second override block:

```css
.chat-list,
.settings-header,
.analysis-compose,
.conversation-header,
.composer {
  border-color: var(--border-default);
}

.analysis-target-list,
.analysis-skill-list,
.analysis-run-list {
  border-color: var(--border-default);
}

.friend-row,
.analysis-target-row,
.analysis-skill-row,
.analysis-run-row {
  border-color: var(--border-soft);
}

.analysis-target-row:hover,
.analysis-skill-row:hover,
.analysis-skill-row.is-selected,
.analysis-run-row:hover,
.analysis-run-row.is-selected {
  background: var(--surface-selected);
}
```

At the later `/* WeChat-style product shell */` block, replace the grey declarations that currently override the base rules:

```css
.app-shell {
  background: var(--surface-canvas);
}

.rail {
  background: var(--rail-surface);
  color: #d8e0db;
}

.rail-button {
  color: #cbd3d8;
}

.rail-button.is-active,
.rail-button:hover:not(:disabled) {
  background: var(--accent-green);
  color: #ffffff;
}

.chat-list {
  border-right-color: var(--border-default);
  background: var(--surface-panel);
}

.friend-row {
  border-bottom-color: var(--border-soft);
}

.friend-row:hover {
  background: var(--surface-selected);
}

.friend-row.is-selected {
  background: var(--accent-green);
}

.conversation-header {
  border-bottom-color: var(--border-default);
  background: var(--surface-panel);
}

.message-pane {
  background: var(--surface-canvas);
}
```

Apply the text variables to these exact selectors:

```css
.chat-list h1,
.conversation-header h2,
.settings-header h1,
.settings-section-heading h2,
.analysis-skill-name,
.analysis-run-title {
  color: var(--text-primary);
}

.eyebrow,
.friend-preview,
.friend-time,
.analysis-skill-description,
.analysis-run-meta,
.settings-status,
.empty-list-note {
  color: var(--text-secondary);
}
```

Keep success, failure, warning, user-message green, and runtime-specific colors unchanged.

- [ ] **Step 6: Run the packaged visual assertions and full automated validation**

Run:

```powershell
npm run typecheck
npm test
npm run build
npm run smoke:electron
```

Expected: every command exits 0; smoke JSON includes `"brightPaletteVerified":true`, `"analysisSearchKeptFocus":true`, and three distinct `analysisSkillIcons` values.

- [ ] **Step 7: Inspect the real Electron pages against the approved design**

Run:

```powershell
npm run dev
```

Expected: Electron opens without renderer errors. Check these exact acceptance points before stopping the dev process:

- Chat list, conversation header, and composer are white.
- Message canvas is visibly lighter cool grey, not yellow-grey.
- Analysis compose is white; analysis history uses the light canvas.
- Free, Purchase Intent, and Relationship/Affection show Sparkles, Shopping Bag, and Heart Pulse respectively.
- Confirm the resolver test for `custom:analysis:customer-voice` returns the same presentation across repeated calls; do not import or mutate live user skill data for this visual acceptance check.
- Settings uses the same canvas/panel hierarchy, with no old grey theme break.
- The navigation rail is dark and all labels/icons retain readable contrast.

- [ ] **Step 8: Commit the Bright White palette and smoke acceptance**

```powershell
git add -- src/renderer/styles.css src/main/index.ts
git diff --cached --check
git commit -m "style: brighten MindMirror workspace surfaces"
```

Expected: one commit containing only semantic palette changes and their smoke assertions.

- [ ] **Step 9: Confirm final scope and repository state**

Run:

```powershell
git status --short --branch
git log -4 --oneline
```

Expected: the three implementation commits are present after design commit `139f640`; pre-existing unrelated deletions and untracked research/visual-companion files remain unstaged and unmodified.
