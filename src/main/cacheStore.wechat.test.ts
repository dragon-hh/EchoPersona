import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  createDefaultWeChatConnectorState,
  openCacheStore
} from "./cacheStore";
import { makeWeChatContactAvatarUrl } from "./weChatAvatarUrl";

describe("Cache Store WeChat raw chat cache", () => {
  it("persists wx-cli connector state, contacts, conversations, and messages", async () => {
    const dbPath = join(await makeTempDirectory(), "mindmirror.sqlite");
    const firstRun = await openCacheStore({ dbPath });
    const initialState = firstRun.getWeChatConnectorState();

    expect(initialState).toEqual(createDefaultWeChatConnectorState());

    firstRun.saveWeChatConnectorState({
      ...initialState,
      executablePath: "C:/tools/wx.exe",
      version: "wx 0.3.0",
      availability: {
        status: "succeeded",
        message: "Detected wx 0.3.0.",
        updatedAt: "2026-07-05T08:00:00.000Z"
      },
      initialization: {
        status: "succeeded",
        message: "wx init completed.",
        updatedAt: "2026-07-05T08:01:00.000Z"
      },
      updatedAt: "2026-07-05T08:01:00.000Z"
    });
    firstRun.upsertWeChatContacts([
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
        username: "_sunjoy",
        displayName: "_sunjoy",
        isGroup: false,
        raw: {
          username: "_sunjoy",
          display: "_sunjoy",
          remark: "贝朋友"
        }
      }
    ]);
    firstRun.upsertWeChatMessages("alice", [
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
    const avatarPath = join(await makeTempDirectory(), "alice.png");
    firstRun.upsertWeChatContactAvatars([
      {
        username: "alice",
        filePath: avatarPath,
        mediaType: "image/png",
        sourceMd5: "avatar-md5",
        sourceUpdatedAt: 1700000000
      }
    ]);
    firstRun.close();

    const secondRun = await openCacheStore({ dbPath });

    expect(secondRun.getWeChatConnectorState()).toEqual(
      expect.objectContaining({
        executablePath: "C:/tools/wx.exe",
        version: "wx 0.3.0",
        availability: {
          status: "succeeded",
          message: "Detected wx 0.3.0.",
          updatedAt: "2026-07-05T08:00:00.000Z"
        }
      })
    );
    expect(secondRun.listWeChatContacts("alice")).toEqual([
      expect.objectContaining({
        username: "alice",
        displayName: "Alice Wang",
        searchText: expect.stringContaining("alice"),
        messageCount: 2,
        lastMessageAt: 1783155900,
        lastMessagePreview: "可以，我发你图片。",
        avatarUrl: makeWeChatContactAvatarUrl(avatarPath)
      })
    ]);
    expect(secondRun.listWeChatContacts("贝")).toEqual([
      expect.objectContaining({
        username: "_sunjoy",
        displayName: "_sunjoy",
        searchText: expect.stringContaining("贝朋友")
      })
    ]);
    expect(secondRun.listWeChatMessages("alice")).toEqual([
      expect.objectContaining({
        localId: "101",
        content: "早，今天看一下方案。"
      }),
      expect.objectContaining({
        localId: "102",
        content: "可以，我发你图片。"
      })
    ]);
    secondRun.close();
  });
});

async function makeTempDirectory(): Promise<string> {
  const root = join(
    tmpdir(),
    `mindmirror-wechat-cache-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
