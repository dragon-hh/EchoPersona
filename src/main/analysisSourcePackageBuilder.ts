import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  AnalysisSourcePackageMetadata,
  AnalysisSourcePackageResult,
  AnalysisTarget,
  WeChatContactSummary,
  WeChatMessageSummary
} from "../shared/types";
import type { CacheStore } from "./cacheStore";

export interface BuildAnalysisSourcePackageOptions {
  store: CacheStore;
  outputRoot: string;
  targetUsernames: string[];
  generatedAt?: string;
}

interface SelectedAnalysisMessage {
  target: AnalysisTarget;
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

export async function buildAnalysisSourcePackage(
  options: BuildAnalysisSourcePackageOptions
): Promise<AnalysisSourcePackageResult> {
  const contacts = normalizeTargetUsernames(options.targetUsernames).map(
    (username) => resolveAnalysisTargetContact(options.store, username)
  );

  if (contacts.length === 0) {
    throw new Error("At least one analysis target is required.");
  }

  const targets = contacts.map((contact) =>
    contactToAnalysisTarget(
      contact,
      options.store.listWeChatMessages(contact.username).length
    )
  );
  const selectedMessages = contacts
    .flatMap((contact, index) =>
      selectMessagesForTarget(
        options.store,
        contact,
        targets[index] ?? contactToAnalysisTarget(contact, 0)
      )
    )
    .sort(compareSelectedAnalysisMessages);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const targetSegment = makePathSegment(
    contacts.map((contact) => contact.username).join("__")
  );
  const directory = join(
    options.outputRoot,
    "wechat",
    "wx-cli",
    targetSegment,
    makeGeneratedAtSegment(generatedAt)
  );
  const summaryPath = join(directory, "summary.md");
  const messagesPath = join(directory, "messages.jsonl");
  const metadataPath = join(directory, "metadata.json");
  const packageId = `analysis-source-package:wechat:wx-cli:${targetSegment}:${generatedAt}`;
  const metadata: AnalysisSourcePackageMetadata = {
    packageId,
    targets,
    sourceConnector: "wx-cli",
    generatedAt,
    timeRange: calculateTimeRange(selectedMessages),
    messageCount: selectedMessages.length,
    files: {
      summaryMarkdown: summaryPath,
      messagesJsonl: messagesPath,
      metadataJson: metadataPath
    }
  };

  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(summaryPath, renderMarkdownSummary(metadata, selectedMessages), "utf8"),
    writeFile(messagesPath, renderJsonlMessages(packageId, selectedMessages), "utf8"),
    writeFile(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8")
  ]);

  return {
    packageId,
    directory,
    summaryPath,
    messagesPath,
    metadataPath,
    metadata
  };
}

export function summarizeAnalysisSourcePackage(
  metadata: AnalysisSourcePackageMetadata
): string {
  const targetNames = metadata.targets
    .map((target) => `${target.displayName} (${target.targetType})`)
    .join(", ");

  return `${metadata.messageCount} messages from ${metadata.targets.length} target(s): ${targetNames}`;
}

function resolveAnalysisTargetContact(
  store: CacheStore,
  username: string
): WeChatContactSummary {
  const contact = store.getWeChatContact(username);

  if (!contact) {
    throw new Error(`Analysis target not found in Raw Chat Cache: ${username}`);
  }

  return contact;
}

function contactToAnalysisTarget(
  contact: WeChatContactSummary,
  messageCount: number
): AnalysisTarget {
  return {
    id: contact.id,
    username: contact.username,
    displayName: contact.displayName,
    targetType: contact.isGroup ? "group" : "friend",
    source: contact.source,
    messageCount
  };
}

function selectMessagesForTarget(
  store: CacheStore,
  contact: WeChatContactSummary,
  target: AnalysisTarget
): SelectedAnalysisMessage[] {
  return store.listWeChatMessages(contact.username).map((message) => ({
    target,
    conversationId: message.conversationId,
    conversationUsername: contact.username,
    conversationTitle: contact.displayName,
    isGroupConversation: contact.isGroup,
    message
  }));
}

function normalizeTargetUsernames(usernames: string[]): string[] {
  return [
    ...new Set(
      usernames.map((username) => username.trim()).filter((username) => username.length > 0)
    )
  ];
}

