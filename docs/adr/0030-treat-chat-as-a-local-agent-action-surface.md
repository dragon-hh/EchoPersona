# Treat chat as a local-agent action surface

MindMirror's WeChat-like Chat Surface is a general-purpose natural-language action surface, not a messaging-only chatbot. The user may ask a Persona-backed Local Agent Runtime to answer a question, investigate, execute commands, operate local files, call tools, analyze data, or create artifacts. The selected runtime performs the work; the renderer is the interaction and observability layer.

When Codex is selected, MindMirror drives the local Codex CLI. Codex therefore retains the capabilities available in its local environment, including command execution and filesystem work under the single `danger-full-access` policy defined by ADR-0028. Claude Code and future Runtime Adapters follow the same product contract through their own unrestricted modes.

A Persona Skill supplies perspective, reasoning habits, context, and communication style. It must not become an artificial capability sandbox or force every result into a conversational answer. A request may legitimately end in changed files, generated reports, analysis artifacts, executed workflows, or other locally observable outcomes.

Consequently, product and engineering work must not use the chat-shaped UI as evidence that a feature is read-only or response-only. Runtime Invocations should carry explicit intent, stream meaningful progress, expose failures, and surface resulting artifacts or local changes. The user's requested scope still governs what work should be performed; unrestricted runtime capability does not authorize unrelated actions.

This decision clarifies ADR-0001 and ADR-0006: the in-app Chat Surface remains the primary user experience, but “chat” describes the interaction model rather than the execution boundary.
