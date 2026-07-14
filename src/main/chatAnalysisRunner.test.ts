import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type {
  AnalysisRunSummary,
  AppDataDirectories,
  RuntimeInvocation,
  RuntimeKind
} from "../shared/types";
import { openCacheStore, type CacheStore } from "./cacheStore";
import type { RuntimeAdapter, RuntimeInvokeOptions } from "./runtimeAdapter";
import { ChatAnalysisRunner } from "./chatAnalysisRunner";
import {
  deleteCustomAnalysisSkill,
  importAnalysisSkillDirectory,
  listAnalysisSkills
} from "./analysisSkillCatalog";

describe("Chat Analysis Runner", () => {
  it("runs a selected analysis skill against cached multi-target chat records", async () => {
    const fixture = await makeRunnerFixture();
    const invocations: RuntimeInvocation[] = [];
    const invokeOptions: RuntimeInvokeOptions[] = [];
    const observedRuns: AnalysisRunSummary[] = [];
    const runner = new ChatAnalysisRunner({
      store: fixture.store,
      appData: fixture.appData,
      runtimeAdapters: {
        codex: makeRuntimeAdapter(
          "codex",
          "analysis result",
          invocations,
          invokeOptions
        ),
        "claude-code": makeRuntimeAdapter("claude-code", "", [])
      },
      analysisSkillCatalog: fixture.analysisSkillCatalog
    });
    const skill = listAnalysisSkills(fixture.analysisSkillCatalog)[0]!;

    const started = runner.startChatAnalysis(
      {
        runtime: "codex",
        targetUsernames: ["alice", "team@chatroom"],
        analysisSkillId: skill.id,
        freeInstruction: "重点看反证。"
      },
      (run) => {
        observedRuns.push(run);
      }
    );
    await waitFor(() => fixture.store.getAnalysisRun(started.id)?.status === "completed");
    const completed = fixture.store.getAnalysisRun(started.id);
    runner.close();
    fixture.store.close();

    expect(completed).toEqual(
      expect.objectContaining({
        id: started.id,
        status: "completed",
        analysisSkillId: skill.id,
        analysisSkillName: skill.displayName,
        sourceMessageCount: 3,
        resultText: "analysis result",
        errorMessage: null
      })
    );
    expect(completed?.targets.map((target) => target.username)).toEqual([
      "alice",
      "team@chatroom"
    ]);
    expect(completed?.sourcePackageDirectory).toContain("analysis-source-packages");
    expect(invocations).toHaveLength(1);
    expect(invocations[0]).toMatchObject({
      runtime: "codex",
      invocationKind: "analysis",
      personaId: `analysis-skill:${skill.id}`,
      personaSkillPath: skill.skillPath
    });
    expect(invokeOptions[0]).toMatchObject({
      timeoutMs: null
    });
    expect(observedRuns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: started.id,
          resultText: "streamed analysis result"
        }),
        expect.objectContaining({
          id: started.id,
          status: "completed",
          resultText: "analysis result"
        })
      ])
    );
    expect(invocations[0]?.userMessage).toContain(
      "<mindmirror_chat_analysis_contract>"
    );
    expect(invocations[0]?.userMessage).not.toContain("[$");
    expect(invocations[0]?.userMessage).toContain("重点看反证。");
    expect(invocations[0]?.context[0]?.content).toContain("Analysis Source Package");
  });

  it("supports free analysis without a selected skill", async () => {
    const fixture = await makeRunnerFixture();
    const invocations: RuntimeInvocation[] = [];
    const runner = new ChatAnalysisRunner({
      store: fixture.store,
      appData: fixture.appData,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", "free analysis result", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", "", [])
      },
      analysisSkillCatalog: fixture.analysisSkillCatalog
    });

    const started = runner.startChatAnalysis({
      runtime: "codex",
      targetUsernames: ["alice"],
      analysisSkillId: null,
      freeInstruction: "分析她最近是否有购买意愿。"
    });
    await waitFor(() => fixture.store.getAnalysisRun(started.id)?.status === "completed");
    const completed = fixture.store.getAnalysisRun(started.id);
    runner.close();
    fixture.store.close();

    expect(completed).toMatchObject({
      status: "completed",
      analysisSkillId: null,
      analysisSkillPath: null,
      freeInstruction: "分析她最近是否有购买意愿。",
      resultText: "free analysis result"
    });
    expect(invocations[0]).toMatchObject({
      invocationKind: "analysis",
      personaId: "analysis:free",
      personaSkillPath: ""
    });
  });

  it("cancels an active analysis run", async () => {
    const fixture = await makeRunnerFixture();
    const releaseRuntime = deferred<void>();
    const runner = new ChatAnalysisRunner({
      store: fixture.store,
      appData: fixture.appData,
      runtimeAdapters: {
        codex: makeBlockingRuntimeAdapter("codex", releaseRuntime.promise),
        "claude-code": makeRuntimeAdapter("claude-code", "", [])
      },
      analysisSkillCatalog: fixture.analysisSkillCatalog
    });

    const started = runner.startChatAnalysis({
      runtime: "codex",
      targetUsernames: ["alice"],
      freeInstruction: "慢一点分析。"
    });
    await waitFor(() => Boolean(fixture.store.getAnalysisRun(started.id)?.sourcePackageId));
    const cancelled = runner.cancelChatAnalysis(started.id);
    releaseRuntime.resolve();
    await waitFor(() => fixture.store.getAnalysisRun(started.id)?.status === "cancelled");
    await delay(50);
    const persisted = fixture.store.getAnalysisRun(started.id);
    runner.close();
    fixture.store.close();

    expect(cancelled.status).toBe("cancelled");
    expect(persisted).toMatchObject({
      status: "cancelled",
      errorMessage: "用户取消分析任务。"
    });
  });

  it("deletes a completed analysis run from history", async () => {
    const fixture = await makeRunnerFixture();
    const runner = new ChatAnalysisRunner({
      store: fixture.store,
      appData: fixture.appData,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", "completed analysis", []),
        "claude-code": makeRuntimeAdapter("claude-code", "", [])
      },
      analysisSkillCatalog: fixture.analysisSkillCatalog
    });

    const started = runner.startChatAnalysis({
      runtime: "codex",
      targetUsernames: ["alice"],
      freeInstruction: "总结重点。"
    });
    await waitFor(() => fixture.store.getAnalysisRun(started.id)?.status === "completed");
    const deleted = runner.deleteAnalysisRun(started.id);
    const persisted = fixture.store.getAnalysisRun(started.id);
    runner.close();
    fixture.store.close();

    expect(deleted).toEqual({
      deletedRunId: started.id,
      runs: []
    });
    expect(persisted).toBeNull();
  });

  it("requires cancelling a running analysis run before deletion", async () => {
    const fixture = await makeRunnerFixture();
    const releaseRuntime = deferred<void>();
    const runner = new ChatAnalysisRunner({
      store: fixture.store,
      appData: fixture.appData,
      runtimeAdapters: {
        codex: makeBlockingRuntimeAdapter("codex", releaseRuntime.promise),
        "claude-code": makeRuntimeAdapter("claude-code", "", [])
      },
      analysisSkillCatalog: fixture.analysisSkillCatalog
    });

    const started = runner.startChatAnalysis({
      runtime: "codex",
      targetUsernames: ["alice"],
      freeInstruction: "慢一点分析。"
    });
    await waitFor(() => Boolean(fixture.store.getAnalysisRun(started.id)?.sourcePackageId));

    expect(() => runner.deleteAnalysisRun(started.id)).toThrow(
      "分析任务仍在运行或取消收尾中，请先取消并等待它停止后再删除。"
    );

    runner.cancelChatAnalysis(started.id);
    releaseRuntime.resolve();
    await waitFor(() => fixture.store.getAnalysisRun(started.id)?.status === "cancelled");
    await delay(50);
    const deleted = runner.deleteAnalysisRun(started.id);
    runner.close();
    fixture.store.close();

    expect(deleted.deletedRunId).toBe(started.id);
    expect(deleted.runs).toEqual([]);
  });

  it("imports and deletes custom analysis skills", async () => {
    const root = await makeTempDirectory("mindmirror-analysis-skill-catalog");
    const sourceSkill = join(root, "source-skill");
    const customRoot = join(root, "custom-skills");
    await mkdir(sourceSkill, { recursive: true });
    await writeFile(
      join(sourceSkill, "SKILL.md"),
      `---
name: custom-analysis
description: Custom analysis type.
---

# 自定义分析
`,
      "utf8"
    );

    const imported = await importAnalysisSkillDirectory({
      sourcePath: sourceSkill,
      customRootDirectory: customRoot
    });
    const skills = listAnalysisSkills({
      builtInRootDirectory: join(root, "missing-built-ins"),
      customRootDirectory: customRoot
    });
    const skillMarkdown = await readFile(imported.skillPath, "utf8");
    const deletedSkillId = await deleteCustomAnalysisSkill({
      skillId: imported.id,
      customRootDirectory: customRoot
    });
    const afterDelete = listAnalysisSkills({
      builtInRootDirectory: join(root, "missing-built-ins"),
      customRootDirectory: customRoot
    });

    expect(imported).toMatchObject({
      displayName: "自定义分析",
      source: "custom",
      canDelete: true
    });
    expect(skillMarkdown).toContain("Custom analysis type.");
    expect(skills.map((skill) => skill.id)).toContain(imported.id);
    expect(deletedSkillId).toBe(imported.id);
    expect(afterDelete).toEqual([]);
  });
});