function compareSelectedAnalysisMessages(
  left: SelectedAnalysisMessage,
  right: SelectedAnalysisMessage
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

function calculateTimeRange(messages: SelectedAnalysisMessage[]): TimeRange {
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

function renderMarkdownSummary(
  metadata: AnalysisSourcePackageMetadata,
  messages: SelectedAnalysisMessage[]
): string {
  const lines = [
    "# Analysis Source Package",
    "",
    `- Source connector: ${metadata.sourceConnector}`,
    `- Generated at: ${metadata.generatedAt}`,
    `- Message count: ${metadata.messageCount}`,
    `- Time range: ${formatTimeRange(metadata.timeRange)}`,
    "",
    "## Targets",
    "",
    ...metadata.targets.map(
      (target) =>
        `- ${target.displayName} (${target.username}) | ${target.targetType} | ${target.messageCount} messages`
    ),
    "",
    "## Speaker Legend",
    "",
    ...renderSpeakerLegend(metadata, messages),
    "",
    "## Transcript",
    ""
  ];

  if (messages.length === 0) {
    lines.push("_No cached messages were selected._", "");
  } else {
    for (const selectedMessage of messages) {
      lines.push(renderMarkdownMessage(selectedMessage));
    }
    lines.push("");
  }

  return lines.join("\n");
}

function renderMarkdownMessage(selectedMessage: SelectedAnalysisMessage): string {
  const message = selectedMessage.message;
  const time = message.timeText ?? formatTimestamp(message.timestamp);
  const speaker = getSpeakerName(selectedMessage);
  const scope = selectedMessage.isGroupConversation
    ? `Group chat ${selectedMessage.conversationTitle}`
    : `Private chat with ${selectedMessage.conversationTitle}`;
  const content = message.content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join("\n");

  return `- ${time} | ${scope} | ${speaker}: ${content}`;
}

function renderJsonlMessages(
  packageId: string,
  messages: SelectedAnalysisMessage[]
): string {
  if (messages.length === 0) {
    return "";
  }

  return `${messages
    .map((selectedMessage, index) =>
      JSON.stringify({
        packageId,
        selectedIndex: index,
        target: selectedMessage.target,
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
          speaker: getSpeakerName(selectedMessage),
          speakerRole: getSpeakerRole(selectedMessage),
          speakerMeaning: getSpeakerMeaning(selectedMessage),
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

function renderSpeakerLegend(
  metadata: AnalysisSourcePackageMetadata,
  messages: SelectedAnalysisMessage[]
): string[] {
  return [
    '- "Me" means the current MindMirror user / WeChat account owner / analysis requester, not the selected analysis target.',
    ...metadata.targets.map((target) => {
      if (target.targetType === "group") {
        return `- Group chat ${target.displayName}: "Me" means the current user; named speakers are group members; the analysis target is the group conversation.`;
      }

      const selfAliases = collectPrivateSelfAliases(target, messages);
      const aliasText =
        selfAliases.length > 0
          ? ` Source sender labels for the current user include ${selfAliases
              .map((label) => `"${label}"`)
              .join(", ")}.`
          : "";

      return `- Private chat with ${target.displayName}: "Me" means the current user; "${target.displayName}" means ${target.displayName} / the analysis target.${aliasText}`;
    })
  ];
}

function collectPrivateSelfAliases(
  target: AnalysisTarget,
  messages: SelectedAnalysisMessage[]
): string[] {
  return [
    ...new Set(
      messages
        .filter(
          (selectedMessage) =>
            selectedMessage.target.username === target.username &&
            !selectedMessage.isGroupConversation
        )
        .map((selectedMessage) => selectedMessage.message.senderName.trim())
        .filter((senderName) => senderName.length > 0)
    )
  ];
}

function getSpeakerName(selectedMessage: SelectedAnalysisMessage): string {
  const sender = selectedMessage.message.senderName.trim();

  if (!selectedMessage.isGroupConversation) {
    return sender.length > 0 ? "Me" : selectedMessage.target.displayName;
  }

  if (sender.length > 0) {
    return sender;
  }

  return "Me";
}

function getSpeakerRole(
  selectedMessage: SelectedAnalysisMessage
): "user" | "target" | "group_member" {
  const sender = selectedMessage.message.senderName.trim();

  if (!selectedMessage.isGroupConversation) {
    return sender.length > 0 ? "user" : "target";
  }

  return sender.length > 0 ? "group_member" : "user";
}

function getSpeakerMeaning(selectedMessage: SelectedAnalysisMessage): string {
  const speakerRole = getSpeakerRole(selectedMessage);

  if (speakerRole === "user") {
    return "Message from the current MindMirror user / WeChat account owner / analysis requester.";
  }

  if (speakerRole === "target") {
    return `Message from ${selectedMessage.target.displayName} / the analysis target in this private chat.`;
  }

  return `Message from group member ${getSpeakerName(selectedMessage)} in ${selectedMessage.conversationTitle}.`;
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
