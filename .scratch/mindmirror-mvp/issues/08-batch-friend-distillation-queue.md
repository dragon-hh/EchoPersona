# Batch Friend Distillation Queue

Status: ready-for-agent

## What to build

实现 Batch Friend Distillation 的后台 Distillation Queue。用户多选好友后，MindMirror 为每个好友创建一个独立任务，后台一次处理一个任务，并为每个任务展示 queued、extracting、distilling、ready、failed 等状态。

覆盖用户故事：11, 12, 13, 14, 15, 39

## Acceptance criteria

- [ ] 用户可以多选微信好友并提交批量蒸馏。
- [ ] 每个选中好友创建一个独立 Distillation Queue job。
- [ ] 队列一次只处理一个好友任务。
- [ ] 每个任务暴露 queued、extracting、distilling、ready、failed 状态。
- [ ] 队列状态持久化到 Cache Store，应用重启后可恢复。
- [ ] 单个任务失败不会阻塞后续任务继续处理。
- [ ] 用户可以在 UI 中看到每个好友的当前任务状态。
- [ ] 有测试覆盖多选建 job、串行处理、失败隔离和重启恢复。

## Blocked by

- .scratch/mindmirror-mvp/issues/07-single-friend-dot-skill-distillation.md
