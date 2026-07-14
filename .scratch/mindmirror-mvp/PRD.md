# MindMirror MVP PRD

Status: ready-for-agent

## Problem Statement

用户想把本地微信聊天记录变成可聊天、可导出的 Persona Skill，但现在需要自己拼接微信数据解析工具、聊天记录导出工具、蒸馏 skill、Codex 或 Claude Code 等本地 agent runtime。这个过程门槛高、步骤散、失败状态不清晰，也没有一个微信式界面让用户直接选择好友、等待蒸馏、点击聊天。

MindMirror 要解决的问题是：用户打开一个桌面应用后，可以看到预装的 Built-in Persona，也可以连接本地微信数据，选择一个或多个微信好友，自动生成对应的 Persona Skill，并在 MindMirror 内直接聊天，同时保留导出到本地 agent runtime 的能力。

## Solution

MindMirror MVP 是一个 Electron 桌面应用，提供微信式 Chat Surface、本地 WeChat Data Connector、Raw Chat Cache、Batch Friend Distillation、Distillation Queue、Codex 和 Claude Code Runtime Adapters、静态 Built-in Persona Catalog，以及 Skill Export。

MVP 使用 wx-cli 作为第一版自动 WeChat Connector Adapter。MindMirror 负责调用 wx-cli 初始化、读取联系人、读取会话消息、导出消息和提取附件；PyWxDump、WeChatMsg、WeChatDataAnalysis 等工具先作为 Manual Import Fallback 输入格式处理。

好友蒸馏不由 MindMirror 自己实现算法。MindMirror 内置固定版本 dot-skill，默认调用 dot-skill 的 `relationship` character family。MindMirror 负责准备 Source Material Package：默认包含用户与目标好友的完整私聊双边会话，可选加入共同群聊材料；每个 package 同时包含 Markdown transcript 和 JSONL messages。dot-skill 负责把这些材料转成 Persona Skill。

用户多选好友时，MindMirror 执行 Batch Friend Distillation：每个好友生成一个独立 Persona Skill。Distillation Queue 在后台逐个处理好友，并展示 queued、extracting、distilling、ready、failed 等状态。

MindMirror 默认在应用内聊天。Codex 和 Claude Code Runtime Adapters 会驱动对应 CLI 进程，向 runtime 传入上下文和 Persona Skill 路径，由 runtime 自己加载和应用 skill。MindMirror 不重新解释或内联 skill 指令。

MVP 还会内置静态 public-figure Persona Skills，这些 Built-in Personas 直接复制自 nuwa-skill examples。第一版不支持新增、刷新或重新生成名人 Persona。好友 Persona Skill 可以导出，但 Skill Export 只包含生成后的 skill artifacts，不包含 Raw Chat Cache、Source Material Package 或原始微信聊天记录。

## User Stories

