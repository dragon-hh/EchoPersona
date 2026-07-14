# Use Electron for the first desktop app

MindMirror will ship its first desktop version as an Electron app. This gives the product a native-feeling desktop shell while keeping the UI in web technology and making local filesystem access, local process orchestration, CLI invocation, runtime adapter integration, and packaging straightforward.

This prioritizes implementation speed and local integration over bundle size. Tauri and browser-only local web service approaches are deferred because the first version needs fast iteration on a WeChat-like interface plus reliable orchestration of WeChat tools, dot-skill, Codex, and Claude Code.
