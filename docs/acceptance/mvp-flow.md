# MindMirror MVP Acceptance Flow

Run the executable acceptance flow with:

```powershell
npm run acceptance:mvp
```

The service-level full loop is implemented in `src/main/mvpAcceptanceFlow.test.ts`. The top-level command also builds the Electron app and runs `scripts/smoke-electron.mjs`, which opens the packaged renderer, verifies bundled Persona rows render, selects a Built-in Persona, and verifies the composer is enabled.

The service test boots `createMindMirrorServices` with real app services and real filesystem artifacts. It uses a wx-cli-like fake command runner for deterministic WeChat output, and it uses the real `CodexRuntimeAdapter` and `ClaudeCodeRuntimeAdapter` classes pointed at a local fake CLI script. This keeps the test repeatable without requiring a live WeChat profile or installed agent runtimes while still exercising the runtime adapter prompt, process, output, and unrestricted-permission contracts.

For the service-only loop during development, run:

```powershell
npm run acceptance:mvp:service
```

## Coverage

| Acceptance area | Executable step |
| --- | --- |
| Electron app opens | `npm run acceptance:mvp` builds the app and runs the Electron smoke check against `out/renderer/index.html`. |
| Built-in Persona chat | Opens a bundled Built-in Persona from `resources/built-in-personas`, verifies it through Electron smoke, and sends a Codex chat turn through `sendChatMessage`. |
| wx-cli contacts and messages | Runs `checkWeChatConnector`, `initializeWeChatConnector`, `syncWeChatContacts`, and `syncWeChatMessages` through `WxCliWeChatConnectorAdapter` with wx-cli-like JSON output. |
| Source Material Package | Calls `createSourceMaterialPackage` and verifies `transcript.md`, `messages.jsonl`, and `metadata.json` describe the same private chat. |
| Batch Friend Distillation Queue | Calls `enqueueFriendDistillations` for two friends, observes a single `distilling` job in flight, waits for independent queue jobs to reach `ready`, and verifies no runtime overlap occurred. |
| dot-skill Persona Skill generation | Verifies the runtime receives the `mindmirror.single-friend-dot-skill-distillation` contract, the vendored dot-skill path, `relationship` character family, and required generated artifacts. |
| Generated friend in-app chat | Opens the generated friend Persona Skill and sends a Claude Code chat turn through the same Chat Surface service path. |
| Codex Runtime Adapter | Uses `CodexRuntimeAdapter` for Built-in Persona chat and queued Friend Distillation, verifies both use `--sandbox danger-full-access`, and records the policy in the runtime `started` event. |
| Claude Code Runtime Adapter | Uses `ClaudeCodeRuntimeAdapter` for generated friend chat, verifies `--dangerously-skip-permissions --print --output-format text`, and records the policy in the runtime `started` event. |
| Skill Export | Exports a generated Persona Skill and verifies only generated skill artifacts are included. Raw Chat Cache, Source Material Package files, and original messages are excluded. |

## Current Limits

- The acceptance command validates the full MindMirror service loop and a basic Electron boot smoke, not a live WeChat account or live Codex/Claude Code installation. Live external availability is still covered by runtime and connector status checks in the app.
- The fake runtime writes generated skill artifacts after receiving the same distillation contract that real Codex or Claude Code would receive. It does not evaluate dot-skill output quality.
- The flow uses private direct chats only. Shared group-chat material remains an explicit opt-in path and is covered by Source Material Package module tests.
- Skill Export remains a directory copy of the generated artifact whitelist. It does not package Raw Chat Cache or Source Material Package provenance.

## Failure Investigation Entry Points

- WeChat connector failures: `src/main/wxCliConnector.ts`, connector step state in the UI, and `MINDMIRROR_WX_CLI_PATH`.
- Raw Chat Cache and queue records: local `mindmirror.sqlite` under the app data cache directory.
- Source Material Package output: app data `source-material-packages/wechat/wx-cli/...` plus `src/main/sourceMaterialPackageBuilder.ts`.
- Queue transitions: `src/main/distillationQueue.ts` and `friend_distillations` rows with `queued`, `extracting`, `distilling`, `ready`, or `failed`.
- dot-skill generation contract: `src/main/friendDistillation.ts` and `resources/distillation-skills/dot-skill`.
- Runtime invocation failures: `src/main/codexRuntimeAdapter.ts`, `src/main/claudeCodeRuntimeAdapter.ts`, app data `logs`, and configured runtime commands.
- Skill Export failures: `src/main/skillExport.ts` and app data `exports`.
