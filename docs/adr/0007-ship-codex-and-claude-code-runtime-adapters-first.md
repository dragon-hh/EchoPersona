# Ship Codex and Claude Code runtime adapters first

MindMirror will use a Runtime Adapter architecture instead of hard-coding a single local agent runtime. The first version will actually support Codex and Claude Code, while leaving OpenClaw, Hermes, and other compatible runtimes as later adapters.

This keeps the product from becoming Codex-only, but avoids the cost of supporting every runtime in the first release. Codex and Claude Code are the initial targets because dot-skill already includes generated-skill install paths for both, and they represent the two most important early local-agent workflows for MindMirror.