1. As a MindMirror user, I want to open a desktop app that looks and behaves like a chat product, so that I can start using personas without learning command-line workflows.
2. As a MindMirror user, I want to see built-in personas immediately after opening the app, so that I can try the product before connecting WeChat.
3. As a MindMirror user, I want built-in public-figure personas to be available without generation, so that clicking one starts a chat immediately.
4. As a MindMirror user, I want MindMirror to connect to my local WeChat data, so that I do not have to manually stitch together separate export tools.
5. As a MindMirror user, I want the WeChat connection flow to show step status, so that I know whether MindMirror is initializing, reading contacts, extracting history, or failing.
6. As a MindMirror user, I want MindMirror to use wx-cli automatically when available, so that the app can discover contacts and messages from the local machine.
7. As a MindMirror user, I want a fallback import path when automatic WeChat connection fails, so that I can continue with exports from PyWxDump, WeChatMsg, WeChatDataAnalysis, wx-cli, or similar tools.
8. As a MindMirror user, I want to see my WeChat contacts in the app, so that I can choose which friends to distill.
9. As a MindMirror user, I want to search or filter contacts, so that I can find a specific friend quickly.
10. As a MindMirror user, I want to select one friend and start Friend Distillation, so that MindMirror can create a Persona Skill for that friend.
11. As a MindMirror user, I want to select multiple friends, so that MindMirror can run Batch Friend Distillation.
12. As a MindMirror user, I want multi-select to create one independent Persona Skill per friend, so that each friend remains a separate persona.
13. As a MindMirror user, I want distillation jobs to run in the background, so that I can keep using the app while work continues.
14. As a MindMirror user, I want to see each selected friend's queue status, so that I understand whether they are queued, extracting, distilling, ready, or failed.
15. As a MindMirror user, I want failed distillation jobs to show a useful failure state, so that I can decide whether to retry or use manual import.
16. As a MindMirror user, I want MindMirror to cache extracted chat data locally, so that re-distillation and search do not require reconnecting to WeChat every time.
17. As a MindMirror user, I want the Raw Chat Cache to be convenient and inspectable, so that local debugging and repeated generation are easy.
18. As a MindMirror user, I want MindMirror to preserve generated Persona Skills even if I remove a friend from the visible chat list, so that I can restore or export them later.
19. As a MindMirror user, I want removing a friend from the chat list to be reversible, so that I do not accidentally lose generated skills.
20. As a MindMirror user, I want MindMirror to generate a Source Material Package for a selected friend, so that dot-skill receives clean input rather than raw tool output.
21. As a MindMirror user, I want the default Source Material Package to use my private chat with the selected friend, so that the generated persona is grounded in our direct relationship.
22. As a MindMirror user, I want group-chat material to be optional, so that I can decide when extra context is worth including.
23. As a MindMirror user, I want Source Material Packages to include a readable transcript, so that agent runtimes can reason over the conversation effectively.
24. As a MindMirror user, I want Source Material Packages to include structured JSONL, so that MindMirror can reproduce, filter, and inspect the exact selected messages.
25. As a MindMirror user, I want MindMirror to use a bundled dot-skill version, so that friend distillation works without me installing dot-skill separately.
26. As a MindMirror user, I want generated friend personas to use dot-skill's relationship flow, so that the distillation is based on a tool designed for personally known relationships.
27. As a MindMirror user, I want generated personas to become chat-ready Persona Skills, so that I can talk with them immediately in MindMirror.
28. As a MindMirror user, I want MindMirror to support Codex as a runtime, so that I can use my configured Codex environment for chatting and distillation workflows.
29. As a MindMirror user, I want MindMirror to support Claude Code as a runtime, so that I can use my configured Claude Code environment for chatting and distillation workflows.
30. As a MindMirror user, I want runtime configuration to be explicit, so that I can see whether Codex or Claude Code is available.
31. As a MindMirror user, I want MindMirror to pass the Persona Skill path to the runtime, so that the runtime loads the skill itself.
32. As a MindMirror user, I want MindMirror to stream or display runtime responses inside the app, so that I stay in the Chat Surface instead of switching tools.
33. As a MindMirror user, I want the generated persona to appear in my chat list when ready, so that clicking it starts a conversation.
34. As a MindMirror user, I want in-app conversations with generated friends and built-in personas to share the same chat experience, so that the product feels consistent.
35. As a MindMirror user, I want to export a generated Persona Skill, so that I can install or reuse it outside MindMirror.
36. As a MindMirror user, I want Skill Export to exclude raw chat records, so that sharing the exported skill does not automatically share the source messages.
37. As a MindMirror user, I want the app to prioritize convenience over strict privacy controls, so that the happy path stays fast and low-friction.
38. As a MindMirror user, I want cloud-backed runtimes to work without per-run raw-data approval prompts, so that distillation and chat do not stop at every model call.
39. As a MindMirror user, I want MindMirror to keep enough local state to recover from app restarts, so that queued and completed distillation work is not lost.
40. As a MindMirror user, I want clear labels for actions like removing a friend, so that I understand whether I am hiding an item or deleting data.
41. As a MindMirror user, I want the MVP to include the complete V1 loop, so that I can evaluate the real product rather than a partial prototype.

## Implementation Decisions

- Build MindMirror as an Electron App Shell.
- Use a WeChat-like Chat Surface as the primary UI, not a marketing page or command-line workflow.
- Use a WeChat Data Connector boundary for all WeChat access.
- Use WeChat Connector Adapters internally.
- Implement wx-cli as the only automatic WeChat Connector Adapter in MVP.
- Treat PyWxDump, WeChatMsg, WeChatDataAnalysis, wx-cli exports, and similar external exports as Manual Import Fallback inputs.
- Keep a Raw Chat Cache by default.
- Store the Raw Chat Cache as plaintext local data.
- Do not provide product-level data cleanup controls in MVP.
- Friend List Removal only hides the Persona Skill from the visible chat list; it does not purge Raw Chat Cache or generated skills.
- Use a Cache Store made of SQLite plus filesystem artifacts.
- SQLite owns structured contacts, conversations, messages, search indexes, connector state, runtime state, and Distillation Queue state.
- Filesystem artifacts hold Source Material Packages, generated Persona Skills, Skill Exports, attachments, logs, and other larger artifacts.
- Generate Source Material Packages for friend distillation.
- Default Source Material Package content is the complete bilateral private chat between the user and the selected contact.
- Shared group-chat material is optional and not included by default.
- Source Material Packages contain both Markdown transcript and JSONL messages.
- The Markdown transcript is the default agent-readable input.
- JSONL messages are kept for structured processing, reproducibility, filtering, and statistics.
- Delegate Persona Skill generation to Distillation Skills.
- Vendor a fixed dot-skill snapshot in the app.
- Use dot-skill as the default backend for WeChat friend distillation.
- Invoke dot-skill's `relationship` character family for WeChat friends.
- Do not implement MindMirror's own persona-generation algorithm.
- Batch Friend Distillation means one selected friend produces one independent Persona Skill.
- Do not support blended or group personas in MVP.
- Run Batch Friend Distillation through a background Distillation Queue.
- Process Distillation Queue items one at a time.
- Expose queue statuses including queued, extracting, distilling, ready, and failed.
- Default chatting happens inside MindMirror.
- Support external runtime export or installation as a secondary path.
- Implement Runtime Adapters for Codex and Claude Code in MVP.
- Runtime Invocation drives the local runtime CLI with task context and Persona Skill path.
- MindMirror does not inline, parse, or reinterpret generated Persona Skill instructions for chat.
- Local Agent Runtime is responsible for loading and applying the skill.
- Allow default Cloud Model Handoff through configured runtime or API-backed model provider.
- Do not require per-run approval before raw Source Material Packages are handed to configured cloud-backed runtimes.
- Ship static Built-in Personas copied from existing nuwa-skill example skills.
- Do not support adding new public-figure personas in MVP.
- Do not support refreshing built-in personas in MVP.
- Treat built-in public-figure personas as fixed bundled assets.
- Skill Export includes only generated Persona Skill artifacts.
- Skill Export excludes Raw Chat Cache, Source Material Packages, original WeChat messages, and other raw source materials.
- MVP Acceptance is the full V1 loop: wx-cli WeChat connection, friend selection, Batch Friend Distillation, dot-skill generation, in-app chat, Codex and Claude Code adapters, built-in static nuwa personas, and Skill Export.

