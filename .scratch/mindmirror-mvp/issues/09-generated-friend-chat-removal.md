# 生成好友聊天与 Friend List Removal

Status: ready-for-agent

## What to build

让生成后的好友 Persona Skill 成为一等聊天对象。用户可以在 MindMirror 内和生成好友聊天；也可以执行 Friend List Removal，把好友从可见聊天列表隐藏，但 Raw Chat Cache、Source Material Package 和生成的 Persona Skill 继续保留。

覆盖用户故事：18, 19, 27, 33, 34, 40

## Acceptance criteria

- [ ] 生成后的好友 Persona Skill 可以像 Built-in Persona 一样出现在聊天列表。
- [ ] 用户点击生成好友后进入 Chat Surface。
- [ ] Chat Surface 使用选定 Runtime Adapter 和 Persona Skill path 发起聊天。
- [ ] 用户可以从可见聊天列表移除生成好友。
- [ ] Friend List Removal 只隐藏该好友，不删除 Raw Chat Cache。
- [ ] Friend List Removal 不删除 Source Material Package。
- [ ] Friend List Removal 不删除生成的 Persona Skill artifacts。
- [ ] UI 文案不暗示这是永久删除或数据清理。
- [ ] 有测试覆盖生成好友聊天、隐藏好友和数据保留。

## Blocked by

- .scratch/mindmirror-mvp/issues/07-single-friend-dot-skill-distillation.md
