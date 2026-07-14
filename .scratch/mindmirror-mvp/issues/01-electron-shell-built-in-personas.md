# Electron 骨架与内置 Persona

Status: ready-for-agent

## What to build

建立 MindMirror 的 Electron App Shell，让用户打开应用后看到微信式 Chat Surface、基础导航、应用数据目录初始化、初始 Cache Store，以及来自 nuwa-skill examples 的静态 Built-in Persona。这个 slice 完成后，用户不需要连接微信，也能打开一个内置 Persona 并进入聊天界面骨架。

覆盖用户故事：1, 2, 3, 16, 17, 34, 39

## Acceptance criteria

- [ ] 应用可以作为 Electron 桌面应用启动，并显示微信式主界面而不是落地页。
- [ ] 应用启动时创建或定位本地应用数据目录。
- [ ] 初始 Cache Store 可用，能记录 built-in persona 和基础会话状态。
- [ ] 内置 Persona Catalog 从 nuwa-skill example skills 中加载静态 Persona Skill 元数据。
- [ ] 用户可以在聊天列表中看到至少一个 Built-in Persona。
- [ ] 点击 Built-in Persona 会打开对应 Chat Surface。
- [ ] 重启应用后，内置 Persona 列表和基础会话入口仍可恢复。
- [ ] 有测试覆盖应用初始化、Built-in Persona Catalog 加载和基础 Chat Surface 路由。

## Blocked by

None - can start immediately
