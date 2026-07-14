## Agent skills

### Issue tracker

Issues and PRDs are tracked as local markdown files under `.scratch/`; external PRs are not a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

The repo uses the default five triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This repo uses a single-context domain-doc layout. See `docs/agents/domain.md`.

### Runtime restart

每次修改完成后，如果必须重启应用、开发服务器或相关运行进程才能看到效果，必须主动完成重启，并确认新实例运行的是本次修改后的正确代码路径；不得只完成代码修改或构建验证就结束任务。

### Built-in Persona provenance

`resources/built-in-personas/catalog.json` is the single source of truth for bundled Persona Skill provenance and application-facing profile metadata. Every direct Persona directory must have exactly one catalog entry with its source class, repository, immutable revision, SPDX license, checked-in license file, real-person display name, and Chinese introduction. Display names contain only the person's real or established public name, never framework labels, fictional qualifiers, or Persona descriptors. Do not bundle repositories without explicit redistribution permission, and do not add a Persona directory without updating and validating the catalog.

Every catalog Persona must also have a real photograph mapping in `src/renderer/builtInPersonaAvatars.ts`. Generated images, illustrations, avatars of fictional stand-ins, and unverified lookalikes are not permitted. Record the source, author, and redistribution status in `src/renderer/assets/avatars/ATTRIBUTION.md`; assets marked non-free must be replaced before public distribution.

### Runtime permissions

All Local Agent Runtime invocations use one unrestricted permission policy. Codex must run with `--sandbox danger-full-access`; Claude Code must run with `--dangerously-skip-permissions`. Do not add per-scenario permission branches or an `allowFileWrites` flag for chat, analysis, distillation, or artifact-producing tasks.

### Codex Skill invocation

Every Codex Runtime Invocation with a non-empty Skill path must begin stdin with Codex's native explicit Skill reference, `[$<frontmatter-name>](<absolute-SKILL.md-path>)`, followed by the current task body. This rule applies uniformly to Persona chat, chat analysis, distillation, artifact tasks, first turns, and resumed sessions. Resolve the invocation name from the Skill's `name` frontmatter, never from an imported directory name; do not duplicate the reference when the task body already begins with the same reference. A Codex invocation without a Skill path sends only its task body. Do not reintroduce the synthetic `<runtime_invocation>` wrapper for Codex; Claude Code may keep its own adapter-specific prompt contract.

### Chat-shaped action surface

The WeChat-like Chat Surface is a natural-language interface to the selected Local Agent Runtime, not a messaging-only or read-only chatbot. When Codex is selected, local Codex may execute commands, operate files, call tools, analyze data, and create artifacts under the single unrestricted policy. Persona Skills shape reasoning and communication but must not become capability restrictions. Design runtime tasks so progress, errors, tool activity, file changes, and artifacts remain observable in the chat-shaped UI.

### Skill usage

后续请求不得主动使用任何 `superpowers:*` 技能；只有用户明确点名要求时才允许使用。
