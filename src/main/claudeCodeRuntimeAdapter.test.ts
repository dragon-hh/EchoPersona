import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation, RuntimeStreamEvent } from "../shared/types";
import {
  ClaudeCodeRuntimeAdapter,
  type ClaudeCodeRuntimeAdapterOptions
} from "./claudeCodeRuntimeAdapter";

describe("Claude Code Runtime Adapter", () => {
  it("detects Claude Code availability and reads stdout as the response", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-adapter");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const capturePath = join(root, "prompt.txt");
    const argsPath = join(root, "args.json");
    const skillPath = join(root, "persona", "SKILL.md");
    await mkdir(join(root, "persona"), { recursive: true });
    await writeFile(skillPath, "SECRET SKILL CONTENT SHOULD NOT BE INLINED", "utf8");
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CLAUDE_CODE_MODE: "success",
      FAKE_CLAUDE_CODE_CAPTURE_PROMPT: capturePath,
      FAKE_CLAUDE_CODE_CAPTURE_ARGS: argsPath
    });
    const events: RuntimeStreamEvent[] = [];

    await expect(adapter.getStatus()).resolves.toMatchObject({
      runtime: "claude-code",
      available: true,
      version: "claude-code-fake 1.0.0"
    });

    const result = await adapter.invoke(makeInvocation(skillPath), (event) => {
      events.push(event);
    });
    const prompt = await readFile(capturePath, "utf8");
    const args = JSON.parse(await readFile(argsPath, "utf8")) as string[];

    expect(result).toEqual({
      runtime: "claude-code",
      content: "stdout response from fake Claude Code"
    });
    expect(prompt).toContain(JSON.stringify(skillPath));
    expect(prompt).toContain("hello claude");
    expect(prompt).toContain("previous assistant context");
    expect(prompt).not.toContain("SECRET SKILL CONTENT SHOULD NOT BE INLINED");
    expect(args).toContain("--dangerously-skip-permissions");
    expect(args).not.toContain("--permission-mode");
    expect(events[0]).toEqual({
      type: "started",
      runtime: "claude-code",
      invocationKind: "persona-chat",
      permissionPolicy: "danger-full-access",
      permissionArguments: ["--dangerously-skip-permissions"]
    });
  });

  it("surfaces a failed Claude Code process with stderr", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-failure");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CLAUDE_CODE_MODE: "fail"
    });

    await expect(adapter.invoke(makeInvocation(join(root, "SKILL.md")))).rejects.toThrow(
      /Claude Code runtime failed \(exit 17\): claude code failed intentionally/
    );
  });

  it("bypasses permission checks for every runtime invocation", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-unrestricted-task");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const argsPath = join(root, "args.json");
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CLAUDE_CODE_MODE: "success",
      FAKE_CLAUDE_CODE_CAPTURE_ARGS: argsPath
    });

    await adapter.invoke(makeInvocation(join(root, "SKILL.md")));
    const args = JSON.parse(await readFile(argsPath, "utf8")) as string[];

    expect(args).toContain("--dangerously-skip-permissions");
    expect(args).not.toContain("--permission-mode");
  });

  it("fails clearly when Claude Code exits without output", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-empty");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CLAUDE_CODE_MODE: "empty"
    });

    await expect(adapter.invoke(makeInvocation(join(root, "SKILL.md")))).rejects.toThrow(
      /Claude Code runtime returned no response/
    );
  });

  it("reports unavailable status when Claude Code version probing fails", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-unavailable");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CLAUDE_CODE_MODE: "status-fail"
    });

    await expect(adapter.getStatus()).resolves.toMatchObject({
      runtime: "claude-code",
      available: false,
      error: expect.stringContaining("claude code version failed")
    });
  });

  it("runs default invocations without a watchdog timeout", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-long-running");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const adapter = makeAdapter(
      root,
      scriptPath,
      {
        FAKE_CLAUDE_CODE_MODE: "hang"
      },
      10
    );
    const controller = new AbortController();
    const invocation = adapter.invoke(
      makeInvocation(join(root, "SKILL.md")),
      undefined,
      {
        signal: controller.signal
      }
    );
    setTimeout(() => controller.abort(), 50);

    await expect(invocation).rejects.toThrow(
      /Claude Code runtime invocation cancelled/
    );
  });

  it("uses an explicit invocation timeout when one is provided", async () => {
    const root = await makeTempDirectory("mindmirror-claude-code-explicit-timeout");
    const scriptPath = await writeFakeClaudeCodeHarness(root);
    const adapter = makeAdapter(
      root,
      scriptPath,
      {
        FAKE_CLAUDE_CODE_MODE: "hang"
      },
      10
    );
    const invocation = adapter.invoke(
      makeInvocation(join(root, "SKILL.md")),
      undefined,
      {
        timeoutMs: 10
      }
    );

    await expect(invocation).rejects.toThrow(
      /Claude Code runtime timed out after 10ms/
    );
  });
});

function makeAdapter(
  root: string,
  scriptPath: string,
  env: NodeJS.ProcessEnv,
  timeoutMs = 5_000
): ClaudeCodeRuntimeAdapter {
  const adapterOptions: ClaudeCodeRuntimeAdapterOptions = {
    command: process.execPath,
    baseArgs: [scriptPath],
    cwd: root,
    env,
    timeoutMs,
    useShell: false
  };

  return new ClaudeCodeRuntimeAdapter(adapterOptions);
}

function makeInvocation(skillPath: string): RuntimeInvocation {
  return {
    runtime: "claude-code",
    invocationKind: "persona-chat",
    personaId: "built-in:test-persona",
    personaSkillPath: skillPath,
    conversationId: "conversation:built-in:test-persona",
    conversationTitle: "Test Persona",
    userMessage: "hello claude",
    context: [
      {
        id: "message:previous",
        role: "assistant",
        content: "previous assistant context",
        createdAt: "2026-07-05T00:00:00.000Z"
      }
    ]
  };
}

async function writeFakeClaudeCodeHarness(root: string): Promise<string> {
  const scriptPath = join(root, "fake-claude-code.mjs");
  await writeFile(
    scriptPath,
    `
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const mode = process.env.FAKE_CLAUDE_CODE_MODE ?? "success";

if (process.env.FAKE_CLAUDE_CODE_CAPTURE_ARGS) {
  writeFileSync(process.env.FAKE_CLAUDE_CODE_CAPTURE_ARGS, JSON.stringify(args));
}

if (args.includes("--version")) {
  if (mode === "status-fail") {
    console.error("claude code version failed");
    process.exit(9);
  }

  console.log("claude-code-fake 1.0.0");
  process.exit(0);
}

const prompt = readFileSync(0, "utf8");
if (process.env.FAKE_CLAUDE_CODE_CAPTURE_PROMPT) {
  writeFileSync(process.env.FAKE_CLAUDE_CODE_CAPTURE_PROMPT, prompt);
}

if (!args.includes("--print") || !args.includes("--output-format") || !args.includes("text")) {
  console.error("missing Claude Code print args");
  process.exit(18);
}

if (mode === "hang") {
  setInterval(() => {}, 1000);
  await new Promise(() => {});
}

if (mode === "fail") {
  console.error("claude code failed intentionally");
  process.exit(17);
}

if (mode === "empty") {
  process.exit(0);
}

console.log("stdout response from fake Claude Code");
process.exit(0);
`,
    "utf8"
  );

  return scriptPath;
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
