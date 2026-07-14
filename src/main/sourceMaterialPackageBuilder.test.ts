import { mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { openCacheStore, type CacheStore } from "./cacheStore";
import { buildSourceMaterialPackage } from "./sourceMaterialPackageBuilder";

describe("Source Material Package Builder", () => {
  it("builds a default package from only the selected friend's private chat", async () => {
    const { store, outputRoot } = await makeCacheFixture();

    const result = await buildSourceMaterialPackage({
      store,
      outputRoot,
      contactUsername: "alice",
      generatedAt: "2026-07-05T08:00:00.000Z"
    });

    const markdown = await readFile(result.transcriptPath, "utf8");
    const jsonl = await readFile(result.messagesPath, "utf8");
    const metadata = JSON.parse(
      await readFile(result.metadataPath, "utf8")
    ) as typeof result.metadata;
    const messages = parseJsonl(jsonl);

    expect(result.directory).toContain(join("source-material-packages", "wechat", "wx-cli"));
    expect(metadata).toEqual(result.metadata);
    expect(result.metadata).toMatchObject({
      targetContact: {
        username: "alice",
        displayName: "Alice Wang",
        source: "wx-cli"
      },
      sourceConnector: "wx-cli",
      options: {
        includeSharedGroupChats: false,
        groupContactUsernames: []
      },
      generatedAt: "2026-07-05T08:00:00.000Z",
      timeRange: {
        startTimestamp: 1783155600,
        endTimestamp: 1783155900,
        startTimeText: "2026-07-04 10:20",
        endTimeText: "2026-07-04 10:25"
      },
      messageCount: 2
    });
    expect(markdown).toContain("# Source Material Package: Alice Wang");
    expect(markdown).toContain(
      '"Me" means the current MindMirror user / WeChat account owner / distillation requester'
    );
    expect(markdown).toContain(
      'Private chat with Alice Wang: "Me" means the current user'
    );
    expect(markdown).toContain("Private chat with Alice Wang | Me: 早，今天看一下方案。");
    expect(markdown).toContain("Private chat with Alice Wang | Alice Wang: 可以，我发你图片。");
    expect(markdown).not.toContain("项目群");
    expect(markdown).not.toContain("群里也讨论一下");
    expect(messages).toHaveLength(2);
    expect(messages.map((message) => message.scope)).toEqual(["private", "private"]);
    expect(messages.map((message) => message.message.content)).toEqual([
      "早，今天看一下方案。",
      "可以，我发你图片。"
    ]);
    expect(messages.map((message) => message.message.speakerRole)).toEqual([
      "user",
      "target"
    ]);
    expect(messages.at(0)?.message.senderName).toBe("LIGHT");
    expect(messages.at(1)?.message.senderName).toBe("");
    store.close();
  });

  it("includes cached shared group chats only when explicitly requested", async () => {
    const { store, outputRoot } = await makeCacheFixture();

    const result = await buildSourceMaterialPackage({
      store,
      outputRoot,
      contactUsername: "alice",
      includeSharedGroupChatUsernames: ["team@chatroom"],
      generatedAt: "2026-07-05T08:05:00.000Z"
    });

    const markdown = await readFile(result.transcriptPath, "utf8");
    const messages = parseJsonl(await readFile(result.messagesPath, "utf8"));

    expect(result.metadata.options).toEqual({
      includeSharedGroupChats: true,
      groupContactUsernames: ["team@chatroom"]
    });
    expect(result.metadata.messageCount).toBe(4);
    expect(markdown).toContain("Shared group chats: 项目群 (team@chatroom)");
    expect(markdown).toContain("Group chat 项目群 | Alice Wang: 群里也讨论一下。");
    expect(messages).toHaveLength(4);
    for (const message of messages) {
      expect(markdown).toContain(message.message.content);
    }
    expect(messages.map((message) => message.scope)).toEqual([
      "private",
      "private",
      "group",
      "group"
    ]);
    expect(
      messages.every((message) => message.targetContactUsername === "alice")
    ).toBe(true);
    expect(messages.at(2)?.conversation).toMatchObject({
      username: "team@chatroom",
      isGroup: true
    });
    expect(messages.map((message) => message.message.content)).toEqual([
      "早，今天看一下方案。",
      "可以，我发你图片。",
      "群里也讨论一下。",
      "我同步给大家。"
    ]);
    store.close();
  });

  it("rejects group opt-in when the cached group has no target-friend messages", async () => {
    const { store, outputRoot } = await makeCacheFixture();

    await expect(
      buildSourceMaterialPackage({
        store,
        outputRoot,
        contactUsername: "alice",
        includeSharedGroupChatUsernames: ["other@chatroom"],
        generatedAt: "2026-07-05T08:10:00.000Z"
      })
    ).rejects.toThrow(
      "Shared group material must reference a cached group chat containing messages from Alice Wang"
    );
    store.close();
  });
});

async function makeCacheFixture(): Promise<{
  store: CacheStore;
  outputRoot: string;
}> {
  const root = await makeTempDirectory("mindmirror-source-package");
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
    },
    {
      username: "other@chatroom",
      displayName: "无关群",
      isGroup: true,
      raw: {
        username: "other@chatroom",
        display: "无关群"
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
  store.upsertWeChatMessages("other@chatroom", [
    {
      localId: "301",
      timestamp: 1783156800,
      timeText: "2026-07-04 10:40",
      senderName: "Bob Lee",
      content: "这个群没有 Alice 的发言。",
      messageType: "text",
      raw: {
        local_id: 301
      }
    }
  ]);

  return {
    store,
    outputRoot: join(root, "source-material-packages")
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
