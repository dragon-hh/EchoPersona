# Chat Analysis MVP

## Context

MindMirror already owns the Raw Chat Cache and Source Material Package flow for
Friend Distillation. Chat Analysis is a sibling workflow: it reads cached
WeChat friend or group conversations, packages the selected messages, then asks
the configured Local Agent Runtime to analyze them. It does not reconnect to
WeChat and does not create Persona Skills.

This design follows these existing ADR boundaries:

- ADR-0021: SQLite stores structured task state, filesystem stores bulky
  artifacts.
- ADR-0023: MindMirror passes context and a skill path to the runtime; the
  runtime loads the skill.
- ADR-0024: source packages expose both Markdown and JSONL.
- ADR-0011: selected raw chat material can be handed to a configured runtime.

## Data Model

Shared renderer/main types:

- `AnalysisTargetSummary`: selectable cached WeChat friend or group chat.
- `AnalysisTarget`: the selected target snapshot saved with a run.
- `AnalysisSkillSummary`: built-in or custom analysis skill directory with
  `SKILL.md`.
- `AnalysisRunSummary`: persisted async run history.

SQLite owns `analysis_runs`:

- `id`, `runtime`, `status`, `created_at`, `updated_at`, `completed_at`
- `analysis_skill_id`, `analysis_skill_name`, `analysis_skill_source`,
  `analysis_skill_path`
- `free_instruction`
- `targets_json`
- `source_package_id`, `source_package_directory`, `source_message_count`,
  `source_summary`
- `result_text`, `error_message`, `runtime_session_id`

No schema change is needed for contacts/messages. Analysis targets are derived
from `wechat_contacts` and `wechat_messages`.

## Skill Directories

Built-in skills live under:

```text
resources/analysis-skills/built-in/<slug>/SKILL.md
```

Custom skills are copied to user data:

```text
<appData>/analysis-skills/custom/<slug>/SKILL.md
```

Built-in skills cannot be edited or deleted through the UI. Custom skills can
be imported from a directory containing `SKILL.md` and deleted later. Deleting
a custom skill does not delete historical analysis runs. This lifecycle rule
does not change Local Agent Runtime permissions.

## Source Package

`Analysis Source Package` is deliberately separate from the existing friend
distillation Source Material Package because it supports multi-target and group
targets.

Files:

- `summary.md`: agent-readable metadata and compact transcript.
- `messages.jsonl`: one selected message per line with target/conversation and
  speaker fields.
- `metadata.json`: package metadata, targets, time range, message count, and
  file paths.

Private chats and group chats are both represented as cached WeChat contacts.
For group messages, `senderName` is preserved as `speaker`; blank private-chat
senders are rendered as `Me`.

## IPC/API

New API methods:

- `listAnalysisTargets`
- `listAnalysisSkills`
- `importAnalysisSkill`
- `deleteAnalysisSkill`
- `startChatAnalysis`
- `cancelChatAnalysis`
- `listAnalysisRuns`
- `getAnalysisRun`

Channels use `mindmirror:analysis:*` names.

Renderer never reads files directly; it only calls preload IPC methods.

## Runtime Call

`startChatAnalysis` creates a running `AnalysisRunSummary`, builds an Analysis
Source Package, then invokes the selected runtime in the background.

If the user selected an analysis skill, the invocation uses that skill path and
includes the package plus optional user instruction. If no skill is selected,
MindMirror uses a generic analysis invocation and requires a free instruction.

Runtime invocation gets `invocationKind: "analysis"` so existing Persona Chat
prompting remains unchanged. Runtime permissions follow ADR-0028's single
unrestricted policy; analysis intent changes the prompt contract, not the
runtime permission level.

## UI

The first version adds a third rail entry: Analysis. The surface is a work view,
not a landing page:

- search/select multiple friends and group chats from cached WeChat targets
- sync selected targets' chat records into the Raw Chat Cache before analysis
  when the target only has a cached contact row
- choose a built-in/custom analysis skill or free analysis
- write a question/instruction for free analysis or to narrow a selected skill
- start analysis, cancel a running analysis, and view result/error/history
- import/delete custom analysis skills in the same panel

## MVP Boundaries

- Uses only cached WeChat contacts/messages. No new wx-cli dependency or live
  sync step is introduced.
- Runs are async and persisted. The first UI uses polling through bootstrap/API
  refresh rather than token-level streaming.
- Cancellation aborts the active runtime process when it is still in memory.
  If the app restarts during a runtime process, MindMirror can mark old running
  runs as failed on the next interaction in a later hardening pass.
- Analysis history keeps raw result text and source package paths. It does not
  currently offer export or deletion controls.
