# Source Material Package Builder

Status: ready-for-agent

## What to build

为选中的微信好友生成 Source Material Package。默认材料是用户与目标好友的完整私聊双边会话；共同群聊材料只能作为显式可选增强。每个 package 必须同时生成 agent-readable Markdown transcript 和 machine-readable JSONL messages，并记录 metadata。

覆盖用户故事：20, 21, 22, 23, 24

## Acceptance criteria

- [ ] 用户可以从联系人详情或蒸馏入口为单个好友生成 Source Material Package。
- [ ] 默认 package 只包含该好友与用户的私聊双边会话。
- [ ] 共同群聊材料默认不包含。
- [ ] UI 或调用参数允许显式选择加入共同群聊材料。
- [ ] 每个 package 生成 Markdown transcript。
- [ ] 每个 package 生成 JSONL messages。
- [ ] Markdown 和 JSONL 来自同一组选中消息。
- [ ] Package metadata 记录好友标识、时间范围、消息数量、来源 connector、选项和生成时间。
- [ ] 有测试验证默认私聊范围、群聊 opt-in、Markdown 输出、JSONL 输出和 metadata。

## Blocked by

- .scratch/mindmirror-mvp/issues/04-wx-cli-wechat-connector-raw-chat-cache.md
