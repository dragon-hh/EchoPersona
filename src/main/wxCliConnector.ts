import { spawn } from "node:child_process";
import { join } from "node:path";

import type { ConnectorStepStatus } from "../shared/types";

export const WX_CLI_CONNECTOR_ID = "wx-cli" as const;

export interface NormalizedWxCliContact {
  username: string;
  displayName: string;
  isGroup: boolean;
  raw: unknown;
}

export interface NormalizedWxCliAvatar {
  username: string;
  available: boolean;
  mediaType: string | null;
  dataBase64: string | null;
  md5: string | null;
  updateTime: number | null;
  raw: unknown;
}

export interface NormalizedWxCliMessage {
  localId: string | null;
  timestamp: number | null;
  timeText: string | null;
  senderName: string;
  content: string;
  messageType: string;
  raw: unknown;
}

export interface WxCliCommandResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export type WxCliCommandRunner = (
  executablePath: string,
  args: string[],
  options: { timeoutMs: number }
) => Promise<WxCliCommandResult>;

export type WxCliDaemonStarter = (executablePath: string) => Promise<void>;

export interface WxCliDetectionResult {
  available: boolean;
  executablePath: string | null;
  version: string | null;
  message: string;
}

export interface WxCliOperationResult<T> {
  ok: boolean;
  status: Exclude<ConnectorStepStatus, "idle" | "running">;
  executablePath: string | null;
  version: string | null;
  message: string;
  data: T | null;
}

export interface WxCliDaemonWarmupReport {
  pid: number;
  started: boolean;
  elapsedMs: number;
  statusPolls: number;
}

export interface WxCliConnectorOptions {
  executablePath?: string;
  candidates?: string[];
  runner?: WxCliCommandRunner;
  daemonStarter?: WxCliDaemonStarter;
  daemonPollIntervalMs?: number;
  timeoutMs?: number;
}

export interface ReadWxCliContactsOptions {
  limit?: number;
  query?: string;
}

export interface ReadWxCliMessagesOptions {
  maxMessages?: number;
  pageSize?: number;
}

const DEFAULT_WX_CLI_CONTACT_LIMIT = 100_000;

export class WxCliWeChatConnectorAdapter {
  private readonly candidates: string[];
  private readonly runner: WxCliCommandRunner;
  private readonly daemonStarter: WxCliDaemonStarter;
  private readonly daemonPollIntervalMs: number;
  private readonly timeoutMs: number;

