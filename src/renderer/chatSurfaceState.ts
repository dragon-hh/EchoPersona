import type {
  AppBootstrapState,
  ChatAttachment,
  ConversationSummary,
  FriendDistillationSummary,
  OpenPersonaResult,
  PersonaSummary,
  RuntimeChatMessage,
  RuntimeChatRole,
  ReferencedChatRecords,
  RuntimeKind,
  RuntimeStatus,
  SendChatMessageRequest,
  WeChatConnectorState,
  WeChatContactSummary
} from "../shared/types";

export interface ChatRoute {
  persona: PersonaSummary;
  conversation: ConversationSummary;
}

export interface ComposerKeyState {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}

export interface ConversationPreview {
  text: string;
  createdAt: string;
}

type PersonaAvatarDistillationLink = Pick<
  FriendDistillationSummary,
  "personaId" | "contactUsername"
>;

type PersonaAvatarContact = Pick<
  WeChatContactSummary,
  "username" | "avatarUrl"
>;

export function resolvePersonaFallbackAvatarUrl(
  personaId: string,
  builtInAvatarUrl: string | null,
  distillations: PersonaAvatarDistillationLink[],
  contacts: PersonaAvatarContact[]
): string | null {
  if (builtInAvatarUrl) {
    return builtInAvatarUrl;
  }

  const contactUsername = distillations.find(
    (distillation) => distillation.personaId === personaId
  )?.contactUsername;

  if (!contactUsername) {
    return null;
  }

  return (
    contacts.find((contact) => contact.username === contactUsername)?.avatarUrl ??
    null
  );
}

export function reconcileRuntimeStatuses(
  existing: RuntimeStatus[],
  incoming: RuntimeStatus[]
): RuntimeStatus[] {
  const byRuntime = new Map(
    existing.map((status) => [status.runtime, status] as const)
  );

  for (const status of incoming) {
    const current = byRuntime.get(status.runtime);

    if (!current || readCheckedAt(status) >= readCheckedAt(current)) {
      byRuntime.set(status.runtime, status);
    }
  }

  const runtimeOrder = Array.from(
    new Set([
      ...incoming.map((status) => status.runtime),
      ...existing.map((status) => status.runtime)
    ])
  );

  return runtimeOrder.map((runtime) => byRuntime.get(runtime)!);
}

export function markRuntimeAvailableAfterSuccess(
  existing: RuntimeStatus[],
  runtime: RuntimeKind,
  command: string,
  checkedAt = new Date().toISOString()
): RuntimeStatus[] {
  const previous = existing.find((status) => status.runtime === runtime);
  const successfulObservation: RuntimeStatus = {
    runtime,
    available: true,
    command,
    checkedAt,
    version: previous?.command === command ? previous.version : null,
    error: null
  };

  return reconcileRuntimeStatuses(existing, [successfulObservation]);
}

export function resolveInitialChatRoute(
  state: AppBootstrapState
): ChatRoute | null {
  if (!state.lastOpenPersonaId) {
    return null;
  }

  const persona = state.personas.find(
    (candidate) => candidate.id === state.lastOpenPersonaId
  );
  const conversation = state.conversations.find(
    (candidate) => candidate.personaId === state.lastOpenPersonaId
  );

  if (!persona || !conversation) {
    return null;
  }

  return {
    persona,
    conversation
  };
}

export function routeFromOpenedPersona(result: OpenPersonaResult): ChatRoute {
  return {
    persona: result.persona,
    conversation: result.conversation
  };
}

export function createRuntimeChatMessage(
  role: RuntimeChatRole,
  content: string,
  createdAt = new Date().toISOString(),
  attachments: ChatAttachment[] = [],
  referencedChatRecords?: ReferencedChatRecords
): RuntimeChatMessage {
  return {
    id: `message:${createMessageId()}`,
    role,
    content,
    createdAt,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(referencedChatRecords ? { referencedChatRecords } : {})
  };
}

export function getConversationMessages(
  messagesByConversationId: Record<string, RuntimeChatMessage[]> | undefined,
  conversationId: string
): RuntimeChatMessage[] {
  return messagesByConversationId?.[conversationId] ?? [];
}

export function getLatestConversationPreview(
  messages: RuntimeChatMessage[]
): ConversationPreview | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    const content = message.content.trim();

    if (content.length > 0) {
      return {
        text: content,
        createdAt: message.createdAt
      };
    }

    const attachments = message.attachments ?? [];

    if (attachments.length === 1) {
      return {
        text: `[文件] ${attachments[0]!.name}`,
        createdAt: message.createdAt
      };
    }

    if (attachments.length > 1) {
      return {
        text: `${attachments.length} 个文件`,
        createdAt: message.createdAt
      };
    }
  }

  return null;
}

