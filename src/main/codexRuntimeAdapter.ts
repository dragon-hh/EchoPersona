import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { extname, isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";

import type {
  RuntimeInvocation,
  RuntimeInvocationResult,
  RuntimeStatus
} from "../shared/types";
import { parseSkillFrontmatter } from "./builtInPersonaCatalog";
import {
  firstNonEmptyLine,
  getErrorMessage,
  processFailureMessage,
  readRuntimeResponse,
  type ProcessResult,
  type RuntimeInvokeOptions,
  type RuntimeInvocationObserver,
  type RuntimeAdapter
} from "./runtimeAdapter";

export type { RuntimeAdapter } from "./runtimeAdapter";

export interface CodexRuntimeAdapterOptions {
  command?: string;
  baseArgs?: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  outputDirectory?: string;
  timeoutMs?: number;
  useShell?: boolean;
}

const CODEX_PERMISSION_ARGUMENTS = [
  "--sandbox",
  "danger-full-access"
] as const;

export class CodexRuntimeAdapter implements RuntimeAdapter {
  private readonly command: string;
  private readonly baseArgs: string[];
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly outputDirectory: string;
  private readonly timeoutMs: number;
  private readonly useShell: boolean;

  constructor(options: CodexRuntimeAdapterOptions) {
    this.command = options.command ?? process.env.MINDMIRROR_CODEX_COMMAND ?? "codex";
    this.baseArgs = options.baseArgs ?? [];
    this.cwd = options.cwd;
    this.env = {
      ...process.env,
      ...options.env
    };
    this.outputDirectory = options.outputDirectory ?? tmpdir();
    this.timeoutMs =
      options.timeoutMs ??
      readPositiveTimeout(process.env.MINDMIRROR_RUNTIME_TIMEOUT_MS, 120_000);
    this.useShell = options.useShell ?? shouldUseShellForCommand(this.command);
  }

  async getStatus(): Promise<RuntimeStatus> {
    const checkedAt = new Date().toISOString();

    try {
      const result = await this.runProcess([...this.baseArgs, "--version"], {
        timeoutMs: 5_000
      });
      const version = firstNonEmptyLine(result.stdout) ?? firstNonEmptyLine(result.stderr);

      if (result.exitCode === 0) {
        return {
          runtime: "codex",
          available: true,
          command: this.command,
          checkedAt,
          version: version ?? null,
          error: null
        };
      }

      return {
        runtime: "codex",
        available: false,
        command: this.command,
        checkedAt,
        version: version ?? null,
        error: processFailureMessage("Codex runtime is not available", result)
      };
    } catch (error) {
      return {
        runtime: "codex",
        available: false,
        command: this.command,
        checkedAt,
        version: null,
        error: getErrorMessage(error)
      };
    }
  }

  async invoke(
    invocation: RuntimeInvocation,
    observer?: RuntimeInvocationObserver,
    options: RuntimeInvokeOptions = {}
  ): Promise<RuntimeInvocationResult> {
    if (invocation.runtime !== "codex") {
      throw new Error(`Unsupported runtime: ${invocation.runtime}`);
    }

    const outputPath = await this.createOutputPath();
    const prompt = await buildCodexPrompt(invocation);
    const streamState: CodexStreamState = {
      sessionId: invocation.sessionId ?? null,
      content: "",
      agentMessageOrder: [],
      agentMessages: new Map(),
      activeAgentMessageId: null,
      anonymousAgentMessageIndex: 0,
      protocolError: null
    };
    observer?.({
      type: "started",
      runtime: "codex",
      invocationKind: invocation.invocationKind,
      permissionPolicy: "danger-full-access",
      permissionArguments: [...CODEX_PERMISSION_ARGUMENTS]
    });

    try {
      const processOptions: {
        input: string;
        onStdoutLine: (line: string) => void;
        signal?: AbortSignal;
        timeoutMs: number | null;
      } = {
        input: prompt,
        onStdoutLine: (line) =>
          handleCodexJsonLine(line, streamState, observer),
        timeoutMs: options.timeoutMs ?? null
      };

      if (options.signal) {
        processOptions.signal = options.signal;
      }

      const result = await this.runProcess(
        this.buildInvocationArgs(invocation, outputPath),
        processOptions
      );

      if (result.exitCode !== 0) {
        throw new Error(processFailureMessage("Codex runtime failed", result));
      }

      if (streamState.protocolError) {
        throw streamState.protocolError;
      }

      const finalOutput = await readCodexFinalOutput(outputPath);

      if (finalOutput) {
        reconcileCodexFinalOutput(streamState, finalOutput, observer);
      }

      const content =
        streamState.content.trim() ||
        (await readRuntimeResponse("Codex", outputPath, result));

      const invocationResult: RuntimeInvocationResult = {
        runtime: "codex",
        content
      };

      if (streamState.sessionId) {
        invocationResult.sessionId = streamState.sessionId;
      }

      return invocationResult;
    } finally {
      await rm(outputPath, { force: true }).catch(() => undefined);
    }
  }

  private buildInvocationArgs(
    invocation: RuntimeInvocation,
    outputPath: string
  ): string[] {
    const base = [
      ...this.baseArgs,
      "--ask-for-approval",
      "never",
      "--cd",
      this.cwd,
      ...CODEX_PERMISSION_ARGUMENTS,
      "exec"
    ];

    if (invocation.sessionId) {
      return [
        ...base,
        "resume",
        "--skip-git-repo-check",
        "--json",
        "--output-last-message",
        outputPath,
        invocation.sessionId,
        "-"
      ];
    }

    return [
      ...base,
      "--skip-git-repo-check",
      "--json",
      "--output-last-message",
      outputPath,
      "-"
    ];
  }

  private async createOutputPath(): Promise<string> {
    await mkdir(this.outputDirectory, { recursive: true });
    return join(this.outputDirectory, `mindmirror-codex-${randomUUID()}.txt`);
  }

  private runProcess(
    args: string[],
    options: {
      input?: string;
      onStdoutLine?: (line: string) => void;
      timeoutMs?: number | null;
      signal?: AbortSignal;
    } = {}
  ): Promise<ProcessResult> {
    return new Promise((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new Error("Codex runtime invocation cancelled."));
        return;
      }

      const child = spawn(this.command, args, {
        cwd: this.cwd,
        env: this.env,
        shell: this.useShell,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"]
      });
      let stdout = "";
      let stdoutLineBuffer = "";
      let stderr = "";
      let timedOut = false;
      let cancelled = false;

      const timeoutMs = options.timeoutMs ?? null;
      const timeout =
        timeoutMs === null
          ? null
          : setTimeout(() => {
              timedOut = true;
              killProcessTree(child);
            }, timeoutMs);
      const abortHandler = (): void => {
        cancelled = true;
        killProcessTree(child);
      };
      options.signal?.addEventListener("abort", abortHandler, { once: true });

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
        stdoutLineBuffer += chunk;

        for (;;) {
          const newlineIndex = stdoutLineBuffer.indexOf("\n");

          if (newlineIndex === -1) {
            break;
          }

          const line = stdoutLineBuffer.slice(0, newlineIndex).trimEnd();
          stdoutLineBuffer = stdoutLineBuffer.slice(newlineIndex + 1);
          options.onStdoutLine?.(line);
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.stdin.on("error", () => undefined);
      child.on("error", (error) => {
        if (timeout) {
          clearTimeout(timeout);
        }
        options.signal?.removeEventListener("abort", abortHandler);
        reject(error);
      });
      child.on("close", (exitCode, signal) => {
        if (timeout) {
          clearTimeout(timeout);
        }
        options.signal?.removeEventListener("abort", abortHandler);

        const remainingStdoutLine = stdoutLineBuffer.trim();

        if (remainingStdoutLine.length > 0) {
          options.onStdoutLine?.(remainingStdoutLine);
        }

        if (cancelled) {
          reject(new Error("Codex runtime invocation cancelled."));
          return;
        }

        if (timedOut) {
          reject(new Error(`Codex runtime timed out after ${timeoutMs ?? this.timeoutMs}ms.`));
          return;
        }

        resolve({
          exitCode,
          signal,
          stdout,
          stderr
        });
      });

      child.stdin.end(options.input ?? "");
    });
  }
}

