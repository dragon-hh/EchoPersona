import { ipcMain } from "electron";

import { IPC_CHANNELS } from "../shared/ipcChannels";
import { DISTILLATION_KINDS } from "../shared/types";
import type {
  AddWeChatFriendRequest,
  BatchDistillFriendsRequest,
  ChatAttachment,
  DistillationKind,
  ImportAnalysisSkillRequest,
  ImportPersonaSkillRequest,
  ImportWeChatManualExportRequest,
  RuntimeKind,
  RuntimeChatMessage,
  SaveAppSettingsRequest,
  SaveFriendProfileRequest,
  SendChatMessageRequest,
  SendChatMessageStreamRequest,
  DistillFriendPersonaRequest,
  SourceMaterialPackageRequest,
  StartChatAnalysisRequest
} from "../shared/types";
import type { MindMirrorServices } from "./initializeMindMirror";

export function registerIpcHandlers(services: MindMirrorServices): void {
  ipcMain.handle(IPC_CHANNELS.getBootstrapState, () => services.getBootstrapState());
  ipcMain.handle(IPC_CHANNELS.getAppSettings, () => services.getAppSettings());
  ipcMain.handle(IPC_CHANNELS.saveAppSettings, (_event, request: unknown) =>
    services.saveAppSettings(assertSaveAppSettingsRequest(request))
  );
  ipcMain.handle(IPC_CHANNELS.getRuntimeStatus, () => services.getRuntimeStatus());
  ipcMain.handle(IPC_CHANNELS.testRuntimeConnection, (_event, runtime: unknown) =>
    services.testRuntimeConnection(assertRuntimeKind(runtime))
  );
  ipcMain.handle(IPC_CHANNELS.checkWeChatConnector, () =>
    services.checkWeChatConnector()
  );
  ipcMain.handle(IPC_CHANNELS.initializeWeChatConnector, () =>
    services.initializeWeChatConnector()
  );
  ipcMain.handle(IPC_CHANNELS.syncWeChatContacts, () =>
    services.syncWeChatContacts()
  );
  ipcMain.handle(
    IPC_CHANNELS.syncWeChatMessages,
    (_event, contactUsername: unknown) => {
      if (typeof contactUsername !== "string" || contactUsername.length === 0) {
        throw new Error("A WeChat contact username is required.");
      }

      return services.syncWeChatMessages(contactUsername);
    }
  );
  ipcMain.handle(IPC_CHANNELS.listAnalysisTargets, () =>
    services.listAnalysisTargets()
  );
  ipcMain.handle(IPC_CHANNELS.listAnalysisSkills, () =>
    services.listAnalysisSkills()
  );
  ipcMain.handle(IPC_CHANNELS.importAnalysisSkill, (_event, request: unknown) =>
    services.importAnalysisSkill(assertImportAnalysisSkillRequest(request))
  );
  ipcMain.handle(IPC_CHANNELS.deleteAnalysisSkill, (_event, skillId: unknown) => {
    if (typeof skillId !== "string" || skillId.length === 0) {
      throw new Error("An analysis skill id is required.");
    }

    return services.deleteAnalysisSkill(skillId);
  });
  ipcMain.handle(IPC_CHANNELS.startChatAnalysis, (event, request: unknown) =>
    services.startChatAnalysis(
      assertStartChatAnalysisRequest(request),
      (run, runtimeEvent) => {
        if (event.sender.isDestroyed()) {
          return;
        }

        event.sender.send(IPC_CHANNELS.analysisRunStreamEvent, {
          runId: run.id,
          run,
          ...(runtimeEvent ? { event: runtimeEvent } : {})
        });
      }
    )
  );
  ipcMain.handle(IPC_CHANNELS.cancelChatAnalysis, (_event, runId: unknown) => {
    if (typeof runId !== "string" || runId.length === 0) {
      throw new Error("An analysis run id is required.");
    }

    return services.cancelChatAnalysis(runId);
  });
  ipcMain.handle(IPC_CHANNELS.deleteAnalysisRun, (_event, runId: unknown) => {
    if (typeof runId !== "string" || runId.length === 0) {
      throw new Error("An analysis run id is required.");
    }

    return services.deleteAnalysisRun(runId);
  });
  ipcMain.handle(IPC_CHANNELS.listAnalysisRuns, () =>
    services.listAnalysisRuns()
  );
  ipcMain.handle(IPC_CHANNELS.getAnalysisRun, (_event, runId: unknown) => {
    if (typeof runId !== "string" || runId.length === 0) {
      throw new Error("An analysis run id is required.");
    }

    return services.getAnalysisRun(runId);
  });
  ipcMain.handle(
    IPC_CHANNELS.importWeChatManualExport,
    (_event, request: unknown) => {
      if (request === undefined || request === null) {
        return services.importWeChatManualExport();
      }

      return services.importWeChatManualExport(
        assertImportWeChatManualExportRequest(request)
      );
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.createSourceMaterialPackage,
    (_event, request: unknown) =>
      services.createSourceMaterialPackage(
        assertSourceMaterialPackageRequest(request)
      )
  );
  ipcMain.handle(
    IPC_CHANNELS.addWeChatFriend,
    (_event, request: unknown) =>
      services.addWeChatFriend(assertAddWeChatFriendRequest(request))
  );
  ipcMain.handle(
    IPC_CHANNELS.distillFriendPersona,
    (_event, request: unknown) =>
      services.distillFriendPersona(assertDistillFriendPersonaRequest(request))
  );
  ipcMain.handle(
    IPC_CHANNELS.enqueueFriendDistillations,
    (_event, request: unknown) =>
      services.enqueueFriendDistillations(assertBatchDistillFriendsRequest(request))
  );
  ipcMain.handle(
    IPC_CHANNELS.cancelFriendDistillation,
    (_event, distillationId: unknown) => {
      if (typeof distillationId !== "string" || distillationId.length === 0) {
        throw new Error("A friend distillation id is required.");
      }

      return services.cancelFriendDistillation(distillationId);
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.exportGeneratedPersonaSkill,
    (_event, personaId: unknown) => {
      if (typeof personaId !== "string" || personaId.length === 0) {
        throw new Error("A generated friend persona id is required.");
      }

      return services.exportGeneratedPersonaSkill(personaId);
    }
  );
  ipcMain.handle(IPC_CHANNELS.importPersonaSkill, (_event, request: unknown) =>
    services.importPersonaSkill(assertImportPersonaSkillRequest(request))
  );
  ipcMain.handle(IPC_CHANNELS.openPersona, (_event, personaId: unknown) => {
    if (typeof personaId !== "string" || personaId.length === 0) {
      throw new Error("A persona id is required.");
    }

    return services.openPersona(personaId);
  });
  ipcMain.handle(
    IPC_CHANNELS.setConversationPinned,
    (_event, conversationId: unknown, isPinned: unknown) => {
      if (typeof conversationId !== "string" || conversationId.length === 0) {
        throw new Error("A conversation id is required.");
      }

      if (typeof isPinned !== "boolean") {
        throw new Error("Conversation pinned state must be a boolean.");
      }

      return services.setConversationPinned(conversationId, isPinned);
    }
  );
  ipcMain.handle(IPC_CHANNELS.saveFriendProfile, (_event, request: unknown) =>
    services.saveFriendProfile(assertSaveFriendProfileRequest(request))
  );
  ipcMain.handle(
    IPC_CHANNELS.hideFriendFromChatList,
    (_event, personaId: unknown) => {
      if (typeof personaId !== "string" || personaId.length === 0) {
        throw new Error("A friend persona id is required.");
      }

      return services.hideFriendFromChatList(personaId);
    }
  );
  ipcMain.handle(
    IPC_CHANNELS.restoreFriendToChatList,
    (_event, personaId: unknown) => {
      if (typeof personaId !== "string" || personaId.length === 0) {
        throw new Error("A friend persona id is required.");
      }

      return services.restoreFriendToChatList(personaId);
    }
  );
  ipcMain.handle(IPC_CHANNELS.sendChatMessage, (_event, request: unknown) => {
    return services.sendChatMessage(assertSendChatMessageRequest(request));
  });
  ipcMain.handle(
    IPC_CHANNELS.sendChatMessageStream,
    (event, request: unknown) => {
      const streamRequest = assertSendChatMessageStreamRequest(request);

      return services.sendChatMessageStream(streamRequest, (runtimeEvent) => {
        event.sender.send(IPC_CHANNELS.runtimeChatStreamEvent, {
          streamId: streamRequest.streamId,
          conversationId: streamRequest.conversationId,
          assistantMessageId: streamRequest.assistantMessageId,
          event: runtimeEvent
        });
      });
    }
  );
  ipcMain.handle(IPC_CHANNELS.selectChatAttachments, () =>
    services.selectChatAttachments()
  );
  ipcMain.handle(IPC_CHANNELS.captureChatScreenshot, () =>
    services.captureChatScreenshot()
  );
}

export function removeIpcHandlers(): void {
  ipcMain.removeHandler(IPC_CHANNELS.getBootstrapState);
  ipcMain.removeHandler(IPC_CHANNELS.getAppSettings);
  ipcMain.removeHandler(IPC_CHANNELS.saveAppSettings);
  ipcMain.removeHandler(IPC_CHANNELS.getRuntimeStatus);
  ipcMain.removeHandler(IPC_CHANNELS.testRuntimeConnection);
  ipcMain.removeHandler(IPC_CHANNELS.checkWeChatConnector);
  ipcMain.removeHandler(IPC_CHANNELS.initializeWeChatConnector);
  ipcMain.removeHandler(IPC_CHANNELS.syncWeChatContacts);
  ipcMain.removeHandler(IPC_CHANNELS.syncWeChatMessages);
  ipcMain.removeHandler(IPC_CHANNELS.listAnalysisTargets);
  ipcMain.removeHandler(IPC_CHANNELS.listAnalysisSkills);
  ipcMain.removeHandler(IPC_CHANNELS.importAnalysisSkill);
  ipcMain.removeHandler(IPC_CHANNELS.deleteAnalysisSkill);
  ipcMain.removeHandler(IPC_CHANNELS.startChatAnalysis);
  ipcMain.removeHandler(IPC_CHANNELS.cancelChatAnalysis);
  ipcMain.removeHandler(IPC_CHANNELS.deleteAnalysisRun);
  ipcMain.removeHandler(IPC_CHANNELS.listAnalysisRuns);
  ipcMain.removeHandler(IPC_CHANNELS.getAnalysisRun);
  ipcMain.removeHandler(IPC_CHANNELS.importWeChatManualExport);
  ipcMain.removeHandler(IPC_CHANNELS.createSourceMaterialPackage);
  ipcMain.removeHandler(IPC_CHANNELS.addWeChatFriend);
  ipcMain.removeHandler(IPC_CHANNELS.distillFriendPersona);
  ipcMain.removeHandler(IPC_CHANNELS.enqueueFriendDistillations);
  ipcMain.removeHandler(IPC_CHANNELS.cancelFriendDistillation);
  ipcMain.removeHandler(IPC_CHANNELS.exportGeneratedPersonaSkill);
  ipcMain.removeHandler(IPC_CHANNELS.importPersonaSkill);
  ipcMain.removeHandler(IPC_CHANNELS.openPersona);
  ipcMain.removeHandler(IPC_CHANNELS.setConversationPinned);
  ipcMain.removeHandler(IPC_CHANNELS.saveFriendProfile);
  ipcMain.removeHandler(IPC_CHANNELS.hideFriendFromChatList);
  ipcMain.removeHandler(IPC_CHANNELS.restoreFriendToChatList);
  ipcMain.removeHandler(IPC_CHANNELS.sendChatMessage);
  ipcMain.removeHandler(IPC_CHANNELS.sendChatMessageStream);
  ipcMain.removeHandler(IPC_CHANNELS.selectChatAttachments);
  ipcMain.removeHandler(IPC_CHANNELS.captureChatScreenshot);
}

function assertRuntimeKind(value: unknown): RuntimeKind {
  if (value !== "codex" && value !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  return value;
}

function assertDistillationKind(value: unknown): DistillationKind {
  if (!DISTILLATION_KINDS.includes(value as DistillationKind)) {
    throw new Error("Distillation kind must be friend, intimate_partner, colleague, or celebrity.");
  }

  return value as DistillationKind;
}

function assertSaveAppSettingsRequest(request: unknown): SaveAppSettingsRequest {
  if (!isRecord(request)) {
    throw new Error("An app settings request is required.");
  }

  const result: SaveAppSettingsRequest = {};

  if (request.selectedRuntime !== undefined) {
    result.selectedRuntime = assertRuntimeKind(request.selectedRuntime);
  }

  if (request.runtimes !== undefined) {
    if (!isRecord(request.runtimes)) {
      throw new Error("Runtime settings must be an object.");
    }

    result.runtimes = {};

    for (const runtime of ["codex", "claude-code"] as const) {
      const runtimeConfig = request.runtimes[runtime];

      if (runtimeConfig === undefined) {
        continue;
      }

      if (!isRecord(runtimeConfig)) {
        throw new Error("Runtime command settings must be objects.");
      }

      if (
        runtimeConfig.command !== undefined &&
        typeof runtimeConfig.command !== "string"
      ) {
        throw new Error("Runtime command must be a string.");
      }

      result.runtimes[runtime] =
        runtimeConfig.command === undefined
          ? {}
          : {
              command: runtimeConfig.command
            };
    }
  }

  if (request.weChat !== undefined) {
    if (!isRecord(request.weChat)) {
      throw new Error("WeChat settings must be an object.");
    }

    if (
      request.weChat.executablePath !== undefined &&
      request.weChat.executablePath !== null &&
      typeof request.weChat.executablePath !== "string"
    ) {
      throw new Error("wx-cli path must be a string or empty.");
    }

    result.weChat =
      request.weChat.executablePath === undefined
        ? {}
        : {
            executablePath: request.weChat.executablePath
          };
  }

  return result;
}

function assertSaveFriendProfileRequest(
  request: unknown
): SaveFriendProfileRequest {
  if (!isRecord(request)) {
    throw new Error("A friend profile request is required.");
  }

  if (typeof request.personaId !== "string" || request.personaId.length === 0) {
    throw new Error("A friend persona id is required.");
  }

  const result: SaveFriendProfileRequest = {
    personaId: request.personaId
  };

  if (request.remark !== undefined) {
    if (request.remark !== null && typeof request.remark !== "string") {
      throw new Error("Friend remark must be text.");
    }

    result.remark = request.remark;
  }

  if (request.avatarDataUrl !== undefined) {
    if (
      request.avatarDataUrl !== null &&
      (typeof request.avatarDataUrl !== "string" ||
        !request.avatarDataUrl.startsWith("data:image/"))
    ) {
      throw new Error("Friend avatar must be an image data URL.");
    }

    result.avatarDataUrl = request.avatarDataUrl;
  }

  return result;
}

function assertImportPersonaSkillRequest(
  request: unknown
): ImportPersonaSkillRequest {
  if (request === undefined || request === null) {
    return {};
  }

  if (!isRecord(request)) {
    throw new Error("A Persona Skill import request must be an object.");
  }

  if (request.sourcePath !== undefined && typeof request.sourcePath !== "string") {
    throw new Error("Persona Skill source path must be a string.");
  }

  return request.sourcePath === undefined
    ? {}
    : {
        sourcePath: request.sourcePath
      };
}

function assertImportAnalysisSkillRequest(
  request: unknown
): ImportAnalysisSkillRequest {
  if (request === undefined || request === null) {
    return {};
  }

  if (!isRecord(request)) {
    throw new Error("An Analysis Skill import request must be an object.");
  }

  if (request.sourcePath !== undefined && typeof request.sourcePath !== "string") {
    throw new Error("Analysis Skill source path must be a string.");
  }

  return request.sourcePath === undefined
    ? {}
    : {
        sourcePath: request.sourcePath
      };
}

function assertStartChatAnalysisRequest(
  request: unknown
): StartChatAnalysisRequest {
  if (!isRecord(request)) {
    throw new Error("A chat analysis request is required.");
  }

  const { runtime, targetUsernames } = request;

  if (runtime !== "codex" && runtime !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  if (
    !Array.isArray(targetUsernames) ||
    targetUsernames.length === 0 ||
    !targetUsernames.every(
      (username) => typeof username === "string" && username.trim().length > 0
    )
  ) {
    throw new Error("Chat analysis requires one or more WeChat targets.");
  }

  const result: StartChatAnalysisRequest = {
    runtime,
    targetUsernames
  };

  if (request.analysisSkillId !== undefined) {
    if (
      request.analysisSkillId !== null &&
      (typeof request.analysisSkillId !== "string" ||
        request.analysisSkillId.trim().length === 0)
    ) {
      throw new Error("Analysis skill id must be text or empty.");
    }

    result.analysisSkillId =
      request.analysisSkillId === null ? null : request.analysisSkillId;
  }

  if (request.freeInstruction !== undefined) {
    if (
      request.freeInstruction !== null &&
      typeof request.freeInstruction !== "string"
    ) {
      throw new Error("Analysis instruction must be text.");
    }

    result.freeInstruction =
      request.freeInstruction === null ? null : request.freeInstruction;
  }

  return result;
}

function assertSendChatMessageRequest(request: unknown): SendChatMessageRequest {
  if (!isRecord(request)) {
    throw new Error("A chat message request is required.");
  }

  const { runtime, personaId, conversationId, userMessage, context } = request;
  const attachments = assertChatAttachments(request.attachments);
  const referencedChatRecordUsernames =
    request.referencedChatRecordUsernames ?? [];

  if (runtime !== "codex" && runtime !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  if (typeof personaId !== "string" || personaId.length === 0) {
    throw new Error("A persona id is required.");
  }

  if (typeof conversationId !== "string" || conversationId.length === 0) {
    throw new Error("A conversation id is required.");
  }

  if (typeof userMessage !== "string") {
    throw new Error("A chat message is required.");
  }

  if (
    request.userMessageId !== undefined &&
    (typeof request.userMessageId !== "string" ||
      request.userMessageId.length === 0)
  ) {
    throw new Error("A user message id must be a string.");
  }

  if (userMessage.trim().length === 0 && attachments.length === 0) {
    throw new Error("A chat message is required.");
  }

  if (!Array.isArray(context) || !context.every(isRuntimeChatMessage)) {
    throw new Error("Chat context must be a list of chat messages.");
  }

  if (
    !Array.isArray(referencedChatRecordUsernames) ||
    !referencedChatRecordUsernames.every(
      (username) => typeof username === "string" && username.trim().length > 0
    )
  ) {
    throw new Error(
      "Referenced chat records must be a list of WeChat usernames."
    );
  }

  return {
    runtime,
    personaId,
    conversationId,
    ...(request.userMessageId ? { userMessageId: request.userMessageId } : {}),
    userMessage,
    ...(referencedChatRecordUsernames.length > 0
      ? {
          referencedChatRecordUsernames: [
            ...new Set(
              referencedChatRecordUsernames.map((username) => username.trim())
            )
          ]
        }
      : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
    context
  };
}

function assertSendChatMessageStreamRequest(
  request: unknown
): SendChatMessageStreamRequest {
  if (!isRecord(request)) {
    throw new Error("A streaming chat message request is required.");
  }

  const chatRequest = assertSendChatMessageRequest(request);
  const { streamId, assistantMessageId } = request;

  if (typeof streamId !== "string" || streamId.length === 0) {
    throw new Error("A chat stream id is required.");
  }

  if (
    typeof assistantMessageId !== "string" ||
    assistantMessageId.length === 0
  ) {
    throw new Error("A streaming assistant message id is required.");
  }

  return {
    ...chatRequest,
    streamId,
    assistantMessageId
  };
}

function assertSourceMaterialPackageRequest(
  request: unknown
): SourceMaterialPackageRequest {
  if (!isRecord(request)) {
    throw new Error("A Source Material Package request is required.");
  }

  const contactUsername = request.contactUsername;

  if (typeof contactUsername !== "string" || contactUsername.length === 0) {
    throw new Error("A WeChat contact username is required.");
  }

  const result: SourceMaterialPackageRequest = {
    contactUsername
  };

  if (request.includeSharedGroupChatUsernames !== undefined) {
    if (
      !Array.isArray(request.includeSharedGroupChatUsernames) ||
      !request.includeSharedGroupChatUsernames.every(
        (username) => typeof username === "string" && username.length > 0
      )
    ) {
      throw new Error("Group chat opt-in must be a list of WeChat group usernames.");
    }

    result.includeSharedGroupChatUsernames =
      request.includeSharedGroupChatUsernames;
  }

  return result;
}

function assertAddWeChatFriendRequest(
  request: unknown
): AddWeChatFriendRequest {
  if (!isRecord(request)) {
    throw new Error("An Add WeChat Friend request is required.");
  }

  const { runtime, contactUsername } = request;

  if (runtime !== "codex" && runtime !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  if (typeof contactUsername !== "string" || contactUsername.trim().length === 0) {
    throw new Error("A WeChat contact username is required.");
  }

  return {
    runtime,
    contactUsername,
    distillationKind: assertDistillationKind(request.distillationKind)
  };
}

function assertDistillFriendPersonaRequest(
  request: unknown
): DistillFriendPersonaRequest {
  if (!isRecord(request)) {
    throw new Error("A Friend Distillation request is required.");
  }

  const { runtime, sourceMaterialPackageDirectory } = request;

  if (runtime !== "codex" && runtime !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  if (
    typeof sourceMaterialPackageDirectory !== "string" ||
    sourceMaterialPackageDirectory.trim().length === 0
  ) {
    throw new Error("A Source Material Package directory is required.");
  }

  return {
    runtime,
    sourceMaterialPackageDirectory,
    distillationKind:
      request.distillationKind === undefined
        ? "friend"
        : assertDistillationKind(request.distillationKind)
  };
}

function assertBatchDistillFriendsRequest(
  request: unknown
): BatchDistillFriendsRequest {
  if (!isRecord(request)) {
    throw new Error("A Batch Friend Distillation request is required.");
  }

  const { runtime, contactUsernames } = request;

  if (runtime !== "codex" && runtime !== "claude-code") {
    throw new Error("Only the Codex and Claude Code runtimes are available.");
  }

  if (
    !Array.isArray(contactUsernames) ||
    !contactUsernames.every(
      (username) => typeof username === "string" && username.trim().length > 0
    )
  ) {
    throw new Error("Batch Friend Distillation requires one or more WeChat friends.");
  }

  return {
    runtime,
    contactUsernames,
    distillationKind:
      request.distillationKind === undefined
        ? "friend"
        : assertDistillationKind(request.distillationKind)
  };
}

function assertImportWeChatManualExportRequest(
  request: unknown
): ImportWeChatManualExportRequest {
  if (!isRecord(request)) {
    throw new Error("A manual import request is required.");
  }

  const result: ImportWeChatManualExportRequest = {};

  if (request.sourcePath !== undefined) {
    if (
      typeof request.sourcePath !== "string" ||
      request.sourcePath.trim().length === 0
    ) {
      throw new Error("A manual import source path must be a non-empty string.");
    }

    result.sourcePath = request.sourcePath;
  }

  if (request.sourceKind !== undefined) {
    if (request.sourceKind !== "file" && request.sourceKind !== "directory") {
      throw new Error("Manual import source kind must be file or directory.");
    }

    result.sourceKind = request.sourceKind;
  }

  return result;
}

function isRuntimeChatMessage(message: unknown): message is RuntimeChatMessage {
  if (!isRecord(message)) {
    return false;
  }

  return (
    typeof message.id === "string" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string" &&
    typeof message.createdAt === "string" &&
    (message.attachments === undefined ||
      assertChatAttachmentsOrNull(message.attachments) !== null)
  );
}

function assertChatAttachments(value: unknown): ChatAttachment[] {
  if (value === undefined) {
    return [];
  }

  const attachments = assertChatAttachmentsOrNull(value);

  if (!attachments) {
    throw new Error("Chat attachments must be a list of selected files.");
  }

  return attachments;
}

function assertChatAttachmentsOrNull(value: unknown): ChatAttachment[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const attachments: ChatAttachment[] = [];

  for (const attachment of value) {
    if (!isRecord(attachment)) {
      return null;
    }

    const { id, name, path, size } = attachment;

    if (
      typeof id !== "string" ||
      id.length === 0 ||
      typeof name !== "string" ||
      name.length === 0 ||
      typeof path !== "string" ||
      path.length === 0 ||
      typeof size !== "number" ||
      !Number.isFinite(size) ||
      size < 0
    ) {
      return null;
    }

    attachments.push({
      id,
      name,
      path,
      size
    });
  }

  return attachments;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
