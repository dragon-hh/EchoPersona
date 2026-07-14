# ex-skill Fit for MindMirror

Date: 2026-07-06

Compared source snapshot:

- `therealXiaomanChu/ex-skill`, cloned at `.scratch/research/distillation-skills/ex-skill`
  - Commit: `a7c06380fe74d0872840830fa6d4b863363c1f12`
  - Commit date: `2026-04-09T00:46:35+08:00`

## Recommendation

Do not replace dot-skill with ex-skill as MindMirror's default WeChat friend distillation backend.

Use ex-skill as a reference source for a future relationship-memory enhancement, especially for private-chat style analysis, shared memories, conflict/repair patterns, and session summaries.

Consider an optional `relationship_subtype=ex_partner` path later, but keep the MVP default on vendored dot-skill `relationship`.

## Why ex-skill is relevant

ex-skill is closer than dot-skill to one part of MindMirror's product surface: chat-style private relationship reconstruction.

Evidence:

- `.scratch/research/distillation-skills/ex-skill/SKILL.md:2-3` defines the skill as `create-ex`, focused on importing WeChat history, photos, and social posts to generate `Relationship Memory + Persona`.
- `.scratch/research/distillation-skills/ex-skill/README.md:14-18` frames the source material as WeChat chats, QQ messages, Moments screenshots, photos, and subjective descriptions.
- `.scratch/research/distillation-skills/ex-skill/prompts/memory_analyzer.md:9-58` extracts relationship timeline, daily patterns, shared experiences, inside jokes, conflict patterns, sweet moments, and breakup-related memories.
- `.scratch/research/distillation-skills/ex-skill/prompts/persona_analyzer.md:9-44` extracts chat-specific expression markers: particles, punctuation, emoji, message length, typing habits, attachment style, emotional expression, and relationship behavior.
- `.scratch/research/distillation-skills/ex-skill/prompts/session_summary.md:1-47` proposes ongoing session summaries for persistent conversational continuity.

These are useful patterns for MindMirror because MindMirror's Source Material Package already provides selected private chat transcripts and JSONL messages.

## Why it is not a drop-in backend

ex-skill is not a general WeChat friend distiller. It is a strongly opinionated ex-partner product.

Evidence:

- `.scratch/research/distillation-skills/ex-skill/SKILL.md:14-33` is explicitly a "前任.skill 创建器", triggered by `/create-ex`, "我想蒸馏一个前任", and "我想跟 XX 再聊聊".
- `.scratch/research/distillation-skills/ex-skill/SKILL.md:57-66` defines safety boundaries around emotional healing, not contacting the real person, and avoiding unhealthy attachment.
- `.scratch/research/distillation-skills/ex-skill/prompts/intake.md:27-51` asks for relationship duration, breakup duration, occupation, city, and how the pair met.
- `.scratch/research/distillation-skills/ex-skill/prompts/persona_builder.md:14-24` hard-codes ex-partner rules such as not suddenly saying "I love you", preserving breakup as fact, and answering "do you still love me" in-character.
- `.scratch/research/distillation-skills/ex-skill/prompts/scene_director.md:1-23` supports multi-ex scenes, which is outside MindMirror's friend-persona MVP.

This would bias ordinary WeChat friends toward romance, breakup, longing, attachment-style, and healing language. That is wrong for classmates, coworkers, family, normal friends, creators, or business contacts.

## Product integration gap

ex-skill's generated artifact contract does not match MindMirror's current distillation path.

Evidence:

- `.scratch/research/distillation-skills/ex-skill/SKILL.md:252-356` writes `exes/{slug}/memory.md`, `persona.md`, `meta.json`, and a combined `SKILL.md`.
- `.scratch/research/distillation-skills/ex-skill/tools/skill_writer.py:147-166` supports only `list`, `init`, and `combine`.
- `.scratch/research/distillation-skills/ex-skill/tools/skill_writer.py:104-139` renders only a combined `SKILL.md`, not dot-skill's full artifact set.
- MindMirror issue 07 and current implementation expect dot-skill artifacts including `SKILL.md`, `work.md`, `persona.md`, `work_skill.md`, `persona_skill.md`, `manifest.json`, and `meta.json`.

So using ex-skill directly would require a new adapter and artifact contract, or a wrapper that converts its `memory.md/persona.md/SKILL.md` outputs into MindMirror's expected generated Persona Skill format.

## Reusable pieces

The strongest reusable piece is the `Relationship Memory` layer. For MindMirror, it could become either:

1. An enhancement to the Source Material Package prompt sent to dot-skill.
2. A future dot-skill `relationship` subtype, such as `ex_partner` or `close_friend_with_memory`.
3. A separate optional distillation backend only when the user explicitly chooses "前任/亲密关系".

Candidate ideas to reuse:

- Relationship memory sections: timeline, shared places, inside jokes, daily contact pattern, conflict script, repair pattern.
- WeChat-specific expression extraction: emoji, particles, punctuation, message length, short-burst vs long-form style.
- Correction handling split between factual memory and persona behavior.
- Session summaries for continuing chats after the Persona Skill is generated.

## Final Decision

For MindMirror MVP:

- Keep dot-skill `relationship` as default.
- Do not switch to ex-skill.
- Do not vendor ex-skill into runtime resources yet.
- Keep the cloned snapshot under `.scratch/research/distillation-skills/ex-skill` as research input only.
- If product scope later supports relationship types, add an optional "前任/亲密关系" route that borrows ex-skill's memory/persona prompts after removing hard-coded breakup assumptions.

