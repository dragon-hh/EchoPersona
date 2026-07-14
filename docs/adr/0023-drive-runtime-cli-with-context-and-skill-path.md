# Drive runtime CLI with context and skill path

MindMirror's Codex and Claude Code Runtime Adapters directly launch or drive the local runtime CLI process for in-app chat, analysis, distillation, and artifact workflows, then stream or read the runtime's response back into the MindMirror Chat Surface.

The Codex adapter sends one uniform native stdin contract for every invocation kind. If a Skill path is present, stdin begins with `[$<SKILL.md frontmatter name>](<absolute SKILL.md path>)` followed by the current task body. The same contract is sent on first and resumed turns. If no Skill path is present, as in free analysis, stdin is the task body only. The adapter preserves attached-file paths in that body and avoids duplicating an identical explicit Skill reference already present at its start.

Claude Code retains its adapter-specific structured context prompt. MindMirror does not inline, reinterpret, or reimplement Skill instructions in either adapter; the local agent runtime loads the Skill from the supplied path.
