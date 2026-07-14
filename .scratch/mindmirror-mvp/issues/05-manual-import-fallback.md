# Manual Import Fallback

Status: ready-for-agent

## What to build

实现 Manual Import Fallback，让用户在自动 WeChat Data Connector 失败或不可用时，可以导入 PyWxDump、WeChatMsg、WeChatDataAnalysis、wx-cli 或类似工具的导出结果。导入后的联系人、会话和消息必须归一化到与 wx-cli 自动连接相同的 Cache Store 模型。

覆盖用户故事：7, 15, 20

## Acceptance criteria

- [ ] UI 在自动连接失败时提供 Manual Import Fallback 入口。
- [ ] 用户可以选择本地导出文件或目录作为导入来源。
- [ ] 至少支持一种结构化导出格式的端到端导入，其他格式可以以清晰的 unsupported 状态呈现。
- [ ] 导入结果归一化为与 wx-cli connector 相同的联系人、会话和消息模型。
- [ ] 导入失败时显示可理解的错误状态，不破坏已有缓存。
- [ ] 导入后的联系人可以进入后续 Source Material Package Builder。
- [ ] 有测试覆盖成功导入、格式不支持、文件缺失和解析失败。

## Blocked by

- .scratch/mindmirror-mvp/issues/04-wx-cli-wechat-connector-raw-chat-cache.md
