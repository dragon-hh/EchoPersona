import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import type {
  AppDataDirectories,
  DistillationKind,
  RuntimeInvocation,
  RuntimeKind,
  SourceMaterialPackageResult
} from "../shared/types";
import { openCacheStore, type CacheStore } from "./cacheStore";
import { DistillationQueue } from "./distillationQueue";
import {
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
  type MindMirrorDistillerCatalog
} from "./mindMirrorDistillerSkills";
import type { RuntimeAdapter } from "./runtimeAdapter";

describe("DistillationQueue", () => {
  it("creates independent jobs, processes one at a time, and isolates failures", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    let activeInvocations = 0;
    let maxActiveInvocations = 0;
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations, {
          beforeWrite: async () => {
            activeInvocations += 1;
            maxActiveInvocations = Math.max(maxActiveInvocations, activeInvocations);
            await delay(10);
          },
          afterWrite: () => {
            activeInvocations -= 1;
          }
        }),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: async (options) => {
        if (options.contactUsername === "bob") {
          throw new Error("source package failed for Bob");
        }

        return writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername);
      }
    });

    const result = await queue.enqueueFriendDistillations({
      runtime: "codex",
      contactUsernames: ["alice", "bob", "alice", "carol"],
      distillationKind: "friend"
    });

    expect(result.jobs).toHaveLength(3);
    expect(result.jobs.map((job) => job.contactUsername)).toEqual([
      "alice",
      "bob",
      "carol"
    ]);
    expect(result.jobs.map((job) => job.status)).toEqual([
      "queued",
      "queued",
      "queued"
    ]);
    expect(result.jobs.map((job) => job.personaId)).toEqual([
      "generated:mindmirror:wechat-YWxpY2U",
      "generated:mindmirror:wechat-Ym9i",
      "generated:mindmirror:wechat-Y2Fyb2w"
    ]);

    await waitFor(() => {
      const jobs = fixture.store.listFriendDistillations();
      return (
        jobs.some((job) => job.contactUsername === "alice" && job.status === "ready") &&
        jobs.some((job) => job.contactUsername === "bob" && job.status === "failed") &&
        jobs.some((job) => job.contactUsername === "carol" && job.status === "ready")
      );
    });

    const completed = fixture.store.listFriendDistillations();
    expect(maxActiveInvocations).toBe(1);
    expect(invocations.map((invocation) => parseContract(invocation).sourceMaterialPackage.targetContact.username)).toEqual([
      "alice",
      "carol"
    ]);
    expect(completed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contactUsername: "alice",
          status: "ready",
          personaId: "generated:mindmirror:wechat-YWxpY2U"
        }),
        expect.objectContaining({
          contactUsername: "bob",
          status: "failed",
          personaId: "generated:mindmirror:wechat-Ym9i",
          errorMessage: "source package failed for Bob"
        }),
        expect.objectContaining({
          contactUsername: "carol",
          status: "ready",
          personaId: "generated:mindmirror:wechat-Y2Fyb2w"
        })
      ])
    );
    queue.close();
    fixture.store.close();
  });

  it("resumes queued jobs after a restart", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    const firstQueue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });

    await firstQueue.enqueueFriendDistillations({
      runtime: "codex",
      contactUsernames: ["alice"],
      distillationKind: "friend"
    });
    firstQueue.close();
    expect(fixture.store.listRunnableFriendDistillations()).toEqual([
      expect.objectContaining({
        contactUsername: "alice",
        status: "queued",
        personaId: "generated:mindmirror:wechat-YWxpY2U"
      })
    ]);

    const resumedQueue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });
    resumedQueue.resume();

    await waitFor(() =>
      fixture.store
        .listFriendDistillations()
        .some((job) => job.contactUsername === "alice" && job.status === "ready")
    );
    expect(invocations).toHaveLength(1);
    resumedQueue.close();
    fixture.store.close();
  });

  it("routes each distillation kind to the matching distiller skill", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });

    for (const distillationKind of [
      "friend",
      "intimate_partner",
      "colleague",
      "celebrity"
    ] as const) {
      const result = await queue.enqueueFriendDistillations({
        runtime: "codex",
        contactUsernames: ["alice"],
        distillationKind
      });
      const jobId = result.jobs[0]!.id;

      await waitFor(
        () => fixture.store.getFriendDistillation(jobId)?.status === "ready"
      );

      const invocation = invocations.at(-1);
      if (!invocation) {
        throw new Error("Expected distillation invocation.");
      }

      expect(invocation).toMatchObject({
        personaId: `distillation-skill:mindmirror:${distillationKind}`,
        personaSkillPath: fixture.distillerSkills[distillationKind].skillPath
      });
      expect(parseContract(invocation)).toMatchObject({
        distillationKind,
        distillerSkill: {
          skillPath: fixture.distillerSkills[distillationKind].skillPath
        }
      });
    }

    queue.close();
    fixture.store.close();
  });

  it("cancels a queued job before processing starts", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });

    const result = await queue.enqueueFriendDistillations({
      runtime: "codex",
      contactUsernames: ["alice"],
      distillationKind: "friend"
    });
    const cancelled = queue.cancelFriendDistillation(result.jobs[0]!.id);
    await delay(50);

    expect(cancelled).toMatchObject({
      contactUsername: "alice",
      status: "cancelled",
      errorMessage: "用户取消蒸馏任务。"
    });
    expect(fixture.store.listRunnableFriendDistillations()).toEqual([]);
    expect(invocations).toHaveLength(0);
    queue.close();
    fixture.store.close();
  });

  it("cancels a job while it is extracting source material", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    let releaseSourcePackage!: () => void;
    let sourcePackageStarted!: () => void;
    const sourcePackageStartedPromise = new Promise<void>((resolve) => {
      sourcePackageStarted = resolve;
    });
    const releaseSourcePackagePromise = new Promise<void>((resolve) => {
      releaseSourcePackage = resolve;
    });
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: async (options) => {
        sourcePackageStarted();
        await releaseSourcePackagePromise;
        return writeSourceMaterialPackage(
          fixture.appData,
          fixture.store,
          options.contactUsername
        );
      }
    });

    const result = await queue.enqueueFriendDistillations({
      runtime: "codex",
      contactUsernames: ["alice"],
      distillationKind: "friend"
    });
    await sourcePackageStartedPromise;
    const cancelled = queue.cancelFriendDistillation(result.jobs[0]!.id);
    releaseSourcePackage();
    await waitFor(
      () =>
        fixture.store.getFriendDistillation(result.jobs[0]!.id)?.status ===
        "cancelled"
    );

    expect(cancelled).toMatchObject({
      status: "cancelled",
      cancelRequestedAt: expect.any(String)
    });
    expect(invocations).toHaveLength(0);
    queue.close();
    fixture.store.close();
  });

  it("fails a broken resumed batch job and keeps processing later jobs", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    const now = "2026-07-05T00:00:00.000Z";
    fixture.store.saveFriendDistillation({
      id: "friend-distillation-job:broken",
      contactUsername: "bob",
      contactDisplayName: "Bob Lee",
      packageId: "package:bob",
      sourceMaterialPackageDirectory: join(fixture.appData.sourceMaterialPackages, "missing"),
      runtime: "codex",
      status: "distilling",
      distillationKind: "friend",
      dotSkillPath: fixture.distillerSkills.friend.skillPath,
      distillerSkillPath: fixture.distillerSkills.friend.skillPath,
      artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
      generatedSkillDirectory: null,
      personaId: null,
      skillPath: null,
      errorMessage: null,
      startedAt: now,
      completedAt: null,
      updatedAt: now
    });
    fixture.store.saveFriendDistillation({
      id: "friend-distillation-job:good",
      contactUsername: "alice",
      contactDisplayName: "Alice Wang",
      packageId: null,
      sourceMaterialPackageDirectory: null,
      runtime: "codex",
      status: "queued",
      distillationKind: "friend",
      dotSkillPath: fixture.distillerSkills.friend.skillPath,
      distillerSkillPath: fixture.distillerSkills.friend.skillPath,
      artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
      generatedSkillDirectory: null,
      personaId: null,
      skillPath: null,
      errorMessage: null,
      startedAt: "2026-07-05T00:00:01.000Z",
      completedAt: null,
      updatedAt: "2026-07-05T00:00:01.000Z"
    });
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });

    queue.resume();

    await waitFor(() => {
      const jobs = fixture.store.listFriendDistillations();
      return (
        jobs.some((job) => job.id === "friend-distillation-job:broken" && job.status === "failed") &&
        jobs.some((job) => job.id === "friend-distillation-job:good" && job.status === "ready")
      );
    });
    expect(invocations).toHaveLength(1);
    queue.close();
    fixture.store.close();
  });

  it("does not take over direct single-friend distillation rows", async () => {
    const fixture = await makeQueueFixture();
    const invocations: RuntimeInvocation[] = [];
    const now = "2026-07-05T00:00:00.000Z";
    fixture.store.saveFriendDistillation({
      id: "friend-distillation:package:alice",
      contactUsername: "alice",
      contactDisplayName: "Alice Wang",
      packageId: "package:alice",
      sourceMaterialPackageDirectory: join(fixture.appData.sourceMaterialPackages, "alice"),
      runtime: "codex",
      status: "distilling",
      distillationKind: "friend",
      dotSkillPath: fixture.distillerSkills.friend.skillPath,
      distillerSkillPath: fixture.distillerSkills.friend.skillPath,
      artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
      generatedSkillDirectory: null,
      personaId: null,
      skillPath: null,
      errorMessage: null,
      startedAt: now,
      completedAt: null,
      updatedAt: now
    });
    const queue = new DistillationQueue({
      store: fixture.store,
      appData: fixture.appData,
      distillerSkills: fixture.distillerSkills,
      runtimeAdapters: {
        codex: makeRuntimeAdapter("codex", invocations),
        "claude-code": makeRuntimeAdapter("claude-code", [])
      },
      sourceMaterialPackageBuilder: (options) =>
        writeSourceMaterialPackage(fixture.appData, fixture.store, options.contactUsername)
    });

    queue.resume();
    await delay(50);

    expect(invocations).toHaveLength(0);
    expect(fixture.store.getFriendDistillation("friend-distillation:package:alice")).toEqual(
      expect.objectContaining({
        status: "distilling"
      })
    );
    queue.close();
    fixture.store.close();
  });
});

