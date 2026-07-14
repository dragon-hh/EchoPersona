import type {
  AnalysisRunSummary,
  AnalysisSkillSummary,
  AnalysisTarget,
  AppDataDirectories,
  DeleteAnalysisRunResult,
  RuntimeChatMessage,
  RuntimeStreamEvent,
  RuntimeKind,
  StartChatAnalysisRequest
} from "../shared/types";
import type { CacheStore } from "./cacheStore";
import type { RuntimeAdapter } from "./runtimeAdapter";
import {
  buildAnalysisSourcePackage,
  summarizeAnalysisSourcePackage
} from "./analysisSourcePackageBuilder";
import {
  getAnalysisSkillById,
  type AnalysisSkillCatalogOptions
} from "./analysisSkillCatalog";
import { getErrorMessage } from "./runtimeAdapter";

export interface ChatAnalysisRunnerOptions {
  store: CacheStore;
  appData: AppDataDirectories;
  runtimeAdapters: Record<RuntimeKind, RuntimeAdapter>;
  analysisSkillCatalog: AnalysisSkillCatalogOptions;
}

export type AnalysisRunObserver = (
  run: AnalysisRunSummary,
  event?: RuntimeStreamEvent
) => void;

export class ChatAnalysisRunner {
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly activeObservers = new Map<string, AnalysisRunObserver>();
  private closed = false;

  constructor(private readonly options: ChatAnalysisRunnerOptions) {}

  startChatAnalysis(
    request: StartChatAnalysisRequest,
    observer?: AnalysisRunObserver
  ): AnalysisRunSummary {
    const runtimeAdapter = this.options.runtimeAdapters[request.runtime];

    if (!runtimeAdapter) {
      throw new Error(`Unsupported runtime: ${request.runtime}`);
    }

    const skill = request.analysisSkillId
      ? getAnalysisSkillById(
          this.options.analysisSkillCatalog,
          request.analysisSkillId
        )
      : null;

    if (request.analysisSkillId && !skill) {
      throw new Error(`Analysis skill not found: ${request.analysisSkillId}`);
    }

    const freeInstruction = normalizeOptionalText(request.freeInstruction);

    if (!skill && !freeInstruction) {
      throw new Error("Free analysis requires an instruction.");
    }

    const targets = resolveAnalysisTargets(this.options.store, request.targetUsernames);
    const now = new Date().toISOString();
    const run = this.options.store.saveAnalysisRun({
      id: `analysis-run:${cryptoRandomId()}`,
      runtime: request.runtime,
      status: "running",
      targets,
      analysisSkillId: skill?.id ?? null,
      analysisSkillName: skill?.displayName ?? null,
      analysisSkillSource: skill?.source ?? null,
      analysisSkillPath: skill?.skillPath ?? null,
      freeInstruction,
      sourcePackageId: null,
      sourcePackageDirectory: null,
      sourceMessageCount: 0,
      sourceSummary: null,
      resultText: null,
      errorMessage: null,
      runtimeSessionId: null,
      startedAt: now,
      completedAt: null,
      updatedAt: now
    });

    if (observer) {
      this.activeObservers.set(run.id, observer);
    }

    void this.runAnalysis(run, skill, runtimeAdapter, observer);

    return run;
  }

  cancelChatAnalysis(runId: string): AnalysisRunSummary {
    const existing = this.options.store.getAnalysisRun(runId);

    if (!existing) {
      throw new Error(`Analysis run not found: ${runId}`);
    }

    this.activeControllers.get(runId)?.abort();

    if (existing.status !== "running") {
      return existing;
    }

    const completedAt = new Date().toISOString();
    const cancelled = this.options.store.saveAnalysisRun({
      ...existing,
      status: "cancelled",
      errorMessage: "用户取消分析任务。",
      completedAt,
      updatedAt: completedAt
    });
    this.activeObservers.get(runId)?.(cancelled);

    return cancelled;
  }

  deleteAnalysisRun(runId: string): DeleteAnalysisRunResult {
    const existing = this.options.store.getAnalysisRun(runId);

    if (!existing) {
      throw new Error(`Analysis run not found: ${runId}`);
    }

    if (existing.status === "running" || this.activeControllers.has(runId)) {
      throw new Error(
        "分析任务仍在运行或取消收尾中，请先取消并等待它停止后再删除。"
      );
    }

    const deleted = this.options.store.deleteAnalysisRun(runId);

    if (!deleted) {
      throw new Error(`Failed to delete analysis run: ${runId}`);
    }

    return {
      deletedRunId: runId,
      runs: this.options.store.listAnalysisRuns()
    };
  }

  close(): void {
    this.closed = true;

    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();
    this.activeObservers.clear();
  }

