# 完整 MVP 验收流

Status: ready-for-agent

## What to build

串起完整 MVP Acceptance 流程，证明 MindMirror 的 V1 闭环可用：用户打开 Electron 应用，使用 Built-in Persona 聊天，通过 wx-cli 读取微信联系人，选择一个或多个好友进入 Batch Friend Distillation，生成 Persona Skill，在应用内通过 Codex 和 Claude Code 路径聊天，并导出生成 skill。

覆盖用户故事：41

## Acceptance criteria

- [x] 有一条可执行的验收流程覆盖 Built-in Persona 聊天。
- [x] 验收流程覆盖 wx-cli 联系人读取和至少一个好友的消息读取。
- [x] 验收流程覆盖 Source Material Package 生成。
- [x] 验收流程覆盖 Batch Friend Distillation Queue。
- [x] 验收流程覆盖 dot-skill 生成 Persona Skill。
- [x] 验收流程覆盖生成好友在 MindMirror 内聊天。
- [x] 验收流程覆盖 Codex Runtime Adapter。
- [x] 验收流程覆盖 Claude Code Runtime Adapter。
- [x] 验收流程覆盖 Skill Export。
- [x] 验收流程记录当前限制和失败排查入口。

## Implementation notes

- Executable flow: `npm run acceptance:mvp`.
- Service-only harness: `npm run acceptance:mvp:service`, implemented in `src/main/mvpAcceptanceFlow.test.ts`.
- Flow documentation and troubleshooting entry points: `docs/acceptance/mvp-flow.md`.

## Blocked by

- .scratch/mindmirror-mvp/issues/01-electron-shell-built-in-personas.md
- .scratch/mindmirror-mvp/issues/02-codex-runtime-chat-path.md
- .scratch/mindmirror-mvp/issues/03-claude-code-runtime-chat-path.md
- .scratch/mindmirror-mvp/issues/04-wx-cli-wechat-connector-raw-chat-cache.md
- .scratch/mindmirror-mvp/issues/05-manual-import-fallback.md
- .scratch/mindmirror-mvp/issues/06-source-material-package-builder.md
- .scratch/mindmirror-mvp/issues/07-single-friend-dot-skill-distillation.md
- .scratch/mindmirror-mvp/issues/08-batch-friend-distillation-queue.md
- .scratch/mindmirror-mvp/issues/09-generated-friend-chat-removal.md
- .scratch/mindmirror-mvp/issues/10-skill-export.md
