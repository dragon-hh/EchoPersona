import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  AppDataDirectories,
  DistillationKind,
  DistillFriendPersonaRequest,
  DistillFriendPersonaResult,
  FriendDistillationSummary,
  PersonaSummary,
  RuntimeChatMessage,
  SourceMaterialPackageMetadata,
  WeChatContactSummary
} from "../shared/types";
import { parseSkillFrontmatter } from "./builtInPersonaCatalog";
import type { CacheStore } from "./cacheStore";
import {
  getErrorMessage,
  type RuntimeAdapter,
  type RuntimeInvocationObserver
} from "./runtimeAdapter";
import {
  getDistillationKindDirectory,
  getDistillationKindLabel,
  getMindMirrorDistillerSkill,
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
  type MindMirrorDistillerCatalog,
  type MindMirrorDistillerSkillSnapshot
} from "./mindMirrorDistillerSkills";

interface DistillFriendPersonaOptions {
  store: CacheStore;
  appData: AppDataDirectories;
  runtimeAdapter: RuntimeAdapter;
  distillerSkills: MindMirrorDistillerCatalog;
  request: DistillFriendPersonaRequest;
}

interface DistillPreparedFriendPersonaOptions {
  store: CacheStore;
  appData: AppDataDirectories;
  runtimeAdapter: RuntimeAdapter;
  distillerSkills: MindMirrorDistillerCatalog;
  distillationKind: DistillationKind;
  runtime: DistillFriendPersonaRequest["runtime"];
  sourceMaterialPackageDirectory: string;
  distillationId?: string;
  observer?: RuntimeInvocationObserver;
  signal?: AbortSignal;
}

export interface FriendPersonaShell {
  persona: PersonaSummary;
  slug: string;
  baseDir: string;
  skillDirectory: string;
  skillPath: string;
}

interface FriendDistillationContract {
  task: "mindmirror.wechat-friend-distillation.v2";
  distillationKind: DistillationKind;
  distillationKindLabel: string;
  artifactContractVersion: typeof MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA;
  sourceMaterialPackage: {
    packageId: string;
    directory: string;
    transcriptMarkdown: string;
    messagesJsonl: string;
    metadataJson: string;
    targetContact: SourceMaterialPackageMetadata["targetContact"];
  };
  distillerSkill: {
    kind: DistillationKind;
    label: string;
    skillPath: string;
    rootDirectory: string;
  };
  output: {
    baseDir: string;
    slug: string;
    skillDirectory: string;
    expectedArtifacts: string[];
  };
}

const REQUIRED_GENERATED_ARTIFACTS = [
  ...MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS
];

const NON_COLLEAGUE_PROHIBITED_SKILL_TERMS = [
  "PART A 工作能力",
  "技术规范",
  "代码风格",
  "接口设计",
  "Code Review"
];

export async function distillFriendPersona(
  options: DistillFriendPersonaOptions
): Promise<DistillFriendPersonaResult> {
  return distillPreparedFriendPersona({
    store: options.store,
    appData: options.appData,
    runtimeAdapter: options.runtimeAdapter,
    distillerSkills: options.distillerSkills,
    distillationKind: options.request.distillationKind ?? "friend",
    runtime: options.request.runtime,
    sourceMaterialPackageDirectory:
      options.request.sourceMaterialPackageDirectory
  });
}

