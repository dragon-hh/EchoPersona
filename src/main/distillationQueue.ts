import { randomUUID } from "node:crypto";

import type {
  AppDataDirectories,
  BatchDistillFriendsRequest,
  BatchDistillFriendsResult,
  FriendDistillationSummary,
  RuntimeKind
} from "../shared/types";
import type { CacheStore } from "./cacheStore";
import {
  buildSourceMaterialPackage,
  type BuildSourceMaterialPackageOptions
} from "./sourceMaterialPackageBuilder";
import {
  distillPreparedFriendPersona,
  ensureFriendPersonaShell
} from "./friendDistillation";
import { getErrorMessage, type RuntimeAdapter } from "./runtimeAdapter";
import {
  getMindMirrorDistillerSkill,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
  type MindMirrorDistillerCatalog
} from "./mindMirrorDistillerSkills";

type SourceMaterialPackageBuilder = (
  options: BuildSourceMaterialPackageOptions
) => ReturnType<typeof buildSourceMaterialPackage>;

interface DistillationQueueOptions {
  store: CacheStore;
  appData: AppDataDirectories;
  runtimeAdapters: Record<RuntimeKind, RuntimeAdapter>;
  distillerSkills: MindMirrorDistillerCatalog;
  sourceMaterialPackageBuilder?: SourceMaterialPackageBuilder;
}

export class DistillationQueue {
  private readonly sourceMaterialPackageBuilder: SourceMaterialPackageBuilder;
  private processing = false;
  private scheduled: NodeJS.Timeout | null = null;
  private closed = false;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(private readonly options: DistillationQueueOptions) {
    this.sourceMaterialPackageBuilder =
      options.sourceMaterialPackageBuilder ?? buildSourceMaterialPackage;
  }

  async enqueueFriendDistillations(
    request: BatchDistillFriendsRequest
  ): Promise<BatchDistillFriendsResult> {
    const runtimeAdapter = this.options.runtimeAdapters[request.runtime];

    if (!runtimeAdapter) {
      throw new Error(`Unsupported runtime: ${request.runtime}`);
    }

    const contactUsernames = normalizeContactUsernames(request.contactUsernames);
    const distiller = getMindMirrorDistillerSkill(
      this.options.distillerSkills,
      request.distillationKind
    );

    if (contactUsernames.length === 0) {
      throw new Error("At least one WeChat friend is required for Batch Friend Distillation.");
    }

    const contacts = contactUsernames.map((username) => {
      const contact = this.options.store.getWeChatContact(username);

      if (!contact) {
        throw new Error(`WeChat contact not found: ${username}`);
      }

      if (contact.isGroup) {
        throw new Error(
          `Batch Friend Distillation target must be a WeChat friend, not a group chat: ${contact.username}`
        );
      }

      return contact;
    });

    const createdAt = Date.now();
    const jobs = await Promise.all(
      contacts.map(async (contact, index) => {
        const shell = await ensureFriendPersonaShell({
          store: this.options.store,
          appData: this.options.appData,
          contact,
          distillationKind: request.distillationKind
        });

        return this.options.store.saveFriendDistillation({
          id: `friend-distillation-job:${randomUUID()}`,
          contactUsername: contact.username,
          contactDisplayName: contact.displayName,
          packageId: null,
          sourceMaterialPackageDirectory: null,
          runtime: request.runtime,
          status: "queued",
          distillationKind: request.distillationKind,
          dotSkillPath: distiller.skillPath,
          distillerSkillPath: distiller.skillPath,
          artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
          generatedSkillDirectory: shell.skillDirectory,
          personaId: shell.persona.id,
          skillPath: shell.persona.skillPath,
          errorMessage: null,
          startedAt: new Date(createdAt + index).toISOString(),
          completedAt: null,
          updatedAt: new Date(createdAt + index).toISOString()
        });
      })
    );

    this.scheduleProcessing();

    return {
      jobs
    };
  }

  resume(): void {
    this.scheduleProcessing();
  }

  close(): void {
    this.closed = true;

    for (const controller of this.activeControllers.values()) {
      controller.abort();
    }
    this.activeControllers.clear();

    if (this.scheduled) {
      clearTimeout(this.scheduled);
      this.scheduled = null;
    }
  }

  cancelFriendDistillation(distillationId: string): FriendDistillationSummary {
    const existing = this.options.store.getFriendDistillation(distillationId);

    if (!existing) {
      throw new Error(`Friend distillation not found: ${distillationId}`);
    }

    this.activeControllers.get(distillationId)?.abort();

    if (!isRunnableDistillation(existing)) {
      return existing;
    }

    return this.cancelJob(existing);
  }

  private scheduleProcessing(): void {
    if (this.closed || this.processing || this.scheduled) {
      return;
    }

    this.scheduled = setTimeout(() => {
      this.scheduled = null;
      void this.processQueue();
    }, 0);
  }

