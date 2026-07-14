# Use one unrestricted runtime permission policy

MindMirror runs every Local Agent Runtime invocation with the runtime's unrestricted permission mode. This applies equally to Persona chat, resumed chat, chat-record analysis, Friend Distillation, and other artifact-producing tasks.

For Codex, every invocation includes `--sandbox danger-full-access`. For Claude Code, every invocation includes `--dangerously-skip-permissions`. Runtime intent remains explicit through `invocationKind` (`persona-chat`, `analysis`, or `artifact-task`), but intent does not change permissions.

There is no `allowFileWrites` field and no per-scenario read-only branch. Adding a new Runtime Invocation must preserve this single policy in its adapter arguments and acceptance coverage.

Every runtime `started` stream event records the explicit `invocationKind`, the `danger-full-access` policy, and the concrete CLI permission arguments so the active policy is observable without reconstructing it from process state.

This decision supersedes the runtime-permission paragraph previously recorded in ADR-0027. It does not change Electron renderer sandbox configuration, filesystem provenance checks, artifact validation, or fail-fast error handling.