  constructor(options: WxCliConnectorOptions = {}) {
    this.candidates = getDefaultWxCliCandidates(
      options.executablePath,
      options.candidates
    );
    this.runner = options.runner ?? runWxCliProcess;
    this.daemonStarter = options.daemonStarter ?? startWxCliDaemonProcess;
    this.daemonPollIntervalMs = Math.max(0, options.daemonPollIntervalMs ?? 200);
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  async warmUpDaemon(): Promise<
    WxCliOperationResult<WxCliDaemonWarmupReport>
  > {
    const startedAt = Date.now();
    let statusPolls = 0;
    const detected = await this.detect();

    if (!detected.available || !detected.executablePath) {
      return unavailableResult(detected);
    }

    try {
      const initialStatus = await this.readDaemonStatus(detected.executablePath);
      statusPolls += 1;
      const initialPid = readWxCliDaemonPid(initialStatus);

      if (initialPid !== null) {
        return wxCliDaemonReadyResult(
          detected,
          initialPid,
          false,
          Date.now() - startedAt,
          statusPolls
        );
      }

      await this.daemonStarter(detected.executablePath);
      const deadline = Date.now() + this.timeoutMs;
      let latestStatus = initialStatus;

      do {
        if (this.daemonPollIntervalMs > 0) {
          await wait(this.daemonPollIntervalMs);
        }

        latestStatus = await this.readDaemonStatus(detected.executablePath);
        statusPolls += 1;
        const readyPid = readWxCliDaemonPid(latestStatus);

        if (readyPid !== null) {
          return wxCliDaemonReadyResult(
            detected,
            readyPid,
            true,
            Date.now() - startedAt,
            statusPolls
          );
        }
      } while (Date.now() < deadline);

      return failureResult(
        detected,
        normalizeWxCliFailure(
          `wx-daemon warm-up failed after ${Date.now() - startedAt}ms and ${statusPolls} status polls`,
          latestStatus
        )
      );
    } catch (error) {
      return failureResult(
        detected,
        normalizeWxCliFailure(
          `wx-daemon warm-up failed after ${Date.now() - startedAt}ms and ${statusPolls} status polls`,
          error
        )
      );
    }
  }

  async detect(): Promise<WxCliDetectionResult> {
    let lastMessage = "wx-cli was not found on PATH or configured probe paths.";

    for (const candidate of this.candidates) {
      try {
        const result = await this.runner(candidate, ["--version"], {
          timeoutMs: Math.min(this.timeoutMs, 5_000)
        });

        if (result.exitCode === 0) {
          const version = parseWxCliVersion(result.stdout || result.stderr);

          return {
            available: true,
            executablePath: candidate,
            version,
            message: version ? `Detected ${version}.` : "Detected wx-cli."
          };
        }

        lastMessage = normalizeWxCliFailure("wx-cli detection failed", result);
      } catch (error) {
        lastMessage = normalizeWxCliFailure("wx-cli detection failed", error);
      }
    }

    return {
      available: false,
      executablePath: null,
      version: null,
      message: lastMessage
    };
  }

  async initialize(): Promise<WxCliOperationResult<null>> {
    const detected = await this.detect();

    if (!detected.available || !detected.executablePath) {
      return unavailableResult(detected);
    }

    try {
      const result = await this.runner(detected.executablePath, ["init"], {
        timeoutMs: this.timeoutMs
      });

      if (result.exitCode !== 0) {
        return failureResult(detected, normalizeWxCliFailure("wx init failed", result));
      }

      return successResult(detected, null, firstNonEmptyLine(result.stdout) ?? "wx init completed.");
    } catch (error) {
      return failureResult(detected, normalizeWxCliFailure("wx init failed", error));
    }
  }

  async readContacts(
    options: ReadWxCliContactsOptions = {}
  ): Promise<WxCliOperationResult<NormalizedWxCliContact[]>> {
    const detected = await this.detect();

    if (!detected.available || !detected.executablePath) {
      return unavailableResult(detected);
    }

    const args = [
      "contacts",
      "--json",
      "--limit",
      String(options.limit ?? DEFAULT_WX_CLI_CONTACT_LIMIT)
    ];

    if (options.query && options.query.trim().length > 0) {
      args.push("--query", options.query.trim());
    }

    try {
      const result = await this.runner(detected.executablePath, args, {
        timeoutMs: this.timeoutMs
      });

      if (result.exitCode !== 0) {
        return failureResult(
          detected,
          normalizeWxCliFailure("wx contacts failed", result)
        );
      }

      const contacts = normalizeWxCliContacts(result.stdout);
      return successResult(
        detected,
        contacts,
        `Read ${contacts.length} WeChat contact${contacts.length === 1 ? "" : "s"}.`
      );
    } catch (error) {
      return failureResult(detected, normalizeWxCliFailure("wx contacts failed", error));
    }
  }

  async readAvatars(
    usernames: string[]
  ): Promise<WxCliOperationResult<NormalizedWxCliAvatar[]>> {
    const detected = await this.detect();

    if (!detected.available || !detected.executablePath) {
      return unavailableResult(detected);
    }

    const normalizedUsernames = uniqueNonEmptyStrings(usernames);
    if (normalizedUsernames.length === 0) {
      return successResult(detected, [], "No WeChat contacts requested for avatar sync.");
    }

    try {
      const result = await this.runner(
        detected.executablePath,
        ["avatars", "--json", ...normalizedUsernames],
        {
          timeoutMs: this.timeoutMs
        }
      );

      if (result.exitCode !== 0) {
        return failureResult(
          detected,
          normalizeWxCliFailure("wx avatars failed", result)
        );
      }

      const avatars = normalizeWxCliAvatars(result.stdout);
      return successResult(
        detected,
        avatars,
        `Read ${avatars.length} WeChat avatar${avatars.length === 1 ? "" : "s"}.`
      );
    } catch (error) {
      return failureResult(detected, normalizeWxCliFailure("wx avatars failed", error));
    }
  }

  async readMessages(
    contactUsername: string,
    options: ReadWxCliMessagesOptions = {}
  ): Promise<WxCliOperationResult<NormalizedWxCliMessage[]>> {
    const detected = await this.detect();

    if (!detected.available || !detected.executablePath) {
      return unavailableResult(detected);
    }

    const maxMessages = Math.max(
      1,
      options.maxMessages ?? Number.POSITIVE_INFINITY
    );
    const pageSize = Math.max(1, Math.min(options.pageSize ?? 500, maxMessages));
    const messages: NormalizedWxCliMessage[] = [];

    for (let offset = 0; messages.length < maxMessages; offset += pageSize) {
      const limit = Math.min(pageSize, maxMessages - messages.length);
      const args = [
        "history",
        contactUsername,
        "--json",
        "--limit",
        String(limit),
        "--offset",
        String(offset)
      ];

      try {
        const result = await this.runner(detected.executablePath, args, {
          timeoutMs: this.timeoutMs
        });

        if (result.exitCode !== 0) {
          if (isNoMessageHistoryResult(result)) {
            return successResult(
              detected,
              messages,
              "No WeChat messages found for this contact."
            );
          }

          return failureResult(
            detected,
            normalizeWxCliFailure("wx history failed", result)
          );
        }

        const page = normalizeWxCliMessages(result.stdout);
        messages.push(...page);

        if (page.length < limit) {
          break;
        }
      } catch (error) {
        return failureResult(detected, normalizeWxCliFailure("wx history failed", error));
      }
    }

    return successResult(
      detected,
      messages,
      `Read ${messages.length} WeChat message${messages.length === 1 ? "" : "s"}.`
    );
  }

  private readDaemonStatus(executablePath: string): Promise<WxCliCommandResult> {
    return this.runner(executablePath, ["daemon", "status"], {
      timeoutMs: Math.min(this.timeoutMs, 5_000)
    });
  }
}

export function getDefaultWxCliCandidates(
  configuredPath?: string,
  extraCandidates: string[] = []
): string[] {
  const candidates = [
    configuredPath,
    process.env.MINDMIRROR_WX_CLI_PATH,
    ...extraCandidates,
    "wx",
    "wx.exe",
    join(process.cwd(), "resources", process.platform === "win32" ? "wx.exe" : "wx"),
    join(
      process.resourcesPath ?? "",
      process.platform === "win32" ? "wx.exe" : "wx"
    )
  ].filter((candidate): candidate is string => Boolean(candidate));

  return [...new Set(candidates)];
}

export function normalizeWxCliContacts(stdout: string): NormalizedWxCliContact[] {
  const value = parseJsonOutput(stdout, "contacts");
  const contacts = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.contacts)
      ? value.contacts
      : null;

