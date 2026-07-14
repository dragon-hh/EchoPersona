import { describe, expect, it } from "vitest";

import type {
  AppBootstrapState,
  OpenPersonaResult,
  RuntimeStatus
} from "../shared/types";
import {
  appendConversationMessage,
  buildSendChatMessageRequest,
  createRuntimeChatMessage,
  getConversationMessages,
  getLatestConversationPreview,
  markRuntimeAvailableAfterSuccess,
  reconcileRuntimeStatuses,
  replaceConversationMessage,
  resolvePersonaFallbackAvatarUrl,
  resolveInitialChatRoute,
  routeFromOpenedPersona,
  shouldSubmitComposerKey,
  shouldShowManualImportFallback,
  sortPersonasByConversationActivity,
  updateConversationMessageContent
} from "./chatSurfaceState";

describe("Chat Surface persona avatars", () => {
  it("uses the linked WeChat contact avatar for a generated friend", () => {
    expect(
      resolvePersonaFallbackAvatarUrl(
        "generated:mindmirror:wechat-alice",
        null,
        [
          {
            personaId: "generated:mindmirror:wechat-alice",
            contactUsername: "alice"
          }
        ],
        [
          {
            username: "alice",
            avatarUrl: "mindmirror-avatar://avatar/alice"
          }
        ]
      )
    ).toBe("mindmirror-avatar://avatar/alice");
  });
});

