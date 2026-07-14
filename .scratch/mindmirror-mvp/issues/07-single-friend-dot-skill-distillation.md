# 单好友 dot-skill 蒸馏

Status: ready-for-agent

## What to build

内置固定版本 dot-skill，并为单个好友打通 Friend Distillation：MindMirror 使用 Source Material Package 调用 dot-skill 的 `relationship` character family，生成一个 Persona Skill，并把它加入聊天列表，使用户可以点击进入聊天。

覆盖用户故事：10, 25, 26, 27, 33

## Acceptance criteria

- [ ] 应用内包含固定版本的 vendored dot-skill snapshot。
- [ ] MindMirror 可以定位 dot-skill 的 relationship flow 所需入口和 prompt/tool 资源。
- [ ] 用户可以对一个已有 Source Material Package 启动 Friend Distillation。
- [ ] 蒸馏流程调用 dot-skill，而不是 MindMirror 自己生成 persona。
- [ ] 成功后生成 Persona Skill artifacts 并写入文件系统 artifact 目录。
- [ ] 生成后的 Persona Skill 记录到 Cache Store，并出现在聊天列表。
- [ ] 蒸馏失败时记录失败状态和可读错误。
- [ ] 有测试覆盖 dot-skill invocation contract、artifact 记录和成功后聊天列表出现该好友。

## Blocked by

- .scratch/mindmirror-mvp/issues/02-codex-runtime-chat-path.md
- .scratch/mindmirror-mvp/issues/06-source-material-package-builder.md
