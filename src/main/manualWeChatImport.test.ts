import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { openCacheStore } from "./cacheStore";
import { readManualWeChatImport } from "./manualWeChatImport";

describe("Manual Import Fallback parser", () => {
  it("reads a MindMirror WeChat JSON export into the wx-cli cache model", async () => {
    const root = await makeTempDirectory("mindmirror-manual-import");
    const exportPath = join(root, "wechat-export.json");
    await writeFile(exportPath, JSON.stringify(makeManualExport()), "utf8");

    const imported = await readManualWeChatImport(exportPath);

    expect(imported).toEqual({
      format: "mindmirror.wechat.manual-import.v1",
      sourcePath: exportPath,
      contacts: [
        {
          username: "alice",
          displayName: "Alice Wang",
          isGroup: false,
          raw: {
            username: "alice",
            displayName: "Alice Wang",
            isGroup: false
          }
        }
      ],
      messagesByContact: [
        {
          contactUsername: "alice",
          messages: [
            {
              localId: "101",
              timestamp: 1783155600,
              timeText: "2026-07-04 10:20",
              senderName: "",
              content: "早，今天看一下方案。",
              messageType: "text",
              raw: {
                localId: "101",
                timestamp: 1783155600,
                timeText: "2026-07-04 10:20",
                senderName: "",
                content: "早，今天看一下方案。",
                messageType: "text"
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
                localId: "102",
                timestamp: 1783155900,
                timeText: "2026-07-04 10:25",
                senderName: "Alice Wang",
                content: "可以，我发你图片。",
                messageType: "text"
              }
            }
          ]
        }
      ]
    });
  });

  it("lets source package builders query imported messages from the shared cache", async () => {
    const root = await makeTempDirectory("mindmirror-manual-cache");
    const exportPath = join(root, "wechat-export.json");
    const dbPath = join(root, "mindmirror.sqlite");
    await writeFile(exportPath, JSON.stringify(makeManualExport()), "utf8");
    const imported = await readManualWeChatImport(exportPath);
    const store = await openCacheStore({ dbPath });

    store.upsertWeChatContacts(imported.contacts);
    for (const conversation of imported.messagesByContact) {
      store.upsertWeChatMessages(
        conversation.contactUsername,
        conversation.messages
      );
    }

    expect(store.listWeChatContacts("alice")).toEqual([
      expect.objectContaining({
        username: "alice",
        source: "wx-cli",
        messageCount: 2,
        lastMessagePreview: "可以，我发你图片。"
      })
    ]);
    expect(store.listWeChatMessages("alice")).toEqual([
      expect.objectContaining({
        conversationId: "wechat-conversation:alice",
        contactUsername: "alice",
        localId: "101",
        content: "早，今天看一下方案。",
        source: "wx-cli"
      }),
      expect.objectContaining({
        conversationId: "wechat-conversation:alice",
        contactUsername: "alice",
        localId: "102",
        content: "可以，我发你图片。",
        source: "wx-cli"
      })
    ]);
    store.close();
  });

  it("rejects contacts-only JSON because distillation needs message material", async () => {
    const root = await makeTempDirectory("mindmirror-manual-contacts-only");
    const exportPath = join(root, "contacts-only.json");
    await writeFile(
      exportPath,
      JSON.stringify({
        format: "mindmirror.wechat.manual-import.v1",
        contacts: [
          {
            username: "alice",
            displayName: "Alice Wang"
          }
        ]
      }),
      "utf8"
    );

    await expect(readManualWeChatImport(exportPath)).rejects.toThrow(
      "at least one message"
    );
  });
});

function makeManualExport() {
  return {
    format: "mindmirror.wechat.manual-import.v1",
    contacts: [
      {
        username: "alice",
        displayName: "Alice Wang",
        isGroup: false
      }
    ],
    conversations: [
      {
        contactUsername: "alice",
        messages: [
          {
            localId: "101",
            timestamp: 1783155600,
            timeText: "2026-07-04 10:20",
            senderName: "",
            content: "早，今天看一下方案。",
            messageType: "text"
          },
          {
            localId: "102",
            timestamp: 1783155900,
            timeText: "2026-07-04 10:25",
            senderName: "Alice Wang",
            content: "可以，我发你图片。",
            messageType: "text"
          }
        ]
      }
    ]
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