async function makeQueueFixture(): Promise<{
  store: CacheStore;
  appData: AppDataDirectories;
  distillerSkills: MindMirrorDistillerCatalog;
}> {
  const root = await makeTempDirectory("mindmirror-distillation-queue");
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
  const store = await openCacheStore({
    dbPath: appData.databasePath
  });
  store.upsertWeChatContacts([
    makeContact("alice", "Alice Wang"),
    makeContact("bob", "Bob Lee"),
    makeContact("carol", "Carol Chen")
  ]);

  return {
    store,
    appData,
    distillerSkills: await makeDistillerSkillsFixture(root)
  };
}

function makeContact(username: string, displayName: string) {
  return {
    username,
    displayName,
    isGroup: false,
    raw: {
      username,
      displayName
    }
  };
}

async function writeSourceMaterialPackage(
  appData: AppDataDirectories,
  store: CacheStore,
  contactUsername: string
): Promise<SourceMaterialPackageResult> {
  const contact = store.getWeChatContact(contactUsername);

  if (!contact) {
    throw new Error(`missing contact ${contactUsername}`);
  }

  const directory = join(appData.sourceMaterialPackages, contactUsername);
  const transcriptPath = join(directory, "transcript.md");
  const messagesPath = join(directory, "messages.jsonl");
  const metadataPath = join(directory, "metadata.json");
  const packageId = `package:${contactUsername}`;
  const metadata = {
    packageId,
    targetContact: {
      id: contact.id,
      username: contact.username,
      displayName: contact.displayName,
      source: contact.source
    },
    sourceConnector: "wx-cli" as const,
    options: {
      includeSharedGroupChats: false,
      groupContactUsernames: []
    },
    generatedAt: "2026-07-05T00:00:00.000Z",
    timeRange: {
      startTimestamp: null,
      endTimestamp: null,
      startTimeText: null,
      endTimeText: null
    },
    messageCount: 0,
    files: {
      transcriptMarkdown: transcriptPath,
      messagesJsonl: messagesPath,
      metadataJson: metadataPath
    }
  };
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(transcriptPath, "# Transcript\n", "utf8"),
    writeFile(messagesPath, "", "utf8"),
    writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8")
  ]);

  return {
    packageId,
    directory,
    transcriptPath,
    messagesPath,
    metadataPath,
    metadata
  };
}

