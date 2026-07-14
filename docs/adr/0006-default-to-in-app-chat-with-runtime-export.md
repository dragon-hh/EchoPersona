# Default to in-app chat with runtime export

MindMirror will default to a WeChat-like in-app Chat Surface for talking with Persona Skills, while still supporting export or installation of generated skills into external local agent runtimes. This preserves the product promise that users can click a friend and chat inside MindMirror, without discarding the portability of Agent Skills or the ability for advanced users to use Codex CLI, Claude Code, OpenClaw, Hermes, or compatible runtimes directly.

This means MindMirror owns conversation UI, persona selection, message history, and runtime invocation for the default path. External runtime use remains an explicit handoff path, not the primary user experience.
