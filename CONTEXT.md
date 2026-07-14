# MindMirror

MindMirror is a local-first product for turning WeChat contacts and chat history into task-ready Persona Skills. It presents a WeChat-like conversational interface while keeping sensitive contact data and execution under the user's local control.

The chat appearance is an interaction metaphor, not the product's capability boundary. A message can ask a Persona-backed Local Agent Runtime to answer, investigate, execute commands, operate files, run tools, analyze data, or produce artifacts. When Codex is selected, local Codex performs that work with the unrestricted runtime policy; the Persona shapes how the agent reasons and communicates, not what categories of work it may perform.

## Language

**Persona Skill**:
A portable skill that represents one chat persona, such as a WeChat friend or built-in public figure persona. It contains the distilled speaking style and interaction behavior needed for an AI agent to simulate that persona.
_Avoid_: Digital friend, AI character, model

**Skill Export**:
The portable output of a generated Persona Skill. In the first version, Skill Export contains only the generated skill artifacts and excludes Raw Chat Cache records and Source Material Packages.
_Avoid_: Data export, full provenance bundle

**Friend Distillation**:
The process of turning a selected WeChat friend's chat history into a Persona Skill.
_Avoid_: Training, fine-tuning, cloning

**Batch Friend Distillation**:
The workflow where a user selects multiple WeChat friends and MindMirror creates one independent Persona Skill per selected friend.
_Avoid_: Group persona, merged friend skill, blended persona

**Distillation Queue**:
The background queue that runs Batch Friend Distillation one friend at a time and exposes each friend's status, such as queued, extracting, distilling, ready, or failed.
_Avoid_: Synchronous wizard, parallel distillation swarm

**Distillation Skill**:
An external skill, such as dot-skill or nuwa-skill, that MindMirror invokes to turn prepared source material and persona intent into a Persona Skill.
_Avoid_: Built-in distiller, custom model, generator

**Vendored Distillation Skill**:
A fixed snapshot of a Distillation Skill bundled with MindMirror. The first version vendors dot-skill so friend distillation does not depend on a user-managed installation or a first-run network download.
_Avoid_: User-installed dependency, live GitHub dependency

**Built-in Persona**:
A static Persona Skill bundled with MindMirror before the user imports any WeChat contacts, such as a public-figure-style persona. Built-in Personas are fixed, audited snapshots from nuwa-skill examples or other redistributable Persona Skill repositories. Every bundled directory is declared in the provenance catalog with an immutable revision, license file, real-person display name, and Chinese introduction, and has an attributed real-photo avatar mapping; Built-in Personas are not refreshed in place.
_Avoid_: Celebrity bot, preset friend, refreshed persona

**MVP Acceptance**:
The first releasable MindMirror milestone. It must include the full V1 loop: wx-cli WeChat connection, friend distillation through dot-skill, a background queue, in-app chat, Codex and Claude Code runtime adapters, built-in static nuwa personas, and Skill Export.
_Avoid_: single-friend prototype, partial demo

**Local Agent Runtime**:
The local agent environment that turns natural-language intent into both responses and actions. It runs extraction, distillation, command execution, file operations, analysis, artifact production, and conversational workflows through tools such as Codex CLI, Claude Code, or compatible skill runners.
_Avoid_: Backend, cloud service, text-only chatbot engine

**Runtime Adapter**:
The MindMirror integration layer for one Local Agent Runtime. The first version ships Codex and Claude Code adapters while keeping the product architecture open for OpenClaw, Hermes, and other compatible runtimes later.
_Avoid_: Runtime abstraction, hard-coded CLI integration

**Runtime Invocation**:
The action of launching or driving a Local Agent Runtime from MindMirror with the relevant task intent and Skill path. The invocation may produce text, execute commands, change local files, call tools, or create artifacts. For Codex, every invocation with a Skill path begins with the native `[$name](absolute SKILL.md path)` reference on both first and resumed turns; invocations without a Skill send the task body directly. MindMirror does not inline or reinterpret the skill; the runtime loads and applies it from disk.
_Avoid_: Prompt-only simulation, manual skill parsing, response-only completion

