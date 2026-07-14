import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  SourceMaterialPackageMetadata,
  SourceMaterialPackageResult,
  WeChatContactSummary,
  WeChatMessageSummary
} from "../shared/types";
import type { CacheStore } from "./cacheStore";

export interface BuildSourceMaterialPackageOptions {
  store: CacheStore;
  outputRoot: string;
  contactUsername: string;
  includeSharedGroupChatUsernames?: string[];
  generatedAt?: string;
}

type SourceMessageScope = "private" | "group";

interface SelectedSourceMessage {
  scope: SourceMessageScope;
  conversationId: string;
  conversationUsername: string;
  conversationTitle: string;
  isGroupConversation: boolean;
  message: WeChatMessageSummary;
}

interface TimeRange {
  startTimestamp: number | null;
  endTimestamp: number | null;
  startTimeText: string | null;
  endTimeText: string | null;
}

export async function buildSourceMaterialPackage(
  options: BuildSourceMaterialPackageOptions
): Promise<SourceMaterialPackageResult> {
  const targetContact = options.store.getWeChatContact(options.contactUsername);

  if (!targetContact) {
    throw new Error(`WeChat contact not found: ${options.contactUsername}`);
  }

  if (targetContact.isGroup) {
    throw new Error(
      `Source Material Package target must be a WeChat friend, not a group chat: ${targetContact.username}`
    );
  }

  const groupContactUsernames = normalizeGroupContactUsernames(
    options.includeSharedGroupChatUsernames
  );
  const groupContacts = groupContactUsernames.map((username) =>
    resolveGroupContact(options.store, username)
  );
  const privateMessages = selectMessagesForContact(
    options.store,
    targetContact,
    "private"
  );
  const groupMessages = groupContacts.flatMap((groupContact) => {
    const messages = selectMessagesForContact(options.store, groupContact, "group");
    assertSharedGroupChatHasTargetMessages(targetContact, groupContact, messages);
    return messages;
  });
  const selectedMessages = [
    ...privateMessages,
    ...groupMessages
  ].sort(compareSelectedSourceMessages);

  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const directory = join(
    options.outputRoot,
    "wechat",
    "wx-cli",
    makePathSegment(targetContact.username),
    makeGeneratedAtSegment(generatedAt)
  );
  const transcriptPath = join(directory, "transcript.md");
  const messagesPath = join(directory, "messages.jsonl");
  const metadataPath = join(directory, "metadata.json");
  const packageId = `source-package:wechat:wx-cli:${targetContact.username}:${generatedAt}`;
  const metadata: SourceMaterialPackageMetadata = {
    packageId,
    targetContact: {
      id: targetContact.id,
      username: targetContact.username,
      displayName: targetContact.displayName,
      source: targetContact.source
    },
    sourceConnector: "wx-cli",
    options: {
      includeSharedGroupChats: groupContacts.length > 0,
      groupContactUsernames: groupContacts.map((contact) => contact.username)
    },
    generatedAt,
    timeRange: calculateTimeRange(selectedMessages),
    messageCount: selectedMessages.length,
    files: {
      transcriptMarkdown: transcriptPath,
      messagesJsonl: messagesPath,
      metadataJson: metadataPath
    }
  };

  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(
      transcriptPath,
      renderMarkdownTranscript(metadata, targetContact, groupContacts, selectedMessages),
      "utf8"
    ),
    writeFile(
      messagesPath,
      renderJsonlMessages(
        packageId,
        targetContact.username,
        targetContact,
        selectedMessages
      ),
      "utf8"
    ),
    writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8")
  ]);

  return {
    packageId,
    directory,
    transcriptPath,
    messagesPath,
    metadataPath,
    metadata
  };
}

function selectMessagesForContact(
  store: CacheStore,
  contact: WeChatContactSummary,
  scope: SourceMessageScope
): SelectedSourceMessage[] {
  return store.listWeChatMessages(contact.username).map((message) => ({
    scope,
    conversationId: message.conversationId,
    conversationUsername: contact.username,
    conversationTitle: contact.displayName,
    isGroupConversation: contact.isGroup,
    message
  }));
}

function resolveGroupContact(
  store: CacheStore,
  groupContactUsername: string
): WeChatContactSummary {
  const groupContact = store.getWeChatContact(groupContactUsername);

  if (!groupContact) {
    throw new Error(`WeChat group chat not found: ${groupContactUsername}`);
  }

  if (!groupContact.isGroup) {
    throw new Error(
      `Opt-in group material must reference a group chat: ${groupContactUsername}`
    );
  }

  return groupContact;
}

