import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation, RuntimeStreamEvent } from "../shared/types";
import {
  buildCodexPrompt,
  CodexRuntimeAdapter,
  type CodexRuntimeAdapterOptions
} from "./codexRuntimeAdapter";

describe("Codex Runtime Adapter", () => {
  it("sends the native explicit Persona Skill reference on first and resumed turns", async () => {
    const root = await makeTempDirectory("mindmirror-codex-native-persona-skill");
    const scriptPath = await writeFakeCodexHarness(root);
    const capturePath = join(root, "prompt.txt");
    const skillPath = join(root, "karl-marx", "SKILL.md");
    await mkdir(join(root, "karl-marx"), { recursive: true });
    await writeFile(
      skillPath,
      "---\nname: karl-marx\n---\n\n# Karl Marx\n",
      "utf8"
    );
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "success",
      FAKE_CODEX_CAPTURE_PROMPT: capturePath
    });
    const invocation = {
      ...makeInvocation(skillPath),
      userMessage: "资本主义为什么会周期性地产生经济危机？"
    };
    const expectedPrompt =
      `[$karl-marx](${skillPath}) 资本主义为什么会周期性地产生经济危机？`;

    await adapter.invoke(invocation);
    expect(await readFile(capturePath, "utf8")).toBe(expectedPrompt);

    await adapter.invoke({
      ...invocation,
      sessionId: "thread:existing-karl-marx"
    });
    expect(await readFile(capturePath, "utf8")).toBe(expectedPrompt);
  });

  it("uses the same native Skill contract for analysis and artifact tasks without duplicating references", async () => {
    const root = await makeTempDirectory("mindmirror-codex-native-task-skills");
    const analysisSkillPath = join(root, "analysis", "SKILL.md");
    const distillerSkillPath = join(root, "distiller", "SKILL.md");
    await mkdir(join(root, "analysis"), { recursive: true });
    await mkdir(join(root, "distiller"), { recursive: true });
    await writeFile(
      analysisSkillPath,
      "---\nname: relationship-analysis\n---\n\n# Relationship Analysis\n",
      "utf8"
    );
    await writeFile(
      distillerSkillPath,
      "---\nname: mindmirror-friend-distiller\n---\n\n# Friend Distiller\n",
      "utf8"
    );

    await expect(
      buildCodexPrompt({
        ...makeInvocation(analysisSkillPath),
        invocationKind: "analysis",
        userMessage: "请分析聊天记录路径 E:\\chats\\alice.jsonl"
      })
    ).resolves.toBe(
      `[$relationship-analysis](${analysisSkillPath}) 请分析聊天记录路径 E:\\chats\\alice.jsonl`
    );

    const explicitDistillerPrompt =
      `[$mindmirror-friend-distiller](${distillerSkillPath})\n\n请蒸馏材料包 E:\\packages\\alice`;
    await expect(
      buildCodexPrompt({
        ...makeInvocation(distillerSkillPath),
        invocationKind: "artifact-task",
        userMessage: explicitDistillerPrompt
      })
    ).resolves.toBe(explicitDistillerPrompt);
  });

  it("sends free analysis as the task body without a synthetic runtime wrapper", async () => {
    await expect(
      buildCodexPrompt({
        ...makeInvocation(""),
        invocationKind: "analysis",
        userMessage: "请比较 E:\\chats\\alice.jsonl 和 E:\\chats\\bob.jsonl"
      })
    ).resolves.toBe(
      "请比较 E:\\chats\\alice.jsonl 和 E:\\chats\\bob.jsonl"
    );
  });

  it("keeps attachment file paths in the native Codex task body", async () => {
    const root = await makeTempDirectory("mindmirror-codex-native-attachments");
    const skillPath = join(root, "persona", "SKILL.md");
    await mkdir(join(root, "persona"), { recursive: true });
    await writeTestSkill(skillPath);
    const attachmentPath = join(root, "files", "notes.md");

    await expect(
      buildCodexPrompt({
        ...makeInvocation(skillPath),
        userMessage: "请阅读这个文件",
        attachments: [
          {
            id: "attachment:notes",
            name: "notes.md",
            path: attachmentPath,
            size: 42
          }
        ]
      })
    ).resolves.toBe(
      `[$test-persona](${skillPath}) 请阅读这个文件\n\n附件路径：\n- [notes.md](${attachmentPath})`
    );
  });

  it("fails before launching Codex when a referenced Skill has no invocation name", async () => {
    const root = await makeTempDirectory("mindmirror-codex-missing-skill-name");
    const skillPath = join(root, "SKILL.md");
    await writeFile(skillPath, "# Missing frontmatter name\n", "utf8");

    await expect(
      buildCodexPrompt(makeInvocation(skillPath))
    ).rejects.toThrow(
      `Codex Skill is missing its frontmatter name: ${skillPath}`
    );
  });

  it("rejects relative Skill paths instead of emitting an ambiguous native reference", async () => {
    await expect(
      buildCodexPrompt(makeInvocation(join("relative", "SKILL.md")))
    ).rejects.toThrow(
      `Codex Skill path must be absolute: ${join("relative", "SKILL.md")}`
    );
  });

  it("detects Codex availability and reads the final response output file", async () => {
    const root = await makeTempDirectory("mindmirror-codex-adapter");
    const scriptPath = await writeFakeCodexHarness(root);
    const capturePath = join(root, "prompt.txt");
    const skillPath = join(root, "persona", "SKILL.md");
    await mkdir(join(root, "persona"), { recursive: true });
    await writeFile(
      skillPath,
      "---\nname: test-persona\n---\n\nSECRET SKILL CONTENT SHOULD NOT BE INLINED",
      "utf8"
    );
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "success",
      FAKE_CODEX_CAPTURE_PROMPT: capturePath
    });

    await expect(adapter.getStatus()).resolves.toMatchObject({
      runtime: "codex",
      available: true,
      version: "codex-fake 1.0.0"
    });

    const result = await adapter.invoke(makeInvocation(skillPath));
    const prompt = await readFile(capturePath, "utf8");

    expect(result).toEqual({
      runtime: "codex",
      content: "file response from fake Codex"
    });
    expect(prompt).toBe(`[$test-persona](${skillPath}) hello codex`);
    expect(prompt).not.toContain("SECRET SKILL CONTENT SHOULD NOT BE INLINED");
  });

  it("surfaces a failed Codex process with stderr", async () => {
    const root = await makeTempDirectory("mindmirror-codex-failure");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "fail"
    });

    await expect(adapter.invoke(makeInvocation(skillPath))).rejects.toThrow(
      /Codex runtime failed \(exit 17\): codex failed intentionally/
    );
  });

  it("falls back to stdout when no final response file is written", async () => {
    const root = await makeTempDirectory("mindmirror-codex-stdout");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "stdout"
    });

    await expect(adapter.invoke(makeInvocation(skillPath))).resolves.toEqual({
      runtime: "codex",
      content: "stdout response from fake Codex"
    });
  });

  it("captures Codex thread ids and resumes persistent persona sessions", async () => {
    const root = await makeTempDirectory("mindmirror-codex-session");
    const scriptPath = await writeFakeCodexHarness(root);
    const capturePath = join(root, "prompt.txt");
    const argsPath = join(root, "args.json");
    const skillPath = join(root, "persona", "SKILL.md");
    const events: RuntimeStreamEvent[] = [];
    await mkdir(join(root, "persona"), { recursive: true });
    await writeFile(
      skillPath,
      "---\nname: test-persona\n---\n\n# Persona Skill",
      "utf8"
    );
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "json-session",
      FAKE_CODEX_CAPTURE_PROMPT: capturePath,
      FAKE_CODEX_CAPTURE_ARGS: argsPath
    });

    const firstResult = await adapter.invoke(makeInvocation(skillPath), (event) => {
      events.push(event);
    });
    const firstPrompt = await readFile(capturePath, "utf8");

    expect(firstResult).toEqual({
      runtime: "codex",
      content: "streamed response from fake Codex",
      sessionId: "thread:fake-codex-session"
    });
    expect(events.map((event) => event.type)).toEqual([
      "started",
      "session",
      "content"
    ]);
    expect(events[0]).toEqual({
      type: "started",
      runtime: "codex",
      invocationKind: "persona-chat",
      permissionPolicy: "danger-full-access",
      permissionArguments: ["--sandbox", "danger-full-access"]
    });
    expect(firstPrompt).toBe(`[$test-persona](${skillPath}) hello codex`);

    const resumedResult = await adapter.invoke({
      ...makeInvocation(skillPath),
      sessionId: "thread:fake-codex-session"
    });
    const resumedPrompt = await readFile(capturePath, "utf8");
    const resumedArgs = JSON.parse(await readFile(argsPath, "utf8")) as string[];

    expect(resumedResult).toMatchObject({
      runtime: "codex",
      content: "streamed response from fake Codex",
      sessionId: "thread:fake-codex-session"
    });
    expect(resumedArgs).toContain("resume");
    expect(resumedArgs).toContain("thread:fake-codex-session");
    expect(resumedArgs).toEqual(
      expect.arrayContaining(["--sandbox", "danger-full-access"])
    );
    expect(resumedArgs).not.toContain("read-only");
    expect(resumedPrompt).toContain(skillPath);
    expect(resumedPrompt).not.toContain("previous assistant context");
    expect(resumedPrompt).toBe(`[$test-persona](${skillPath}) hello codex`);
  });

  it("keeps Codex skill-use commentary out of the completed reply", async () => {
    const root = await makeTempDirectory("mindmirror-codex-multiple-agent-messages");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    const events: RuntimeStreamEvent[] = [];
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "json-multiple-agent-messages"
    });

    const result = await adapter.invoke(makeInvocation(skillPath), (event) => {
      events.push(event);
    });
    const contentEvents = events.filter(
      (event): event is Extract<RuntimeStreamEvent, { type: "content" }> =>
        event.type === "content"
    );

    expect(contentEvents).toEqual([
      {
        type: "content",
        runtime: "codex",
        content: "我会按你点名的 test-persona Persona Skill 来回应。",
        mode: "replace"
      },
      {
        type: "content",
        runtime: "codex",
        content: "\n\n最终回答",
        mode: "append"
      },
      {
        type: "content",
        runtime: "codex",
        content: "最终回答",
        mode: "replace"
      }
    ]);
    expect(result.content).toBe("最终回答");
  });

  it("does not duplicate an agent message when deltas are followed by its completed snapshot", async () => {
    const root = await makeTempDirectory("mindmirror-codex-delta-completed-message");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    const events: RuntimeStreamEvent[] = [];
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "json-delta-completed-message"
    });

    const result = await adapter.invoke(makeInvocation(skillPath), (event) => {
      events.push(event);
    });
    const streamedContent = events
      .filter(
        (event): event is Extract<RuntimeStreamEvent, { type: "content" }> =>
          event.type === "content"
      )
      .reduce(
        (content, event) =>
          event.mode === "append" ? `${content}${event.content}` : event.content,
        ""
      );

    expect(streamedContent).toBe("最终回答");
    expect(result.content).toBe("最终回答");
  });

  it("replaces streamed progress when the final answer exists only in Codex output", async () => {
    const root = await makeTempDirectory("mindmirror-codex-final-output-reconciliation");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    const events: RuntimeStreamEvent[] = [];
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "json-final-output-correction"
    });

    const result = await adapter.invoke(makeInvocation(skillPath), (event) => {
      events.push(event);
    });
    const lastContentEvent = events.filter(
      (event): event is Extract<RuntimeStreamEvent, { type: "content" }> =>
        event.type === "content"
    ).at(-1);

    expect(lastContentEvent).toEqual({
      type: "content",
      runtime: "codex",
      content: "最终回答",
      mode: "replace"
    });
    expect(result.content).toBe("最终回答");
  });

  it("fails observably when a Codex delta has no item identity", async () => {
    const root = await makeTempDirectory("mindmirror-codex-missing-delta-identity");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "json-delta-without-identity"
    });

    await expect(adapter.invoke(makeInvocation(skillPath))).rejects.toThrow(
      "Codex stream protocol error: item.delta is missing item identity."
    );
  });

  it("uses danger-full-access for every runtime invocation", async () => {
    const root = await makeTempDirectory("mindmirror-codex-unrestricted-task");
    const scriptPath = await writeFakeCodexHarness(root);
    const argsPath = join(root, "args.json");
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "success",
      FAKE_CODEX_CAPTURE_ARGS: argsPath
    });

    await adapter.invoke(makeInvocation(skillPath));
    const args = JSON.parse(await readFile(argsPath, "utf8")) as string[];

    expect(args).toEqual(
      expect.arrayContaining(["--sandbox", "danger-full-access"])
    );
    expect(args).not.toContain("read-only");
  });

  it("reports unavailable status when Codex version probing fails", async () => {
    const root = await makeTempDirectory("mindmirror-codex-unavailable");
    const scriptPath = await writeFakeCodexHarness(root);
    const adapter = makeAdapter(root, scriptPath, {
      FAKE_CODEX_MODE: "status-fail"
    });

    await expect(adapter.getStatus()).resolves.toMatchObject({
      runtime: "codex",
      available: false,
      error: expect.stringContaining("codex version failed")
    });
  });

  it("runs default invocations without a watchdog timeout", async () => {
    const root = await makeTempDirectory("mindmirror-codex-long-running");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(
      root,
      scriptPath,
      {
        FAKE_CODEX_MODE: "hang"
      },
      10
    );
    const controller = new AbortController();
    const invocation = adapter.invoke(
      makeInvocation(skillPath),
      undefined,
      {
        signal: controller.signal
      }
    );
    setTimeout(() => controller.abort(), 50);

    await expect(invocation).rejects.toThrow(/Codex runtime invocation cancelled/);
  });

  it("uses an explicit invocation timeout when one is provided", async () => {
    const root = await makeTempDirectory("mindmirror-codex-explicit-timeout");
    const scriptPath = await writeFakeCodexHarness(root);
    const skillPath = join(root, "SKILL.md");
    await writeTestSkill(skillPath);
    const adapter = makeAdapter(
      root,
      scriptPath,
      {
        FAKE_CODEX_MODE: "hang"
      },
      10
    );
    const invocation = adapter.invoke(
      makeInvocation(skillPath),
      undefined,
      {
        timeoutMs: 10
      }
    );

    await expect(invocation).rejects.toThrow(/Codex runtime timed out after 10ms/);
  });
});