describe("Chat Surface routing", () => {
  it("sorts conversations by their latest local message activity", () => {
    const state = makeBootstrapState(null);
    const olderPersona = state.personas[0]!;
    const newerPersona = {
      ...olderPersona,
      id: "built-in:newer",
      slug: "newer",
      sourceSlug: "newer",
      displayName: "Newer"
    };
    const olderConversation = state.conversations[0]!;
    const newerConversation = {
      ...olderConversation,
      id: "conversation:built-in:newer",
      personaId: newerPersona.id
    };

    expect(
      sortPersonasByConversationActivity(
        [olderPersona, newerPersona],
        [olderConversation, newerConversation],
        {
          [olderConversation.id]: [
            createRuntimeChatMessage(
              "user",
              "older",
              "2026-07-11T08:00:00.000Z"
            )
          ],
          [newerConversation.id]: [
            createRuntimeChatMessage(
              "user",
              "newer",
              "2026-07-11T09:00:00.000Z"
            )
          ]
        }
      ).map((persona) => persona.id)
    ).toEqual([newerPersona.id, olderPersona.id]);
  });

  it("keeps pinned conversations above more recently active conversations", () => {
    const state = makeBootstrapState(null);
    const pinnedPersona = state.personas[0]!;
    const recentPersona = {
      ...pinnedPersona,
      id: "built-in:recent",
      slug: "recent",
      sourceSlug: "recent",
      displayName: "Recent"
    };
    const pinnedConversation = {
      ...state.conversations[0]!,
      isPinned: true
    };
    const recentConversation = {
      ...pinnedConversation,
      id: "conversation:built-in:recent",
      personaId: recentPersona.id,
      isPinned: false
    };

    expect(
      sortPersonasByConversationActivity(
        [recentPersona, pinnedPersona],
        [recentConversation, pinnedConversation],
        {
          [recentConversation.id]: [
            createRuntimeChatMessage(
              "user",
              "recent",
              "2026-07-11T10:00:00.000Z"
            )
          ],
          [pinnedConversation.id]: [
            createRuntimeChatMessage(
              "user",
              "pinned but older",
              "2026-07-11T08:00:00.000Z"
            )
          ]
        }
      ).map((persona) => persona.id)
    ).toEqual([pinnedPersona.id, recentPersona.id]);
  });

  it("fails observably when conversation activity has an invalid timestamp", () => {
    const state = makeBootstrapState(null);
    const conversation = {
      ...state.conversations[0]!,
      updatedAt: "not-a-timestamp"
    };
    const otherPersona = {
      ...state.personas[0]!,
      id: "built-in:other",
      slug: "other",
      sourceSlug: "other"
    };
    const otherConversation = {
      ...state.conversations[0]!,
      id: "conversation:built-in:other",
      personaId: otherPersona.id
    };

    expect(() =>
      sortPersonasByConversationActivity(
        [...state.personas, otherPersona],
        [conversation, otherConversation],
        {}
      )
    ).toThrow(
      `Invalid conversation activity timestamp: conversationId=${conversation.id} value="not-a-timestamp"`
    );
  });

  it("restores the last opened Built-in Persona route", () => {
    const state = makeBootstrapState("built-in:munger-perspective");

    expect(resolveInitialChatRoute(state)).toEqual({
      persona: state.personas[0],
      conversation: state.conversations[0]
    });
  });

  it("does not restore a stale route", () => {
    const state = makeBootstrapState("built-in:missing");

    expect(resolveInitialChatRoute(state)).toBeNull();
  });

  it("treats missing bootstrap message cache as an empty conversation", () => {
    expect(
      getConversationMessages(
        undefined,
        "conversation:generated:dot-skill-relationship:wechat"
      )
    ).toEqual([]);
  });

  it("routes an opened persona to its conversation", () => {
    const state = makeBootstrapState(null);
    const result: OpenPersonaResult = {
      persona: state.personas[0]!,
      conversation: state.conversations[0]!
    };

    expect(routeFromOpenedPersona(result)).toEqual(result);
  });

  it("builds a Codex chat request from the active Built-in Persona route", () => {
    const state = makeBootstrapState("built-in:munger-perspective");
    const route = resolveInitialChatRoute(state);
    const contextMessage = createRuntimeChatMessage(
      "assistant",
      "先把问题拆小。",
      "2026-07-05T00:01:00.000Z"
    );

    if (!route) {
      throw new Error("Expected a route.");
    }

    const messagesByConversationId = appendConversationMessage(
      {},
      route.conversation.id,
      contextMessage
    );
    const context = getConversationMessages(
      messagesByConversationId,
      route.conversation.id
    );

    expect(
      buildSendChatMessageRequest(route, "codex", "怎么选专业？", context)
    ).toEqual({
      runtime: "codex",
      personaId: "built-in:munger-perspective",
      conversationId: "conversation:built-in:munger-perspective",
      userMessage: "怎么选专业？",
      context: [contextMessage]
    });
    expect(
      buildSendChatMessageRequest(route, "claude-code", "怎么选专业？", context)
    ).toMatchObject({
      runtime: "claude-code",
      personaId: "built-in:munger-perspective",
      conversationId: "conversation:built-in:munger-perspective"
    });
  });

  it("keeps selected attachments on local messages and send requests", () => {
    const state = makeBootstrapState("built-in:munger-perspective");
    const route = resolveInitialChatRoute(state);
    const attachments = [
      {
        id: "attachment:one",
        name: "brief.pdf",
        path: "C:/MindMirror/brief.pdf",
        size: 2048
      }
    ];

    if (!route) {
      throw new Error("Expected a route.");
    }

    expect(
      createRuntimeChatMessage(
        "user",
        "看这个文件",
        "2026-07-05T00:02:00.000Z",
        attachments
      )
    ).toMatchObject({
      role: "user",
      content: "看这个文件",
      attachments
    });
    expect(
      buildSendChatMessageRequest(route, "codex", "", [], attachments)
    ).toEqual({
      runtime: "codex",
      personaId: "built-in:munger-perspective",
      conversationId: "conversation:built-in:munger-perspective",
      userMessage: "",
      attachments,
      context: []
    });
  });

  it("includes selected chat-record references in the runtime request", () => {
    const state = makeBootstrapState("built-in:munger-perspective");
    const route = resolveInitialChatRoute(state);

    if (!route) {
      throw new Error("Expected a route.");
    }

    expect(
      buildSendChatMessageRequest(
        route,
        "codex",
        "结合这些聊天记录分析",
        [],
        [],
        "message:user-reference",
        ["alice", "team@chatroom"]
      )
    ).toEqual({
      runtime: "codex",
      personaId: "built-in:munger-perspective",
      conversationId: "conversation:built-in:munger-perspective",
      userMessageId: "message:user-reference",
      userMessage: "结合这些聊天记录分析",
      referencedChatRecordUsernames: ["alice", "team@chatroom"],
      context: []
    });
  });

  it("keeps selected chat-record references on the optimistic user message", () => {
    const referencedChatRecords = {
      targets: [
        {
          id: "wechat-contact:alice",
          username: "alice",
          displayName: "Alice Wang",
          targetType: "friend" as const,
          source: "wx-cli" as const,
          messageCount: 2
        }
      ],
      sourcePackage: null
    };

    expect(
      createRuntimeChatMessage(
        "user",
        "结合聊天记录回答",
        "2026-07-05T00:02:00.000Z",
        [],
        referencedChatRecords
      )
    ).toMatchObject({
      role: "user",
      content: "结合聊天记录回答",
      referencedChatRecords
    });
  });

  it("submits the composer on Enter while preserving Shift+Enter and IME composition", () => {
    expect(
      shouldSubmitComposerKey({
        key: "Enter",
        shiftKey: false,
        isComposing: false
      })
    ).toBe(true);
    expect(
      shouldSubmitComposerKey({
        key: "Enter",
        shiftKey: true,
        isComposing: false
      })
    ).toBe(false);
    expect(
      shouldSubmitComposerKey({
        key: "Enter",
        shiftKey: false,
        isComposing: true
      })
    ).toBe(false);
    expect(
      shouldSubmitComposerKey({
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        keyCode: 229
      })
    ).toBe(false);
  });

  it("updates streamed assistant message content in place", () => {
    const first = createRuntimeChatMessage("assistant", "");
    const second = createRuntimeChatMessage("assistant", "done");
    const conversationId = "conversation:built-in:munger-perspective";
    let messagesByConversationId = appendConversationMessage(
      appendConversationMessage({}, conversationId, first),
      conversationId,
      second
    );

    messagesByConversationId = updateConversationMessageContent(
      messagesByConversationId,
      conversationId,
      first.id,
      "hello",
      "replace"
    );
    messagesByConversationId = updateConversationMessageContent(
      messagesByConversationId,
      conversationId,
      first.id,
      " world",
      "append"
    );
    messagesByConversationId = replaceConversationMessage(
      messagesByConversationId,
      conversationId,
      {
        ...first,
        content: "final"
      }
    );

    expect(getConversationMessages(messagesByConversationId, conversationId)).toEqual([
      {
        ...first,
        content: "final"
      },
      second
    ]);
  });

  it("uses the latest non-empty conversation message as the list preview", () => {
    const older = createRuntimeChatMessage(
      "assistant",
      "旧消息",
      "2026-07-05T00:01:00.000Z"
    );
    const pendingStream = createRuntimeChatMessage(
      "assistant",
      "   ",
      "2026-07-05T00:03:00.000Z"
    );
    const latest = createRuntimeChatMessage(
      "user",
      "最近一条消息",
      "2026-07-05T00:02:00.000Z"
    );

    expect(
      getLatestConversationPreview([older, latest, pendingStream])
    ).toEqual({
      text: "最近一条消息",
      createdAt: "2026-07-05T00:02:00.000Z"
    });
  });

  it("uses attachment-only messages as the list preview", () => {
    const attachmentMessage = createRuntimeChatMessage(
      "user",
      "",
      "2026-07-05T00:04:00.000Z",
      [
        {
          id: "attachment:one",
          name: "表格_20260706.csv",
          path: "C:/MindMirror/表格_20260706.csv",
          size: 1331
        }
      ]
    );

    expect(getLatestConversationPreview([attachmentMessage])).toEqual({
      text: "[文件] 表格_20260706.csv",
      createdAt: "2026-07-05T00:04:00.000Z"
    });
  });

  it("hides the list preview when a conversation has no displayable messages", () => {
    const pendingStream = createRuntimeChatMessage(
      "assistant",
      "",
      "2026-07-05T00:05:00.000Z"
    );

    expect(getLatestConversationPreview([pendingStream])).toBeNull();
    expect(getLatestConversationPreview([])).toBeNull();
  });

  it("does not let an older timed-out status probe override a successful Codex chat", () => {
    const successfulChatObservation: RuntimeStatus = {
      runtime: "codex",
      available: true,
      command: "codex",
      checkedAt: "2026-07-11T03:29:29.100Z",
      version: "codex-cli 0.144.1",
      error: null
    };
    const earlierTimedOutProbe: RuntimeStatus = {
      runtime: "codex",
      available: false,
      command: "codex",
      checkedAt: "2026-07-11T03:29:24.000Z",
      version: null,
      error: "Codex runtime timed out after 5000ms."
    };

    expect(
      reconcileRuntimeStatuses(
        [successfulChatObservation],
        [earlierTimedOutProbe]
      )
    ).toEqual([successfulChatObservation]);
  });

  it("treats a completed Codex chat as newer availability evidence", () => {
    const timedOutStatus: RuntimeStatus = {
      runtime: "codex",
      available: false,
      command: "codex",
      checkedAt: "2026-07-11T03:29:24.000Z",
      version: null,
      error: "Codex runtime timed out after 5000ms."
    };

    expect(
      markRuntimeAvailableAfterSuccess(
        [timedOutStatus],
        "codex",
        "codex",
        "2026-07-11T03:29:29.100Z"
      )
    ).toEqual([
      {
        runtime: "codex",
        available: true,
        command: "codex",
        checkedAt: "2026-07-11T03:29:29.100Z",
        version: null,
        error: null
      }
    ]);
  });
});