  if (!contacts) {
    throw new Error("wx contacts returned JSON without a contacts array.");
  }

  return contacts
    .map((contact) => normalizeWxCliContact(contact))
    .filter((contact): contact is NormalizedWxCliContact => contact !== null);
}

export function normalizeWxCliMessages(stdout: string): NormalizedWxCliMessage[] {
  const value = parseJsonOutput(stdout, "messages");
  const messages = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.messages)
      ? value.messages
      : null;

  if (!messages) {
    throw new Error("wx history returned JSON without a messages array.");
  }

  return messages
    .map((message) => normalizeWxCliMessage(message))
    .filter((message): message is NormalizedWxCliMessage => message !== null);
}

export function normalizeWxCliAvatars(stdout: string): NormalizedWxCliAvatar[] {
  const value = parseJsonOutput(stdout, "avatars");
  const avatars = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.avatars)
      ? value.avatars
      : null;

  if (!avatars) {
    throw new Error("wx avatars returned JSON without an avatars array.");
  }

  return avatars
    .map((avatar) => normalizeWxCliAvatar(avatar))
    .filter((avatar): avatar is NormalizedWxCliAvatar => avatar !== null);
}

export function normalizeWxCliFailure(prefix: string, error: unknown): string {
  if (isCommandResult(error)) {
    const output =
      firstNonEmptyLine(error.stderr) ??
      firstNonEmptyLine(error.stdout) ??
      error.signal ??
      "no output";
    return `${prefix} (exit ${error.exitCode ?? "unknown"}): ${output}`;
  }

  if (error instanceof Error) {
    return `${prefix}: ${error.message}`;
  }

  return `${prefix}: ${String(error)}`;
}

