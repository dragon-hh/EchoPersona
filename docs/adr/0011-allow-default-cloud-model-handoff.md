# Allow default cloud model handoff

MindMirror will default to allowing Source Material Packages, including raw WeChat chat content, to be sent through the user's configured local agent runtime or API-backed model provider for distillation and chat. This means Codex, Claude Code, or another configured runtime may hand the selected chat material to cloud-hosted model services without requiring a separate per-run approval prompt.

This prioritizes convenience, quality, and low-friction use over strict privacy controls. The product should still make the behavior visible in setup and settings, but the core workflow assumes that once a user configures a cloud-backed runtime, MindMirror can use it for raw source material processing.
