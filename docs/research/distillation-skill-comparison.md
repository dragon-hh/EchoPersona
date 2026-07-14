# Distillation Skill Comparison

Date: 2026-07-05

Compared source snapshots:

- `titanwings/colleague-skill`, cloned at `.scratch/research/distillation-skills/colleague-skill`
  - Commit: `47039d08fcf0330794caea14efdb5e183348f7bb`
  - Commit date: `2026-06-01T16:02:56+08:00`
- `alchaincyf/nuwa-skill`, cloned at `.scratch/research/distillation-skills/nuwa-skill`
  - Commit: `72857dc720f4d1dd3e68a40a544341dfc65ea33e`
  - Commit date: `2026-07-01T23:11:35-04:00`

## Recommendation

Use `titanwings/colleague-skill` / dot-skill as MindMirror's default Distillation Skill backend for WeChat friends.

Use `alchaincyf/nuwa-skill` as an optional backend for built-in public-figure personas and high-fidelity public research personas.

## Why dot-skill fits MindMirror friends better

dot-skill is explicitly a unified meta-skill engine for `colleague`, `relationship`, and `celebrity` character families. Its relationship branch is for personally known people such as friends, parents, exes, siblings, and mentors. That maps directly to MindMirror's WeChat-friend use case.

Evidence:

- `.scratch/research/distillation-skills/colleague-skill/SKILL.md:82-90` defines the `colleague`, `relationship`, and `celebrity` families.
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/intake.md:12-14` defines the relationship branch as personally known relationships, including friends.
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/persona_analyzer.md:5-10` expects relationship context plus source material such as chats, letters, notes, screenshots, or memories.
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/persona_builder.md:5-12` builds a persona around emotional rhythm, relational posture, conflict pattern, care pattern, and disappearance/return pattern.

dot-skill also has the product-integration pieces MindMirror needs:

- `.scratch/research/distillation-skills/colleague-skill/tools/skill_writer.py:591-608` creates generated skill artifacts from `meta`, `work`, and `persona` inputs.
- `.scratch/research/distillation-skills/colleague-skill/SKILL.md:612-624` documents generated outputs: `SKILL.md`, `work.md`, `persona.md`, `work_skill.md`, `persona_skill.md`, `manifest.json`, `meta.json`, plus install flags for Claude Code, OpenClaw, and Codex.
- `.scratch/research/distillation-skills/colleague-skill/tools/skill_presets.py:51-77` defines the `relationship` preset, storage root, prompt bundle, and skill name prefix.
- The local snapshot contains `tools/skill_writer.py`, `tools/version_manager.py`, `tools/install_codex_skill.py`, `tools/install_codex_generated_skill.py`, `tools/install_openclaw_skill.py`, `tools/install_openclaw_generated_skill.py`, `tools/install_hermes_skill.py`, and generated-skill installer tests.

## What dot-skill already solves

dot-skill already answers much of the "what material should a friend distillation consume" question:

- For relationship personas, the highest-priority source is complete chat history, followed by letters/social posts/diaries, then third-party descriptions.
- The relationship intake asks for chat history, screenshots, photos, voice-note transcripts, diary entries, memory notes, or no files.
- The relationship analyzer separates evidence from inference and marks thin source areas.

Evidence:

- `.scratch/research/distillation-skills/colleague-skill/README.md:349-355`
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/intake.md:73-87`
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/persona_analyzer.md:103-108`

## What dot-skill does not solve

dot-skill does not own the full MindMirror WeChat Data Connector.

It says WeChat chat history is supported as SQLite/source material, but exported first with WeChatMsg, PyWxDump, or similar tools. The relationship intake also says WeChat chat import can try WeFlow first. This means MindMirror still needs to own local WeChat account discovery, contact listing, chat extraction, and packaging into dot-skill-friendly source material.

Evidence:

- `.scratch/research/distillation-skills/colleague-skill/README.md:135`
- `.scratch/research/distillation-skills/colleague-skill/prompts/relationship/intake.md:86`

## Why nuwa is weaker for WeChat friends

nuwa is stronger for public figures and "thinking advisor" personas, not private WeChat-friend personas.

Its core method is public-source research: six research dimensions, primary-source collection, public stance validation, and a fidelity scorecard. It supports user-provided local material, but its structure assumes a public person or topic with books, interviews, timelines, external views, and known public positions.

It is also less directly productizable as a backend in the current snapshot: `rg --files` found no `install`, `skill_writer`, `version_manager`, or `tools/` files under `.scratch/research/distillation-skills/nuwa-skill`, while dot-skill includes those integration tools.

Evidence:

- `.scratch/research/distillation-skills/nuwa-skill/SKILL.md:43-60` asks for a person/topic, focus, purpose, local source material, and distillation depth.
- `.scratch/research/distillation-skills/nuwa-skill/SKILL.md:153-169` creates a `references/research/` and `sources/` structure centered on public research files.
- `.scratch/research/distillation-skills/nuwa-skill/SKILL.md:224-231` defines six agents for writings, conversations, expression DNA, external views, decisions, and timeline.
- `.scratch/research/distillation-skills/nuwa-skill/references/fidelity-scorecard.md:7-15` scores public stance consistency, style recognizability, edge honesty, source transparency, and structural completeness.

## Product implications for MindMirror

MindMirror should not implement its own persona-generation algorithm.

For a WeChat friend, MindMirror should:

1. Use the WeChat Data Connector to select a contact and extract chat history.
2. Build a source material package that contains the bilateral chat history with speaker labels, plus optional screenshots, voice-note transcripts, user memory notes, and relationship metadata.
3. Invoke dot-skill with `character=relationship`.
4. Use dot-skill's generated artifacts as the Persona Skill.
5. Install/export the generated skill through dot-skill's writer/installer paths.

For built-in public figures, MindMirror can:

1. Use prebuilt public-figure skills where available.
2. Use nuwa for high-fidelity public-figure generation or refresh.
3. Optionally use dot-skill's `celebrity` family for a lower-friction unified path.

## Open boundary

The remaining MindMirror design question is not "how do we distill a friend?" dot-skill owns that.

The remaining question is: what exact source package contract does MindMirror pass to dot-skill for a selected WeChat contact?

Default answer: bilateral complete chat history between the user and the selected contact, with speaker labels, timestamps, message type metadata, and optional attachments/transcripts. Exclude group chats and third-party messages by default unless the user explicitly opts in.
