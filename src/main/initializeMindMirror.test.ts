import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation, RuntimeKind } from "../shared/types";
import type { RuntimeAdapter } from "./runtimeAdapter";
import { createMindMirrorServices } from "./initializeMindMirror";
import { writeBuiltInPersonaFixture } from "./testSupport/builtInPersonaFixture";

describe("MindMirror initialization", () => {
  it("creates app data directories, stores built-in personas, and restores state", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();

    const firstRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const firstState = firstRun.getBootstrapState();

    expect(firstState.appData.root).toBe(root);
    await expect(stat(firstState.appData.cache)).resolves.toBeTruthy();
    await expect(stat(firstState.appData.databasePath)).resolves.toBeTruthy();
    expect(firstState.personas).toHaveLength(1);
    expect(firstState.conversations).toHaveLength(1);

    const opened = firstRun.openPersona("built-in:naval-perspective");
    expect(opened.conversation.personaId).toBe("built-in:naval-perspective");
    expect(
      firstRun.saveFriendProfile({
        personaId: "built-in:naval-perspective",
        remark: "Naval",
        avatarDataUrl: "data:image/png;base64,ZmFrZQ=="
      })
    ).toEqual(
      expect.objectContaining({
        personaId: "built-in:naval-perspective",
        remark: "Naval",
        avatarDataUrl: "data:image/png;base64,ZmFrZQ=="
      })
    );
    expect(firstRun.getBootstrapState().lastOpenPersonaId).toBe(
      "built-in:naval-perspective"
    );
    firstRun.close();

    const secondRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const restoredState = secondRun.getBootstrapState();

    expect(restoredState.personas).toHaveLength(1);
    expect(restoredState.friendProfiles).toEqual([
      expect.objectContaining({
        personaId: "built-in:naval-perspective",
        remark: "Naval"
      })
    ]);
    expect(restoredState.conversations).toHaveLength(1);
    expect(restoredState.lastOpenPersonaId).toBe("built-in:naval-perspective");
    secondRun.close();
  });

  it("persists a pinned conversation across application restarts", async () => {
    const root = await makeTempDirectory("mindmirror-pinned-conversation");
    const personasRoot = await makePersonaFixture();
    const firstRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const opened = firstRun.openPersona("built-in:naval-perspective");

    expect(firstRun.setConversationPinned(opened.conversation.id, true)).toEqual(
      expect.objectContaining({
        id: opened.conversation.id,
        isPinned: true
      })
    );
    firstRun.close();

    const secondRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });

    expect(
      secondRun
        .getBootstrapState()
        .conversations.find(
          (conversation) => conversation.id === opened.conversation.id
        )
    ).toEqual(
      expect.objectContaining({
        isPinned: true
      })
    );
    secondRun.close();
  });

  it("removes a retired built-in Persona from restored application state", async () => {
    const root = await makeTempDirectory("mindmirror-retired-built-in");
    const initialPersonasRoot = await makePersonaFixture();
    const receivedInvocations: Partial<Record<RuntimeKind, RuntimeInvocation>> = {};
    await appendBuiltInPersonaFixture(initialPersonasRoot, {
      directory: "retired-perspective",
      displayName: "退役人物"
    });

    const firstRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: initialPersonasRoot,
      codexRuntimeAdapter: makeRuntimeAdapter(
        "codex",
        "retired reply",
        receivedInvocations
      )
    });
    expect(firstRun.getBootstrapState().personas).toHaveLength(2);
    const opened = firstRun.openPersona("built-in:retired-perspective");
    firstRun.saveFriendProfile({
      personaId: "built-in:retired-perspective",
      remark: "旧备注"
    });
    await firstRun.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: "保留这段历史",
      context: []
    });
    firstRun.close();

    const currentPersonasRoot = await makePersonaFixture();
    const secondRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: currentPersonasRoot
    });
    const restored = secondRun.getBootstrapState();

    expect(restored.personas.map((persona) => persona.id)).toEqual([
      "built-in:naval-perspective"
    ]);
    expect(restored.hiddenPersonas).toEqual([]);
    expect(
      restored.conversations.some(
        (conversation) =>
          conversation.personaId === "built-in:retired-perspective"
      )
    ).toBe(false);
    expect(
      restored.friendProfiles.some(
        (profile) => profile.personaId === "built-in:retired-perspective"
      )
    ).toBe(false);
    expect(restored.lastOpenPersonaId).toBeNull();
    secondRun.close();

    const thirdRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: initialPersonasRoot
    });
    const reactivated = thirdRun.getBootstrapState();
    const retiredConversation = reactivated.conversations.find(
      (conversation) =>
        conversation.personaId === "built-in:retired-perspective"
    );

    expect(
      reactivated.personas.some(
        (persona) => persona.id === "built-in:retired-perspective"
      )
    ).toBe(true);
    expect(
      reactivated.friendProfiles.find(
        (profile) => profile.personaId === "built-in:retired-perspective"
      )
    ).toMatchObject({ remark: "旧备注" });
    expect(retiredConversation).toBeDefined();
    expect(
      reactivated.messagesByConversationId[retiredConversation?.id ?? ""]
    ).toHaveLength(2);
    thirdRun.close();
  });

  it("keeps a hidden built-in friend hidden across restarts until restored", async () => {
    const root = await makeTempDirectory("mindmirror-hidden-built-in-friend");
    const personasRoot = await makePersonaFixture();
    const personaId = "built-in:naval-perspective";

    const firstRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const hiddenState = firstRun.hideFriendFromChatList(personaId);

    expect(hiddenState.personas).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: personaId })])
    );
    expect(hiddenState.hiddenPersonas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: personaId, kind: "built-in" })
      ])
    );
    firstRun.close();

    const secondRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const restartedState = secondRun.getBootstrapState();

    expect(restartedState.personas).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: personaId })])
    );
    expect(restartedState.hiddenPersonas).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: personaId })])
    );

    const restoredState = secondRun.restoreFriendToChatList(personaId);
    expect(restoredState.personas).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: personaId })])
    );
    expect(restoredState.hiddenPersonas).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ id: personaId })])
    );
    secondRun.close();
  });

  it("imports an existing Persona Skill as a friend", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-import-skill");
    const personasRoot = await makePersonaFixture();
    const importedSkillRoot = join(
      await makeTempDirectory("mindmirror-imported-skill"),
      "friend-skill"
    );
    await mkdir(importedSkillRoot, { recursive: true });
    await writeFile(
      join(importedSkillRoot, "SKILL.md"),
      `---
name: imported-friend
description: Imported friend skill.
---

# Imported Friend
`,
      "utf8"
    );

    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    const result = await services.importPersonaSkill({
      sourcePath: importedSkillRoot
    });

    expect(result.persona).toEqual(
      expect.objectContaining({
        displayName: "Imported Friend",
        source: "imported-skill",
        kind: "generated"
      })
    );
    expect(result.importedDirectory).toContain("persona-skills");
    expect(services.getBootstrapState().personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona.id,
          displayName: "Imported Friend"
        })
      ])
    );
    services.close();
  });

  it("returns selected chat attachments from the injected picker", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-attachments");
    const personasRoot = await makePersonaFixture();
    const attachments = [
      {
        id: "attachment:one",
        name: "source.txt",
        path: "C:/MindMirror/source.txt",
        size: 512
      }
    ];
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      chatAttachmentPicker: async () => attachments
    });

    await expect(services.selectChatAttachments()).resolves.toEqual({
      canceled: false,
      attachments
    });
    services.close();
  });

  it("returns a captured screenshot as a chat attachment", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-screenshot");
    const personasRoot = await makePersonaFixture();
    const screenshot = {
      id: "attachment:screenshot-one",
      name: "截图-20260711-140500.png",
      path: join(root, "attachments", "截图-20260711-140500.png"),
      size: 2048
    };
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      chatScreenshotCapture: async () => screenshot
    });

    await expect(services.captureChatScreenshot()).resolves.toEqual({
      canceled: false,
      attachments: [screenshot]
    });
    services.close();
  });

  it("sends a Built-in Persona chat turn through the Codex Runtime Adapter", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    let receivedInvocation: RuntimeInvocation | null = null;
    const codexRuntimeAdapter: RuntimeAdapter = {
      getStatus: async () => ({
        runtime: "codex",
        available: true,
        command: "fake-codex",
        checkedAt: "2026-07-05T00:00:00.000Z",
        version: "fake-codex 1.0.0",
        error: null
      }),
      invoke: async (invocation) => {
        receivedInvocation = invocation;
        return {
          runtime: "codex",
          content: "fake persona reply"
        };
      }
    };

    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter
    });
    const opened = services.openPersona("built-in:naval-perspective");
    const attachments = [
      {
        id: "attachment:one",
        name: "notes.md",
        path: "C:/MindMirror/notes.md",
        size: 128
      }
    ];
    const result = await services.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessageId: "message:user-one",
      userMessage: "How should I think about leverage?",
      attachments,
      context: [
        {
          id: "message:one",
          role: "assistant",
          content: "Previous reply",
          createdAt: "2026-07-05T00:01:00.000Z"
        }
      ]
    });
    const persistedMessages =
      services.getBootstrapState().messagesByConversationId[opened.conversation.id];

    services.close();

    if (!receivedInvocation) {
      throw new Error("Expected Codex invocation.");
    }

    expect(receivedInvocation).toMatchObject({
      runtime: "codex",
      personaId: "built-in:naval-perspective",
      personaSkillPath: join(personasRoot, "naval-perspective", "SKILL.md"),
      conversationId: "conversation:built-in:naval-perspective",
      conversationTitle: "Naval Ravikant",
      userMessage: "How should I think about leverage?",
      attachments,
      context: [
        expect.objectContaining({
          role: "assistant",
          content: "Previous reply"
        })
      ]
    });
    expect(result.message).toMatchObject({
      role: "assistant",
      content: "fake persona reply"
    });
    expect(persistedMessages).toEqual([
      expect.objectContaining({
        id: "message:user-one",
        role: "user",
        content: "How should I think about leverage?",
        attachments
      }),
      expect.objectContaining({
        role: "assistant",
        content: "fake persona reply"
      })
    ]);

    const secondRun = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter
    });

    expect(
      secondRun.getBootstrapState().messagesByConversationId[opened.conversation.id]
    ).toEqual(persistedMessages);
    secondRun.close();
  });

  it("distinguishes and selects Codex and Claude Code runtime adapters", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const receivedInvocations: Partial<Record<RuntimeKind, RuntimeInvocation>> = {};
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter: makeRuntimeAdapter(
        "codex",
        "fake Codex reply",
        receivedInvocations
      ),
      claudeCodeRuntimeAdapter: makeRuntimeAdapter(
        "claude-code",
        "fake Claude Code reply",
        receivedInvocations
      )
    });
    const opened = services.openPersona("built-in:naval-perspective");

    await expect(services.getRuntimeStatus()).resolves.toEqual([
      expect.objectContaining({
        runtime: "codex",
        available: true,
        command: "fake-codex"
      }),
      expect.objectContaining({
        runtime: "claude-code",
        available: true,
        command: "fake-claude-code"
      })
    ]);

    const result = await services.sendChatMessage({
      runtime: "claude-code",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: "Use the selected runtime.",
      context: []
    });

    services.close();

    expect(receivedInvocations.codex).toBeUndefined();
    expect(receivedInvocations["claude-code"]).toMatchObject({
      runtime: "claude-code",
      personaId: "built-in:naval-perspective",
      personaSkillPath: join(personasRoot, "naval-perspective", "SKILL.md"),
      conversationId: "conversation:built-in:naval-perspective",
      conversationTitle: "Naval Ravikant",
      userMessage: "Use the selected runtime."
    });
    expect(result).toMatchObject({
      runtime: "claude-code",
      message: {
        role: "assistant",
        content: "fake Claude Code reply"
      }
    });
  });

  it("persists one runtime session per persona and reuses it on the next turn", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-runtime-session");
    const personasRoot = await makePersonaFixture();
    const receivedInvocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter: RuntimeAdapter = {
      getStatus: async () => ({
        runtime: "codex",
        available: true,
        command: "fake-codex",
        checkedAt: "2026-07-05T00:00:00.000Z",
        version: "fake-codex 1.0.0",
        error: null
      }),
      invoke: async (invocation, observer) => {
        receivedInvocations.push(invocation);
        observer?.({
          type: "session",
          runtime: "codex",
          sessionId: "thread:naval-codex"
        });

        return {
          runtime: "codex",
          content: "session reply",
          sessionId: "thread:naval-codex"
        };
      }
    };

    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter
    });
    const opened = services.openPersona("built-in:naval-perspective");

    await services.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: "first",
      context: []
    });
    await services.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: "second",
      context: []
    });
    services.close();

    expect(receivedInvocations).toHaveLength(2);
    expect(receivedInvocations[0]?.sessionId).toBeNull();
    expect(receivedInvocations[1]?.sessionId).toBe("thread:naval-codex");
  });

  it("streams runtime events while preserving the renderer assistant message id", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-streaming-chat");
    const personasRoot = await makePersonaFixture();
    const eventTypes: string[] = [];
    const codexRuntimeAdapter: RuntimeAdapter = {
      getStatus: async () => ({
        runtime: "codex",
        available: true,
        command: "fake-codex",
        checkedAt: "2026-07-05T00:00:00.000Z",
        version: "fake-codex 1.0.0",
        error: null
      }),
      invoke: async (_invocation, observer) => {
        observer?.({
          type: "started",
          runtime: "codex",
          invocationKind: "persona-chat",
          permissionPolicy: "danger-full-access",
          permissionArguments: ["--sandbox", "danger-full-access"]
        });
        observer?.({
          type: "content",
          runtime: "codex",
          content: "streamed reply",
          mode: "replace"
        });

        return {
          runtime: "codex",
          content: "streamed reply",
          sessionId: "thread:streaming"
        };
      }
    };

    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      codexRuntimeAdapter
    });
    const opened = services.openPersona("built-in:naval-perspective");
    const result = await services.sendChatMessageStream(
      {
        runtime: "codex",
        personaId: opened.persona.id,
        conversationId: opened.conversation.id,
        userMessage: "stream",
        context: [],
        streamId: "stream:test",
        assistantMessageId: "message:assistant-stream"
      },
      (event) => {
        eventTypes.push(event.type);
      }
    );
    services.close();

    expect(eventTypes).toEqual(["started", "content", "completed"]);
    expect(result.message).toMatchObject({
      id: "message:assistant-stream",
      content: "streamed reply"
    });
    expect(result.sessionId).toBe("thread:streaming");
  });

  it("persists app settings and applies runtime commands to connection tests", async () => {
    const root = await makeTempDirectory("mindmirror-user-data-settings");
    const personasRoot = await makePersonaFixture();
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });

    const saved = services.saveAppSettings({
      selectedRuntime: "claude-code",
      runtimes: {
        codex: {
          command: process.execPath
        },
        "claude-code": {
          command: process.execPath
        }
      },
      weChat: {
        executablePath: "C:/tools/wx.exe"
      }
    });
    const runtimeStatuses = await services.getRuntimeStatus();

    expect(saved).toMatchObject({
      selectedRuntime: "claude-code",
      runtimes: {
        codex: {
          command: process.execPath
        },
        "claude-code": {
          command: process.execPath
        }
      },
      weChat: {
        executablePath: "C:/tools/wx.exe"
      }
    });
    expect(runtimeStatuses).toEqual([
      expect.objectContaining({
        runtime: "codex",
        available: true,
        command: process.execPath
      }),
      expect.objectContaining({
        runtime: "claude-code",
        available: true,
        command: process.execPath
      })
    ]);
    expect(services.getBootstrapState().settings.selectedRuntime).toBe(
      "claude-code"
    );
    services.close();

    const restored = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });

    expect(restored.getAppSettings()).toMatchObject({
      selectedRuntime: "claude-code",
      runtimes: {
        codex: {
          command: process.execPath
        },
        "claude-code": {
          command: process.execPath
        }
      },
      weChat: {
        executablePath: "C:/tools/wx.exe"
      }
    });
    restored.close();
  });
});