export async function distillPreparedFriendPersona(
  options: DistillPreparedFriendPersonaOptions
): Promise<DistillFriendPersonaResult> {
  const metadata = await readSourceMaterialPackageMetadata(
    options.sourceMaterialPackageDirectory
  );
  const contact = options.store.getWeChatContact(metadata.targetContact.username);

  if (!contact) {
    throw new Error(
      `WeChat contact not found for Source Material Package: ${metadata.targetContact.username}`
    );
  }

  if (contact.isGroup) {
    throw new Error(
      `Friend Distillation target must be a WeChat friend, not a group chat: ${contact.username}`
    );
  }

  const distiller = getMindMirrorDistillerSkill(
    options.distillerSkills,
    options.distillationKind
  );
  const slug = makeGeneratedFriendSkillSlug(contact.username);
  const shell = await ensureFriendPersonaShell({
    store: options.store,
    appData: options.appData,
    contact,
    distillationKind: options.distillationKind
  });
  const { baseDir, skillDirectory, skillPath } = shell;
  const now = new Date().toISOString();
  const distillationId =
    options.distillationId ?? makeFriendDistillationId(metadata.packageId);
  const existing = options.store.getFriendDistillation(distillationId);
  const priorSession = options.store
    .listFriendDistillations()
    .find(
      (distillation) =>
        distillation.contactUsername === contact.username &&
        distillation.distillationKind === options.distillationKind &&
        distillation.runtime === options.runtime &&
        distillation.runtimeSessionId
    );
  let observedSessionId =
    existing?.runtimeSessionId ?? priorSession?.runtimeSessionId ?? null;
  const started = options.store.saveFriendDistillation({
    id: distillationId,
    contactUsername: contact.username,
    contactDisplayName: contact.displayName,
    packageId: metadata.packageId,
    sourceMaterialPackageDirectory: options.sourceMaterialPackageDirectory,
    runtime: options.runtime,
    status: "distilling",
    distillationKind: options.distillationKind,
    dotSkillPath: distiller.skillPath,
    distillerSkillPath: distiller.skillPath,
    artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
    generatedSkillDirectory: skillDirectory,
    personaId: shell.persona.id,
    skillPath: shell.persona.skillPath,
    errorMessage: null,
    runtimeSessionId: observedSessionId,
    runtimeProgress: existing?.status === "distilling" ? existing.runtimeProgress ?? null : null,
    cancelRequestedAt: null,
    startedAt: existing?.startedAt ?? now,
    completedAt: null,
    updatedAt: now
  });
  let currentDistillation = started;

  await mkdir(baseDir, { recursive: true });

  const contract = buildFriendDistillationContract({
    metadata,
    sourceMaterialPackageDirectory: options.sourceMaterialPackageDirectory,
    distiller,
    distillationKind: options.distillationKind,
    baseDir,
    slug,
    skillDirectory
  });

  try {
    assertNotCancelled(options.signal);
    const result = await options.runtimeAdapter.invoke(
      {
        runtime: options.runtime,
        invocationKind: "artifact-task",
        personaId: makeDistillerPersonaId(options.distillationKind),
        personaSkillPath: distiller.skillPath,
        conversationId: `conversation:${distillationId}`,
        conversationTitle: `Friend Distillation: ${contact.displayName}`,
        userMessage: buildFriendDistillationUserMessage(contract),
        context: buildFriendDistillationContext(contract),
        sessionId: observedSessionId
      },
      (event) => {
        if (event.type === "session") {
          observedSessionId = event.sessionId;
          currentDistillation = options.store.saveFriendDistillation({
            ...currentDistillation,
            runtimeSessionId: event.sessionId,
            updatedAt: new Date().toISOString()
          });
        }

        if (event.type === "content") {
          const progress =
            event.mode === "append"
              ? `${currentDistillation.runtimeProgress ?? ""}${event.content}`
              : event.content;
          currentDistillation = options.store.saveFriendDistillation({
            ...currentDistillation,
            runtimeProgress: truncateRuntimeProgress(progress),
            updatedAt: new Date().toISOString()
          });
        }

        options.observer?.(event);
      },
      options.signal ? { signal: options.signal } : undefined
    );
    observedSessionId = result.sessionId ?? observedSessionId;

    assertNotCancelled(options.signal);
    assertStoredDistillationNotCancelled(
      options.store.getFriendDistillation(distillationId)
    );
    await assertGeneratedSkillArtifacts(skillDirectory, options.distillationKind);
    assertNotCancelled(options.signal);
    assertStoredDistillationNotCancelled(
      options.store.getFriendDistillation(distillationId)
    );

    const skillMarkdown = await readFile(skillPath, "utf8");
    const frontmatter = parseSkillFrontmatter(skillMarkdown);
    const personaId = makeGeneratedFriendPersonaId(slug);
    const persona = options.store.upsertGeneratedPersona({
      id: personaId,
      slug,
      displayName: contact.displayName,
      description:
        frontmatter.description ||
        `Generated WeChat friend Persona Skill for ${contact.displayName}.`,
      skillPath,
      fidelityPath: null,
      source: "mindmirror-distiller",
      sourceSlug: slug,
      kind: "generated"
    });
    options.store.ensureConversationForPersona(persona.id, persona.displayName);

    const completedAt = new Date().toISOString();
    const distillation = options.store.saveFriendDistillation({
      ...currentDistillation,
      status: "ready",
      personaId: persona.id,
      skillPath,
      errorMessage: null,
      runtimeSessionId: observedSessionId,
      completedAt,
      updatedAt: completedAt
    });

    return {
      distillation,
      persona
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const cancelled = isCancellationError(error, options.signal);
    const distillation = options.store.saveFriendDistillation({
      ...currentDistillation,
      status: cancelled ? "cancelled" : "failed",
      personaId: shell.persona.id,
      skillPath: shell.persona.skillPath,
      errorMessage: cancelled ? "用户取消蒸馏任务。" : getErrorMessage(error),
      runtimeSessionId: observedSessionId,
      cancelRequestedAt: cancelled
        ? currentDistillation.cancelRequestedAt ?? completedAt
        : currentDistillation.cancelRequestedAt ?? null,
      completedAt,
      updatedAt: completedAt
    });

    return {
      distillation,
      persona: shell.persona
    };
  }
}

export async function ensureFriendPersonaShell(options: {
  store: CacheStore;
  appData: AppDataDirectories;
  contact: WeChatContactSummary;
  distillationKind?: DistillationKind;
}): Promise<FriendPersonaShell> {
  const distillationKind = options.distillationKind ?? "friend";
  const slug = makeGeneratedFriendSkillSlug(options.contact.username);
  const baseDir = join(
    options.appData.generatedPersonaSkills,
    "mindmirror",
    getDistillationKindDirectory(distillationKind)
  );
  const skillDirectory = join(baseDir, slug);
  const skillPath = join(skillDirectory, "SKILL.md");
  const personaId = makeGeneratedFriendPersonaId(slug);
  const existingPersona = findExistingFriendPersona(
    options.store,
    options.contact.username
  ) ?? options.store.getPersona(personaId);

  await ensurePlaceholderSkillFile({
    skillDirectory,
    skillPath,
    contact: options.contact
  });

  const persona = options.store.upsertGeneratedPersona({
    id: personaId,
    slug,
    displayName: options.contact.displayName,
    description:
      existingPersona?.description ??
      `WeChat friend ${options.contact.displayName}. Distillation has not completed yet.`,
    skillPath,
    fidelityPath: existingPersona?.fidelityPath ?? null,
    source: "mindmirror-distiller",
    sourceSlug: slug,
    kind: "generated"
  });
  options.store.ensureConversationForPersona(persona.id, persona.displayName);

  return {
    persona,
    slug,
    baseDir,
    skillDirectory,
    skillPath: persona.skillPath
  };
}

async function ensurePlaceholderSkillFile(options: {
  skillDirectory: string;
  skillPath: string;
  contact: WeChatContactSummary;
}): Promise<void> {
  try {
    await readFile(options.skillPath, "utf8");
    return;
  } catch {
    await mkdir(options.skillDirectory, { recursive: true });
  }

  await writeFile(
    options.skillPath,
    `---
name: ${makeGeneratedFriendSkillSlug(options.contact.username)}
description: Temporary MindMirror friend profile for ${options.contact.displayName}.
user-invocable: true
---

# ${options.contact.displayName}

This WeChat friend has been added to MindMirror, but their distilled Persona Skill is not ready yet.

If the user asks to chat before distillation is ready, explain that this profile is waiting for chat-record distillation and suggest checking the friend detail panel for the current status.
`,
    "utf8"
  );
}

function buildFriendDistillationContract(input: {
  metadata: SourceMaterialPackageMetadata;
  sourceMaterialPackageDirectory: string;
  distiller: MindMirrorDistillerSkillSnapshot;
  distillationKind: DistillationKind;
  baseDir: string;
  slug: string;
  skillDirectory: string;
}): FriendDistillationContract {
  return {
    task: "mindmirror.wechat-friend-distillation.v2",
    distillationKind: input.distillationKind,
    distillationKindLabel: getDistillationKindLabel(input.distillationKind),
    artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
    sourceMaterialPackage: {
      packageId: input.metadata.packageId,
      directory: input.sourceMaterialPackageDirectory,
      transcriptMarkdown: input.metadata.files.transcriptMarkdown,
      messagesJsonl: input.metadata.files.messagesJsonl,
      metadataJson: input.metadata.files.metadataJson,
      targetContact: input.metadata.targetContact
    },
    distillerSkill: {
      kind: input.distiller.kind,
      label: input.distiller.label,
      skillPath: input.distiller.skillPath,
      rootDirectory: input.distiller.rootDirectory
    },
    output: {
      baseDir: input.baseDir,
      slug: input.slug,
      skillDirectory: input.skillDirectory,
      expectedArtifacts: REQUIRED_GENERATED_ARTIFACTS
    }
  };
}

function buildFriendDistillationUserMessage(
  contract: FriendDistillationContract
): string {
  return [
    `[$${getDistillerSkillInvocationName(contract.distillationKind)}](${contract.distillerSkill.skillPath})`,
    "",
    "请基于这个微信好友的聊天材料包进行蒸馏：",
    `- 好友：${contract.sourceMaterialPackage.targetContact.displayName}`,
    `- 类型：${contract.distillationKindLabel}`,
    `- 材料包：${contract.sourceMaterialPackage.directory}`,
    `- 输出目录：${contract.output.skillDirectory}`,
    "",
    "要求：",
    "- 调用上面的 MindMirror 内置蒸馏 skill，并按该 skill 的规则读取材料包。",
    "- 只把产物写入输出目录，不要安装到外部 host skill 目录。",
    "- 最终输出目录必须包含 contract.output.expectedArtifacts 列出的 v2 文件。",
    "- manifest.json 必须记录 schema、distillationKind、sourceMaterialPackageDirectory、artifacts、generatedAt。",
    "- 不要使用 dot-skill 的 work.md / work_skill.md 旧合同。",
    "",
    "<mindmirror_friend_distillation_contract>",
    JSON.stringify(contract, null, 2),
    "</mindmirror_friend_distillation_contract>"
  ].join("\n");
}

function buildFriendDistillationContext(
  contract: FriendDistillationContract
): RuntimeChatMessage[] {
  return [
    {
      id: `distillation-context:${contract.sourceMaterialPackage.packageId}`,
      role: "user",
      content: [
        `Source Material Package: ${contract.sourceMaterialPackage.directory}`,
        `Transcript: ${contract.sourceMaterialPackage.transcriptMarkdown}`,
        `Messages JSONL: ${contract.sourceMaterialPackage.messagesJsonl}`,
        `Metadata: ${contract.sourceMaterialPackage.metadataJson}`,
        `Distiller Skill: ${contract.distillerSkill.skillPath}`,
        `Generated Persona Skill directory: ${contract.output.skillDirectory}`
      ].join("\n"),
      createdAt: new Date().toISOString()
    }
  ];
}

async function readSourceMaterialPackageMetadata(
  sourceMaterialPackageDirectory: string
): Promise<SourceMaterialPackageMetadata> {
  const metadataPath = join(sourceMaterialPackageDirectory, "metadata.json");
  const metadata = JSON.parse(
    await readFile(metadataPath, "utf8")
  ) as SourceMaterialPackageMetadata;

  if (
    typeof metadata.packageId !== "string" ||
    !metadata.targetContact ||
    typeof metadata.targetContact.username !== "string" ||
    typeof metadata.targetContact.displayName !== "string" ||
    !metadata.files ||
    typeof metadata.files.transcriptMarkdown !== "string" ||
    typeof metadata.files.messagesJsonl !== "string" ||
    typeof metadata.files.metadataJson !== "string"
  ) {
    throw new Error(
      `Invalid Source Material Package metadata: ${metadataPath}`
    );
  }

  return metadata;
}

async function assertGeneratedSkillArtifacts(
  skillDirectory: string,
  distillationKind: DistillationKind
): Promise<void> {
  const missing = REQUIRED_GENERATED_ARTIFACTS.filter(
    (artifact) => !existsSync(join(skillDirectory, artifact))
  );

  if (missing.length > 0) {
    throw new Error(
      `MindMirror distiller did not produce required Persona Skill artifact(s): ${missing.join(", ")}`
    );
  }

  const manifest = JSON.parse(
    await readFile(join(skillDirectory, "manifest.json"), "utf8")
  ) as {
    schema?: unknown;
    distillationKind?: unknown;
    artifacts?: unknown;
  };

  if (manifest.schema !== MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA) {
    throw new Error(
      `Generated Persona Skill manifest schema must be ${MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA}.`
    );
  }

  if (manifest.distillationKind !== distillationKind) {
    throw new Error(
      `Generated Persona Skill manifest distillationKind must be ${distillationKind}.`
    );
  }

  const artifacts = manifest.artifacts;

  if (
    !Array.isArray(artifacts) ||
    REQUIRED_GENERATED_ARTIFACTS.some((artifact) => !artifacts.includes(artifact))
  ) {
    throw new Error("Generated Persona Skill manifest is missing v2 artifacts.");
  }

  if (distillationKind !== "colleague") {
    const skillMarkdown = await readFile(join(skillDirectory, "SKILL.md"), "utf8");
    const prohibited = NON_COLLEAGUE_PROHIBITED_SKILL_TERMS.find((term) =>
      skillMarkdown.includes(term)
    );

    if (prohibited) {
      throw new Error(
        `Generated ${distillationKind} Persona Skill must not include work template term: ${prohibited}`
      );
    }
  }
}

function assertNotCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new Error("Friend distillation cancelled.");
  }
}

