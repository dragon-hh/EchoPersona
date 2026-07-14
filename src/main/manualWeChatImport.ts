import { readdir, readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";

import type {
  CacheWeChatContactInput,
  CacheWeChatMessageInput
} from "./cacheStore";

export const MANUAL_WECHAT_IMPORT_FORMAT =
  "mindmirror.wechat.manual-import.v1" as const;

export type ManualWeChatImportFormat = typeof MANUAL_WECHAT_IMPORT_FORMAT;

export interface ManualWeChatImportConversation {
  contactUsername: string;
  messages: CacheWeChatMessageInput[];
}

export interface ManualWeChatImport {
  format: ManualWeChatImportFormat;
  sourcePath: string;
  contacts: CacheWeChatContactInput[];
  messagesByContact: ManualWeChatImportConversation[];
}

export type ManualWeChatImportErrorStatus = "failed" | "unsupported";

export class ManualWeChatImportError extends Error {
  constructor(
    readonly status: ManualWeChatImportErrorStatus,
    readonly userMessage: string,
    readonly sourcePath: string
  ) {
    super(userMessage);
    this.name = "ManualWeChatImportError";
  }
}

export function isManualWeChatImportError(
  error: unknown
): error is ManualWeChatImportError {
  return error instanceof ManualWeChatImportError;
}

export async function readManualWeChatImport(
  sourcePath: string
): Promise<ManualWeChatImport> {
  const source = await getSourceInfo(sourcePath);

  if (source.kind === "file") {
    return readManualImportFile(sourcePath);
  }

  return readManualImportDirectory(sourcePath);
}

async function getSourceInfo(
  sourcePath: string
): Promise<{ kind: "file" | "directory" }> {
  try {
    const source = await stat(sourcePath);

    if (source.isFile()) {
      return { kind: "file" };
    }

    if (source.isDirectory()) {
      return { kind: "directory" };
    }
  } catch {
    throw new ManualWeChatImportError(
      "failed",
      `Manual import source not found: ${sourcePath}`,
      sourcePath
    );
  }

  throw unsupported(sourcePath);
}

async function readManualImportFile(
  sourcePath: string
): Promise<ManualWeChatImport> {
  const extension = extname(sourcePath).toLowerCase();

  if (isDatabaseExtension(extension)) {
    throw unsupportedDatabaseExport(sourcePath);
  }

  if (extension !== ".json") {
    throw unsupported(sourcePath);
  }

  const value = await readJsonFile(sourcePath, sourcePath);
  return normalizeManualImportDocument(value, sourcePath);
}

async function readManualImportDirectory(
  sourcePath: string
): Promise<ManualWeChatImport> {
  const entries = await readdir(sourcePath);
  const entrySet = new Set(entries.map((entry) => entry.toLowerCase()));
  const bundledExport = [
    "mindmirror-wechat-export.json",
    "wechat-export.json",
    "export.json"
  ].find((candidate) => entrySet.has(candidate));

  if (bundledExport) {
    return readManualImportFile(join(sourcePath, bundledExport));
  }

  const hasContacts = entrySet.has("contacts.json");
  const hasMessages = entrySet.has("messages.json");
  const hasConversations = entrySet.has("conversations.json");

  if (hasContacts && (hasMessages || hasConversations)) {
    const contacts = extractArray(
      await readJsonFile(join(sourcePath, "contacts.json"), sourcePath),
      "contacts",
      sourcePath
    );
    const document: Record<string, unknown> = {
      format: MANUAL_WECHAT_IMPORT_FORMAT,
      contacts
    };

    if (hasMessages) {
      document.messages = extractArray(
        await readJsonFile(join(sourcePath, "messages.json"), sourcePath),
        "messages",
        sourcePath
      );
    }

    if (hasConversations) {
      document.conversations = extractArray(
        await readJsonFile(join(sourcePath, "conversations.json"), sourcePath),
        "conversations",
        sourcePath
      );
    }

    return normalizeManualImportDocument(document, sourcePath);
  }

  if (
    entries.some((entry) => isDatabaseExtension(extname(entry).toLowerCase()))
  ) {
    throw unsupportedDatabaseExport(sourcePath);
  }

  throw unsupported(sourcePath);
}

async function readJsonFile(path: string, sourcePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    throw new ManualWeChatImportError(
      "failed",
      `Could not parse manual import JSON: ${getErrorMessage(error)}`,
      sourcePath
    );
  }
}