function makeRuntimeAdapter(
  runtime: RuntimeKind,
  invocations: RuntimeInvocation[],
  hooks: {
    beforeWrite?: () => Promise<void>;
    afterWrite?: () => void;
  } = {}
): RuntimeAdapter {
  return {
    getStatus: async () => ({
      runtime,
      available: true,
      command: `fake-${runtime}`,
      checkedAt: "2026-07-05T00:00:00.000Z",
      version: `${runtime} 1.0.0`,
      error: null
    }),
    invoke: async (invocation) => {
      invocations.push(invocation);
      await hooks.beforeWrite?.();
      const contract = parseContract(invocation);
      await writeGeneratedSkill(
        contract.output.skillDirectory,
        contract.sourceMaterialPackage.targetContact.displayName,
        contract.distillationKind,
        contract.sourceMaterialPackage.directory
      );
      hooks.afterWrite?.();
      return {
        runtime,
        content: "done"
      };
    }
  };
}

function parseContract(invocation: RuntimeInvocation): any {
  const match =
    /<mindmirror_friend_distillation_contract>\n([\s\S]*?)\n<\/mindmirror_friend_distillation_contract>/.exec(
      invocation.userMessage
    );

  if (!match?.[1]) {
    throw new Error("Missing distillation contract.");
  }

  return JSON.parse(match[1]);
}

