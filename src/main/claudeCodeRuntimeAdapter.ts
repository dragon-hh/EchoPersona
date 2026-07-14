import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { extname } from "node:path";

import type {
  RuntimeInvocation,
  RuntimeInvocationResult,
  RuntimeStatus
} from "../shared/types";
import {
  buildRuntimePrompt,
  firstNonEmptyLine,
  getErrorMessage,
  processFailureMessage,
  readRuntimeResponse,
  type ProcessResult,
  type RuntimeInvokeOptions,
  type RuntimeInvocationObserver,
  type RuntimeAdapter
} from "./runtimeAdapter";

export interface ClaudeCodeRuntimeAdapterOptions {
  command?: string;
  baseArgs?: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  useShell?: boolean;
}

const CLAUDE_CODE_PERMISSION_ARGUMENTS = [
  "--dangerously-skip-permissions"
] as const;

export class ClaudeCodeRuntimeAdapter implements RuntimeAdapter {
  private readonly command: string;
  private readonly baseArgs: string[];
  private readonly cwd: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly timeoutMs: number;
  private readonly useShell: boolean;

  constructor(options: ClaudeCodeRuntimeAdapterOptions) {
    this.command =
      options.command ?? process.env.MINDMIRROR_CLAUDE_CODE_COMMAND ?? "claude";
    this.baseArgs = options.baseArgs ?? [];
    this.cwd = options.cwd;
    this.env = {
      ...process.env,
      ...options.env
    };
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
          runtime: "claude-code",
          available: true,
          command: this.command,
          checkedAt,
          version: version ?? null,
          error: null
        };
      }

      return {
        runtime: "claude-code",
        available: false,
        command: this.command,
        checkedAt,
        version: version ?? null,
        error: processFailureMessage("Claude Code runtime is not available", result)
      };
    } catch (error) {
      return {
        runtime: "claude-code",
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
    if (invocation.runtime !== "claude-code") {
      throw new Error(`Unsupported runtime: ${invocation.runtime}`);
    }

    observer?.({
      type: "started",
      runtime: "claude-code",
      invocationKind: invocation.invocationKind,
      permissionPolicy: "danger-full-access",
      permissionArguments: [...CLAUDE_CODE_PERMISSION_ARGUMENTS]
    });

    const prompt = buildClaudeCodePrompt(invocation);
    const processOptions: {
      input: string;
      signal?: AbortSignal;
      timeoutMs: number | null;
    } = {
      input: prompt,
      timeoutMs: options.timeoutMs ?? null
    };

    if (options.signal) {
      processOptions.signal = options.signal;
    }

    const result = await this.runProcess(
      this.buildInvocationArgs(),
      processOptions
    );

    if (result.exitCode !== 0) {
      throw new Error(processFailureMessage("Claude Code runtime failed", result));
    }

    const content = await readRuntimeResponse("Claude Code", null, result);
    observer?.({
      type: "content",
      runtime: "claude-code",
      content,
      mode: "replace"
    });

    return {
      runtime: "claude-code",
      content
    };
  }

  private buildInvocationArgs(): string[] {
    return [
      ...this.baseArgs,
      ...CLAUDE_CODE_PERMISSION_ARGUMENTS,
      "--print",
      "--output-format",
      "text"
    ];
  }

  private runProcess(
    args: string[],
    options: { input?: string; timeoutMs?: number | null; signal?: AbortSignal } = {}
  ): Promise<ProcessResult> {
    return new Promise((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(new Error("Claude Code runtime invocation cancelled."));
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

        if (cancelled) {
          reject(new Error("Claude Code runtime invocation cancelled."));
          return;
        }

        if (timedOut) {
          reject(
            new Error(
              `Claude Code runtime timed out after ${timeoutMs ?? this.timeoutMs}ms.`
            )
          );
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

export function buildClaudeCodePrompt(invocation: RuntimeInvocation): string {
  return buildRuntimePrompt(invocation, "Claude Code");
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