## Testing Decisions

- Tests should focus on externally observable behavior: connector results, cache records, package outputs, queue transitions, runtime invocation contracts, generated artifact presence, and UI-visible state.
- Avoid testing implementation details such as internal helper order, private formatting helpers, or exact process-spawning internals beyond the public adapter contract.
- WeChat Connector Adapter tests should use captured wx-cli-like outputs and verify normalized contacts, conversations, messages, attachments, and failure states.
- Manual Import Fallback tests should verify supported import formats normalize into the same internal message model as wx-cli results.
- Cache Store tests should verify contacts, conversations, messages, queue state, and runtime state persist across app restarts.
- Source Material Package Builder tests should verify Markdown transcript and JSONL output are generated from the same selected message set.
- Source Material Package tests should verify private chat is default and group-chat material is excluded unless explicitly selected.
- Distillation Queue tests should verify multi-select creates one job per friend and processes jobs one at a time.
- Distillation Queue tests should verify state transitions for success, failure, retry, and app restart recovery.
- Distillation Skill Runtime tests should verify MindMirror invokes vendored dot-skill through the expected relationship flow and records generated artifacts.
- Runtime Adapter tests should verify Codex and Claude Code adapters receive context plus Persona Skill path and surface output back to the app.
- Runtime Adapter tests should use fake local runtime executables or process harnesses before relying on real Codex or Claude Code.
- Chat Surface tests should verify built-in personas and generated friend personas can both be selected and chatted with through the same UI path.
- Built-in Persona Catalog tests should verify bundled nuwa example skills are discoverable and chat-ready without generation.
- Skill Export tests should verify exported packages include generated skill artifacts and exclude raw source material.
- End-to-end MVP tests should cover the full happy path from wx-cli contact discovery to generated friend chat and export.
- End-to-end fallback tests should cover manual import when automatic WeChat connection fails.

## Out of Scope

- Building a new persona-generation algorithm inside MindMirror.
- Training or fine-tuning a model.
- Strict local-only processing.
- Encrypted Raw Chat Cache.
- Product-level data cleanup controls.
- Permanent deletion behavior for Friend List Removal.
- Adding new public-figure personas.
- Refreshing built-in public-figure personas.
- Running nuwa-skill generation inside MVP.
- Blended group personas from multiple selected friends.
- Parallel distillation of multiple friends.
- OpenClaw, Hermes, Cursor, or other Runtime Adapters beyond Codex and Claude Code.
- Automatic connector implementations for PyWxDump, WeChatMsg, or WeChatDataAnalysis.
- Exporting raw chat records or Source Material Packages as part of Skill Export.
- Mobile app support.
- Browser-only local web app support.
- Tauri desktop shell.

## Further Notes

- The MVP intentionally prioritizes convenience over privacy. Raw Chat Cache is plaintext, retained by default, and may be handed to cloud-backed runtimes once configured.
- The product should still avoid misleading language. Actions that hide friends from the visible chat list must not imply data purge.
- The app should surface connector and queue failure states clearly because WeChat local data access can fail due to path, permission, version, tool, or decryption issues.
- Built-in Persona selection should be driven by available nuwa-skill example assets, with the first bundled set chosen from existing examples such as Zhang Xuefeng, Munger, Naval, Steve Jobs, Feynman, Paul Graham, and similar ready-made skills.
- The next step after this PRD is to split the MVP into local markdown issues and implement each issue in a fresh context.