function normalizeManualImportDocument(
  value: unknown,
  sourcePath: string
): ManualWeChatImport {
  if (!isRecord(value)) {
    throw unsupported(sourcePath);
  }

  if (isExplicitUnsupportedFormat(value.format)) {
    throw unsupported(sourcePath);
  }

  const contactsByUsername = new Map<string, CacheWeChatContactInput>();
  const messagesByContact = new Map<string, CacheWeChatMessageInput[]>();
  const contactArrays = [
    extractArrayOrNull(value.contacts, "contacts"),
    extractArrayOrNull(value.friends, "friends")
  ].filter((items): items is unknown[] => items !== null);

  for (const contactArray of contactArrays) {
    for (const contactValue of contactArray) {
      const contact = normalizeContact(contactValue, sourcePath);
      contactsByUsername.set(contact.username, contact);

      if (isRecord(contactValue) && Array.isArray(contactValue.messages)) {
        addMessages(
          messagesByContact,
          contact.username,
          contactValue.messages.map((messageValue) =>
            normalizeMessage(messageValue, sourcePath, contact.username)
          )
        );
      }
    }
  }

  if (isRecord(value.contact)) {
    const contact = normalizeContact(value.contact, sourcePath);
    contactsByUsername.set(contact.username, contact);
  }

  const conversations = extractArrayOrNull(value.conversations, "conversations");

  if (conversations) {
    conversations.forEach((conversationValue, index) => {
      const conversation = normalizeConversation(
        conversationValue,
        sourcePath,
        index
      );
      ensureContact(
        contactsByUsername,
        conversation.contactUsername,
        conversation.displayName,
        conversationValue
      );
      addMessages(messagesByContact, conversation.contactUsername, conversation.messages);
    });
  }

  const messages = extractArrayOrNull(value.messages, "messages");

  if (messages) {
    messages.forEach((messageValue, index) => {
      const normalized = normalizeTopLevelMessage(messageValue, sourcePath, index);
      ensureContact(
        contactsByUsername,
        normalized.contactUsername,
        normalized.contactDisplayName,
        messageValue
      );
      addMessages(messagesByContact, normalized.contactUsername, [
        normalized.message
      ]);
    });
  }

  const messageCount = [...messagesByContact.values()].reduce(
    (count, messages) => count + messages.length,
    0
  );

  if (contactsByUsername.size === 0 && messageCount === 0) {
    throw unsupported(sourcePath);
  }

  if (messageCount === 0) {
    throw parsingFailure(
      sourcePath,
      "manual import must contain at least one message."
    );
  }

  return {
    format: MANUAL_WECHAT_IMPORT_FORMAT,
    sourcePath,
    contacts: [...contactsByUsername.values()],
    messagesByContact: [...messagesByContact.entries()].map(
      ([contactUsername, contactMessages]) => ({
        contactUsername,
        messages: contactMessages
      })
    )
  };
}

function normalizeConversation(
  value: unknown,
  sourcePath: string,
  index: number
): {
  contactUsername: string;
  displayName: string | null;
  messages: CacheWeChatMessageInput[];
} {
  if (!isRecord(value)) {
    throw parsingFailure(
      sourcePath,
      `conversation ${index + 1} must be an object.`
    );
  }

  const contactUsername = stringField(
    value,
    "contactUsername",
    "contact_username",
    "username",
    "userName",
    "id"
  );

  if (!contactUsername) {
    throw parsingFailure(
      sourcePath,
      `conversation ${index + 1} is missing contactUsername.`
    );
  }

  if (!Array.isArray(value.messages)) {
    throw parsingFailure(
      sourcePath,
      `conversation ${index + 1} is missing a messages array.`
    );
  }

  return {
    contactUsername,
    displayName: stringField(
      value,
      "contactDisplayName",
      "contact_display_name",
      "displayName",
      "display_name",
      "display",
      "name"
    ),
    messages: value.messages.map((messageValue) =>
      normalizeMessage(messageValue, sourcePath, contactUsername)
    )
  };
}

function normalizeTopLevelMessage(
  value: unknown,
  sourcePath: string,
  index: number
): {
  contactUsername: string;
  contactDisplayName: string | null;
  message: CacheWeChatMessageInput;
} {
  if (!isRecord(value)) {
    throw parsingFailure(sourcePath, `message ${index + 1} must be an object.`);
  }

  const contactUsername = stringField(
    value,
    "contactUsername",
    "contact_username",
    "username",
    "userName"
  );

  if (!contactUsername) {
    throw parsingFailure(
      sourcePath,
      `message ${index + 1} is missing contactUsername.`
    );
  }

  return {
    contactUsername,
    contactDisplayName: stringField(
      value,
      "contactDisplayName",
      "contact_display_name",
      "displayName",
      "display_name"
    ),
    message: normalizeMessage(value, sourcePath, contactUsername)
  };
}