export function sortPersonasByConversationActivity(
  personas: PersonaSummary[],
  conversations: ConversationSummary[],
  messagesByConversationId: Record<string, RuntimeChatMessage[]>
): PersonaSummary[] {
  const inputOrder = new Map(
    personas.map((persona, index) => [persona.id, index] as const)
  );
  const conversationByPersonaId = new Map(
    conversations.map((conversation) => [conversation.personaId, conversation] as const)
  );

  return [...personas].sort((left, right) => {
    const leftConversation = conversationByPersonaId.get(left.id);
    const rightConversation = conversationByPersonaId.get(right.id);
    const pinDifference =
      Number(rightConversation?.isPinned ?? false) -
      Number(leftConversation?.isPinned ?? false);
    const activityDifference =
      readConversationActivityTime(
        rightConversation,
        messagesByConversationId
      ) -
      readConversationActivityTime(
        leftConversation,
        messagesByConversationId
      );

    return (
      pinDifference ||
      activityDifference ||
      inputOrder.get(left.id)! - inputOrder.get(right.id)!
    );
  });
}

function readConversationActivityTime(
  conversation: ConversationSummary | undefined,
  messagesByConversationId: Record<string, RuntimeChatMessage[]>
): number {
  if (!conversation) {
    return 0;
  }

  const latestMessage = getLatestConversationPreview(
    getConversationMessages(messagesByConversationId, conversation.id)
  );
  const activityAt = latestMessage?.createdAt ?? conversation.updatedAt;
  const timestamp = Date.parse(activityAt);

  if (Number.isNaN(timestamp)) {
    throw new Error(
      `Invalid conversation activity timestamp: conversationId=${conversation.id} value=${JSON.stringify(activityAt)}`
    );
  }

  return timestamp;
}

export function appendConversationMessage(
  messagesByConversationId: Record<string, RuntimeChatMessage[]>,
  conversationId: string,
  message: RuntimeChatMessage
): Record<string, RuntimeChatMessage[]> {
  return {
    ...messagesByConversationId,
    [conversationId]: [
      ...getConversationMessages(messagesByConversationId, conversationId),
      message
    ]
  };
}

export function replaceConversationMessage(
  messagesByConversationId: Record<string, RuntimeChatMessage[]>,
  conversationId: string,
  message: RuntimeChatMessage
): Record<string, RuntimeChatMessage[]> {
  return {
    ...messagesByConversationId,
    [conversationId]: getConversationMessages(
      messagesByConversationId,
      conversationId
    ).map((candidate) => (candidate.id === message.id ? message : candidate))
  };
}

export function updateConversationMessageContent(
  messagesByConversationId: Record<string, RuntimeChatMessage[]>,
  conversationId: string,
  messageId: string,
  content: string,
  mode: "append" | "replace"
): Record<string, RuntimeChatMessage[]> {
  return {
    ...messagesByConversationId,
    [conversationId]: getConversationMessages(
      messagesByConversationId,
      conversationId
    ).map((message) =>
      message.id === messageId
        ? {
            ...message,
            content:
              mode === "append" ? `${message.content}${content}` : content
          }
        : message
    )
  };
}

export function buildSendChatMessageRequest(
  route: ChatRoute,
  runtime: RuntimeKind,
  userMessage: string,
  context: RuntimeChatMessage[],
  attachments: ChatAttachment[] = [],
  userMessageId?: string,
  referencedChatRecordUsernames: string[] = []
): SendChatMessageRequest {
  return {
    runtime,
    personaId: route.persona.id,
    conversationId: route.conversation.id,
    ...(userMessageId ? { userMessageId } : {}),
    userMessage,
    ...(referencedChatRecordUsernames.length > 0
      ? { referencedChatRecordUsernames }
      : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
    context
  };
}

export function shouldSubmitComposerKey(event: ComposerKeyState): boolean {
  return (
    event.key === "Enter" &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229
  );
}

export function shouldShowManualImportFallback(
  connector: WeChatConnectorState,
  hasActionError = false
): boolean {
  return (
    hasActionError ||
    [
      connector.availability,
      connector.initialization,
      connector.contacts,
      connector.messages
    ].some((step) => step.status === "failed" || step.status === "unavailable")
  );
}

function createMessageId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function readCheckedAt(status: RuntimeStatus): number {
  const checkedAt = Date.parse(status.checkedAt);

  if (!Number.isFinite(checkedAt)) {
    throw new Error(
      `Invalid runtime status checkedAt for ${status.runtime}: ${status.checkedAt}`
    );
  }

  return checkedAt;
}