export function isNoMessageHistoryResult(result: WxCliCommandResult): boolean {
  const output = `${result.stderr}\n${result.stdout}`;

  return output.includes("找不到") && output.includes("消息记录");
}

export function runWxCliProcess(
  executablePath: string,
  args: string[],
  options: { timeoutMs: number }
): Promise<WxCliCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(executablePath, args, {
      windowsHide: true,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timeout: ReturnType<typeof setTimeout>;
    const finish = (callback: () => void): void => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      callback();
    };

    timeout = setTimeout(() => {
      timedOut = true;
      terminateWxCliProcess(child);
      finish(() => {
        reject(new Error(`wx-cli timed out after ${options.timeoutMs}ms.`));
      });
    }, options.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      finish(() => {
        reject(error);
      });
    });
    child.on("close", (exitCode, signal) => {
      if (timedOut) {
        finish(() => {
          reject(new Error(`wx-cli timed out after ${options.timeoutMs}ms.`));
        });
        return;
      }

      finish(() => {
        resolve({
          exitCode,
          signal,
          stdout,
          stderr
        });
      });
    });
  });
}

export function startWxCliDaemonProcess(
  executablePath: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(executablePath, [], {
      detached: true,
      env: {
        ...process.env,
        WX_DAEMON_MODE: "1"
      },
      windowsHide: true,
      stdio: "ignore"
    });

    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

function terminateWxCliProcess(child: ReturnType<typeof spawn>): void {
  if (process.platform === "win32" && child.pid) {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      windowsHide: true,
      stdio: "ignore"
    }).on("error", () => undefined);
    return;
  }

  child.kill("SIGKILL");
}

