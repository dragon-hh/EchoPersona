# EchoPersona (MindMirror)

EchoPersona is a local-first Electron desktop application for turning personal
conversation history into inspectable analysis, reusable Persona Skills, and
chat-shaped workflows powered by local Codex or Claude Code runtimes.

## What it includes

- WeChat conversation import through `wx-cli`, with manual import fallback.
- Local SQLite and filesystem storage for raw chat data and generated artifacts.
- Built-in public-figure Persona Skills with provenance and photograph attribution.
- Conversation analysis, Persona distillation, export, and persistent runtime sessions.
- A natural-language action surface where the selected local agent can use tools,
  operate files, and create artifacts.

## Development

Requirements: Node.js, npm, and the platform dependencies required by Electron.
Codex, Claude Code, and `wx-cli` are optional until their corresponding runtime
or import path is used.

```bash
npm ci
npm run dev
```

Validation commands:

```bash
npm test
npm run typecheck
npm run build
npm run smoke:electron
```

The application stores imported conversation data as plaintext local data. Local
agent runtimes run with unrestricted permissions, and a cloud-backed runtime may
send selected task context to its provider. Review the architecture and privacy
decisions before using sensitive data.

See [项目说明文档.md](./项目说明文档.md) for the detailed Chinese project guide.

## Licensing

Original project code is licensed under the [MIT License](./LICENSE). Bundled
third-party Persona Skills, agent skills, and photographs retain their own
licenses and attribution notices under `resources/` and
`src/renderer/assets/avatars/ATTRIBUTION.md`.