function makeRuntimeAdapter(
  runtime: RuntimeKind,
  content: string,
  invocations: RuntimeInvocation[],
  invokeOptions: RuntimeInvokeOptions[] = []
): RuntimeAdapter {
  return {
    getStatus: async () => ({
      runtime,
      available: true,
      command: `fake-${runtime}`,
      checkedAt: "2026-07-08T00:00:00.000Z",
      version: `${runtime} 1.0.0`,
      error: null
    }),
    invoke: async (invocation, observer, options) => {
      invocations.push(invocation);
      invokeOptions.push(options ?? {});
      observer?.({
        type: "content",
        runtime,
        content: "streamed analysis result",
        mode: "replace"
      });
      return {
        runtime,
        content,
        sessionId: `thread:${runtime}:analysis`
      };
    }
  };
}

function makeBlockingRuntimeAdapter(
  runtime: RuntimeKind,
  release: Promise<void>
): RuntimeAdapter {
  return {
    getStatus: async () => ({
      runtime,
      available: true,
      command: `fake-${runtime}`,
      checkedAt: "2026-07-08T00:00:00.000Z",
      version: `${runtime} 1.0.0`,
      error: null
    }),
    invoke: async (_invocation, _observer, options) => {
      await release;

      if (options?.signal?.aborted) {
        throw new Error("Chat analysis cancelled.");
      }

      return {
        runtime,
        content: "late result"
      };
    }
  };
}

