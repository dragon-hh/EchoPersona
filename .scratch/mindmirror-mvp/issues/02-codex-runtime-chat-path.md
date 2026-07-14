# Codex 运行时聊天路径

Status: ready-for-agent

## What to build

实现 Codex Runtime Adapter，让 MindMirror 可以从 Chat Surface 驱动本地 Codex runtime。MindMirror 向 Codex 传入用户消息、会话上下文和 Persona Skill 路径，由 Codex 自己加载并应用 skill，然后把回复显示回应用内聊天界面。

覆盖用户故事：28, 30, 31, 32, 34, 37, 38

## Acceptance criteria

- [ ] 设置或运行时状态中可以检测 Codex 是否可用。
- [ ] Codex Runtime Adapter 接收统一的 Runtime Invocation 请求，包括 persona skill path、用户消息和上下文。
- [ ] Adapter 不内联或重新解释 Persona Skill 内容，只传 skill 路径和任务上下文。
- [ ] Chat Surface 可以通过 Codex adapter 发起一次消息并显示返回内容。
- [ ] Codex 不可用或调用失败时，Chat Surface 显示可理解的失败状态。
- [ ] 有 fake Codex process 或测试 harness 覆盖成功、失败和输出读取行为。
- [ ] Built-in Persona 可通过 Codex 路径完成一次 in-app chat 验证。

## Blocked by

- .scratch/mindmirror-mvp/issues/01-electron-shell-built-in-personas.md
