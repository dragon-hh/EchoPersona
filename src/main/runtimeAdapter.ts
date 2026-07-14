import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

import type {
  RuntimeInvocation,
  RuntimeInvocationResult,
  RuntimeStreamEvent,
  RuntimeStatus
} from "../shared/types";

export type RuntimeInvocationObserver = (event: RuntimeStreamEvent) => void;

export interface RuntimeInvokeOptions {
  signal?: AbortSignal;
  timeoutMs?: number | null;
}

export interface RuntimeAdapter {
  getStatus(): Promise<RuntimeStatus>;
  invoke(
    invocation: RuntimeInvocation,
    observer?: RuntimeInvocationObserver,
    options?: RuntimeInvokeOptions
  ): Promise<RuntimeInvocationResult>;
}

export interface ProcessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export function buildRuntimePrompt(
  invocation: RuntimeInvocation,
  runtimeDisplayName: string
): string {
  const invocationKind = invocation.invocationKind;
  const instructions = invocationKind === "analysis"
    ? [
        `You are MindMirror's local ${runtimeDisplayName} runtime for one cached WeChat chat-record analysis task.`,
        "If personaSkillPath is non-empty, load and follow that Analysis Skill. If personaSkillPath is empty, follow userMessage as the analysis instruction.",
        "Use only the supplied Analysis Source Package paths, metadata, and chat records. Return the analysis result text only.",
        "Do not fabricate evidence, hidden intent, certainty, or unavailable chat content."
      ]
    : invocationKind === "artifact-task"
    ? [
        `You are MindMirror's local ${runtimeDisplayName} runtime for one long-running in-app task.`,
        "Load and follow the task Skill from personaSkillPath. MindMirror supplies the skill path, task context, and userMessage.",
        "Execute the requested local file work. Return concise progress and final status text; the app will verify file artifacts separately."
      ]
    : [
        `You are MindMirror's local ${runtimeDisplayName} runtime for one in-app chat turn.`,
        "Load and apply the Persona Skill from personaSkillPath. MindMirror supplies the skill path and chat context only.",
        "Respond to userMessage as that Persona Skill. Return only the assistant reply text."
      ];
  const payload = {
    runtime: invocation.runtime,
    invocationKind,
    personaId: invocation.personaId,
    personaSkillPath: invocation.personaSkillPath,
    conversation: {
      id: invocation.conversationId,
      title: invocation.conversationTitle
    },
    context: invocation.context.map((message) => ({
      role: message.role,
      content: message.content,
      attachments: message.attachments ?? [],
      createdAt: message.createdAt
    })),
    attachments: invocation.attachments ?? [],
    userMessage: invocation.userMessage
  };

  return [
    ...instructions,
    "",
    "<runtime_invocation>",
    JSON.stringify(payload, null, 2),
    "</runtime_invocation>"
  ].join("\n");
}

export async function readRuntimeResponse(
  runtimeDisplayName: string,
  outputPath: string | null,
  result: ProcessResult
): Promise<string> {
  const fileOutput =
    outputPath && existsSync(outputPath)
      ? (await readFile(outputPath, "utf8")).trim()
      : "";
  const content = fileOutput || result.stdout.trim();

  if (!content) {
    throw new Error(`${runtimeDisplayName} runtime returned no response.`);
  }

  return content;
}

export function processFailureMessage(
  prefix: string,
  result: ProcessResult
): string {
  const output =
    result.stderr.trim() || result.stdout.trim() || result.signal || "no output";
  return `${prefix} (exit ${result.exitCode ?? "unknown"}): ${output}`;
}

export function firstNonEmptyLine(value: string): string | undefined {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
