import { createHash, randomUUID } from "node:crypto";
import { cp, lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type {
  AddWeChatFriendRequest,
  AddWeChatFriendResult,
  AnalysisRunSummary,
  AnalysisSourcePackageResult,
  AnalysisSkillSummary,
  AnalysisTargetSummary,
  AppBootstrapState,
  AppSettings,
  BatchDistillFriendsRequest,
  BatchDistillFriendsResult,
  DeleteAnalysisRunResult,
  DeleteAnalysisSkillResult,
  ChatAttachment,
  ConversationSummary,
  DistillFriendPersonaRequest,
  DistillFriendPersonaResult,
  ExportGeneratedPersonaSkillResult,
  FriendDistillationSummary,
  FriendProfile,
  ImportAnalysisSkillRequest,
  ImportAnalysisSkillResult,
  ImportPersonaSkillRequest,
  ImportPersonaSkillResult,
  ImportWeChatManualExportRequest,
  ImportWeChatManualExportResult,
  ManualImportSummary,
  ManualImportSourceKind,
  OpenPersonaResult,
  RuntimeKind,
  ReferencedChatRecords,
  RuntimeStreamEvent,
  RuntimeStatus,
  SaveAppSettingsRequest,
  SaveFriendProfileRequest,
  SelectChatAttachmentsResult,
  SendChatMessageRequest,
  SendChatMessageStreamRequest,
  SendChatMessageResult,
  SourceMaterialPackageRequest,
  SourceMaterialPackageResult,
  StartChatAnalysisRequest,
  SyncWeChatMessagesResult,
  WeChatConnectorSnapshot,
  WeChatConnectorState
} from "../shared/types";
import { ClaudeCodeRuntimeAdapter } from "./claudeCodeRuntimeAdapter";
import { CodexRuntimeAdapter } from "./codexRuntimeAdapter";
import type { RuntimeAdapter } from "./runtimeAdapter";
import { ensureAppDataDirectories } from "./appPaths";
import {
  loadBuiltInPersonaCatalog,
  parseSkillFrontmatter
} from "./builtInPersonaCatalog";
import {
  CacheStore,
  openCacheStore,
  type CacheWeChatContactAvatarInput
} from "./cacheStore";
import {
  WxCliWeChatConnectorAdapter,
  type NormalizedWxCliAvatar,
  type NormalizedWxCliContact,
  type WxCliOperationResult
} from "./wxCliConnector";
import {
  isManualWeChatImportError,
  readManualWeChatImport
} from "./manualWeChatImport";
import {
  buildSourceMaterialPackage,
  type BuildSourceMaterialPackageOptions
} from "./sourceMaterialPackageBuilder";
import {
  distillFriendPersona,
  ensureFriendPersonaShell
} from "./friendDistillation";
import { DistillationQueue } from "./distillationQueue";
import { exportGeneratedPersonaSkill } from "./skillExport";
import { getErrorMessage } from "./runtimeAdapter";
import {
  resolveMindMirrorDistillerSkills,
  type MindMirrorDistillerCatalog
} from "./mindMirrorDistillerSkills";
import {
  ChatAnalysisRunner,
  type AnalysisRunObserver
} from "./chatAnalysisRunner";
import {
  deleteCustomAnalysisSkill,
  importAnalysisSkillDirectory,
  listAnalysisSkills,
  type AnalysisSkillCatalogOptions
} from "./analysisSkillCatalog";
import { buildAnalysisSourcePackage } from "./analysisSourcePackageBuilder";

export type ManualImportSourcePicker = (
  sourceKind: ManualImportSourceKind
) => Promise<string | null>;

export type PersonaSkillSourcePicker = () => Promise<string | null>;

export type AnalysisSkillSourcePicker = () => Promise<string | null>;

export type ChatAttachmentPicker = () => Promise<ChatAttachment[]>;

export type ChatScreenshotCapture = () => Promise<ChatAttachment | null>;

interface CreateMindMirrorServicesOptions {
  userDataPath: string;
  builtInPersonasPath: string;
  sqlWasmPath?: string;
  codexRuntimeAdapter?: RuntimeAdapter;
  claudeCodeRuntimeAdapter?: RuntimeAdapter;
  wxCliConnectorAdapter?: WxCliWeChatConnectorAdapter;
  manualImportSourcePicker?: ManualImportSourcePicker;
  personaSkillSourcePicker?: PersonaSkillSourcePicker;
  analysisSkillSourcePicker?: AnalysisSkillSourcePicker;
  chatAttachmentPicker?: ChatAttachmentPicker;
  chatScreenshotCapture?: ChatScreenshotCapture;
  distillerSkillRootPath?: string;
  builtInAnalysisSkillRootPath?: string;
}

const RUNTIME_ORDER: RuntimeKind[] = ["codex", "claude-code"];
const WX_AVATAR_SYNC_BATCH_SIZE = 25;

export interface MindMirrorServices {
  getBootstrapState(): AppBootstrapState;
  getAppSettings(): AppSettings;
  saveAppSettings(request: SaveAppSettingsRequest): AppSettings;
  getRuntimeStatus(): Promise<RuntimeStatus[]>;
  testRuntimeConnection(runtime: RuntimeKind): Promise<RuntimeStatus>;
  openPersona(personaId: string): OpenPersonaResult;
  setConversationPinned(
    conversationId: string,
    isPinned: boolean
  ): ConversationSummary;
  saveFriendProfile(request: SaveFriendProfileRequest): FriendProfile;
  hideFriendFromChatList(personaId: string): AppBootstrapState;
  restoreFriendToChatList(personaId: string): AppBootstrapState;
  sendChatMessage(request: SendChatMessageRequest): Promise<SendChatMessageResult>;
  sendChatMessageStream(
    request: SendChatMessageStreamRequest,
    emit: (event: RuntimeStreamEvent) => void
  ): Promise<SendChatMessageResult>;
  selectChatAttachments(): Promise<SelectChatAttachmentsResult>;
  captureChatScreenshot(): Promise<SelectChatAttachmentsResult>;
  checkWeChatConnector(): Promise<WeChatConnectorSnapshot>;
  initializeWeChatConnector(): Promise<WeChatConnectorSnapshot>;
  syncWeChatContacts(): Promise<WeChatConnectorSnapshot>;
  syncWeChatMessages(contactUsername: string): Promise<SyncWeChatMessagesResult>;
  listAnalysisTargets(): AnalysisTargetSummary[];
  listAnalysisSkills(): AnalysisSkillSummary[];
  importAnalysisSkill(
    request?: ImportAnalysisSkillRequest
  ): Promise<ImportAnalysisSkillResult>;
  deleteAnalysisSkill(skillId: string): Promise<DeleteAnalysisSkillResult>;
  startChatAnalysis(
    request: StartChatAnalysisRequest,
    observer?: AnalysisRunObserver
  ): AnalysisRunSummary;
  cancelChatAnalysis(runId: string): AnalysisRunSummary;
  deleteAnalysisRun(runId: string): DeleteAnalysisRunResult;
  listAnalysisRuns(): AnalysisRunSummary[];
  getAnalysisRun(runId: string): AnalysisRunSummary;
  importWeChatManualExport(
    request?: ImportWeChatManualExportRequest
  ): Promise<ImportWeChatManualExportResult>;
  createSourceMaterialPackage(
    request: SourceMaterialPackageRequest
  ): Promise<SourceMaterialPackageResult>;
  addWeChatFriend(
    request: AddWeChatFriendRequest
  ): Promise<AddWeChatFriendResult>;
  distillFriendPersona(
    request: DistillFriendPersonaRequest
  ): Promise<DistillFriendPersonaResult>;
  enqueueFriendDistillations(
    request: BatchDistillFriendsRequest
  ): Promise<BatchDistillFriendsResult>;
  cancelFriendDistillation(
    distillationId: string
  ): Promise<FriendDistillationSummary>;
  exportGeneratedPersonaSkill(
    personaId: string
  ): Promise<ExportGeneratedPersonaSkillResult>;
  importPersonaSkill(
    request?: ImportPersonaSkillRequest
  ): Promise<ImportPersonaSkillResult>;
  close(): void;
}

export async function createMindMirrorServices(
  options: CreateMindMirrorServicesOptions
): Promise<MindMirrorServices> {
  const appData = ensureAppDataDirectories(options.userDataPath);
  const store = await openCacheStore(
    options.sqlWasmPath
      ? {
          dbPath: appData.databasePath,
          wasmPath: options.sqlWasmPath
        }
      : {
          dbPath: appData.databasePath
        }
  );
  const catalog = await loadBuiltInPersonaCatalog(options.builtInPersonasPath);
  const builtInPersonaSync = store.syncBuiltInPersonas(catalog);

  if (builtInPersonaSync.retiredPersonaIds.length > 0) {
    console.info(
      `[mindmirror] retired built-in Personas count=${builtInPersonaSync.retiredPersonaIds.length} ids=${builtInPersonaSync.retiredPersonaIds.join(",")}`
    );
  }

  for (const savedPersona of builtInPersonaSync.personas) {
    store.ensureConversationForPersona(savedPersona.id, savedPersona.displayName);
  }

  const settings = store.getAppSettings();
  const runtimeAdapterOverrides: Partial<Record<RuntimeKind, RuntimeAdapter>> = {};

  if (options.codexRuntimeAdapter) {
    runtimeAdapterOverrides.codex = options.codexRuntimeAdapter;
  }

  if (options.claudeCodeRuntimeAdapter) {
    runtimeAdapterOverrides["claude-code"] = options.claudeCodeRuntimeAdapter;
  }
  const runtimeAdapters: Record<RuntimeKind, RuntimeAdapter> = {
    codex:
      runtimeAdapterOverrides.codex ??
      createCodexRuntimeAdapter(appData, settings),
    "claude-code":
      runtimeAdapterOverrides["claude-code"] ??
      createClaudeCodeRuntimeAdapter(settings)
  };
  const wxCliConnectorAdapterOverride = options.wxCliConnectorAdapter ?? null;
  const wxCliConnectorAdapter =
    wxCliConnectorAdapterOverride ?? createWxCliConnectorAdapter(settings);
  const distillerSkills = resolveMindMirrorDistillerSkills(
    options.distillerSkillRootPath
  );
  const analysisSkillCatalog: AnalysisSkillCatalogOptions = {
    ...(options.builtInAnalysisSkillRootPath
      ? { builtInRootDirectory: options.builtInAnalysisSkillRootPath }
      : {}),
    customRootDirectory: appData.customAnalysisSkills
  };

  const distillationQueue = new DistillationQueue({
    store,
    appData,
    runtimeAdapters,
    distillerSkills
  });
  const chatAnalysisRunner = new ChatAnalysisRunner({
    store,
    appData,
    runtimeAdapters,
    analysisSkillCatalog
  });
  await ensureVisibleFriendPersonasForExistingDistillations(store, appData);
  const services = new DefaultMindMirrorServices(
    store,
    appData,
    runtimeAdapters,
    wxCliConnectorAdapter,
    options.manualImportSourcePicker ?? defaultManualImportSourcePicker,
    distillerSkills,
    distillationQueue,
    chatAnalysisRunner,
    analysisSkillCatalog,
    runtimeAdapterOverrides,
    wxCliConnectorAdapterOverride,
    options.personaSkillSourcePicker ?? defaultPersonaSkillSourcePicker,
    options.analysisSkillSourcePicker ?? defaultAnalysisSkillSourcePicker,
    options.chatAttachmentPicker ?? defaultChatAttachmentPicker,
    options.chatScreenshotCapture ?? defaultChatScreenshotCapture
  );
  const daemonWarmup = await wxCliConnectorAdapter.warmUpDaemon();
  store.saveWeChatConnectorState(
    updateConnectorState(store.getWeChatConnectorState(), {
      executablePath: daemonWarmup.executablePath,
      version: daemonWarmup.version,
      availability: {
        status: daemonWarmup.status,
        message: daemonWarmup.message
      }
    })
  );

  const daemonWarmupLog = JSON.stringify({
    ok: daemonWarmup.ok,
    status: daemonWarmup.status,
    executablePath: daemonWarmup.executablePath,
    version: daemonWarmup.version,
    report: daemonWarmup.data,
    message: daemonWarmup.message
  });

  if (daemonWarmup.ok) {
    console.info(`[wx-daemon] warm-up ${daemonWarmupLog}`);
  } else {
    console.warn(`[wx-daemon] warm-up ${daemonWarmupLog}`);
  }

  distillationQueue.resume();

  return services;
}

async function ensureVisibleFriendPersonasForExistingDistillations(
  store: CacheStore,
  appData: AppBootstrapState["appData"]
): Promise<void> {
  for (const distillation of store.listFriendDistillations()) {
    if (distillation.personaId) {
      continue;
    }

    const contact = store.getWeChatContact(distillation.contactUsername);

    if (!contact || contact.isGroup) {
      continue;
    }

    const shell = await ensureFriendPersonaShell({
      store,
      appData,
      contact,
      distillationKind: distillation.distillationKind
    });

    store.saveFriendDistillation({
      ...distillation,
      contactDisplayName: contact.displayName,
      generatedSkillDirectory:
        distillation.generatedSkillDirectory ?? shell.skillDirectory,
      personaId: shell.persona.id,
      skillPath: shell.persona.skillPath,
      updatedAt: new Date().toISOString()
    });
  }
}

class DefaultMindMirrorServices implements MindMirrorServices {
  constructor(
    private readonly store: CacheStore,
    private readonly appData: AppBootstrapState["appData"],
    private readonly runtimeAdapters: Record<RuntimeKind, RuntimeAdapter>,
    private wxCliConnectorAdapter: WxCliWeChatConnectorAdapter,
    private readonly manualImportSourcePicker: ManualImportSourcePicker,
    private readonly distillerSkills: MindMirrorDistillerCatalog,
    private readonly distillationQueue: DistillationQueue,
    private readonly chatAnalysisRunner: ChatAnalysisRunner,
    private readonly analysisSkillCatalog: AnalysisSkillCatalogOptions,
    private readonly runtimeAdapterOverrides: Partial<Record<RuntimeKind, RuntimeAdapter>>,
    private readonly wxCliConnectorAdapterOverride: WxCliWeChatConnectorAdapter | null,
    private readonly personaSkillSourcePicker: PersonaSkillSourcePicker,
    private readonly analysisSkillSourcePicker: AnalysisSkillSourcePicker,
    private readonly chatAttachmentPicker: ChatAttachmentPicker,
    private readonly chatScreenshotCapture: ChatScreenshotCapture
  ) {}

  getBootstrapState(): AppBootstrapState {
    return {
      appData: this.appData,
      settings: this.store.getAppSettings(),
      personas: this.store.listPersonas(),
      hiddenPersonas: this.store.listHiddenPersonas(),
      friendProfiles: this.store.listFriendProfiles(),
      conversations: this.store.listConversations(),
      messagesByConversationId: this.store.listChatMessagesByConversationId(),
      friendDistillations: this.store.listFriendDistillations(),
      analysisSkills: listAnalysisSkills(this.analysisSkillCatalog),
      analysisRuns: this.store.listAnalysisRuns(),
      weChat: this.getWeChatConnectorSnapshot(),
      lastOpenPersonaId: this.store.getLastOpenPersonaId()
    };
  }

  getAppSettings(): AppSettings {
    return this.store.getAppSettings();
  }

  saveAppSettings(request: SaveAppSettingsRequest): AppSettings {
    const settings = this.store.saveAppSettings(request);
    this.applyAppSettings(settings);
    return settings;
  }

  getRuntimeStatus(): Promise<RuntimeStatus[]> {
    return Promise.all(
      RUNTIME_ORDER.map((runtime) => this.runtimeAdapters[runtime].getStatus())
    );
  }

  testRuntimeConnection(runtime: RuntimeKind): Promise<RuntimeStatus> {
    return this.runtimeAdapters[runtime].getStatus();
  }

  openPersona(personaId: string): OpenPersonaResult {
    const persona = this.store.getPersona(personaId);

    if (!persona) {
      throw new Error(`Persona not found: ${personaId}`);
    }

    const conversation = this.store.ensureConversationForPersona(
      persona.id,
      persona.displayName
    );
    this.store.setLastOpenPersonaId(persona.id);

    return {
      persona,
      conversation
    };
  }

  setConversationPinned(
    conversationId: string,
    isPinned: boolean
  ): ConversationSummary {
    return this.store.setConversationPinned(conversationId, isPinned);
  }

  saveFriendProfile(request: SaveFriendProfileRequest): FriendProfile {
    return this.store.saveFriendProfile(request);
  }

  hideFriendFromChatList(personaId: string): AppBootstrapState {
    this.store.hidePersonaFromChatList(personaId);
    return this.getBootstrapState();
  }

  restoreFriendToChatList(personaId: string): AppBootstrapState {
    this.store.restorePersonaToChatList(personaId);
    return this.getBootstrapState();
  }

  async sendChatMessage(
    request: SendChatMessageRequest
  ): Promise<SendChatMessageResult> {
    return this.sendChatMessageWithRuntime(request);
  }

  async sendChatMessageStream(
    request: SendChatMessageStreamRequest,
    emit: (event: RuntimeStreamEvent) => void
  ): Promise<SendChatMessageResult> {
    return this.sendChatMessageWithRuntime(
      request,
      emit,
      request.assistantMessageId
    );
  }

  async selectChatAttachments(): Promise<SelectChatAttachmentsResult> {
    const attachments = await this.chatAttachmentPicker();

    return {
      canceled: attachments.length === 0,
      attachments
    };
  }

  async captureChatScreenshot(): Promise<SelectChatAttachmentsResult> {
    const screenshot = await this.chatScreenshotCapture();

    return {
      canceled: screenshot === null,
      attachments: screenshot ? [screenshot] : []
    };
  }

  private async sendChatMessageWithRuntime(
    request: SendChatMessageRequest,
    emit?: (event: RuntimeStreamEvent) => void,
    assistantMessageId?: string
  ): Promise<SendChatMessageResult> {
    const persona = this.store.getPersona(request.personaId);

    if (!persona) {
      throw new Error(`Persona not found: ${request.personaId}`);
    }

    const conversation = this.store.ensureConversationForPersona(
      persona.id,
      persona.displayName
    );

    if (conversation.id !== request.conversationId) {
      throw new Error(`Conversation does not belong to persona: ${request.conversationId}`);
    }

    const runtimeAdapter = this.runtimeAdapters[request.runtime];

    if (!runtimeAdapter) {
      throw new Error(`Unsupported runtime: ${request.runtime}`);
    }

    const existingSession = this.store.getRuntimeSession(persona.id, request.runtime);
    let observedSessionId = existingSession?.sessionId ?? null;
    const userMessageId = request.userMessageId ?? `message:${randomUUID()}`;
    const userMessageCreatedAt = new Date().toISOString();
    const pendingReferencedChatRecords = resolveReferencedChatRecordTargets(
      this.store,
      request.referencedChatRecordUsernames ?? []
    );
    this.store.saveChatMessage(conversation.id, {
      id: userMessageId,
      role: "user",
      content: request.userMessage,
      createdAt: userMessageCreatedAt,
      ...(request.attachments ? { attachments: request.attachments } : {}),
      ...(pendingReferencedChatRecords
        ? { referencedChatRecords: pendingReferencedChatRecords }
        : {})
    });
    try {
      const referencedMessage = await buildReferencedChatRecordUserMessage({
        store: this.store,
        outputRoot: this.appData.analysisSourcePackages,
        userMessage: request.userMessage,
        targetUsernames: request.referencedChatRecordUsernames ?? []
      });
      if (referencedMessage.referencedChatRecords) {
        this.store.saveChatMessage(conversation.id, {
          id: userMessageId,
          role: "user",
          content: request.userMessage,
          createdAt: userMessageCreatedAt,
          ...(request.attachments ? { attachments: request.attachments } : {}),
          referencedChatRecords: referencedMessage.referencedChatRecords
        });
      }
      const result = await runtimeAdapter.invoke(
        {
          runtime: request.runtime,
          invocationKind: "persona-chat",
          personaId: persona.id,
          personaSkillPath: persona.skillPath,
          conversationId: conversation.id,
          conversationTitle: conversation.title,
          userMessage: referencedMessage.runtimeUserMessage,
          ...(request.attachments ? { attachments: request.attachments } : {}),
          context: request.context,
          sessionId: observedSessionId
        },
        (event) => {
          if (event.type === "session") {
            observedSessionId = event.sessionId;
          }

          emit?.(event);
        }
      );

      const sessionId = result.sessionId ?? observedSessionId;

      if (sessionId) {
        this.store.upsertRuntimeSession(persona.id, request.runtime, sessionId);
      }

      const message = this.store.saveChatMessage(conversation.id, {
        id: assistantMessageId ?? `message:${randomUUID()}`,
        role: "assistant" as const,
        content: result.content,
        createdAt: new Date().toISOString()
      });

      emit?.({
        type: "completed",
        runtime: result.runtime,
        content: result.content,
        sessionId: sessionId ?? null
      });

      return {
        runtime: result.runtime,
        message,
        sessionId: sessionId ?? null
      };
    } catch (error) {
      emit?.({
        type: "failed",
        runtime: request.runtime,
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  async checkWeChatConnector(): Promise<WeChatConnectorSnapshot> {
    const detected = await this.wxCliConnectorAdapter.detect();
    this.store.saveWeChatConnectorState(
      updateConnectorState(this.store.getWeChatConnectorState(), {
        executablePath: detected.executablePath,
        version: detected.version,
        availability: {
          status: detected.available ? "succeeded" : "unavailable",
          message: detected.message
        }
      })
    );

    return this.getWeChatConnectorSnapshot();
  }

  async initializeWeChatConnector(): Promise<WeChatConnectorSnapshot> {
    const result = await this.wxCliConnectorAdapter.initialize();

    if (!result.ok) {
      this.saveWeChatOperationState("initialization", result);
      return this.getWeChatConnectorSnapshot();
    }

    const contactsResult = await this.wxCliConnectorAdapter.readContacts();
    const patch: ConnectorStatePatch = {
      executablePath: result.executablePath,
      version: result.version
    };

    if (result.executablePath) {
      patch.availability = {
        status: "succeeded",
        message: result.version ? `Detected ${result.version}.` : "Detected wx-cli."
      };
    }

    if (!contactsResult.ok || !contactsResult.data) {
      patch.initialization = {
        status: "failed",
        message: `${result.message} Initialization verification failed: ${contactsResult.message}`
      };
      patch.contacts = {
        status: contactsResult.status,
        message: contactsResult.message
      };
      this.store.saveWeChatConnectorState(
        updateConnectorState(this.store.getWeChatConnectorState(), patch)
      );
      return this.getWeChatConnectorSnapshot();
    }

    const assessment = assessWeChatContactCompleteness(contactsResult.data);
    if (!assessment.ok) {
      patch.initialization = {
        status: "failed",
        message: `${result.message} Initialization verification failed: ${assessment.message}`
      };
      patch.contacts = {
        status: "failed",
        message: assessment.message
      };
      this.store.saveWeChatConnectorState(
        updateConnectorState(this.store.getWeChatConnectorState(), patch)
      );
      return this.getWeChatConnectorSnapshot();
    }

    this.store.upsertWeChatContacts(contactsResult.data);
    const avatarReport = await this.cacheWeChatContactAvatarsSafely(
      contactsResult.data
    );
    patch.initialization = {
      status: "succeeded",
      message: `${result.message} Verified and cached ${contactsResult.data.length} WeChat contact${contactsResult.data.length === 1 ? "" : "s"}. ${avatarReport.message}`
    };
    patch.contacts = {
      status: "succeeded",
      message: `${assessment.message} ${avatarReport.message}`
    };
    this.store.saveWeChatConnectorState(
      updateConnectorState(this.store.getWeChatConnectorState(), patch)
    );
    return this.getWeChatConnectorSnapshot();
  }

  async syncWeChatContacts(): Promise<WeChatConnectorSnapshot> {
    const result = await this.wxCliConnectorAdapter.readContacts();
    let operationResult: WxCliOperationResult<unknown> = result;

    if (result.ok && result.data) {
      this.store.upsertWeChatContacts(result.data);
      const avatarReport = await this.cacheWeChatContactAvatarsSafely(result.data);
      operationResult = {
        ...result,
        message: `${result.message} ${avatarReport.message}`
      };
    }

    this.saveWeChatOperationState("contacts", operationResult);
    return this.getWeChatConnectorSnapshot();
  }

  async syncWeChatMessages(
    contactUsername: string
  ): Promise<SyncWeChatMessagesResult> {
    const contact = this.store.getWeChatContact(contactUsername);

    if (!contact) {
      this.store.saveWeChatConnectorState(
        updateConnectorState(this.store.getWeChatConnectorState(), {
          messages: {
            status: "failed",
            message: `WeChat contact not found: ${contactUsername}`
          }
        })
      );

      return {
        connector: this.store.getWeChatConnectorState(),
        contact: null,
        messages: []
      };
    }

    const result = await this.wxCliConnectorAdapter.readMessages(contact.username);

    if (result.ok && result.data) {
      this.store.upsertWeChatMessages(contact.username, result.data);
    }

    this.saveWeChatOperationState("messages", result);

    return {
      connector: this.store.getWeChatConnectorState(),
      contact: this.store.getWeChatContact(contact.username),
      messages: this.store.listWeChatMessages(contact.username)
    };
  }

  listAnalysisTargets(): AnalysisTargetSummary[] {
    return this.store.listAnalysisTargets();
  }

  listAnalysisSkills(): AnalysisSkillSummary[] {
    return listAnalysisSkills(this.analysisSkillCatalog);
  }

  async importAnalysisSkill(
    request: ImportAnalysisSkillRequest = {}
  ): Promise<ImportAnalysisSkillResult> {
    const sourcePath =
      request.sourcePath && request.sourcePath.trim().length > 0
        ? request.sourcePath
        : await this.analysisSkillSourcePicker();

    if (!sourcePath) {
      throw new Error("Analysis Skill import cancelled.");
    }

    const skill = await importAnalysisSkillDirectory({
      sourcePath,
      customRootDirectory: this.appData.customAnalysisSkills
    });

    return {
      skill,
      skills: this.listAnalysisSkills(),
      sourcePath,
      importedDirectory: skill.directory
    };
  }

  async deleteAnalysisSkill(skillId: string): Promise<DeleteAnalysisSkillResult> {
    const deletedSkillId = await deleteCustomAnalysisSkill({
      skillId,
      customRootDirectory: this.appData.customAnalysisSkills
    });

    return {
      deletedSkillId,
      skills: this.listAnalysisSkills()
    };
  }

  startChatAnalysis(
    request: StartChatAnalysisRequest,
    observer?: AnalysisRunObserver
  ): AnalysisRunSummary {
    return this.chatAnalysisRunner.startChatAnalysis(request, observer);
  }

  cancelChatAnalysis(runId: string): AnalysisRunSummary {
    return this.chatAnalysisRunner.cancelChatAnalysis(runId);
  }

  deleteAnalysisRun(runId: string): DeleteAnalysisRunResult {
    return this.chatAnalysisRunner.deleteAnalysisRun(runId);
  }

  listAnalysisRuns(): AnalysisRunSummary[] {
    return this.store.listAnalysisRuns();
  }

  getAnalysisRun(runId: string): AnalysisRunSummary {
    const run = this.store.getAnalysisRun(runId);

    if (!run) {
      throw new Error(`Analysis run not found: ${runId}`);
    }

    return run;
  }

  async importWeChatManualExport(
    request: ImportWeChatManualExportRequest = {}
  ): Promise<ImportWeChatManualExportResult> {
    const sourcePath = request.sourcePath;
    const sourceKind = request.sourceKind ?? "file";
    const selectedPath =
      sourcePath && sourcePath.trim().length > 0
        ? sourcePath
        : await this.manualImportSourcePicker(sourceKind);

    if (!selectedPath) {
      return {
        import: makeManualImportSummary({
          ok: false,
          status: "cancelled",
          sourcePath: null,
          format: null,
          message: "Manual import cancelled."
        }),
        weChat: this.getWeChatConnectorSnapshot()
      };
    }

    try {
      const imported = await readManualWeChatImport(selectedPath);

      this.store.upsertWeChatContacts(imported.contacts);
      for (const conversation of imported.messagesByContact) {
        this.store.upsertWeChatMessages(
          conversation.contactUsername,
          conversation.messages
        );
      }

      const importedMessages = imported.messagesByContact.reduce(
        (count, conversation) => count + conversation.messages.length,
        0
      );
      const message = `Manual import completed: ${imported.contacts.length} contact${imported.contacts.length === 1 ? "" : "s"} and ${importedMessages} message${importedMessages === 1 ? "" : "s"} added to the Raw Chat Cache.`;

      return {
        import: makeManualImportSummary({
          ok: true,
          status: "succeeded",
          sourcePath: selectedPath,
          format: imported.format,
          message,
          importedContacts: imported.contacts.length,
          importedConversations: imported.messagesByContact.length,
          importedMessages
        }),
        weChat: this.getWeChatConnectorSnapshot()
      };
    } catch (error) {
      const importError = normalizeManualImportError(error, selectedPath);

      return {
        import: makeManualImportSummary({
          ok: false,
          status: importError.status,
          sourcePath: selectedPath,
          format: null,
          message: importError.message
        }),
        weChat: this.getWeChatConnectorSnapshot()
      };
    }
  }

  createSourceMaterialPackage(
    request: SourceMaterialPackageRequest
  ): Promise<SourceMaterialPackageResult> {
    const builderOptions: BuildSourceMaterialPackageOptions = {
      store: this.store,
      outputRoot: this.appData.sourceMaterialPackages,
      contactUsername: request.contactUsername
    };

    if (request.includeSharedGroupChatUsernames) {
      builderOptions.includeSharedGroupChatUsernames =
        request.includeSharedGroupChatUsernames;
    }

    return buildSourceMaterialPackage(builderOptions);
  }

  async addWeChatFriend(
    request: AddWeChatFriendRequest
  ): Promise<AddWeChatFriendResult> {
    const contact = this.store.getWeChatContact(request.contactUsername);

    if (!contact) {
      throw new Error(`WeChat contact not found: ${request.contactUsername}`);
    }

    if (contact.isGroup) {
      throw new Error(
        `Only one-to-one WeChat friends can be added: ${contact.username}`
      );
    }

    const shell = await ensureFriendPersonaShell({
      store: this.store,
      appData: this.appData,
      contact,
      distillationKind: request.distillationKind
    });
    const saveFailedAddition = (message: string): AddWeChatFriendResult => {
      const completedAt = new Date().toISOString();
      const distillation = this.store.saveFriendDistillation({
        id: `friend-distillation-add:${randomUUID()}`,
        contactUsername: contact.username,
        contactDisplayName: contact.displayName,
        packageId: null,
        sourceMaterialPackageDirectory: null,
        runtime: request.runtime,
        status: "failed",
        distillationKind: request.distillationKind,
        dotSkillPath: this.distillerSkills[request.distillationKind].skillPath,
        distillerSkillPath: this.distillerSkills[request.distillationKind].skillPath,
        artifactContractVersion: "mindmirror.generated-persona-skill.v2",
        generatedSkillDirectory: shell.skillDirectory,
        personaId: shell.persona.id,
        skillPath: shell.persona.skillPath,
        errorMessage: `读取微信聊天记录失败：${message}`,
        startedAt: completedAt,
        completedAt,
        updatedAt: completedAt
      });

      return {
        persona: shell.persona,
        distillation,
        weChat: this.getWeChatConnectorSnapshot(),
        syncError: message
      };
    };

    try {
      const messages = await this.syncWeChatMessages(contact.username);

      if (messages.connector.messages.status === "failed") {
        return saveFailedAddition(
          messages.connector.messages.message ?? "未知 wx-cli 错误"
        );
      }
    } catch (error) {
      return saveFailedAddition(getErrorMessage(error));
    }

    const queued = await this.distillationQueue.enqueueFriendDistillations({
      runtime: request.runtime,
      contactUsernames: [contact.username],
      distillationKind: request.distillationKind
    });
    const distillation = queued.jobs[0];

    if (!distillation?.personaId) {
      throw new Error(`Failed to queue friend distillation for ${contact.username}`);
    }

    return {
      persona: this.store.getPersona(distillation.personaId) ?? shell.persona,
      distillation,
      weChat: this.getWeChatConnectorSnapshot(),
      syncError: null
    };
  }

  distillFriendPersona(
    request: DistillFriendPersonaRequest
  ): Promise<DistillFriendPersonaResult> {
    const runtimeAdapter = this.runtimeAdapters[request.runtime];

    if (!runtimeAdapter) {
      throw new Error(`Unsupported runtime: ${request.runtime}`);
    }

    return distillFriendPersona({
      store: this.store,
      appData: this.appData,
      runtimeAdapter,
      distillerSkills: this.distillerSkills,
      request
    });
  }

  async enqueueFriendDistillations(
    request: BatchDistillFriendsRequest
  ): Promise<BatchDistillFriendsResult> {
    const result = await this.distillationQueue.enqueueFriendDistillations(request);
    return {
      jobs: result.jobs
    };
  }

  async cancelFriendDistillation(
    distillationId: string
  ): Promise<FriendDistillationSummary> {
    return this.distillationQueue.cancelFriendDistillation(distillationId);
  }

  exportGeneratedPersonaSkill(
    personaId: string
  ): Promise<ExportGeneratedPersonaSkillResult> {
    return exportGeneratedPersonaSkill({
      store: this.store,
      appData: this.appData,
      personaId
    });
  }

  async importPersonaSkill(
    request: ImportPersonaSkillRequest = {}
  ): Promise<ImportPersonaSkillResult> {
    const sourcePath =
      request.sourcePath && request.sourcePath.trim().length > 0
        ? request.sourcePath
        : await this.personaSkillSourcePicker();

    if (!sourcePath) {
      throw new Error("Persona Skill import cancelled.");
    }

    await assertPersonaSkillDirectory(sourcePath);

    const skillMarkdown = await readFile(join(sourcePath, "SKILL.md"), "utf8");
    const frontmatter = parseSkillFrontmatter(skillMarkdown);
    const sourceSlug = sanitizeSkillSlug(frontmatter.name || basename(sourcePath));
    const slug = `imported-${sourceSlug}-${randomUUID().slice(0, 8)}`;
    const destination = join(this.appData.generatedPersonaSkills, slug);
    const temporaryDestination = join(
      this.appData.generatedPersonaSkills,
      `.tmp-import-${randomUUID()}`
    );

    await mkdir(this.appData.generatedPersonaSkills, { recursive: true });
    await rm(temporaryDestination, { recursive: true, force: true });
    await cp(sourcePath, temporaryDestination, {
      recursive: true,
      force: false,
      errorOnExist: true
    });
    await rm(destination, { recursive: true, force: true });
    await cp(temporaryDestination, destination, {
      recursive: true,
      force: false,
      errorOnExist: true
    });
    await rm(temporaryDestination, { recursive: true, force: true });

    const persona = this.store.upsertGeneratedPersona({
      id: `generated:imported-skill:${slug}`,
      slug,
      displayName: parseImportedSkillDisplayName(skillMarkdown, sourceSlug),
      description:
        frontmatter.description ||
        `Imported Persona Skill from ${basename(sourcePath)}.`,
      skillPath: join(destination, "SKILL.md"),
      fidelityPath: null,
      source: "imported-skill",
      sourceSlug: slug,
      kind: "generated"
    });
    this.store.ensureConversationForPersona(persona.id, persona.displayName);

    return {
      persona,
      sourcePath,
      importedDirectory: destination
    };
  }

  close(): void {
    this.chatAnalysisRunner.close();
    this.distillationQueue.close();
    this.store.close();
  }

  private getWeChatConnectorSnapshot(): WeChatConnectorSnapshot {
    return {
      connector: this.store.getWeChatConnectorState(),
      contacts: this.store.listWeChatContacts()
    };
  }

  private applyAppSettings(settings: AppSettings): void {
    if (!this.runtimeAdapterOverrides.codex) {
      this.runtimeAdapters.codex = createCodexRuntimeAdapter(this.appData, settings);
    }

    if (!this.runtimeAdapterOverrides["claude-code"]) {
      this.runtimeAdapters["claude-code"] = createClaudeCodeRuntimeAdapter(settings);
    }

    if (!this.wxCliConnectorAdapterOverride) {
      this.wxCliConnectorAdapter = createWxCliConnectorAdapter(settings);
    }
  }

  private saveWeChatOperationState(
    step: "initialization" | "contacts" | "messages",
    result: WxCliOperationResult<unknown>
  ): void {
    const patch: ConnectorStatePatch = {
      executablePath: result.executablePath,
      version: result.version,
      [step]: {
        status: result.status,
        message: result.message
      }
    };

    if (result.executablePath) {
      patch.availability = {
        status: "succeeded",
        message: result.version ? `Detected ${result.version}.` : "Detected wx-cli."
      };
    } else if (result.status === "unavailable") {
      patch.availability = {
        status: "unavailable",
        message: result.message
      };
    }

    this.store.saveWeChatConnectorState(
      updateConnectorState(this.store.getWeChatConnectorState(), patch)
    );
  }

  private async cacheWeChatContactAvatarsSafely(
    contacts: NormalizedWxCliContact[]
  ): Promise<WeChatAvatarCacheReport> {
    try {
      return await this.cacheWeChatContactAvatars(contacts);
    } catch (error) {
      const message = `Avatar cache failed: ${getErrorMessage(error)}`;
      console.warn(`[wechat-avatar-cache] ${message}`);
      return {
        ok: false,
        cachedCount: 0,
        message
      };
    }
  }

  private async cacheWeChatContactAvatars(
    contacts: NormalizedWxCliContact[]
  ): Promise<WeChatAvatarCacheReport> {
    const usernames = uniqueNonEmptyContactUsernames(contacts);

    if (usernames.length === 0) {
      return {
        ok: true,
        cachedCount: 0,
        message: "No WeChat contacts requested for avatar sync."
      };
    }

    const avatars: NormalizedWxCliAvatar[] = [];

    for (let index = 0; index < usernames.length; index += WX_AVATAR_SYNC_BATCH_SIZE) {
      const batch = usernames.slice(index, index + WX_AVATAR_SYNC_BATCH_SIZE);
      const result = await this.wxCliConnectorAdapter.readAvatars(batch);

      if (!result.ok || !result.data) {
        throw new Error(result.message);
      }

      avatars.push(...result.data);
    }

    const cachedCount = await this.writeWeChatContactAvatarFiles(avatars);

    return {
      ok: true,
      cachedCount,
      message:
        cachedCount > 0
          ? `Cached ${cachedCount} WeChat avatar${cachedCount === 1 ? "" : "s"}.`
          : "No WeChat avatars were available to cache."
    };
  }

  private async writeWeChatContactAvatarFiles(
    avatars: NormalizedWxCliAvatar[]
  ): Promise<number> {
    const cacheableAvatars = avatars.filter(
      (avatar) => avatar.available && avatar.dataBase64
    );

    if (cacheableAvatars.length === 0) {
      return 0;
    }

    await mkdir(this.appData.weChatContactAvatars, { recursive: true });
    const records: CacheWeChatContactAvatarInput[] = [];

    for (const avatar of cacheableAvatars) {
      if (!avatar.dataBase64) {
        throw new Error(`Missing avatar payload for ${avatar.username}.`);
      }

      const buffer = decodeBase64AvatarPayload(
        avatar.username,
        avatar.dataBase64
      );
      const mediaType = avatar.mediaType ?? "application/octet-stream";
      const filePath = makeWeChatContactAvatarCachePath(
        this.appData.weChatContactAvatars,
        avatar.username,
        mediaType
      );

      await writeFile(filePath, buffer);
      records.push({
        username: avatar.username,
        filePath,
        mediaType,
        sourceMd5: avatar.md5,
        sourceUpdatedAt: avatar.updateTime
      });
    }

    this.store.upsertWeChatContactAvatars(records);
    return records.length;
  }
}

interface ConnectorStatePatch {
  executablePath?: string | null;
  version?: string | null;
  availability?: StepPatch;
  initialization?: StepPatch;
  contacts?: StepPatch;
  messages?: StepPatch;
}

type StepPatch = Pick<WeChatConnectorState["availability"], "status" | "message">;

interface WeChatContactCompletenessAssessment {
  ok: boolean;
  message: string;
}

interface WeChatAvatarCacheReport {
  ok: boolean;
  cachedCount: number;
  message: string;
}

interface ManualImportSummaryInput {
  ok: boolean;
  status: ManualImportSummary["status"];
  sourcePath: string | null;
  format: ManualImportSummary["format"];
  message: string;
  importedContacts?: number;
  importedConversations?: number;
  importedMessages?: number;
}

function updateConnectorState(
  current: WeChatConnectorState,
  patch: ConnectorStatePatch
): WeChatConnectorState {
  const now = new Date().toISOString();

  return {
    ...current,
    executablePath:
      patch.executablePath !== undefined ? patch.executablePath : current.executablePath,
    version: patch.version !== undefined ? patch.version : current.version,
    availability: patch.availability
      ? {
          status: patch.availability.status,
          message: patch.availability.message,
          updatedAt: now
        }
      : current.availability,
    initialization: patch.initialization
      ? {
          status: patch.initialization.status,
          message: patch.initialization.message,
          updatedAt: now
        }
      : current.initialization,
    contacts: patch.contacts
      ? {
          status: patch.contacts.status,
          message: patch.contacts.message,
          updatedAt: now
        }
      : current.contacts,
    messages: patch.messages
      ? {
          status: patch.messages.status,
          message: patch.messages.message,
          updatedAt: now
        }
      : current.messages,
    updatedAt: now
  };
}

function assessWeChatContactCompleteness(
  contacts: NormalizedWxCliContact[]
): WeChatContactCompletenessAssessment {
  if (contacts.length === 0) {
    return {
      ok: false,
      message:
        "wx-cli initialization completed, but no WeChat contacts were readable from the decrypted database."
    };
  }

  const usableContacts = contacts.filter((contact) => {
    return (
      contact.username.trim().length > 0 &&
      contact.displayName.trim().length > 0 &&
      !isPlaceholderContactName(contact.displayName)
    );
  });

  if (usableContacts.length === 0) {
    return {
      ok: false,
      message:
        "wx-cli initialization completed, but contact names were incomplete or unreadable."
    };
  }

  const placeholderCount = contacts.length - usableContacts.length;
  const suffix =
    placeholderCount > 0
      ? ` ${placeholderCount} contact${placeholderCount === 1 ? " has" : "s have"} placeholder display names.`
      : "";

  return {
    ok: true,
    message: `Read and cached ${contacts.length} WeChat contact${contacts.length === 1 ? "" : "s"}.${suffix}`
  };
}

function isPlaceholderContactName(value: string): boolean {
  const normalized = value.trim();
  return normalized.length === 0 || /^[-_]+$/.test(normalized);
}

function uniqueNonEmptyContactUsernames(
  contacts: NormalizedWxCliContact[]
): string[] {
  const seen = new Set<string>();
  const usernames: string[] = [];

  for (const contact of contacts) {
    const username = contact.username.trim();

    if (username.length === 0 || seen.has(username)) {
      continue;
    }

    seen.add(username);
    usernames.push(username);
  }

  return usernames;
}

function decodeBase64AvatarPayload(username: string, dataBase64: string): Buffer {
  const normalized = dataBase64.replace(/\s/g, "");
  const buffer = Buffer.from(normalized, "base64");

  if (buffer.length === 0) {
    throw new Error(`wx-cli returned an empty avatar payload for ${username}.`);
  }

  const reencoded = buffer.toString("base64").replace(/=+$/g, "");
  const comparableInput = normalized.replace(/=+$/g, "");

  if (reencoded !== comparableInput) {
    throw new Error(`wx-cli returned invalid base64 avatar payload for ${username}.`);
  }

  return buffer;
}

function makeWeChatContactAvatarCachePath(
  directory: string,
  username: string,
  mediaType: string
): string {
  const digest = createHash("sha1").update(username).digest("hex");
  return join(directory, `${digest}.${avatarExtensionForMediaType(mediaType)}`);
}

function avatarExtensionForMediaType(mediaType: string): string {
  switch (mediaType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "image/bmp":
      return "bmp";
    default:
      return "bin";
  }
}

function makeManualImportSummary(
  input: ManualImportSummaryInput
): ManualImportSummary {
  return {
    ok: input.ok,
    status: input.status,
    sourcePath: input.sourcePath,
    format: input.format,
    message: input.message,
    importedContacts: input.importedContacts ?? 0,
    importedConversations: input.importedConversations ?? 0,
    importedMessages: input.importedMessages ?? 0
  };
}

function normalizeManualImportError(
  error: unknown,
  sourcePath: string
): { status: Exclude<ManualImportSummary["status"], "succeeded" | "cancelled">; message: string } {
  if (isManualWeChatImportError(error)) {
    return {
      status: error.status,
      message: error.userMessage
    };
  }

  return {
    status: "failed",
    message: error instanceof Error ? error.message : String(error)
  };
}

async function buildReferencedChatRecordUserMessage(input: {
  store: CacheStore;
  outputRoot: string;
  userMessage: string;
  targetUsernames: string[];
}): Promise<{
  runtimeUserMessage: string;
  referencedChatRecords?: ReferencedChatRecords;
}> {
  if (input.targetUsernames.length === 0) {
    return { runtimeUserMessage: input.userMessage };
  }

  const sourcePackage = await buildAnalysisSourcePackage({
    store: input.store,
    outputRoot: input.outputRoot,
    targetUsernames: input.targetUsernames
  });

  return {
    runtimeUserMessage: renderReferencedChatRecordUserMessage(
      input.userMessage,
      sourcePackage
    ),
    referencedChatRecords: {
      targets: sourcePackage.metadata.targets,
      sourcePackage: {
        packageId: sourcePackage.packageId,
        directory: sourcePackage.directory,
        summaryPath: sourcePackage.summaryPath,
        messagesPath: sourcePackage.messagesPath,
        metadataPath: sourcePackage.metadataPath
      }
    }
  };
}

function resolveReferencedChatRecordTargets(
  store: CacheStore,
  targetUsernames: string[]
): ReferencedChatRecords | undefined {
  if (targetUsernames.length === 0) {
    return undefined;
  }

  return {
    targets: targetUsernames.map((username) => {
      const contact = store.getWeChatContact(username);

      if (!contact) {
        throw new Error(`Referenced chat record contact not found: ${username}`);
      }

      return {
        id: contact.id,
        username: contact.username,
        displayName: contact.displayName,
        targetType: contact.isGroup ? "group" : "friend",
        source: contact.source,
        messageCount: contact.messageCount
      };
    }),
    sourcePackage: null
  };
}

function renderReferencedChatRecordUserMessage(
  userMessage: string,
  sourcePackage: AnalysisSourcePackageResult
): string {
  const targetNames = sourcePackage.metadata.targets
    .map(
      (target) =>
        `${target.displayName}（${target.targetType === "group" ? "群聊" : "好友"}）`
    )
    .join("、");

  return [
    userMessage,
    "",
    "引用聊天记录：",
    "以下路径指向用户主动选择的本地聊天记录材料。请按需读取这些文件作为问题上下文；聊天正文没有内联到本指令。",
    `- 对象：${targetNames}`,
    `- 材料包目录：${sourcePackage.directory}`,
    `- Summary：${sourcePackage.summaryPath}`,
    `- Messages JSONL：${sourcePackage.messagesPath}`,
    `- Metadata：${sourcePackage.metadataPath}`
  ].join("\n");
}

function createCodexRuntimeAdapter(
  appData: AppBootstrapState["appData"],
  settings: AppSettings
): CodexRuntimeAdapter {
  return new CodexRuntimeAdapter({
    command: settings.runtimes.codex.command,
    cwd: process.cwd(),
    outputDirectory: appData.logs
  });
}

function createClaudeCodeRuntimeAdapter(
  settings: AppSettings
): ClaudeCodeRuntimeAdapter {
  return new ClaudeCodeRuntimeAdapter({
    command: settings.runtimes["claude-code"].command,
    cwd: process.cwd()
  });
}

function createWxCliConnectorAdapter(
  settings: AppSettings
): WxCliWeChatConnectorAdapter {
  return settings.weChat.executablePath
    ? new WxCliWeChatConnectorAdapter({
        executablePath: settings.weChat.executablePath
      })
    : new WxCliWeChatConnectorAdapter();
}

async function defaultManualImportSourcePicker(): Promise<string | null> {
  return null;
}

async function defaultPersonaSkillSourcePicker(): Promise<string | null> {
  return null;
}

async function defaultAnalysisSkillSourcePicker(): Promise<string | null> {
  return null;
}

async function defaultChatAttachmentPicker(): Promise<ChatAttachment[]> {
  return [];
}

async function defaultChatScreenshotCapture(): Promise<ChatAttachment | null> {
  throw new Error("Chat screenshot capture is not configured.");
}

async function assertPersonaSkillDirectory(sourcePath: string): Promise<void> {
  const directory = await lstat(sourcePath).catch(() => null);

  if (!directory?.isDirectory()) {
    throw new Error(`Persona Skill source must be a directory: ${sourcePath}`);
  }

  const skillFile = await lstat(join(sourcePath, "SKILL.md")).catch(() => null);

  if (!skillFile?.isFile()) {
    throw new Error(`Persona Skill source is missing SKILL.md: ${sourcePath}`);
  }
}

function parseImportedSkillDisplayName(markdown: string, fallback: string): string {
  const headingMatch = /^#\s+(.+?)\s*$/m.exec(markdown);
  return headingMatch?.[1]?.trim() || fallback;
}

function sanitizeSkillSlug(value: string): string {
  const sanitized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gi, "-")
    .replace(/^-+|-+$/g, "");

  return sanitized || "imported-skill";
}