function normalizeContact(
  value: unknown,
  sourcePath: string
): CacheWeChatContactInput {
  if (!isRecord(value)) {
    throw parsingFailure(sourcePath, "contact must be an object.");
  }

  const username = stringField(
    value,
    "username",
    "userName",
    "id",
    "contactUsername",
    "contact_username"
  );

  if (!username) {
    throw parsingFailure(sourcePath, "contact is missing username.");
  }

  return {
    username,
    displayName:
      stringField(
        value,
        "displayName",
        "display_name",
        "display",
        "remark",
        "nickname",
        "name"
      ) ?? username,
    isGroup:
      booleanField(value, "isGroup", "is_group") ?? username.endsWith("@chatroom"),
    raw: stripEmbeddedMessages(value)
  };
}

function normalizeMessage(
  value: unknown,
  sourcePath: string,
  _contactUsername: string
): CacheWeChatMessageInput {
  if (!isRecord(value)) {
    throw parsingFailure(sourcePath, "message must be an object.");
  }

  const content = stringField(value, "content", "text", "message");

  if (content === null) {
    throw parsingFailure(sourcePath, "message is missing content.");
  }

  return {
    localId: stringOrNumberField(value, "localId", "local_id", "id"),
    timestamp: numberField(value, "timestamp", "createTime", "create_time"),
    timeText: stringField(value, "timeText", "time_text", "time", "createdAt", "created_at"),
    senderName:
      stringField(value, "senderName", "sender_name", "sender", "from") ?? "",
    content,
    messageType:
      stringField(value, "messageType", "message_type", "type", "msgType", "msg_type") ??
      "unknown",
    raw: value
  };
}

function ensureContact(
  contactsByUsername: Map<string, CacheWeChatContactInput>,
  username: string,
  displayName: string | null,
  raw: unknown
): void {
  if (contactsByUsername.has(username)) {
    return;
  }

  contactsByUsername.set(username, {
    username,
    displayName: displayName ?? username,
    isGroup: username.endsWith("@chatroom"),
    raw
  });
}

function addMessages(
  messagesByContact: Map<string, CacheWeChatMessageInput[]>,
  contactUsername: string,
  messages: CacheWeChatMessageInput[]
): void {
  const existing = messagesByContact.get(contactUsername) ?? [];
  existing.push(...messages);
  messagesByContact.set(contactUsername, existing);
}

function extractArray(
  value: unknown,
  label: string,
  sourcePath: string
): unknown[] {
  const array = extractArrayOrNull(value, label);

  if (!array) {
    throw unsupported(sourcePath);
  }

  return array;
}

function extractArrayOrNull(value: unknown, label: string): unknown[] | null {
  if (Array.isArray(value)) {
    return value;
  }

  if (isRecord(value) && Array.isArray(value[label])) {
    return value[label];
  }

  return null;
}

function isExplicitUnsupportedFormat(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }

  const normalized = value.trim().toLowerCase();

  if (!normalized || normalized === MANUAL_WECHAT_IMPORT_FORMAT) {
    return false;
  }

  return [
    "pywxdump",
    "wechatmsg",
    "wechatdataanalysis",
    "wechat-data-analysis"
  ].some((format) => normalized.includes(format));
}

function unsupportedDatabaseExport(sourcePath: string): ManualWeChatImportError {
  return new ManualWeChatImportError(
    "unsupported",
    "Manual import database exports from PyWxDump, WeChatMsg, and WeChatDataAnalysis are not supported yet. Export MindMirror WeChat JSON v1 or wx-cli-like JSON first.",
    sourcePath
  );
}

function unsupported(sourcePath: string): ManualWeChatImportError {
  return new ManualWeChatImportError(
    "unsupported",
    "Manual import format is not supported. Supported formats: MindMirror WeChat JSON v1 as a .json file, or a directory with contacts.json plus messages.json or conversations.json.",
    sourcePath
  );
}

function parsingFailure(
  sourcePath: string,
  message: string
): ManualWeChatImportError {
  return new ManualWeChatImportError(
    "failed",
    `Could not parse manual import JSON: ${message}`,
    sourcePath
  );
}

function stripEmbeddedMessages(
  value: Record<string, unknown>
): Record<string, unknown> {
  const copy = { ...value };
  delete copy.messages;
  return copy;
}

function isDatabaseExtension(extension: string): boolean {
  return [".db", ".sqlite", ".sqlite3"].includes(extension);
}

function stringField(
  record: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }

  return null;
}

function stringOrNumberField(
  record: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }

    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }

  return null;
}

function numberField(
  record: Record<string, unknown>,
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = Number(value);

      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }

  return null;
}

function booleanField(
  record: Record<string, unknown>,
  ...keys: string[]
): boolean | null {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "boolean") {
      return value;
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