function readWxCliDaemonPid(result: WxCliCommandResult): number | null {
  if (result.exitCode !== 0) {
    return null;
  }

  const output = `${result.stdout}\n${result.stderr}`;

  if (output.includes("未运行")) {
    return null;
  }

  const match = /wx-daemon.*(?:运行中|is running).*PID\s*[=:]?\s*\(?(\d+)/i.exec(
    output
  );
  const pid = match?.[1] ? Number(match[1]) : Number.NaN;
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

function wait(durationMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}

function wxCliDaemonReadyResult(
  detected: WxCliDetectionResult,
  pid: number,
  started: boolean,
  elapsedMs: number,
  statusPolls: number
): WxCliOperationResult<WxCliDaemonWarmupReport> {
  const report: WxCliDaemonWarmupReport = {
    pid,
    started,
    elapsedMs,
    statusPolls
  };

  return successResult(
    detected,
    report,
    `wx-daemon is ready (pid=${pid}, started=${started}, elapsedMs=${elapsedMs}, statusPolls=${statusPolls}).`
  );
}

function normalizeWxCliContact(contact: unknown): NormalizedWxCliContact | null {
  if (!isRecord(contact)) {
    return null;
  }

  const username = stringField(contact, "username", "userName", "id");

  if (!username) {
    return null;
  }

  const displayName =
    stringField(contact, "display", "display_name", "displayName", "remark", "nickname") ??
    username;

  return {
    username,
    displayName,
    isGroup:
      booleanField(contact, "is_group", "isGroup") ??
      username.endsWith("@chatroom"),
    raw: contact
  };
}

function normalizeWxCliMessage(message: unknown): NormalizedWxCliMessage | null {
  if (!isRecord(message)) {
    return null;
  }

  const content = stringField(message, "content", "text", "message");

  if (content === null) {
    return null;
  }

  return {
    localId: stringOrNumberField(message, "local_id", "localId", "id"),
    timestamp: numberField(message, "timestamp", "create_time", "createTime"),
    timeText: stringField(message, "time", "timeText", "created_at", "createdAt"),
    senderName: stringField(message, "sender", "senderName", "from") ?? "",
    content,
    messageType: stringField(message, "type", "messageType", "msg_type", "msgType") ?? "unknown",
    raw: message
  };
}

function normalizeWxCliAvatar(avatar: unknown): NormalizedWxCliAvatar | null {
  if (!isRecord(avatar)) {
    return null;
  }

  const username = stringField(avatar, "username", "userName", "id");

  if (!username) {
    return null;
  }

  const available = booleanField(avatar, "available") ?? false;
  const dataBase64 = stringField(avatar, "data_base64", "dataBase64");

  if (available && !dataBase64) {
    throw new Error(
      `wx avatars returned an available avatar without data_base64 for ${username}.`
    );
  }

  return {
    username,
    available,
    mediaType: stringField(avatar, "media_type", "mediaType"),
    dataBase64,
    md5: stringField(avatar, "md5"),
    updateTime: numberField(avatar, "update_time", "updateTime"),
    raw: avatar
  };
}

function parseJsonOutput(stdout: string, label: string): unknown {
  const trimmed = stdout.trim();

  if (!trimmed) {
    throw new Error(`wx ${label} returned empty output.`);
  }

  try {
    return JSON.parse(trimmed) as unknown;
  } catch (error) {
    throw new Error(`wx ${label} returned invalid JSON: ${getErrorMessage(error)}`);
  }
}

function uniqueNonEmptyStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const value of values) {
    const trimmed = value.trim();

    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    unique.push(trimmed);
  }

  return unique;
}

function unavailableResult<T>(
  detected: WxCliDetectionResult
): WxCliOperationResult<T> {
  return {
    ok: false,
    status: "unavailable",
    executablePath: detected.executablePath,
    version: detected.version,
    message: detected.message,
    data: null
  };
}

function failureResult<T>(
  detected: WxCliDetectionResult,
  message: string
): WxCliOperationResult<T> {
  return {
    ok: false,
    status: "failed",
    executablePath: detected.executablePath,
    version: detected.version,
    message,
    data: null
  };
}

function successResult<T>(
  detected: WxCliDetectionResult,
  data: T,
  message: string
): WxCliOperationResult<T> {
  return {
    ok: true,
    status: "succeeded",
    executablePath: detected.executablePath,
    version: detected.version,
    message,
    data
  };
}

function parseWxCliVersion(output: string): string | null {
  return firstNonEmptyLine(output) ?? null;
}

function firstNonEmptyLine(value: string): string | null {
  return (
    value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? null
  );
}

function isCommandResult(value: unknown): value is WxCliCommandResult {
  return (
    isRecord(value) &&
    "stdout" in value &&
    "stderr" in value &&
    typeof value.stdout === "string" &&
    typeof value.stderr === "string"
  );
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
