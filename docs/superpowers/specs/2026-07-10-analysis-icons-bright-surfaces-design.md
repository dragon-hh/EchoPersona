# Analysis Icons and Bright Surfaces Design

Date: 2026-07-10
Status: Approved

## Context

The chat and analysis surfaces currently rely on several yellow-grey backgrounds,
including `#eef0ea`, `#f4f5f2`, and `#ecefeb`. Compared with the approved
prototype, this makes the application feel dim and visually flat. The three
current analysis choices also have no business-specific icon system, so their
native radio controls read as the same icon.

The approved direction is **A: Bright White**. It keeps the dark navigation rail,
uses white and very light cool-grey surfaces for the application workspace, and
reserves green for status, selection, and primary actions.

## Goals

- Make the chat, analysis, and shared light workspace visibly brighter without
  changing their layout or behavior.
- Give Free Analysis, Purchase Intent, and Relationship/Affection distinct,
  polished icons.
- Provide six additional icon shapes for future built-in and imported custom
  Analysis Skills.
- Assign imported custom skills a deterministic icon and color based on their
  stable skill ID, so the same skill keeps the same appearance after restart.
- Keep the implementation local, dependency-free, accessible, and testable.

## Non-goals

- Redesigning page layout, information architecture, or analysis workflows.
- Changing the Analysis Skill import contract or adding icon metadata to
  `SKILL.md`.
- Changing the dark navigation rail into a light theme.
- Adding remote icon assets or a third-party icon package.

## Visual Direction

Introduce semantic light-theme variables at the renderer root and use them for
the major application surfaces:

| Role | Value | Use |
| --- | --- | --- |
| Canvas | `#f7f9f7` | App workspace and secondary page background |
| Panel | `#ffffff` | Chat list, compose panels, result cards, settings cards |
| Elevated/input | `#ffffff` | Search, text areas, selectable rows |
| Selected | `#f1faf4` | Selected and hovered rows |
| Border | `#e2e8e3` | Primary dividers and card outlines |
| Soft border | `#edf1ee` | Row separators |
| Primary text | `#151b17` | Headings and primary labels |
| Secondary text | `#68736b` | Metadata and descriptions |
| Green | `#118748` | Primary actions, ready states, selected controls |
| Soft green | `#edf8f1` | Green status and selection backgrounds |

The variables should cover the titlebar's light regions, chat list, conversation
surface, analysis compose/history areas, and settings surface. Settings is
included because it shares the same workspace chrome; leaving it on the old
yellow-grey palette would create a visible theme break. Existing success,
warning, failure, and runtime colors remain semantic and are adjusted only when
their background is part of the grey cast.

The dark rail keeps its existing structure and contrast. No page-level layout
dimensions or interaction behavior change; only the internal analysis-type row
grid gains an icon column.

## Icon System

Add a small renderer-side Analysis Skill icon module with a closed icon registry.
Each registry entry contains one inline SVG template. The resolver returns a
validated icon name plus color theme. SVGs are decorative (`aria-hidden="true"`);
the existing radio and label remain the accessible selection control.

The initial nine icon shapes are:

1. Sparkles — Free Analysis
2. Shopping bag — Purchase Intent
3. Heart pulse — Relationship/Affection
4. Target — Needs and Pain Points
5. Trend up — Trends and Change
6. Messages — Communication Patterns
7. Network — Relationship Network
8. Shield check — Risk and Trust
9. Evidence search — Evidence Retrieval

Exact mappings are used for the three current choices. Every other Analysis Skill
uses a stable string hash of `skill.id` to select from the six reserved shapes
and four restrained color themes (green, blue, violet, and amber). This provides
multiple combinations while keeping rendering deterministic. It also covers
future built-in types and user-imported custom skills without changing their
metadata contract.

Registry lookup must be explicit. A resolved icon name that is absent from the
registry is a programming error and should throw rather than silently rendering
an empty placeholder.

## Renderer Changes

- Render the icon tile between the native radio and the skill copy.
- Add a stable `data-analysis-skill-icon` attribute for tests and smoke checks.
- Expand the analysis row grid to fit radio, icon, copy, and built-in/delete
  action columns.
- Keep selection, deletion, and radio event handling unchanged.
- Use the semantic color variables for the major chat, analysis, settings, and
  titlebar light surfaces instead of scattered grey literals.

The backend catalog, shared types, IPC, preload API, and persisted data do not
change.

## Testing and Verification

Add focused tests for the pure icon resolver:

- the three current choices resolve to three distinct expected icons;
- the same custom skill ID always resolves to the same icon and theme;
- future and imported skill IDs resolve only to registered reserved icons;
- different representative custom IDs exercise more than one prepared icon.

Extend the Electron smoke check to verify that the analysis selector renders
three icon tiles with three distinct `data-analysis-skill-icon` values. Final
verification is:

1. Focused icon resolver tests
2. `npm run typecheck`
3. `npm test`
4. `npm run build`
5. `npm run smoke:electron`
6. Visual comparison of chat and analysis pages against the approved Bright
   White prototype

## Scope and Risk

Production changes should stay within renderer code, renderer tests, and the
existing smoke assertion unless verification exposes a real shared-contract
issue. The largest risk is an incomplete color migration that leaves isolated
grey blocks. Using semantic variables for major surfaces and visually checking
both chat and analysis pages addresses that risk without turning this task into
a layout redesign.
