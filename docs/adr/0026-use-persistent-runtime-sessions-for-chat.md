# 0026 Use Persistent Runtime Sessions For Chat

## Status

Accepted.

## Context

MindMirror chat should feel like using Codex App directly: each Persona or generated friend needs a durable runtime conversation, and MindMirror should send user input and render runtime output instead of rebuilding full chat context on every turn.

The initial MVP used `codex exec --ephemeral` for each chat message. That path was correct for proving a real local runtime, but it created a cold one-shot task per message and forced MindMirror to resend prior UI context on every turn.

Local Codex CLI exposes:

- `codex exec --json`, which emits JSONL events including `thread.started`.
- `codex exec resume <SESSION_ID> --json`, which resumes a prior session.
- `codex app-server` and `codex remote-control`, which are experimental app-server surfaces.

## Decision

Use a persisted runtime session per `personaId + runtime` for chat.

- First Codex turn creates a normal persisted Codex thread.
- MindMirror stores the returned `thread_id` in SQLite.
- Later turns call `codex exec resume <thread_id>`.
- Every first and resumed Codex prompt begins with the native explicit Persona Skill reference, `[$name](absolute SKILL.md path)`, followed by the current user task.
- Prior MindMirror UI messages are not serialized into Codex stdin; resumed turns rely on the persisted Codex session for conversation context.
- Renderer chat uses IPC stream events and updates the assistant bubble as runtime events arrive.
- Codex JSONL `agent_message` items may be shown as in-progress output, but they are not concatenated into the completed reply. When the process exits successfully, the adapter treats `--output-last-message` as the authoritative reply, replaces any in-progress bubble content with it, and returns that same text for persistence.

## Backup Path

Keep `codex app-server` / `codex remote-control` as the next integration option if CLI resume remains too slow or does not expose sufficiently fine-grained streaming.

Do not make app-server the primary path yet because the CLI labels those surfaces experimental. Revisit it when we need a closer Codex App embedding model or stable token-level streaming.

## Consequences

- MindMirror no longer owns the authoritative LLM context for Codex chat turns.
- The local message cache remains a UI/display cache.
- Resetting or replacing a Persona runtime session will need an explicit product control later.
- Claude Code remains on its existing one-shot path until an equivalent stable session-resume path is wired.
