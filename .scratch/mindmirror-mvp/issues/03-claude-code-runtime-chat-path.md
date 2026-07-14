# Claude Code 运行时聊天路径

Status: ready-for-agent

## What to build

基于 Codex adapter 已验证的 Runtime Invocation 合约，实现 Claude Code Runtime Adapter。用户可以在 MindMirror 内选择 Claude Code runtime，MindMirror 传入 Persona Skill 路径、用户消息和上下文，由 Claude Code 自己加载 skill 并返回回复。

覆盖用户故事：29, 30, 31, 32, 34

## Acceptance criteria

- [ ] 设置或运行时状态中可以检测 Claude Code 是否可用。
- [ ] Claude Code Runtime Adapter 使用与 Codex adapter 一致的 Runtime Invocation 输入模型。
- [ ] Adapter 不内联或重新解释 Persona Skill 内容，只传 skill 路径和任务上下文。
- [ ] Chat Surface 可以通过 Claude Code adapter 发起一次消息并显示返回内容。
- [ ] Claude Code 不可用或调用失败时，Chat Surface 显示可理解的失败状态。
- [ ] 有 fake Claude Code process 或测试 harness 覆盖成功、失败和输出读取行为。
- [ ] Codex 和 Claude Code 可以在同一应用设置中被区分和选择。

## Blocked by

- .scratch/mindmirror-mvp/issues/01-electron-shell-built-in-personas.md
- .scratch/mindmirror-mvp/issues/02-codex-runtime-chat-path.md