**Cloud Model Handoff**:
The default behavior where MindMirror may send Source Material Packages, including raw chat content, through the user's configured Local Agent Runtime or API-backed model provider for distillation and chat.
_Avoid_: Strict local-only processing, per-run raw-data approval

**WeChat Data Connector**:
The local workflow MindMirror owns for discovering the user's WeChat account, reading local WeChat data, extracting contacts, and retrieving chat history for selected contacts.
_Avoid_: Importer, manual export, scraper

**WeChat Connector Adapter**:
The integration layer for one WeChat data tool. The first version implements automatic connection through wx-cli and prewarms wx-daemon during application startup, while PyWxDump, WeChatMsg, WeChatDataAnalysis, and similar tools are handled as Manual Import Fallback formats.
_Avoid_: Single hard-coded parser, tool-specific product flow

**Manual Import Fallback**:
The recovery path that lets a user continue by providing chat data exported by another local tool when the WeChat Data Connector cannot complete a step automatically.
_Avoid_: Primary import path, bring-your-own-data mode

**Raw Chat Cache**:
The long-lived plaintext local cache of extracted WeChat chat records that MindMirror keeps by default for search, re-distillation, debugging, and incremental updates.
_Avoid_: Temporary import, full WeChat database copy

**Cache Store**:
The local storage layout for MindMirror data. The first version uses SQLite for structured contacts, conversations, messages, indexes, and task state, plus filesystem directories for Source Material Packages, generated Persona Skills, exports, and attachments.
_Avoid_: JSON-only cache, database-only artifact store

**Source Material Package**:
The prepared input bundle MindMirror passes to a Distillation Skill for a selected contact or persona. For WeChat friends, it defaults to the complete bilateral private chat between the user and the selected contact, with shared group-chat material available only as an explicit opt-in enhancement. The package contains both a Markdown transcript for agent reading and JSONL messages for structured processing.
_Avoid_: Training dataset, raw export, prompt dump

**Chat Surface**:
The WeChat-like natural-language action surface through which a user gives tasks to a Persona-backed Local Agent Runtime. It renders conversation, progress, errors, tool activity, and resulting artifacts, but does not limit work to conversational replies. Its conversation list keeps pinned chats first and otherwise orders chats by latest visible message activity. MindMirror defaults to this in-app surface while still allowing generated Persona Skills to be exported or installed into an external Local Agent Runtime.
_Avoid_: Messaging-only chat, text response box, read-only persona conversation, external runtime only

**Referenced Chat Records**:
One or more WeChat friend or group conversations that the user explicitly attaches to a Chat Surface task. The reference picker lists contacts even before their history is cached and provides the same explicit chat-record synchronization action as the analysis workspace; a selected target becomes referenceable after synchronization succeeds. MindMirror then generates an Analysis Source Package and appends only its local directory, Summary, Messages JSONL, Metadata paths, and a short usage note to the Runtime Invocation; it does not inline the selected chat body into the instruction or replace the user-visible question.
_Avoid_: Hidden full-context injection, copied transcript prompt, analysis-only selection

**Chat Screenshot**:
A user-selected rectangular region of the display captured from the Chat Surface. MindMirror hides its main window before capture, presents a local full-screen selection overlay on the display under the cursor, saves the confirmed crop as a PNG under the app attachment directory, and adds it to the composer through the same Chat Attachment path as a selected file. Escape or Cancel returns without creating an attachment; capture and file errors remain visible in the originating conversation.
_Avoid_: Silent full-screen capture, clipboard-only image, inline base64 prompt

**Electron App Shell**:
The first-version desktop application shell for MindMirror, using a web UI with local filesystem, process, and runtime orchestration through Electron.
_Avoid_: Browser-only app, Tauri shell

**Friend List Removal**:
The action of removing a Persona Skill from the visible MindMirror chat list while keeping its Raw Chat Cache and generated Persona Skill available for later recovery or reuse.
_Avoid_: Permanent deletion, data purge
