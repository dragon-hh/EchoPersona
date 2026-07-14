import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation } from "../shared/types";
import { openCacheStore } from "./cacheStore";
import { createMindMirrorServices } from "./initializeMindMirror";
import type { RuntimeAdapter } from "./runtimeAdapter";
import { writeBuiltInPersonaFixture } from "./testSupport/builtInPersonaFixture";
import {
  WxCliWeChatConnectorAdapter,
  type WxCliCommandRunner
} from "./wxCliConnector";

describe("MindMirror WeChat connector services", () => {
  it("prewarms wx-daemon before application startup completes", async () => {
    const calls: string[] = [];
    let daemonStarted = false;
    const wxCliConnectorAdapter = new WxCliWeChatConnectorAdapter({
      executablePath: "C:/tools/wx.exe",
      candidates: [],
      runner: async (_executablePath, args) => {
        calls.push(args.join(" "));

        if (args.join(" ") === "--version") {
          return success("wx 0.3.0\n");
        }

        if (args.join(" ") === "daemon status") {
          return success(
            daemonStarted
              ? "wx-daemon 运行中 (PID 12345)\n"
              : "wx-daemon 未运行\n"
          );
        }

        return {
          exitCode: 1,
          signal: null,
          stdout: "",
          stderr: `unexpected command: ${args.join(" ")}`
        };
      },
      daemonStarter: async (executablePath) => {
        calls.push(`start-daemon ${executablePath}`);
        daemonStarted = true;
      },
      daemonPollIntervalMs: 0,
      timeoutMs: 1000
    });

    const services = await createMindMirrorServices({
      userDataPath: await makeTempDirectory("mindmirror-daemon-prewarm"),
      builtInPersonasPath: await makePersonaFixture(),
      wxCliConnectorAdapter
    });

    expect(calls).toEqual([
      "--version",
      "daemon status",
      "start-daemon C:/tools/wx.exe",
      "daemon status"
    ]);
    expect(services.getBootstrapState().weChat.connector.availability).toEqual(
      expect.objectContaining({
        status: "succeeded",
        message: expect.stringMatching(
          /wx-daemon is ready \(pid=12345, started=true, elapsedMs=\d+, statusPolls=2\)/
        )
      })
    );
    services.close();
  });

  it("passes selected chat-record package paths to the runtime without changing the saved user message", async () => {
    const root = await makeTempDirectory("mindmirror-referenced-chat-records");
    const personasRoot = await makePersonaFixture();
    const receivedInvocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter: RuntimeAdapter = {
      getStatus: async () => ({
        runtime: "codex",
        available: true,
        command: "fake-codex",
        checkedAt: "2026-07-11T00:00:00.000Z",
        version: "fake-codex 1.0.0",
        error: null
      }),
      invoke: async (invocation) => {
        receivedInvocations.push(invocation);
        return {
          runtime: "codex",
          content: "引用聊天记录后的回答"
        };
      }
    };
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter,
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner(),
        timeoutMs: 1000
      })
    });
    await services.syncWeChatContacts();
    await services.syncWeChatMessages("alice");
    const opened = services.openPersona("built-in:naval-perspective");
    const question = "请结合我和 Alice 的聊天记录判断合作风险。";

    await services.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: question,
      referencedChatRecordUsernames: ["alice"],
      context: []
    });
    const persistedMessages =
      services.getBootstrapState().messagesByConversationId[opened.conversation.id];
    services.close();
    const reopenedServices = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter
    });
    const reopenedMessages =
      reopenedServices.getBootstrapState().messagesByConversationId[
        opened.conversation.id
      ];
    reopenedServices.close();

    const receivedInvocation = receivedInvocations[0];

    if (!receivedInvocation) {
      throw new Error("Expected runtime invocation.");
    }

    expect(receivedInvocation.userMessage).toContain(question);
    expect(receivedInvocation.userMessage).toContain("引用聊天记录：");
    expect(receivedInvocation.userMessage).toContain(
      "聊天正文没有内联到本指令"
    );
    expect(receivedInvocation.userMessage).toContain("- 对象：Alice Wang（好友）");
    expect(receivedInvocation.userMessage).toContain(
      join(root, "analysis-source-packages", "wechat", "wx-cli")
    );
    expect(receivedInvocation.userMessage).toContain("- Summary：");
    expect(receivedInvocation.userMessage).toContain("- Messages JSONL：");
    expect(receivedInvocation.userMessage).toContain("- Metadata：");
    expect(persistedMessages).toEqual([
      expect.objectContaining({
        role: "user",
        content: question,
        referencedChatRecords: expect.objectContaining({
          targets: [
            expect.objectContaining({
              username: "alice",
              displayName: "Alice Wang",
              targetType: "friend"
            })
          ],
          sourcePackage: expect.objectContaining({
            packageId: expect.any(String),
            directory: expect.stringContaining(
              join("analysis-source-packages", "wechat", "wx-cli")
            ),
            summaryPath: expect.stringContaining("summary.md"),
            messagesPath: expect.stringContaining("messages.jsonl"),
            metadataPath: expect.stringContaining("metadata.json")
          })
        })
      }),
      expect.objectContaining({
        role: "assistant",
        content: "引用聊天记录后的回答"
      })
    ]);
    expect(reopenedMessages).toEqual(persistedMessages);
  });

  it("syncs wx-cli contacts and messages into the bootstrap snapshot", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const wxCliConnectorAdapter = new WxCliWeChatConnectorAdapter({
      executablePath: "C:/tools/wx.exe",
      candidates: [],
      runner: makeWxRunner(),
      timeoutMs: 1000
    });
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      wxCliConnectorAdapter
    });

    await expect(services.checkWeChatConnector()).resolves.toEqual(
      expect.objectContaining({
        connector: expect.objectContaining({
          executablePath: "C:/tools/wx.exe",
          version: "wx 0.3.0",
          availability: expect.objectContaining({
            status: "succeeded"
          })
        })
      })
    );
    await expect(services.initializeWeChatConnector()).resolves.toEqual(
      expect.objectContaining({
        connector: expect.objectContaining({
          initialization: expect.objectContaining({
            status: "succeeded"
          }),
          contacts: expect.objectContaining({
            status: "succeeded"
          })
        }),
        contacts: [
          expect.objectContaining({
            username: "alice",
            displayName: "Alice Wang",
            avatarUrl: expect.stringMatching(/^mindmirror-avatar:\/\/avatar\//),
            messageCount: 0
          })
        ]
      })
    );
    await expect(services.syncWeChatContacts()).resolves.toEqual(
      expect.objectContaining({
        contacts: [
          expect.objectContaining({
            username: "alice",
            displayName: "Alice Wang",
            avatarUrl: expect.stringMatching(/^mindmirror-avatar:\/\/avatar\//),
            messageCount: 0
          })
        ]
      })
    );

    const messages = await services.syncWeChatMessages("alice");

    expect(messages).toEqual(
      expect.objectContaining({
        connector: expect.objectContaining({
          messages: expect.objectContaining({
            status: "succeeded"
          })
        }),
        contact: expect.objectContaining({
          username: "alice",
          messageCount: 2,
          lastMessagePreview: "可以，我发你图片。"
        }),
        messages: [
          expect.objectContaining({
            localId: "101",
            content: "早，今天看一下方案。"
          }),
          expect.objectContaining({
            localId: "102",
            content: "可以，我发你图片。"
          })
        ]
      })
    );
    expect(services.getBootstrapState().weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        messageCount: 2
      })
    ]);

    const sourcePackage = await services.createSourceMaterialPackage({
      contactUsername: "alice"
    });
    const transcript = await readFile(sourcePackage.transcriptPath, "utf8");
    const jsonl = await readFile(sourcePackage.messagesPath, "utf8");

    expect(sourcePackage.directory).toContain(
      join("source-material-packages", "wechat", "wx-cli")
    );
    expect(sourcePackage.metadata).toMatchObject({
      targetContact: {
        username: "alice",
        displayName: "Alice Wang",
        source: "wx-cli"
      },
      options: {
        includeSharedGroupChats: false,
        groupContactUsernames: []
      },
      messageCount: 2
    });
    expect(transcript).toContain("Private chat with Alice Wang");
    expect(jsonl.trim().split("\n")).toHaveLength(2);
    services.close();
  });

  it("records a clear message-read failure state for missing contacts", async () => {
    const services = await createMindMirrorServices({
      userDataPath: await makeTempDirectory("mindmirror-user-data"),
      builtInPersonasPath: await makePersonaFixture(),
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner(),
        timeoutMs: 1000
      })
    });

    await expect(services.syncWeChatMessages("missing")).resolves.toEqual(
      expect.objectContaining({
        connector: expect.objectContaining({
          messages: {
            status: "failed",
            message: "WeChat contact not found: missing",
            updatedAt: expect.any(String)
          }
        }),
        contact: null,
        messages: []
      })
    );
    services.close();
  });

  it("keeps an added friend visible when reading WeChat messages fails", async () => {
    const services = await createMindMirrorServices({
      userDataPath: await makeTempDirectory("mindmirror-user-data"),
      builtInPersonasPath: await makePersonaFixture(),
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner({ failHistory: true }),
        timeoutMs: 1000
      })
    });
    await services.syncWeChatContacts();

    const result = await services.addWeChatFriend({
      runtime: "codex",
      contactUsername: "alice",
      distillationKind: "friend"
    });

    expect(result.persona).toMatchObject({
      id: "generated:mindmirror:wechat-YWxpY2U",
      displayName: "Alice Wang",
      kind: "generated"
    });
    expect(result.distillation).toMatchObject({
      status: "failed",
      personaId: result.persona.id,
      skillPath: result.persona.skillPath,
      errorMessage: expect.stringContaining("读取微信聊天记录失败"),
      distillationKind: "friend"
    });
    expect(services.getBootstrapState().personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona.id,
          displayName: "Alice Wang"
        })
      ])
    );
    expect(services.getBootstrapState().friendDistillations).toEqual([
      expect.objectContaining({
        status: "failed",
        personaId: result.persona.id
      })
    ]);
    services.close();
  });

  it("repairs legacy friend distillations that failed before persona creation", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const firstServices = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner(),
        timeoutMs: 1000
      })
    });
    await firstServices.syncWeChatContacts();
    const appData = firstServices.getBootstrapState().appData;
    firstServices.close();

    const store = await openCacheStore({ dbPath: appData.databasePath });
    const now = "2026-07-06T00:00:00.000Z";
    store.saveFriendDistillation({
      id: "friend-distillation:legacy-failed",
      contactUsername: "alice",
      contactDisplayName: "Alice Wang",
      packageId: "source-package:legacy",
      sourceMaterialPackageDirectory: null,
      runtime: "codex",
      status: "failed",
      distillationKind: "friend",
      dotSkillPath: "legacy-dot-skill/SKILL.md",
      distillerSkillPath: "legacy-dot-skill/SKILL.md",
      artifactContractVersion: "legacy-dot-skill-relationship",
      generatedSkillDirectory: null,
      personaId: null,
      skillPath: null,
      errorMessage: "Codex runtime timed out after 120000ms.",
      startedAt: now,
      completedAt: now,
      updatedAt: now
    });
    store.close();

    const repairedServices = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner(),
        timeoutMs: 1000
      })
    });

    expect(repairedServices.getBootstrapState().personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "generated:mindmirror:wechat-YWxpY2U",
          displayName: "Alice Wang"
        })
      ])
    );
    expect(repairedServices.getBootstrapState().friendDistillations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "friend-distillation:legacy-failed",
          status: "failed",
          personaId: "generated:mindmirror:wechat-YWxpY2U",
          errorMessage: "Codex runtime timed out after 120000ms."
        })
      ])
    );
    repairedServices.close();
  });

  it("marks initialization incomplete when contacts are not readable", async () => {
    const services = await createMindMirrorServices({
      userDataPath: await makeTempDirectory("mindmirror-user-data"),
      builtInPersonasPath: await makePersonaFixture(),
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeWxRunner({ contacts: [] }),
        timeoutMs: 1000
      })
    });

    await expect(services.initializeWeChatConnector()).resolves.toEqual(
      expect.objectContaining({
        connector: expect.objectContaining({
          initialization: expect.objectContaining({
            status: "failed",
            message: expect.stringContaining("no WeChat contacts")
          }),
          contacts: expect.objectContaining({
            status: "failed",
            message: expect.stringContaining("no WeChat contacts")
          })
        }),
        contacts: []
      })
    );
    services.close();
  });
});

