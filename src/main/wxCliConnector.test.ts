import { describe, expect, it } from "vitest";

import {
  WxCliWeChatConnectorAdapter,
  normalizeWxCliAvatars,
  normalizeWxCliContacts,
  normalizeWxCliFailure,
  normalizeWxCliMessages,
  runWxCliProcess,
  type WxCliCommandRunner
} from "./wxCliConnector";

const CAPTURED_CONTACTS_JSON = JSON.stringify(
  [
    {
      username: "alice",
      display: "Alice Wang"
    },
    {
      username: "team@chatroom",
      display: "项目群"
    }
  ],
  null,
  2
);

const CAPTURED_HISTORY_JSON = JSON.stringify(
  [
    {
      timestamp: 1783155600,
      time: "2026-07-04 10:20",
      sender: "",
      content: "早，今天看一下方案。",
      type: "text",
      local_id: 101
    },
    {
      timestamp: 1783155900,
      time: "2026-07-04 10:25",
      sender: "Alice Wang",
      content: "[图片] local_id=102",
      type: "image",
      local_id: 102
    }
  ],
  null,
  2
);

const CAPTURED_AVATARS_JSON = JSON.stringify(
  [
    {
      username: "alice",
      available: true,
      media_type: "image/png",
      data_base64: "iVBORw0KGgo=",
      md5: "avatar-md5",
      update_time: 1700000000
    },
    {
      username: "missing",
      available: false
    }
  ],
  null,
  2
);

