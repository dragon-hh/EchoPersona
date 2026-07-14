# Use an explicit local agent runtime dependency

MindMirror will ship first as a local GUI orchestration layer over an existing local agent runtime, such as Codex CLI, Claude Code, OpenClaw, Hermes, or a compatible skill runner. We chose this over embedding a full runtime inside MindMirror so the first version can focus on WeChat data selection, friend distillation, Persona Skill installation/export, and chat handoff instead of rebuilding agent execution, tool permissions, model routing, logs, and skill hosting.