async function makeRunnerFixture(): Promise<{
  store: CacheStore;
  appData: AppDataDirectories;
  analysisSkillCatalog: {
    builtInRootDirectory: string;
    customRootDirectory: string;
  };
}> {
  const root = await makeTempDirectory("mindmirror-chat-analysis-runner");
  const appData: AppDataDirectories = {
    root,
    cache: join(root, "cache"),
    builtInPersonaSkills: join(root, "persona-skills", "built-in"),
    generatedPersonaSkills: join(root, "persona-skills", "generated"),
    sourceMaterialPackages: join(root, "source-material-packages"),
    analysisSourcePackages: join(root, "analysis-source-packages"),
    customAnalysisSkills: join(root, "analysis-skills", "custom"),
    exports: join(root, "exports"),
    attachments: join(root, "attachments"),
    weChatContactAvatars: join(root, "wechat-contact-avatars"),
    logs: join(root, "logs"),
    databasePath: join(root, "cache", "mindmirror.sqlite")
  };
  const builtInSkillRoot = join(root, "built-in-analysis-skills");
  const relationshipSkillRoot = join(builtInSkillRoot, "relationship-affection");
  await mkdir(relationshipSkillRoot, { recursive: true });
  await writeFile(
    join(relationshipSkillRoot, "SKILL.md"),
    `---
name: relationship-affection
description: Relationship analysis.
---

# 关系分析
`,
    "utf8"
  );

  const store = await openCacheStore({
    dbPath: appData.databasePath
  });
  store.upsertWeChatContacts([
    {
      username: "alice",
      displayName: "Alice Wang",
      isGroup: false,
      raw: {
        username: "alice",
        display: "Alice Wang"
      }
    },
    {
      username: "team@chatroom",
      displayName: "项目群",
      isGroup: true,
      raw: {
        username: "team@chatroom",
        display: "项目群"
      }
    }
  ]);
  store.upsertWeChatMessages("alice", [
    {
      localId: "101",
      timestamp: 1783155600,
      timeText: "2026-07-04 10:20",
      senderName: "",
      content: "早，今天看一下方案。",
      messageType: "text",
      raw: {
        local_id: 101
      }
    },
    {
      localId: "102",
      timestamp: 1783155900,
      timeText: "2026-07-04 10:25",
      senderName: "Alice Wang",
      content: "可以，我发你图片。",
      messageType: "text",
      raw: {
        local_id: 102
      }
    }
  ]);
  store.upsertWeChatMessages("team@chatroom", [
    {
      localId: "201",
      timestamp: 1783156200,
      timeText: "2026-07-04 10:30",
      senderName: "Alice Wang",
      content: "群里也讨论一下。",
      messageType: "text",
      raw: {
        local_id: 201
      }
    }
  ]);

  return {
    store,
    appData,
    analysisSkillCatalog: {
      builtInRootDirectory: builtInSkillRoot,
      customRootDirectory: appData.customAnalysisSkills
    }
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 3000) {
    if (predicate()) {
      return;
    }

    await delay(20);
  }

  throw new Error("Timed out waiting for analysis condition.");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });

  return {
    promise,
    resolve
  };
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