function makeAdapter(
  root: string,
  scriptPath: string,
  env: NodeJS.ProcessEnv,
  timeoutMs = 5_000
): CodexRuntimeAdapter {
  const adapterOptions: CodexRuntimeAdapterOptions = {
    command: process.execPath,
    baseArgs: [scriptPath],
    cwd: root,
    env,
    outputDirectory: root,
    timeoutMs,
    useShell: false
  };

  return new CodexRuntimeAdapter(adapterOptions);
}

function makeInvocation(skillPath: string): RuntimeInvocation {
  return {
    runtime: "codex",
    invocationKind: "persona-chat",
    personaId: "built-in:test-persona",
    personaSkillPath: skillPath,
    conversationId: "conversation:built-in:test-persona",
    conversationTitle: "Test Persona",
    userMessage: "hello codex",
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

async function writeTestSkill(skillPath: string): Promise<void> {
  await writeFile(
    skillPath,
    "---\nname: test-persona\n---\n\n# Test Persona\n",
    "utf8"
  );
}

async function writeFakeCodexHarness(root: string): Promise<string> {
  const scriptPath = join(root, "fake-codex.mjs");
  await writeFile(
    scriptPath,
    `
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const mode = process.env.FAKE_CODEX_MODE ?? "success";

if (args.includes("--version")) {
  if (mode === "status-fail") {
    console.error("codex version failed");
    process.exit(9);
  }

  console.log("codex-fake 1.0.0");
  process.exit(0);
}

const prompt = readFileSync(0, "utf8");
if (process.env.FAKE_CODEX_CAPTURE_PROMPT) {
  writeFileSync(process.env.FAKE_CODEX_CAPTURE_PROMPT, prompt);
}
if (process.env.FAKE_CODEX_CAPTURE_ARGS) {
  writeFileSync(process.env.FAKE_CODEX_CAPTURE_ARGS, JSON.stringify(args));
}

if (mode === "hang") {
  setInterval(() => {}, 1000);
  await new Promise(() => {});
}

if (mode === "fail") {
  console.error("codex failed intentionally");
  process.exit(17);
}

if (mode === "stdout") {
  console.log("stdout response from fake Codex");
  process.exit(0);
}

const outputIndex = args.indexOf("--output-last-message");
if (outputIndex === -1 || !args[outputIndex + 1]) {
  console.error("missing --output-last-message");
  process.exit(18);
}

if (mode === "json-session") {
  console.log(JSON.stringify({
    type: "thread.started",
    thread_id: "thread:fake-codex-session"
  }));
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      type: "agent_message",
      text: "streamed response from fake Codex"
    }
  }));
  writeFileSync(args[outputIndex + 1], "streamed response from fake Codex");
  process.exit(0);
}

if (mode === "json-multiple-agent-messages") {
  console.log(JSON.stringify({
    type: "thread.started",
    thread_id: "thread:multiple-agent-messages"
  }));
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      id: "item_1",
      type: "agent_message",
      text: "我会按你点名的 test-persona Persona Skill 来回应。"
    }
  }));
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      id: "item_3",
      type: "agent_message",
      text: "最终回答"
    }
  }));
  writeFileSync(args[outputIndex + 1], "最终回答");
  process.exit(0);
}

if (mode === "json-delta-completed-message") {
  console.log(JSON.stringify({
    type: "thread.started",
    thread_id: "thread:delta-completed-message"
  }));
  console.log(JSON.stringify({
    type: "item.delta",
    item_id: "item_1",
    delta: "开始"
  }));
  console.log(JSON.stringify({
    type: "item.delta",
    item_id: "item_1",
    delta: "检查"
  }));
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      id: "item_1",
      type: "agent_message",
      text: "开始检查"
    }
  }));
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      id: "item_3",
      type: "agent_message",
      text: "最终回答"
    }
  }));
  writeFileSync(args[outputIndex + 1], "最终回答");
  process.exit(0);
}

if (mode === "json-final-output-correction") {
  console.log(JSON.stringify({
    type: "item.completed",
    item: {
      id: "item_1",
      type: "agent_message",
      text: "开始检查"
    }
  }));
  writeFileSync(args[outputIndex + 1], "最终回答");
  process.exit(0);
}

if (mode === "json-delta-without-identity") {
  console.log(JSON.stringify({
    type: "item.delta",
    delta: "无法归属的片段"
  }));
  writeFileSync(args[outputIndex + 1], "最终回答");
  process.exit(0);
}

console.log("progress line that should not become the reply");
writeFileSync(args[outputIndex + 1], "file response from fake Codex");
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