export async function buildCodexPrompt(
  invocation: RuntimeInvocation
): Promise<string> {
  const userMessage = invocation.userMessage.trim();
  const attachmentSection = invocation.attachments?.length
    ? [
        "附件路径：",
        ...invocation.attachments.map(
          (attachment) => `- [${attachment.name}](${attachment.path})`
        )
      ].join("\n")
    : "";
  const taskBody = [userMessage, attachmentSection]
    .filter((section) => section.length > 0)
    .join("\n\n");
  const skillPath = invocation.personaSkillPath.trim();

  if (!skillPath) {
    return taskBody;
  }

  if (!isAbsolute(skillPath)) {
    throw new Error(`Codex Skill path must be absolute: ${skillPath}`);
  }

  const skillMarkdown = await readFile(skillPath, "utf8");
  const skillInvocationName = parseSkillFrontmatter(skillMarkdown).name;

  if (!skillInvocationName) {
    throw new Error(
      `Codex Skill is missing its frontmatter name: ${skillPath}`
    );
  }

  const skillReference = `[$${skillInvocationName}](${skillPath})`;

  if (taskBody.startsWith(skillReference)) {
    return taskBody;
  }

  return taskBody ? `${skillReference} ${taskBody}` : skillReference;
}

interface CodexStreamState {
  sessionId: string | null;
  content: string;
  agentMessageOrder: string[];
  agentMessages: Map<string, string>;
  activeAgentMessageId: string | null;
  anonymousAgentMessageIndex: number;
  protocolError: Error | null;
}

