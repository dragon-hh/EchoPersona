export type PersonaKind = "built-in" | "generated";

export type PersonaSource =
  | "nuwa-skill-example"
  | "bundled-persona-skill"
  | "dot-skill-relationship"
  | "mindmirror-distiller"
  | "imported-skill";

export interface PersonaSummary {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  skillPath: string;
  fidelityPath: string | null;
  source: PersonaSource;
  sourceSlug: string;
  kind: PersonaKind;
  createdAt: string;
  updatedAt: string;
}

export interface FriendProfile {
  personaId: string;
  remark: string | null;
  avatarDataUrl: string | null;
  updatedAt: string;
}

export interface SaveFriendProfileRequest {
  personaId: string;
  remark?: string | null;
  avatarDataUrl?: string | null;
}

export interface BuiltInPersonaMetadata {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  skillPath: string;
  fidelityPath: string | null;
  source: PersonaSource;
  sourceSlug: string;
  kind: "built-in";
}

export interface GeneratedPersonaMetadata {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  skillPath: string;
  fidelityPath: string | null;
  source: "dot-skill-relationship" | "mindmirror-distiller" | "imported-skill";
  sourceSlug: string;
  kind: "generated";
}

export interface ConversationSummary {
  id: string;
  personaId: string;
  title: string;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export type ConnectorStepStatus =
  | "idle"
  | "running"
  | "succeeded"
  | "failed"
  | "unavailable";

export interface ConnectorStepState {
  status: ConnectorStepStatus;
  message: string | null;
  updatedAt: string | null;
}

export interface WeChatConnectorState {
  connectorId: "wx-cli";
  displayName: "wx-cli";
  executablePath: string | null;
  version: string | null;
  availability: ConnectorStepState;
  initialization: ConnectorStepState;
  contacts: ConnectorStepState;
  messages: ConnectorStepState;
  updatedAt: string | null;
}

export interface WeChatContactSummary {
  id: string;
  username: string;
  displayName: string;
  searchText: string;
  avatarUrl: string | null;
  isGroup: boolean;
  source: "wx-cli";
  lastSeenAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
}

export interface WeChatMessageSummary {
  id: string;
  conversationId: string;
  contactUsername: string;
  localId: string | null;
  senderName: string;
  content: string;
  messageType: string;
  timestamp: number | null;
  timeText: string | null;
  source: "wx-cli";
  createdAt: string;
  updatedAt: string;
}

export interface WeChatConnectorSnapshot {
  connector: WeChatConnectorState;
  contacts: WeChatContactSummary[];
}

export type AnalysisTargetType = "friend" | "group";

export interface AnalysisTargetSummary {
  id: string;
  username: string;
  displayName: string;
  targetType: AnalysisTargetType;
  avatarUrl: string | null;
  source: "wx-cli";
  searchText: string;
  messageCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
  updatedAt: string;
}

export interface AnalysisTarget {
  id: string;
  username: string;
  displayName: string;
  targetType: AnalysisTargetType;
  source: "wx-cli";
  messageCount: number;
}

export type AnalysisSkillSource = "built-in" | "custom";

export interface AnalysisSkillSummary {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  source: AnalysisSkillSource;
  directory: string;
  skillPath: string;
  canDelete: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ImportAnalysisSkillRequest {
  sourcePath?: string;
}

export interface ImportAnalysisSkillResult {
  skill: AnalysisSkillSummary;
  skills: AnalysisSkillSummary[];
  sourcePath: string;
  importedDirectory: string;
}

export interface DeleteAnalysisSkillResult {
  deletedSkillId: string;
  skills: AnalysisSkillSummary[];
}

export interface DeleteAnalysisRunResult {
  deletedRunId: string;
  runs: AnalysisRunSummary[];
}

export interface AnalysisSourcePackageMetadata {
  packageId: string;
  targets: AnalysisTarget[];
  sourceConnector: "wx-cli";
  generatedAt: string;
  timeRange: {
    startTimestamp: number | null;
    endTimestamp: number | null;
    startTimeText: string | null;
    endTimeText: string | null;
  };
  messageCount: number;
  files: {
    summaryMarkdown: string;
    messagesJsonl: string;
    metadataJson: string;
  };
}

export interface AnalysisSourcePackageResult {
  packageId: string;
  directory: string;
  summaryPath: string;
  messagesPath: string;
  metadataPath: string;
  metadata: AnalysisSourcePackageMetadata;
}

export type AnalysisRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface AnalysisRunSummary {
  id: string;
  runtime: RuntimeKind;
  status: AnalysisRunStatus;
  targets: AnalysisTarget[];
  analysisSkillId: string | null;
  analysisSkillName: string | null;
  analysisSkillSource: AnalysisSkillSource | null;
  analysisSkillPath: string | null;
  freeInstruction: string | null;
  sourcePackageId: string | null;
  sourcePackageDirectory: string | null;
  sourceMessageCount: number;
  sourceSummary: string | null;
  resultText: string | null;
  errorMessage: string | null;
  runtimeSessionId?: string | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface StartChatAnalysisRequest {
  runtime: RuntimeKind;
  targetUsernames: string[];
  analysisSkillId?: string | null;
  freeInstruction?: string | null;
}

export type ManualImportStatus =
  | "succeeded"
  | "failed"
  | "unsupported"
  | "cancelled";

export type ManualImportFormat = "mindmirror.wechat.manual-import.v1";

export type ManualImportSourceKind = "file" | "directory";

export interface ImportWeChatManualExportRequest {
  sourcePath?: string;
  sourceKind?: ManualImportSourceKind;
}

export interface ManualImportSummary {
  ok: boolean;
  status: ManualImportStatus;
  sourcePath: string | null;
  format: ManualImportFormat | null;
  message: string;
  importedContacts: number;
  importedConversations: number;
  importedMessages: number;
}

export interface ImportWeChatManualExportResult {
  import: ManualImportSummary;
  weChat: WeChatConnectorSnapshot;
}

export interface SyncWeChatMessagesResult {
  connector: WeChatConnectorState;
  contact: WeChatContactSummary | null;
  messages: WeChatMessageSummary[];
}

export interface SourceMaterialPackageRequest {
  contactUsername: string;
  includeSharedGroupChatUsernames?: string[];
}

export interface SourceMaterialPackageMetadata {
  packageId: string;
  targetContact: {
    id: string;
    username: string;
    displayName: string;
    source: "wx-cli";
  };
  sourceConnector: "wx-cli";
  options: {
    includeSharedGroupChats: boolean;
    groupContactUsernames: string[];
  };
  generatedAt: string;
  timeRange: {
    startTimestamp: number | null;
    endTimestamp: number | null;
    startTimeText: string | null;
    endTimeText: string | null;
  };
  messageCount: number;
  files: {
    transcriptMarkdown: string;
    messagesJsonl: string;
    metadataJson: string;
  };
}

export interface SourceMaterialPackageResult {
  packageId: string;
  directory: string;
  transcriptPath: string;
  messagesPath: string;
  metadataPath: string;
  metadata: SourceMaterialPackageMetadata;
}

export type FriendDistillationStatus =
  | "queued"
  | "extracting"
  | "distilling"
  | "ready"
  | "failed"
  | "cancelled";

export const DISTILLATION_KINDS = [
  "friend",
  "intimate_partner",
  "colleague",
  "celebrity"
] as const;

export type DistillationKind = (typeof DISTILLATION_KINDS)[number];

export interface FriendDistillationSummary {
  id: string;
  contactUsername: string;
  contactDisplayName: string;
  packageId: string | null;
  sourceMaterialPackageDirectory: string | null;
  runtime: RuntimeKind;
  status: FriendDistillationStatus;
  distillationKind: DistillationKind;
  dotSkillPath: string;
  distillerSkillPath: string | null;
  artifactContractVersion: string;
  generatedSkillDirectory: string | null;
  personaId: string | null;
  skillPath: string | null;
  errorMessage: string | null;
  runtimeSessionId?: string | null;
  runtimeProgress?: string | null;
  cancelRequestedAt?: string | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface DistillFriendPersonaRequest {
  runtime: RuntimeKind;
  sourceMaterialPackageDirectory: string;
  distillationKind?: DistillationKind;
}

export interface DistillFriendPersonaResult {
  distillation: FriendDistillationSummary;
  persona: PersonaSummary | null;
}

export interface AddWeChatFriendRequest {
  runtime: RuntimeKind;
  contactUsername: string;
  distillationKind: DistillationKind;
}

export interface AddWeChatFriendResult {
  persona: PersonaSummary;
  distillation: FriendDistillationSummary;
  weChat: WeChatConnectorSnapshot;
  syncError: string | null;
}

export interface BatchDistillFriendsRequest {
  runtime: RuntimeKind;
  contactUsernames: string[];
  distillationKind: DistillationKind;
}

export interface BatchDistillFriendsResult {
  jobs: FriendDistillationSummary[];
}

export interface ExportGeneratedPersonaSkillResult {
  exportId: string;
  personaId: string;
  personaDisplayName: string;
  directory: string;
  sourceSkillDirectory: string;
  files: string[];
}

export interface ImportPersonaSkillRequest {
  sourcePath?: string;
}

export interface ImportPersonaSkillResult {
  persona: PersonaSummary;
  sourcePath: string;
  importedDirectory: string;
}

export type RuntimeKind = "codex" | "claude-code";

export interface RuntimeCommandConfig {
  command: string;
}

export interface AppSettings {
  selectedRuntime: RuntimeKind;
  runtimes: Record<RuntimeKind, RuntimeCommandConfig>;
  weChat: {
    executablePath: string | null;
  };
  updatedAt: string | null;
}

export interface SaveAppSettingsRequest {
  selectedRuntime?: RuntimeKind;
  runtimes?: Partial<Record<RuntimeKind, Partial<RuntimeCommandConfig>>>;
  weChat?: {
    executablePath?: string | null;
  };
}

export interface RuntimeStatus {
  runtime: RuntimeKind;
  available: boolean;
  command: string;
  checkedAt: string;
  version: string | null;
  error: string | null;
}

export type RuntimeChatRole = "user" | "assistant";

export interface ChatAttachment {
  id: string;
  name: string;
  path: string;
  size: number;
}

export interface ReferencedChatRecordSourcePackage {
  packageId: string;
  directory: string;
  summaryPath: string;
  messagesPath: string;
  metadataPath: string;
}

export interface ReferencedChatRecords {
  targets: AnalysisTarget[];
  sourcePackage: ReferencedChatRecordSourcePackage | null;
}

export interface RuntimeChatMessage {
  id: string;
  role: RuntimeChatRole;
  content: string;
  createdAt: string;
  attachments?: ChatAttachment[];
  referencedChatRecords?: ReferencedChatRecords;
}

export type RuntimeInvocationKind =
  | "persona-chat"
  | "analysis"
  | "artifact-task";

export type RuntimePermissionPolicy = "danger-full-access";

export interface RuntimeInvocation {
  runtime: RuntimeKind;
  personaId: string;
  personaSkillPath: string;
  conversationId: string;
  conversationTitle: string;
  userMessage: string;
  invocationKind: RuntimeInvocationKind;
  attachments?: ChatAttachment[];
  context: RuntimeChatMessage[];
  sessionId?: string | null;
}

export interface RuntimeInvocationResult {
  runtime: RuntimeKind;
  content: string;
  sessionId?: string | null;
}

export interface SendChatMessageRequest {
  runtime: RuntimeKind;
  personaId: string;
  conversationId: string;
  userMessageId?: string;
  userMessage: string;
  referencedChatRecordUsernames?: string[];
  attachments?: ChatAttachment[];
  context: RuntimeChatMessage[];
}

export interface SendChatMessageStreamRequest extends SendChatMessageRequest {
  streamId: string;
  assistantMessageId: string;
}

export interface SendChatMessageResult {
  runtime: RuntimeKind;
  message: RuntimeChatMessage;
  sessionId?: string | null;
}

export interface SelectChatAttachmentsResult {
  canceled: boolean;
  attachments: ChatAttachment[];
}

export type RuntimeStreamEvent =
  | {
      type: "started";
      runtime: RuntimeKind;
      invocationKind: RuntimeInvocationKind;
      permissionPolicy: RuntimePermissionPolicy;
      permissionArguments: string[];
    }
  | {
      type: "session";
      runtime: RuntimeKind;
      sessionId: string;
    }
  | {
      type: "content";
      runtime: RuntimeKind;
      content: string;
      mode: "append" | "replace";
    }
  | {
      type: "completed";
      runtime: RuntimeKind;
      content: string;
      sessionId: string | null;
    }
  | {
      type: "failed";
      runtime: RuntimeKind;
      error: string;
    };

export interface RuntimeChatStreamEvent {
  streamId: string;
  conversationId: string;
  assistantMessageId: string;
  event: RuntimeStreamEvent;
}

export interface AnalysisRunStreamEvent {
  runId: string;
  run: AnalysisRunSummary;
  event?: RuntimeStreamEvent;
}

export interface AppDataDirectories {
  root: string;
  cache: string;
  builtInPersonaSkills: string;
  generatedPersonaSkills: string;
  sourceMaterialPackages: string;
  analysisSourcePackages: string;
  customAnalysisSkills: string;
  exports: string;
  attachments: string;
  weChatContactAvatars: string;
  logs: string;
  databasePath: string;
}

export interface AppBootstrapState {
  appData: AppDataDirectories;
  settings: AppSettings;
  personas: PersonaSummary[];
  hiddenPersonas: PersonaSummary[];
  friendProfiles: FriendProfile[];
  conversations: ConversationSummary[];
  messagesByConversationId: Record<string, RuntimeChatMessage[]>;
  friendDistillations: FriendDistillationSummary[];
  analysisSkills: AnalysisSkillSummary[];
  analysisRuns: AnalysisRunSummary[];
  weChat: WeChatConnectorSnapshot;
  lastOpenPersonaId: string | null;
}

export interface OpenPersonaResult {
  persona: PersonaSummary;
  conversation: ConversationSummary;
}
