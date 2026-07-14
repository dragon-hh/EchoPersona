import { mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { openCacheStore, type CacheStore } from "./cacheStore";
import { buildAnalysisSourcePackage } from "./analysisSourcePackageBuilder";

describe("Analysis Source Package Builder", () => {
  it("builds a multi-target package from cached friends and group chats", async () => {
    const { store, outputRoot } = await makeAnalysisCacheFixture();

    const result = await buildAnalysisSourcePackage({
      store,
      outputRoot,
      targetUsernames: ["alice", "team@chatroom"],
      generatedAt: "2026-07-08T08:00:00.000Z"
    });

    const summary = await readFile(result.summaryPath, "utf8");
    const messages = parseJsonl(await readFile(result.messagesPath, "utf8"));
    const metadata = JSON.parse(
      await readFile(result.metadataPath, "utf8")
    ) as typeof result.metadata;

    expect(result.directory).toContain(
      join("analysis-source-packages", "wechat", "wx-cli")
    );
    expect(metadata).toEqual(result.metadata);
    expect(result.metadata).toMatchObject({
      targets: [
        expect.objectContaining({
          username: "alice",
          displayName: "Alice Wang",
          targetType: "friend",
          messageCount: 2
        }),
        expect.objectContaining({
          username: "team@chatroom",
          displayName: "项目群",
          targetType: "group",
          messageCount: 2
        })
      ],
      sourceConnector: "wx-cli",
      generatedAt: "2026-07-08T08:00:00.000Z",
      messageCount: 4
    });
    expect(summary).toContain("# Analysis Source Package");
    expect(summary).toContain("Alice Wang (alice) | friend | 2 messages");
    expect(summary).toContain("项目群 (team@chatroom) | group | 2 messages");
    expect(summary).toContain(
      '"Me" means the current MindMirror user / WeChat account owner / analysis requester'
    );
    expect(summary).toContain(
      'Private chat with Alice Wang: "Me" means the current user'
    );
    expect(summary).toContain(
      '"Alice Wang" means Alice Wang / the analysis target'
    );
    expect(summary).toContain("Private chat with Alice Wang | Me: 早，今天看一下方案。");
    expect(summary).toContain("Group chat 项目群 | Alice Wang: 群里也讨论一下。");
    expect(messages).toHaveLength(4);
    expect(messages.map((message) => message.message.speaker)).toEqual([
      "Me",
      "Alice Wang",
      "Alice Wang",
      "Me"
    ]);
    expect(messages.map((message) => message.message.speakerRole)).toEqual([
      "user",
      "target",
      "group_member",
      "user"
    ]);
    expect(messages.at(0)?.message.speakerMeaning).toContain(
      "current MindMirror user"
    );
    expect(messages.at(1)?.message.speakerMeaning).toContain(
      "Alice Wang / the analysis target"
    );
    expect(messages.at(0)?.message.senderName).toBe("LIGHT");
    expect(messages.at(1)?.message.senderName).toBe("");
    expect(messages.at(2)?.conversation).toMatchObject({
      username: "team@chatroom",
      isGroup: true
    });
    store.close();
  });
});

async function makeAnalysisCacheFixture(): Promise<{
  store: CacheStore;
  outputRoot: string;
}> {
  const root = await makeTempDirectory("mindmirror-analysis-package");
  const store = await openCacheStore({
    dbPath: join(root, "cache", "mindmirror.sqlite")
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
      senderName: "LIGHT",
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
      senderName: "",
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
    },
    {
      localId: "202",
      timestamp: 1783156500,
      timeText: "2026-07-04 10:35",
      senderName: "",
      content: "我同步给大家。",
      messageType: "text",
      raw: {
        local_id: 202
      }
    }
  ]);

  return {
    store,
    outputRoot: join(root, "analysis-source-packages")
  };
}

function parseJsonl(jsonl: string): Array<Record<string, any>> {
  return jsonl
    .trim()
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, any>);
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