interface CodexJsonEvent {
  type?: unknown;
  thread_id?: unknown;
  item?: {
    id?: unknown;
    type?: unknown;
    text?: unknown;
  };
  item_id?: unknown;
  delta?: unknown;
}

function handleCodexJsonLine(
  line: string,
  state: CodexStreamState,
  observer?: RuntimeInvocationObserver
): void {
  const trimmed = line.trim();

  if (!trimmed.startsWith("{")) {
    return;
  }

  let event: CodexJsonEvent;

  try {
    event = JSON.parse(trimmed) as CodexJsonEvent;
  } catch {
    return;
  }

  if (event.type === "thread.started" && typeof event.thread_id === "string") {
    state.sessionId = event.thread_id;
    observer?.({
      type: "session",
      runtime: "codex",
      sessionId: event.thread_id
    });
    return;
  }

  if (
    event.type === "item.started" &&
    event.item?.type === "agent_message" &&
    typeof event.item.id === "string"
  ) {
    state.activeAgentMessageId = event.item.id;
    return;
  }

  if (
    event.type === "item.completed" &&
    event.item?.type === "agent_message" &&
    typeof event.item.text === "string"
  ) {
    const itemId = readCompletedAgentMessageId(event.item.id, state);
    updateCodexAgentMessage(state, itemId, event.item.text, observer);

    if (state.activeAgentMessageId === itemId) {
      state.activeAgentMessageId = null;
    }

    return;
  }

  if (
    (event.type === "item.delta" || event.type === "agent_message.delta") &&
    typeof event.delta === "string"
  ) {
    const itemId = readDeltaAgentMessageId(event, state);

    if (!itemId) {
      return;
    }

    const currentItemContent = state.agentMessages.get(itemId) ?? "";
    updateCodexAgentMessage(
      state,
      itemId,
      `${currentItemContent}${event.delta}`,
      observer
    );
  }
}

function readDeltaAgentMessageId(
  event: CodexJsonEvent,
  state: CodexStreamState
): string | null {
  if (typeof event.item_id === "string" && event.item_id.length > 0) {
    state.activeAgentMessageId = event.item_id;
    return event.item_id;
  }

  if (state.activeAgentMessageId) {
    return state.activeAgentMessageId;
  }

  state.protocolError ??= new Error(
    `Codex stream protocol error: ${String(event.type)} is missing item identity.`
  );
  return null;
}

function readCompletedAgentMessageId(
  value: unknown,
  state: CodexStreamState
): string {
  if (typeof value === "string" && value.length > 0) {
    state.activeAgentMessageId = value;
    return value;
  }

  if (state.activeAgentMessageId) {
    return state.activeAgentMessageId;
  }

  state.anonymousAgentMessageIndex += 1;
  const itemId = `anonymous-agent-message:${state.anonymousAgentMessageIndex}`;
  state.activeAgentMessageId = itemId;
  return itemId;
}

function updateCodexAgentMessage(
  state: CodexStreamState,
  itemId: string,
  itemContent: string,
  observer?: RuntimeInvocationObserver
): void {
  const previousContent = state.content;

  if (!state.agentMessages.has(itemId)) {
    state.agentMessageOrder.push(itemId);
  }

  state.agentMessages.set(itemId, itemContent);
  state.content = state.agentMessageOrder
    .map((id) => state.agentMessages.get(id) ?? "")
    .filter((content) => content.length > 0)
    .join("\n\n");

  if (state.content === previousContent) {
    return;
  }

  const canAppend =
    previousContent.length > 0 && state.content.startsWith(previousContent);
  observer?.({
    type: "content",
    runtime: "codex",
    content: canAppend
      ? state.content.slice(previousContent.length)
      : state.content,
    mode: canAppend ? "append" : "replace"
  });
}

function reconcileCodexFinalOutput(
  state: CodexStreamState,
  finalOutput: string,
  observer?: RuntimeInvocationObserver
): void {
  if (state.content === finalOutput) {
    return;
  }

  state.content = finalOutput;
  observer?.({
    type: "content",
    runtime: "codex",
    content: finalOutput,
    mode: "replace"
  });
}

async function readCodexFinalOutput(outputPath: string): Promise<string | null> {
  try {
    return (await readFile(outputPath, "utf8")).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

function shouldUseShellForCommand(command: string): boolean {
  if (process.platform !== "win32") {
    return false;
  }

  const trimmed = command.trim();
  const hasPathSeparator = /[\\/]/.test(trimmed);
  const extension = extname(trimmed).toLowerCase();

  return !(hasPathSeparator && extension === ".exe");
}

function killProcessTree(child: ChildProcessWithoutNullStreams): void {
  if (process.platform === "win32" && child.pid) {
    const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
      windowsHide: true,
      stdio: "ignore"
    });
    killer.on("error", () => {
      child.kill();
    });
    return;
  }

  child.kill();
}

function readPositiveTimeout(value: string | undefined, fallback: number): number {
  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