describe("Manual Import Fallback visibility", () => {
  it("stays hidden before automatic WeChat connection has failed", () => {
    expect(
      shouldShowManualImportFallback(makeBootstrapState(null).weChat.connector)
    ).toBe(false);
  });

  it("appears when automatic WeChat connection is unavailable or failed", () => {
    const unavailable = makeBootstrapState(null).weChat.connector;
    unavailable.availability = {
      status: "unavailable",
      message: "wx-cli was not found.",
      updatedAt: "2026-07-05T08:00:00.000Z"
    };

    const failed = makeBootstrapState(null).weChat.connector;
    failed.contacts = {
      status: "failed",
      message: "wx contacts failed.",
      updatedAt: "2026-07-05T08:01:00.000Z"
    };

    expect(shouldShowManualImportFallback(unavailable)).toBe(true);
    expect(shouldShowManualImportFallback(failed)).toBe(true);
  });
});

function makeBootstrapState(lastOpenPersonaId: string | null): AppBootstrapState {
  return {
    appData: {
      root: "C:/MindMirror",
      cache: "C:/MindMirror/cache",
      builtInPersonaSkills: "C:/MindMirror/persona-skills/built-in",
      generatedPersonaSkills: "C:/MindMirror/persona-skills/generated",
      sourceMaterialPackages: "C:/MindMirror/source-material-packages",
      analysisSourcePackages: "C:/MindMirror/analysis-source-packages",
      customAnalysisSkills: "C:/MindMirror/analysis-skills/custom",
      exports: "C:/MindMirror/exports",
      attachments: "C:/MindMirror/attachments",
      weChatContactAvatars: "C:/MindMirror/wechat-contact-avatars",
      logs: "C:/MindMirror/logs",
      databasePath: "C:/MindMirror/cache/mindmirror.sqlite"
    },
    settings: {
      selectedRuntime: "codex",
      runtimes: {
        codex: {
          command: "codex"
        },
        "claude-code": {
          command: "claude"
        }
      },
      weChat: {
        executablePath: null
      },
      updatedAt: null
    },
    personas: [
      {
        id: "built-in:munger-perspective",
        slug: "munger-perspective",
        displayName: "查理·芒格 · 思维操作系统",
        description: "Decision support.",
        skillPath: "C:/personas/munger/SKILL.md",
        fidelityPath: null,
        source: "nuwa-skill-example",
        sourceSlug: "munger-perspective",
        kind: "built-in",
        createdAt: "2026-07-05T00:00:00.000Z",
        updatedAt: "2026-07-05T00:00:00.000Z"
      }
    ],
    hiddenPersonas: [],
    friendProfiles: [],
    conversations: [
      {
        id: "conversation:built-in:munger-perspective",
        personaId: "built-in:munger-perspective",
        title: "查理·芒格 · 思维操作系统",
        isPinned: false,
        createdAt: "2026-07-05T00:00:00.000Z",
        updatedAt: "2026-07-05T00:00:00.000Z",
        messageCount: 0
      }
    ],
    messagesByConversationId: {},
    friendDistillations: [],
    analysisSkills: [],
    analysisRuns: [],
    weChat: {
      connector: {
        connectorId: "wx-cli",
        displayName: "wx-cli",
        executablePath: null,
        version: null,
        availability: {
          status: "idle",
          message: null,
          updatedAt: null
        },
        initialization: {
          status: "idle",
          message: null,
          updatedAt: null
        },
        contacts: {
          status: "idle",
          message: null,
          updatedAt: null
        },
        messages: {
          status: "idle",
          message: null,
          updatedAt: null
        },
        updatedAt: null
      },
      contacts: []
    },
    lastOpenPersonaId
  };
}
