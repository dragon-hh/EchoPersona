import { randomUUID } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import type {
  AppDataDirectories,
  ExportGeneratedPersonaSkillResult,
  PersonaSummary
} from "../shared/types";
import type { CacheStore } from "./cacheStore";
import {
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA
} from "./mindMirrorDistillerSkills";

export const LEGACY_DOT_SKILL_EXPORT_FILES = [
  "SKILL.md",
  "work.md",
  "persona.md",
  "work_skill.md",
  "persona_skill.md",
  "manifest.json",
  "meta.json"
] as const;

export const GENERATED_PERSONA_SKILL_EXPORT_FILES = LEGACY_DOT_SKILL_EXPORT_FILES;

export const MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES =
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS;

interface ExportGeneratedPersonaSkillOptions {
  store: CacheStore;
  appData: AppDataDirectories;
  personaId: string;
}

export async function exportGeneratedPersonaSkill(
  options: ExportGeneratedPersonaSkillOptions
): Promise<ExportGeneratedPersonaSkillResult> {
  const persona = getGeneratedPersona(options.store, options.personaId);
  const skillDirectory = getExportableSkillDirectory(options.store, persona);

  assertInsideDirectory(
    options.appData.generatedPersonaSkills,
    skillDirectory,
    "Generated Persona Skill directory is outside MindMirror generated skills."
  );

  const exportFiles =
    persona.source === "imported-skill"
      ? ["SKILL.md"]
      : await resolveGeneratedPersonaExportFiles(skillDirectory);
  const artifactPaths = exportFiles.map((relativePath) => ({
    relativePath,
    sourcePath: join(skillDirectory, relativePath)
  }));
  const generatedSkillsRoot = await realpath(options.appData.generatedPersonaSkills);
  const skillDirectoryRealPath = await assertRealDirectory(skillDirectory);
  const missing = [];

  assertInsideDirectory(
    generatedSkillsRoot,
    skillDirectoryRealPath,
    "Generated Persona Skill directory is outside MindMirror generated skills."
  );

  for (const artifact of artifactPaths) {
    const fileStat = await lstat(artifact.sourcePath).catch(() => null);

    if (!fileStat) {
      missing.push(artifact.relativePath);
      continue;
    }

    if (fileStat.isSymbolicLink()) {
      throw new Error(
        `Generated Persona Skill export artifact must not be a link: ${artifact.relativePath}`
      );
    }

    if (!fileStat.isFile()) {
      missing.push(artifact.relativePath);
      continue;
    }

    const artifactRealPath = await realpath(artifact.sourcePath);
    assertInsideDirectory(
      skillDirectoryRealPath,
      artifactRealPath,
      `Generated Persona Skill export artifact is outside the skill directory: ${artifact.relativePath}`
    );
  }

  if (missing.length > 0) {
    throw new Error(
      `Generated Persona Skill is missing export artifact(s): ${missing.join(", ")}`
    );
  }

  await mkdir(options.appData.exports, { recursive: true });

  const exportId = `skill-export:${randomUUID()}`;
  const safeSlug = sanitizePathSegment(persona.slug);
  const directoryName = `${safeSlug}-${toPathTimestamp(new Date())}-${randomUUID().slice(0, 8)}`;
  const finalDirectory = join(options.appData.exports, directoryName);
  const temporaryDirectory = join(options.appData.exports, `.tmp-${randomUUID()}`);
  assertInsideDirectory(
    options.appData.exports,
    finalDirectory,
    "Skill Export destination is outside MindMirror exports."
  );
  assertInsideDirectory(
    options.appData.exports,
    temporaryDirectory,
    "Skill Export temporary directory is outside MindMirror exports."
  );

  try {
    await mkdir(temporaryDirectory, { recursive: true });

    for (const artifact of artifactPaths) {
      await copyFile(
        artifact.sourcePath,
        join(temporaryDirectory, artifact.relativePath)
      );
    }

    await rename(temporaryDirectory, finalDirectory);
  } catch (error) {
    await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  return {
    exportId,
    personaId: persona.id,
    personaDisplayName: persona.displayName,
    directory: finalDirectory,
    sourceSkillDirectory: skillDirectory,
    files: artifactPaths.map((artifact) => artifact.relativePath)
  };
}

async function resolveGeneratedPersonaExportFiles(
  skillDirectory: string
): Promise<string[]> {
  const manifestPath = join(skillDirectory, "manifest.json");
  const rawManifest = await readFile(manifestPath, "utf8").catch(() => null);

  if (!rawManifest) {
    return [...GENERATED_PERSONA_SKILL_EXPORT_FILES];
  }

  let manifest: unknown;
  try {
    manifest = JSON.parse(rawManifest);
  } catch {
    return [...GENERATED_PERSONA_SKILL_EXPORT_FILES];
  }

  if (!isRecord(manifest) || manifest.schema !== MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA) {
    return [...GENERATED_PERSONA_SKILL_EXPORT_FILES];
  }

  const artifacts = manifest.artifacts;

  if (
    !Array.isArray(artifacts) ||
    !artifacts.every(isSafeRootArtifactPath) ||
    MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS.some(
      (artifact) => !artifacts.includes(artifact)
    )
  ) {
    throw new Error("Generated Persona Skill manifest contains invalid artifacts.");
  }

  return artifacts;
}

function getGeneratedPersona(store: CacheStore, personaId: string): PersonaSummary {
  const persona = store.getPersona(personaId);

  if (!persona) {
    throw new Error(`Persona not found: ${personaId}`);
  }

  if (persona.kind !== "generated") {
    throw new Error("Only generated friend Persona Skills can be exported.");
  }

  return persona;
}

function getExportableSkillDirectory(
  store: CacheStore,
  persona: PersonaSummary
): string {
  if (persona.source === "imported-skill") {
    return dirname(persona.skillPath);
  }

  const distillation = store
    .listFriendDistillations()
    .find(
      (candidate) =>
        candidate.personaId === persona.id &&
        candidate.status === "ready" &&
        candidate.generatedSkillDirectory
    );

  if (!distillation) {
    throw new Error(`No ready Friend Distillation found for generated persona ${persona.id}.`);
  }

  if (!distillation.generatedSkillDirectory) {
    throw new Error(`Generated Persona Skill directory is missing for ${persona.displayName}.`);
  }

  return distillation.generatedSkillDirectory;
}

async function assertRealDirectory(path: string): Promise<string> {
  const pathStat = await lstat(path).catch(() => null);

  if (!pathStat?.isDirectory()) {
    throw new Error(`Generated Persona Skill directory does not exist: ${path}`);
  }

  if (pathStat.isSymbolicLink()) {
    throw new Error(`Generated Persona Skill directory must not be a link: ${path}`);
  }

  return realpath(path);
}

function assertInsideDirectory(parent: string, child: string, message: string): void {
  const resolvedParent = resolve(parent);
  const resolvedChild = resolve(child);
  const relativePath = relative(resolvedParent, resolvedChild);

  if (
    relativePath.length === 0 ||
    relativePath.startsWith("..") ||
    isAbsolute(relativePath)
  ) {
    throw new Error(message);
  }
}

function toPathTimestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function sanitizePathSegment(value: string): string {
  const sanitized = value.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");

  return sanitized || "generated-persona-skill";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSafeRootArtifactPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.includes("/") &&
    !value.includes("\\") &&
    value !== "." &&
    value !== ".."
  );
}