interface MakeWxRunnerOptions {
  contacts?: unknown[];
  failHistory?: boolean;
}

function makeWxRunner(options: MakeWxRunnerOptions = {}): WxCliCommandRunner {
  const contacts = options.contacts ?? [
    {
      username: "alice",
      display: "Alice Wang"
    }
  ];

  return async (_executablePath, args) => {
    if (args.join(" ") === "--version") {
      return success("wx 0.3.0\n");
    }

    if (args.join(" ") === "daemon status") {
      return success("wx-daemon 运行中 (PID 12345)\n");
    }

    if (args[0] === "init") {
      return success("初始化完成，可以使用 wx sessions / wx history 等命令了\n");
    }

    if (args[0] === "contacts") {
      return success(JSON.stringify(contacts));
    }

    if (args[0] === "avatars") {
      const usernames = args.filter(
        (arg) => arg !== "avatars" && arg !== "--json"
      );
      return success(
        JSON.stringify(
          usernames.map((username) => ({
            username,
            available: true,
            media_type: "image/png",
            data_base64: "iVBORw0KGgo=",
            md5: `${username}-avatar-md5`,
            update_time: 1700000000
          }))
        )
      );
    }

    if (args[0] === "history" && options.failHistory) {
      return {
        exitCode: 1,
        signal: null,
        stdout: "",
        stderr: "history failed intentionally"
      };
    }

    if (args[0] === "history") {
      return success(
        JSON.stringify([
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
            content: "可以，我发你图片。",
            type: "text",
            local_id: 102
          }
        ])
      );
    }

    return {
      exitCode: 1,
      signal: null,
      stdout: "",
      stderr: `unexpected command: ${args.join(" ")}`
    };
  };
}

function success(stdout: string) {
  return {
    exitCode: 0,
    signal: null,
    stdout,
    stderr: ""
  };
}

async function makePersonaFixture(): Promise<string> {
  const root = await makeTempDirectory("mindmirror-personas");
  await writeBuiltInPersonaFixture(root);
  return root;
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