function assertSharedGroupChatHasTargetMessages(
  targetContact: WeChatContactSummary,
  groupContact: WeChatContactSummary,
  messages: SelectedSourceMessage[]
): void {
  const hasTargetMessage = messages.some((selectedMessage) =>
    isTargetSpeaker(selectedMessage.message.senderName, targetContact)
  );

  if (!hasTargetMessage) {
    throw new Error(
      `Shared group material must reference a cached group chat containing messages from ${targetContact.displayName}: ${groupContact.username}`
    );
  }
}

function isTargetSpeaker(
  senderName: string,
  targetContact: WeChatContactSummary
): boolean {
  const normalizedSender = normalizeIdentity(senderName);

  return (
    normalizedSender.length > 0 &&
    (normalizedSender === normalizeIdentity(targetContact.displayName) ||
      normalizedSender === normalizeIdentity(targetContact.username))
  );
}

function normalizeIdentity(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeGroupContactUsernames(usernames: string[] | undefined): string[] {
  if (!usernames) {
    return [];
  }

  return [
    ...new Set(
      usernames.map((username) => username.trim()).filter((username) => username.length > 0)
    )
  ];
}

function compareSelectedSourceMessages(
  left: SelectedSourceMessage,
  right: SelectedSourceMessage
): number {
  const leftTimestamp = left.message.timestamp;
  const rightTimestamp = right.message.timestamp;

  if (leftTimestamp !== null && rightTimestamp !== null) {
    return leftTimestamp - rightTimestamp || left.message.id.localeCompare(right.message.id);
  }

  if (leftTimestamp !== null) {
    return -1;
  }

  if (rightTimestamp !== null) {
    return 1;
  }

  return left.message.id.localeCompare(right.message.id);
}

function calculateTimeRange(messages: SelectedSourceMessage[]): TimeRange {
  const timestampedMessages = messages.filter(
    (selected) => selected.message.timestamp !== null
  );
  const start = timestampedMessages[0] ?? messages[0] ?? null;
  const end = timestampedMessages.at(-1) ?? messages.at(-1) ?? null;

  return {
    startTimestamp: start?.message.timestamp ?? null,
    endTimestamp: end?.message.timestamp ?? null,
    startTimeText: start?.message.timeText ?? null,
    endTimeText: end?.message.timeText ?? null
  };
}

function renderMarkdownTranscript(
  metadata: SourceMaterialPackageMetadata,
  targetContact: WeChatContactSummary,
  groupContacts: WeChatContactSummary[],
  messages: SelectedSourceMessage[]
): string {
  const groupSummary =
    groupContacts.length > 0
      ? groupContacts
          .map((contact) => `${contact.displayName} (${contact.username})`)
          .join(", ")
      : "not included";

  const lines = [
    `# Source Material Package: ${targetContact.displayName}`,
    "",
    `- Target friend: ${targetContact.displayName} (${targetContact.username})`,
    `- Source connector: ${metadata.sourceConnector}`,
    `- Generated at: ${metadata.generatedAt}`,
    `- Message count: ${metadata.messageCount}`,
    `- Time range: ${formatTimeRange(metadata.timeRange)}`,
    `- Shared group chats: ${groupSummary}`,
    "",
    "## Speaker Legend",
    "",
    ...renderSpeakerLegend(targetContact, groupContacts, messages),
    "",
    "## Transcript",
    ""
  ];

  if (messages.length === 0) {
    lines.push("_No cached messages were selected._", "");
  } else {
    for (const selectedMessage of messages) {
      lines.push(renderMarkdownMessage(selectedMessage, targetContact));
    }
    lines.push("");
  }

  return `${lines.join("\n")}`;
}

function renderSpeakerLegend(
  targetContact: WeChatContactSummary,
  groupContacts: WeChatContactSummary[],
  messages: SelectedSourceMessage[]
): string[] {
  const selfAliases = collectPrivateSelfAliases(messages);
  const aliasText =
    selfAliases.length > 0
      ? ` Source sender labels for the current user include ${selfAliases
          .map((label) => `"${label}"`)
          .join(", ")}.`
      : "";
  const lines = [
    '- "Me" means the current MindMirror user / WeChat account owner / distillation requester, not the target friend.',
    `- Private chat with ${targetContact.displayName}: "Me" means the current user; "${targetContact.displayName}" means ${targetContact.displayName} / the target friend.${aliasText}`
  ];

  for (const groupContact of groupContacts) {
    lines.push(
      `- Group chat ${groupContact.displayName}: "Me" means the current user; named speakers are group members.`
    );
  }

  return lines;
}

function collectPrivateSelfAliases(messages: SelectedSourceMessage[]): string[] {
  return [
    ...new Set(
      messages
        .filter((selectedMessage) => selectedMessage.scope === "private")
        .map((selectedMessage) => selectedMessage.message.senderName.trim())
        .filter((senderName) => senderName.length > 0)
    )
  ];
}

function renderMarkdownMessage(
  selectedMessage: SelectedSourceMessage,
  targetContact: WeChatContactSummary
): string {
  const message = selectedMessage.message;
  const time = message.timeText ?? formatTimestamp(message.timestamp);
  const speaker = getSpeakerName(selectedMessage, targetContact);
  const scope =
    selectedMessage.scope === "private"
      ? `Private chat with ${selectedMessage.conversationTitle}`
      : `Group chat ${selectedMessage.conversationTitle}`;
  const content = message.content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join("\n");

  return `- ${time} | ${scope} | ${speaker}: ${content}`;
}

function getSpeakerName(
  selectedMessage: SelectedSourceMessage,
  targetContact: WeChatContactSummary
): string {
  const sender = selectedMessage.message.senderName.trim();

  if (selectedMessage.scope === "private") {
    return sender.length > 0 ? "Me" : targetContact.displayName;
  }

  return sender.length > 0 ? sender : "Me";
}

function getSpeakerRole(
  selectedMessage: SelectedSourceMessage
): "user" | "target" | "group_member" {
  const sender = selectedMessage.message.senderName.trim();

  if (selectedMessage.scope === "private") {
    return sender.length > 0 ? "user" : "target";
  }

  return sender.length > 0 ? "group_member" : "user";
}

function getSpeakerMeaning(
  selectedMessage: SelectedSourceMessage,
  targetContact: WeChatContactSummary
): string {
  const speakerRole = getSpeakerRole(selectedMessage);

  if (speakerRole === "user") {
    return "Message from the current MindMirror user / WeChat account owner / distillation requester.";
  }

  if (speakerRole === "target") {
    return `Message from ${targetContact.displayName} / the target friend in this private chat.`;
  }

  return `Message from group member ${getSpeakerName(selectedMessage, targetContact)} in ${selectedMessage.conversationTitle}.`;
}

function renderJsonlMessages(
  packageId: string,
  targetContactUsername: string,
  targetContact: WeChatContactSummary,
  messages: SelectedSourceMessage[]
): string {
  if (messages.length === 0) {
    return "";
  }

  return `${messages
    .map((selectedMessage, index) =>
      JSON.stringify({
        packageId,
        selectedIndex: index,
        scope: selectedMessage.scope,
        targetContactUsername,
        conversation: {
          id: selectedMessage.conversationId,
          username: selectedMessage.conversationUsername,
          title: selectedMessage.conversationTitle,
          isGroup: selectedMessage.isGroupConversation
        },
        message: {
          id: selectedMessage.message.id,
          localId: selectedMessage.message.localId,
          senderName: selectedMessage.message.senderName,
          speaker: getSpeakerName(selectedMessage, targetContact),
          speakerRole: getSpeakerRole(selectedMessage),
          speakerMeaning: getSpeakerMeaning(selectedMessage, targetContact),
          content: selectedMessage.message.content,
          messageType: selectedMessage.message.messageType,
          timestamp: selectedMessage.message.timestamp,
          timeText: selectedMessage.message.timeText,
          source: selectedMessage.message.source,
          createdAt: selectedMessage.message.createdAt,
          updatedAt: selectedMessage.message.updatedAt
        }
      })
    )
    .join("\n")}\n`;
}

function formatTimeRange(range: TimeRange): string {
  const start = range.startTimeText ?? formatTimestamp(range.startTimestamp);
  const end = range.endTimeText ?? formatTimestamp(range.endTimestamp);
  return `${start} to ${end}`;
}

function formatTimestamp(timestamp: number | null): string {
  if (timestamp === null) {
    return "unknown time";
  }

  return new Date(timestamp * 1000).toISOString();
}

function makePathSegment(value: string): string {
  const encoded = Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  return encoded || "empty";
}

function makeGeneratedAtSegment(generatedAt: string): string {
  return generatedAt.replace(/[^0-9A-Za-z]+/g, "-").replace(/^-|-$/g, "") || "generated";
}
