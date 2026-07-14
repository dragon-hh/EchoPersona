# Skill Export

Status: ready-for-agent

## What to build

实现生成好友 Persona Skill 的 Skill Export。导出包只包含生成后的 Persona Skill artifacts，不包含 Raw Chat Cache、Source Material Package、原始微信消息或其他 raw source materials。

覆盖用户故事：35, 36

## Acceptance criteria

- [ ] 用户可以对生成好友 Persona Skill 执行导出。
- [ ] 导出结果包含运行该 Persona Skill 所需的 generated skill artifacts。
- [ ] 导出结果不包含 Raw Chat Cache。
- [ ] 导出结果不包含 Source Material Package。
- [ ] 导出结果不包含原始微信聊天记录。
- [ ] 导出失败时 UI 显示可理解错误，不损坏原始 artifacts。
- [ ] 有测试验证导出内容白名单和 raw source material 排除。

## Blocked by

- .scratch/mindmirror-mvp/issues/07-single-friend-dot-skill-distillation.md
