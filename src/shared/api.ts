import type {
  AppBootstrapState,
  AppSettings,
  AddWeChatFriendRequest,
  AddWeChatFriendResult,
  AnalysisRunSummary,
  AnalysisRunStreamEvent,
  AnalysisSkillSummary,
  AnalysisTargetSummary,
  BatchDistillFriendsRequest,
  BatchDistillFriendsResult,
  ConversationSummary,
  DeleteAnalysisRunResult,
  DeleteAnalysisSkillResult,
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
  OpenPersonaResult,
  RuntimeKind,
  RuntimeChatStreamEvent,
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
  WeChatConnectorSnapshot
} from "./types";

export interface MindMirrorApi {
  getBootstrapState(): Promise<AppBootstrapState>;
  getAppSettings(): Promise<AppSettings>;
  saveAppSettings(request: SaveAppSettingsRequest): Promise<AppSettings>;
  getRuntimeStatus(): Promise<RuntimeStatus[]>;
  testRuntimeConnection(runtime: RuntimeKind): Promise<RuntimeStatus>;
  openPersona(personaId: string): Promise<OpenPersonaResult>;
  setConversationPinned(
    conversationId: string,
    isPinned: boolean
  ): Promise<ConversationSummary>;
  saveFriendProfile(request: SaveFriendProfileRequest): Promise<FriendProfile>;
  hideFriendFromChatList(personaId: string): Promise<AppBootstrapState>;
  restoreFriendToChatList(personaId: string): Promise<AppBootstrapState>;
  sendChatMessage(request: SendChatMessageRequest): Promise<SendChatMessageResult>;
  sendChatMessageStream(
    request: SendChatMessageStreamRequest
  ): Promise<SendChatMessageResult>;
  onRuntimeChatStreamEvent(
    listener: (event: RuntimeChatStreamEvent) => void
  ): () => void;
  onAnalysisRunStreamEvent(
    listener: (event: AnalysisRunStreamEvent) => void
  ): () => void;
  selectChatAttachments(): Promise<SelectChatAttachmentsResult>;
  captureChatScreenshot(): Promise<SelectChatAttachmentsResult>;
  checkWeChatConnector(): Promise<WeChatConnectorSnapshot>;
  initializeWeChatConnector(): Promise<WeChatConnectorSnapshot>;
  syncWeChatContacts(): Promise<WeChatConnectorSnapshot>;
  syncWeChatMessages(contactUsername: string): Promise<SyncWeChatMessagesResult>;
  listAnalysisTargets(): Promise<AnalysisTargetSummary[]>;
  listAnalysisSkills(): Promise<AnalysisSkillSummary[]>;
  importAnalysisSkill(
    request?: ImportAnalysisSkillRequest
  ): Promise<ImportAnalysisSkillResult>;
  deleteAnalysisSkill(skillId: string): Promise<DeleteAnalysisSkillResult>;
  startChatAnalysis(
    request: StartChatAnalysisRequest
  ): Promise<AnalysisRunSummary>;
  cancelChatAnalysis(runId: string): Promise<AnalysisRunSummary>;
  deleteAnalysisRun(runId: string): Promise<DeleteAnalysisRunResult>;
  listAnalysisRuns(): Promise<AnalysisRunSummary[]>;
  getAnalysisRun(runId: string): Promise<AnalysisRunSummary>;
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
}
