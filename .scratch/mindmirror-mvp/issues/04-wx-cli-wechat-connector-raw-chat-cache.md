# wx-cli 微信连接器与 Raw Chat Cache

Status: ready-for-agent

## What to build

实现第一版自动 WeChat Connector Adapter：调用本机 wx-cli 完成初始化、联系人列表读取、聊天记录读取，并把联系人、会话、消息和连接状态写入明文 Raw Chat Cache。完成后，用户可以在 MindMirror 里看到从本地微信数据读取出的联系人，并能搜索或筛选好友。

覆盖用户故事：4, 5, 6, 8, 9, 16, 17

## Acceptance criteria

- [ ] WeChat Data Connector 可以检测 wx-cli 是否可用并显示版本或不可用状态。
- [ ] Connector 可以调用 wx-cli 初始化流程，并记录初始化成功或失败状态。
- [ ] Connector 可以读取联系人列表并写入 Cache Store。
- [ ] Connector 可以按联系人读取聊天记录并写入 Raw Chat Cache。
- [ ] 联系人列表在 UI 中可见，并支持基础搜索或筛选。
- [ ] 连接、联系人读取、消息读取失败时，UI 显示明确失败状态。
- [ ] Cache Store 使用 SQLite 存结构化联系人、会话、消息和 connector state。
- [ ] 文件系统目录为后续 Source Material Package、附件和日志预留稳定位置。
- [ ] 有测试使用 captured wx-cli-like outputs 验证联系人、消息和失败状态归一化。

## Blocked by

- .scratch/mindmirror-mvp/issues/01-electron-shell-built-in-personas.md