function makeRuntimeAdapter(
  runtime: RuntimeKind,
  content: string,
  receivedInvocations: Partial<Record<RuntimeKind, RuntimeInvocation>>
): RuntimeAdapter {
  return {
    getStatus: async () => ({
      runtime,
      available: true,
      command: runtime === "codex" ? "fake-codex" : "fake-claude-code",
      checkedAt: "2026-07-05T00:00:00.000Z",
      version: `${runtime} 1.0.0`,
      error: null
    }),
    invoke: async (invocation) => {
      receivedInvocations[runtime] = invocation;
      return {
        runtime,
        content
      };
    }
  };
}

async function makePersonaFixture(): Promise<string> {
  const root = await makeTempDirectory("mindmirror-personas");
  await writeBuiltInPersonaFixture(root);
  return root;
}

async function appendBuiltInPersonaFixture(
  root: string,
  persona: { directory: string; displayName: string }
): Promise<void> {
  const catalogPath = join(root, "catalog.json");
  const catalog = JSON.parse(await readFile(catalogPath, "utf8")) as {
    schema: string;
    personas: Array<Record<string, string>>;
  };
  const licenseFile = `LICENSE.example--${persona.directory}`;
  catalog.personas.push({
    directory: persona.directory,
    displayName: persona.displayName,
    introduction:
      "退役人物是一位用于验证内置 Persona 目录同步行为的测试对象。",
    source: "bundled-persona-skill",
    repository: `https://github.com/example/${persona.directory}`,
    revision: "upstream:0123456789abcdef0123456789abcdef01234567",
    license: "MIT",
    licenseFile
  });
  await mkdir(join(root, persona.directory), { recursive: true });
  await Promise.all([
    writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8"),
    writeFile(join(root, licenseFile), "MIT License\n", "utf8"),
    writeFile(
      join(root, persona.directory, "SKILL.md"),
      `---\nname: ${persona.directory}\ndescription: Retired fixture.\n---\n\n# ${persona.displayName}\n`,
      "utf8"
    )
  ]);
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