async function writeGeneratedSkill(
  skillDirectory: string,
  displayName: string,
  distillationKind: DistillationKind,
  sourceMaterialPackageDirectory: string
): Promise<void> {
  await mkdir(skillDirectory, { recursive: true });
  const artifacts = [...MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS];
  await Promise.all([
    writeFile(
      join(skillDirectory, "SKILL.md"),
      `---\nname: ${displayName}\ndescription: Generated MindMirror skill.\n---\n\n# ${displayName}\n`,
      "utf8"
    ),
    writeFile(join(skillDirectory, "profile.md"), "Profile\n", "utf8"),
    writeFile(join(skillDirectory, "memory.md"), "Memory\n", "utf8"),
    writeFile(join(skillDirectory, "style.md"), "Style\n", "utf8"),
    writeFile(join(skillDirectory, "interaction-rules.md"), "Rules\n", "utf8"),
    writeFile(join(skillDirectory, "source-summary.md"), "Summary\n", "utf8"),
    writeFile(
      join(skillDirectory, "manifest.json"),
      `${JSON.stringify(
        {
          schema: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
          distillationKind,
          sourceMaterialPackageDirectory,
          artifacts,
          generatedAt: "2026-07-05T00:00:00.000Z"
        },
        null,
        2
      )}\n`,
      "utf8"
    ),
    writeFile(join(skillDirectory, "meta.json"), "{}\n", "utf8")
  ]);
}

async function makeDistillerSkillsFixture(
  root: string
): Promise<MindMirrorDistillerCatalog> {
  const distillerRoot = join(root, "distillers");
  const files = new Map<string, string>([
    ["friend/SKILL.md", "---\nname: mindmirror-friend-distiller\n---\n"],
    [
      "intimate-partner/SKILL.md",
      "---\nname: mindmirror-intimate-partner-distiller\n---\n"
    ],
    ["colleague/SKILL.md", "---\nname: mindmirror-colleague-distiller\n---\n"],
    ["celebrity/SKILL.md", "---\nname: mindmirror-celebrity-distiller\n---\n"]
  ]);

  for (const [relativePath, content] of files) {
    const filePath = join(distillerRoot, relativePath);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content, "utf8");
  }

  return {
    friend: {
      kind: "friend",
      label: "朋友",
      directoryName: "friend",
      rootDirectory: join(distillerRoot, "friend"),
      skillPath: join(distillerRoot, "friend", "SKILL.md")
    },
    intimate_partner: {
      kind: "intimate_partner",
      label: "亲密伴侣",
      directoryName: "intimate-partner",
      rootDirectory: join(distillerRoot, "intimate-partner"),
      skillPath: join(distillerRoot, "intimate-partner", "SKILL.md")
    },
    colleague: {
      kind: "colleague",
      label: "同事",
      directoryName: "colleague",
      rootDirectory: join(distillerRoot, "colleague"),
      skillPath: join(distillerRoot, "colleague", "SKILL.md")
    },
    celebrity: {
      kind: "celebrity",
      label: "名人",
      directoryName: "celebrity",
      rootDirectory: join(distillerRoot, "celebrity"),
      skillPath: join(distillerRoot, "celebrity", "SKILL.md")
    }
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 2000) {
    if (predicate()) {
      return;
    }

    await delay(20);
  }

  throw new Error("Timed out waiting for queue condition.");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