describe("wx-cli connector normalization", () => {
  it("normalizes captured wx contacts JSON into WeChat contacts", () => {
    expect(normalizeWxCliContacts(CAPTURED_CONTACTS_JSON)).toEqual([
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
  });

  it("accepts daemon-shaped contact objects as a fallback shape", () => {
    const contacts = normalizeWxCliContacts(
      JSON.stringify({
        contacts: [
          {
            username: "bob",
            display_name: "Bob Lee"
          }
        ]
      })
    );

    expect(contacts).toEqual([
      expect.objectContaining({
        username: "bob",
        displayName: "Bob Lee",
        isGroup: false
      })
    ]);
  });

  it("normalizes captured wx history JSON into cacheable messages", () => {
    expect(normalizeWxCliMessages(CAPTURED_HISTORY_JSON)).toEqual([
      {
        localId: "101",
        timestamp: 1783155600,
        timeText: "2026-07-04 10:20",
        senderName: "",
        content: "早，今天看一下方案。",
        messageType: "text",
        raw: {
          timestamp: 1783155600,
          time: "2026-07-04 10:20",
          sender: "",
          content: "早，今天看一下方案。",
          type: "text",
          local_id: 101
        }
      },
      {
        localId: "102",
        timestamp: 1783155900,
        timeText: "2026-07-04 10:25",
        senderName: "Alice Wang",
        content: "[图片] local_id=102",
        messageType: "image",
        raw: {
          timestamp: 1783155900,
          time: "2026-07-04 10:25",
          sender: "Alice Wang",
          content: "[图片] local_id=102",
          type: "image",
          local_id: 102
        }
      }
    ]);
  });

  it("normalizes captured wx avatars JSON into cacheable avatar payloads", () => {
    expect(normalizeWxCliAvatars(CAPTURED_AVATARS_JSON)).toEqual([
      {
        username: "alice",
        available: true,
        mediaType: "image/png",
        dataBase64: "iVBORw0KGgo=",
        md5: "avatar-md5",
        updateTime: 1700000000,
        raw: {
          username: "alice",
          available: true,
          media_type: "image/png",
          data_base64: "iVBORw0KGgo=",
          md5: "avatar-md5",
          update_time: 1700000000
        }
      },
      {
        username: "missing",
        available: false,
        mediaType: null,
        dataBase64: null,
        md5: null,
        updateTime: null,
        raw: {
          username: "missing",
          available: false
        }
      }
    ]);
  });

  it("normalizes wx-cli failures with the failing command output", () => {
    expect(
      normalizeWxCliFailure("wx history failed", {
        exitCode: 1,
        signal: null,
        stdout: "",
        stderr: "找不到联系人: Alice"
      })
    ).toBe("wx history failed (exit 1): 找不到联系人: Alice");
  });
});

describe("WxCliWeChatConnectorAdapter", () => {
  it("detects wx-cli, reads contacts, and pages message history", async () => {
    const calls: Array<{ executablePath: string; args: string[] }> = [];
    const runner: WxCliCommandRunner = async (executablePath, args) => {
      calls.push({ executablePath, args });

      if (args.join(" ") === "--version") {
        return success("wx 0.3.0\n");
      }

      if (args[0] === "contacts") {
        return success(CAPTURED_CONTACTS_JSON);
      }

      if (args[0] === "avatars") {
        return success(CAPTURED_AVATARS_JSON);
      }

      if (args[0] === "history" && args.at(-1) === "0") {
        return success(CAPTURED_HISTORY_JSON);
      }

      if (args[0] === "history" && args.at(-1) === "2") {
        return success("[]");
      }

      return failure("unexpected command");
    };

    const adapter = new WxCliWeChatConnectorAdapter({
      executablePath: "C:/tools/wx.exe",
      candidates: [],
      runner,
      timeoutMs: 1000
    });

    await expect(adapter.detect()).resolves.toEqual({
      available: true,
      executablePath: "C:/tools/wx.exe",
      version: "wx 0.3.0",
      message: "Detected wx 0.3.0."
    });
    await expect(adapter.readContacts()).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        status: "succeeded",
        data: expect.arrayContaining([
          expect.objectContaining({ username: "alice" })
        ])
      })
    );
    await expect(
      adapter.readMessages("alice", { maxMessages: 4, pageSize: 2 })
    ).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        status: "succeeded",
        data: expect.arrayContaining([
          expect.objectContaining({ localId: "101" }),
          expect.objectContaining({ localId: "102" })
        ])
      })
    );
    await expect(adapter.readAvatars(["alice", "alice", "missing"])).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        status: "succeeded",
        data: [
          expect.objectContaining({
            username: "alice",
            available: true,
            mediaType: "image/png"
          }),
          expect.objectContaining({
            username: "missing",
            available: false
          })
        ]
      })
    );
    expect(calls.some((call) => call.args.includes("--json"))).toBe(true);
    expect(calls.find((call) => call.args[0] === "contacts")?.args).toEqual([
      "contacts",
      "--json",
      "--limit",
      "100000"
    ]);
    expect(calls.find((call) => call.args[0] === "avatars")?.args).toEqual([
      "avatars",
      "--json",
      "alice",
      "missing"
    ]);
  });

  it("treats missing message history as an empty successful read", async () => {
    const adapter = new WxCliWeChatConnectorAdapter({
      executablePath: "C:/tools/wx.exe",
      candidates: [],
      runner: async (_executablePath, args) => {
        if (args.join(" ") === "--version") {
          return success("wx 0.3.0\n");
        }

        if (args[0] === "history") {
          return failure("错误: 找不到 Alice 的消息记录");
        }

        return failure("unexpected command");
      },
      timeoutMs: 1000
    });

    await expect(adapter.readMessages("alice")).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        status: "succeeded",
        data: [],
        message: "No WeChat messages found for this contact."
      })
    );
  });

  it("returns an unavailable state when no candidate can run", async () => {
    const adapter = new WxCliWeChatConnectorAdapter({
      executablePath: "missing-wx",
      candidates: [],
      runner: async () => {
        throw new Error("spawn missing-wx ENOENT");
      },
      timeoutMs: 1000
    });

    await expect(adapter.readContacts()).resolves.toEqual(
      expect.objectContaining({
        ok: false,
        status: "unavailable",
        executablePath: null,
        version: null,
        message: "wx-cli detection failed: spawn missing-wx ENOENT"
      })
    );
  });

  it("rejects when a wx-cli process does not exit before the timeout", async () => {
    const startedAt = Date.now();

    await expect(
      runWxCliProcess(
        process.execPath,
        ["-e", "setTimeout(() => undefined, 60000)"],
        { timeoutMs: 100 }
      )
    ).rejects.toThrow("wx-cli timed out after 100ms.");
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });
});

function success(stdout: string) {
  return {
    exitCode: 0,
    signal: null,
    stdout,
    stderr: ""
  };
}

function failure(stderr: string) {
  return {
    exitCode: 1,
    signal: null,
    stdout: "",
    stderr
  };
}