  private async runAnalysis(
    initialRun: AnalysisRunSummary,
    skill: AnalysisSkillSummary | null,
    runtimeAdapter: RuntimeAdapter,
    observer?: AnalysisRunObserver
  ): Promise<void> {
    if (this.closed) {
      if (this.activeObservers.get(initialRun.id) === observer) {
        this.activeObservers.delete(initialRun.id);
      }
      return;
    }

    const controller = new AbortController();
    this.activeControllers.set(initialRun.id, controller);
    let currentRun = initialRun;
    let observedSessionId = initialRun.runtimeSessionId ?? null;

    try {
      const sourcePackage = await buildAnalysisSourcePackage({
        store: this.options.store,
        outputRoot: this.options.appData.analysisSourcePackages,
        targetUsernames: initialRun.targets.map((target) => target.username)
      });
      const sourceSummary = summarizeAnalysisSourcePackage(sourcePackage.metadata);

      assertNotCancelled(controller.signal);
      assertStoredRunNotCancelled(
        this.options.store.getAnalysisRun(initialRun.id)
      );

      currentRun = this.saveRun(
        {
          ...currentRun,
          sourcePackageId: sourcePackage.packageId,
          sourcePackageDirectory: sourcePackage.directory,
          sourceMessageCount: sourcePackage.metadata.messageCount,
          sourceSummary,
          updatedAt: new Date().toISOString()
        },
        observer
      );

      const result = await runtimeAdapter.invoke(
        {
          runtime: currentRun.runtime,
          invocationKind: "analysis",
          personaId: skill ? `analysis-skill:${skill.id}` : "analysis:free",
          personaSkillPath: skill?.skillPath ?? "",
          conversationId: `analysis:${currentRun.id}`,
          conversationTitle: `Chat Analysis: ${formatTargetNames(currentRun.targets)}`,
          userMessage: buildAnalysisUserMessage(currentRun, sourcePackage, skill),
          context: buildAnalysisContext(sourcePackage, skill)
        },
        (event) => {
          if (event.type === "session") {
            observedSessionId = event.sessionId;
            currentRun = this.saveRun(
              {
                ...currentRun,
                runtimeSessionId: event.sessionId,
                updatedAt: new Date().toISOString()
              },
              observer,
              event
            );
          }

          if (event.type === "content") {
            const resultText =
              event.mode === "append"
                ? `${currentRun.resultText ?? ""}${event.content}`
                : event.content;
            currentRun = this.saveRun(
              {
                ...currentRun,
                resultText,
                updatedAt: new Date().toISOString()
              },
              observer,
              event
            );
          }
        },
        {
          signal: controller.signal,
          timeoutMs: null
        }
      );

      observedSessionId = result.sessionId ?? observedSessionId;
      assertNotCancelled(controller.signal);
      assertStoredRunNotCancelled(
        this.options.store.getAnalysisRun(initialRun.id)
      );

      const completedAt = new Date().toISOString();
      this.saveRun(
        {
          ...currentRun,
          status: "completed",
          resultText: result.content,
          errorMessage: null,
          runtimeSessionId: observedSessionId,
          completedAt,
          updatedAt: completedAt
        },
        observer,
        {
          type: "completed",
          runtime: currentRun.runtime,
          content: result.content,
          sessionId: observedSessionId
        }
      );
    } catch (error) {
      const completedAt = new Date().toISOString();
      const cancelled = isCancellationError(error, controller.signal);
      this.saveRun(
        {
          ...currentRun,
          status: cancelled ? "cancelled" : "failed",
          errorMessage: cancelled ? "用户取消分析任务。" : getErrorMessage(error),
          runtimeSessionId: observedSessionId,
          completedAt,
          updatedAt: completedAt
        },
        observer,
        cancelled
          ? undefined
          : {
              type: "failed",
              runtime: currentRun.runtime,
              error: getErrorMessage(error)
            }
      );
    } finally {
      if (this.activeControllers.get(initialRun.id) === controller) {
        this.activeControllers.delete(initialRun.id);
      }
      if (this.activeObservers.get(initialRun.id) === observer) {
        this.activeObservers.delete(initialRun.id);
      }
    }
  }

  private saveRun(
    run: AnalysisRunSummary,
    observer?: AnalysisRunObserver,
    event?: RuntimeStreamEvent
  ): AnalysisRunSummary {
    const saved = this.options.store.saveAnalysisRun(run);
    observer?.(saved, event);

    return saved;
  }
}