function assertStoredDistillationNotCancelled(
  distillation: FriendDistillationSummary | null
): void {
  if (distillation?.status === "cancelled") {
    throw new Error("Friend distillation cancelled.");
  }
}

function isCancellationError(error: unknown, signal: AbortSignal | undefined): boolean {
  return (
    signal?.aborted === true ||
    /cancelled|canceled/i.test(getErrorMessage(error))
  );
}

function truncateRuntimeProgress(progress: string): string {
  const maxLength = 8_000;

  return progress.length > maxLength ? progress.slice(-maxLength) : progress;
}

function makeFriendDistillationId(packageId: string): string {
  return `friend-distillation:${packageId}`;
}

function makeGeneratedFriendPersonaId(slug: string): string {
  return `generated:mindmirror:${slug}`;
}

function makeGeneratedFriendSkillSlug(contactUsername: string): string {
  const encoded = Buffer.from(contactUsername, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

  return `wechat-${encoded || "friend"}`;
}

function makeDistillerPersonaId(kind: DistillationKind): string {
  return `distillation-skill:mindmirror:${kind}`;
}

function getDistillerSkillInvocationName(kind: DistillationKind): string {
  return `mindmirror-${getDistillationKindDirectory(kind)}-distiller`;
}

function findExistingFriendPersona(
  store: CacheStore,
  contactUsername: string
): PersonaSummary | null {
  const distillation = store
    .listFriendDistillations()
    .find((candidate) => candidate.contactUsername === contactUsername && candidate.personaId);

  return distillation?.personaId ? store.getPersona(distillation.personaId) : null;
}