  private async processQueue(): Promise<void> {
    if (this.closed || this.processing) {
      return;
    }

    this.processing = true;

    try {
      while (!this.closed) {
        const job = this.options.store.listRunnableFriendDistillations()[0];

        if (!job) {
          return;
        }

        await this.processJob(job);
      }
    } finally {
      this.processing = false;

      if (
        !this.closed &&
        this.options.store.listRunnableFriendDistillations().length > 0
      ) {
        this.scheduleProcessing();
      }
    }
  }

  private async processJob(job: FriendDistillationSummary): Promise<void> {
    const runtimeAdapter = this.options.runtimeAdapters[job.runtime];

    if (!runtimeAdapter) {
      await this.failJob(job, `Unsupported runtime: ${job.runtime}`);
      return;
    }

    const controller = new AbortController();
    let currentJob = job;
    this.activeControllers.set(job.id, controller);

    try {
      currentJob = await this.ensureJobPersona(job);

      if (job.status === "distilling" && job.sourceMaterialPackageDirectory) {
        await distillPreparedFriendPersona({
          store: this.options.store,
          appData: this.options.appData,
          runtimeAdapter,
          distillerSkills: this.options.distillerSkills,
          distillationKind: job.distillationKind,
          runtime: job.runtime,
          sourceMaterialPackageDirectory: job.sourceMaterialPackageDirectory,
          distillationId: job.id,
          signal: controller.signal
        });
        return;
      }

      const extracting = this.options.store.saveFriendDistillation({
        ...currentJob,
        status: "extracting",
        packageId: null,
        sourceMaterialPackageDirectory: null,
        generatedSkillDirectory: currentJob.generatedSkillDirectory,
        personaId: currentJob.personaId,
        skillPath: currentJob.skillPath,
        errorMessage: null,
        completedAt: null,
        updatedAt: new Date().toISOString()
      });
      currentJob = extracting;
      const sourcePackage = await this.sourceMaterialPackageBuilder({
        store: this.options.store,
        outputRoot: this.options.appData.sourceMaterialPackages,
        contactUsername: extracting.contactUsername
      });

      if (controller.signal.aborted) {
        return;
      }

      await distillPreparedFriendPersona({
        store: this.options.store,
        appData: this.options.appData,
        runtimeAdapter,
        distillerSkills: this.options.distillerSkills,
        distillationKind: extracting.distillationKind,
        runtime: extracting.runtime,
        sourceMaterialPackageDirectory: sourcePackage.directory,
        distillationId: extracting.id,
        signal: controller.signal
      });
    } catch (error) {
      if (isCancellationError(error, controller.signal)) {
        this.cancelJob(currentJob);
      } else {
        await this.failJob(currentJob, getErrorMessage(error));
      }
    } finally {
      if (this.activeControllers.get(job.id) === controller) {
        this.activeControllers.delete(job.id);
      }
    }
  }

  private async ensureJobPersona(
    job: FriendDistillationSummary
  ): Promise<FriendDistillationSummary> {
    const contact = this.options.store.getWeChatContact(job.contactUsername);

    if (!contact) {
      return job;
    }

    const shell = await ensureFriendPersonaShell({
      store: this.options.store,
      appData: this.options.appData,
      contact,
      distillationKind: job.distillationKind
    });

    if (
      job.personaId === shell.persona.id &&
      job.skillPath === shell.persona.skillPath &&
      job.generatedSkillDirectory === shell.skillDirectory
    ) {
      return job;
    }

    return this.options.store.saveFriendDistillation({
      ...job,
      contactDisplayName: contact.displayName,
      generatedSkillDirectory: shell.skillDirectory,
      personaId: shell.persona.id,
      skillPath: shell.persona.skillPath,
      updatedAt: new Date().toISOString()
    });
  }

  private async failJob(
    job: FriendDistillationSummary,
    errorMessage: string
  ): Promise<void> {
    const completedAt = new Date().toISOString();
    const jobWithPersona = await this.ensureJobPersona(job);

    this.options.store.saveFriendDistillation({
      ...jobWithPersona,
      status: "failed",
      errorMessage,
      completedAt,
      updatedAt: completedAt
    });
  }

  private cancelJob(job: FriendDistillationSummary): FriendDistillationSummary {
    const completedAt = new Date().toISOString();

    return this.options.store.saveFriendDistillation({
      ...job,
      status: "cancelled",
      errorMessage: "用户取消蒸馏任务。",
      cancelRequestedAt: job.cancelRequestedAt ?? completedAt,
      completedAt,
      updatedAt: completedAt
    });
  }
}

function normalizeContactUsernames(contactUsernames: string[]): string[] {
  return [
    ...new Set(
      contactUsernames
        .map((username) => username.trim())
        .filter((username) => username.length > 0)
    )
  ];
}

function isRunnableDistillation(
  distillation: FriendDistillationSummary | null
): boolean {
  return (
    distillation?.status === "queued" ||
    distillation?.status === "extracting" ||
    distillation?.status === "distilling"
  );
}

function isCancellationError(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || /cancelled|canceled/i.test(getErrorMessage(error));
}