function resolveAnalysisTargets(
  store: CacheStore,
  targetUsernames: string[]
): AnalysisTarget[] {
  const usernames = [
    ...new Set(
      targetUsernames
        .map((username) => username.trim())
        .filter((username) => username.length > 0)
    )
  ];

  if (usernames.length === 0) {
    throw new Error("At least one analysis target is required.");
  }

  return usernames.map((username) => {
    const contact = store.getWeChatContact(username);

    if (!contact) {
      throw new Error(`Analysis target not found in Raw Chat Cache: ${username}`);
    }

    return {
      id: contact.id,
      username: contact.username,
      displayName: contact.displayName,
      targetType: contact.isGroup ? "group" : "friend",
      source: contact.source,
      messageCount: store.listWeChatMessages(contact.username).length
    };
  });
}

function buildAnalysisUserMessage(
  run: AnalysisRunSummary,
  sourcePackage: Awaited<ReturnType<typeof buildAnalysisSourcePackage>>,
  skill: AnalysisSkillSummary | null
): string {
  const instruction = run.freeInstruction
    ? run.freeInstruction
    : "请按所选 Analysis Skill 的要求分析这些聊天记录。";
  return [
    "请基于这个 Analysis Source Package 分析微信聊天记录。",
    "",
    `- 分析对象：${formatTargetNames(run.targets)}`,
    "- 人称规则：必须优先使用 Messages JSONL 中每条 message.speakerRole / message.speakerMeaning 归因。",
    '- speakerRole=user 表示当前 MindMirror 用户/微信账号主人/分析发起者；渲染为 "Me"。',
    "- speakerRole=target 表示该私聊对方/分析对象；渲染为分析对象显示名。",
    "- speakerRole=group_member 表示群成员；分析对象是所选群聊整体，除非用户指令指定某个人。",
    `- 材料包：${sourcePackage.directory}`,
    `- Summary：${sourcePackage.summaryPath}`,
    `- Messages JSONL：${sourcePackage.messagesPath}`,
    `- Metadata：${sourcePackage.metadataPath}`,
    `- 消息数：${sourcePackage.metadata.messageCount}`,
    "",
    "用户指令：",
    instruction,
    "",
    "要求：",
    "- 必须引用聊天记录证据，不要凭空补全事实。",
    "- 严格按 speakerRole/speakerMeaning 归因，不要把 user 的发言当成分析对象的发言，也不要把 target 的发言当成当前用户的发言。",
    "- 区分观察、推断、置信度和反证。",
    "- 如果材料不足，直接说明样本不足。",
    "- 返回可直接展示给用户的分析文本。",
    "",
    "<mindmirror_chat_analysis_contract>",
    JSON.stringify(
      {
        task: "mindmirror.chat-analysis.v1",
        runId: run.id,
        runtime: run.runtime,
        skill: skill
          ? {
              id: skill.id,
              displayName: skill.displayName,
              source: skill.source,
              skillPath: skill.skillPath
            }
          : null,
        sourcePackage: {
          packageId: sourcePackage.packageId,
          directory: sourcePackage.directory,
          summaryMarkdown: sourcePackage.summaryPath,
          messagesJsonl: sourcePackage.messagesPath,
          metadataJson: sourcePackage.metadataPath,
          targets: sourcePackage.metadata.targets,
          messageCount: sourcePackage.metadata.messageCount
        },
        speakerRules: {
          user: "current MindMirror user / WeChat account owner / analysis requester",
          target: "the selected friend / analysis target in a private chat",
          groupMember: "a named group member; the selected analysis target is the group conversation unless the user specifies a person"
        },
        freeInstruction: run.freeInstruction
      },
      null,
      2
    ),
    "</mindmirror_chat_analysis_contract>"
  ].join("\n");
}

function buildAnalysisContext(
  sourcePackage: Awaited<ReturnType<typeof buildAnalysisSourcePackage>>,
  skill: AnalysisSkillSummary | null
): RuntimeChatMessage[] {
  return [
    {
      id: `analysis-context:${sourcePackage.packageId}`,
      role: "user",
      content: [
        `Analysis Source Package: ${sourcePackage.directory}`,
        "Speaker rule: use each JSONL message.speakerRole and message.speakerMeaning for attribution.",
        `Summary: ${sourcePackage.summaryPath}`,
        `Messages JSONL: ${sourcePackage.messagesPath}`,
        `Metadata: ${sourcePackage.metadataPath}`,
        skill ? `Analysis Skill: ${skill.skillPath}` : "Analysis Skill: free instruction"
      ].join("\n"),
      createdAt: new Date().toISOString()
    }
  ];
}

function formatTargetNames(targets: AnalysisTarget[]): string {
  return targets
    .map((target) => `${target.displayName} (${target.targetType})`)
    .join(", ");
}

function assertNotCancelled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Chat analysis cancelled.");
  }
}

function assertStoredRunNotCancelled(run: AnalysisRunSummary | null): void {
  if (run?.status === "cancelled") {
    throw new Error("Chat analysis cancelled.");
  }
}

function isCancellationError(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || /cancelled|canceled/i.test(getErrorMessage(error));
}

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cryptoRandomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}
