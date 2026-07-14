import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { cp, lstat, mkdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { randomUUID } from "node:crypto";

import type {
  AnalysisSkillSource,
  AnalysisSkillSummary
} from "../shared/types";
import { parseSkillFrontmatter } from "./builtInPersonaCatalog";

export interface AnalysisSkillCatalogOptions {
  builtInRootDirectory?: string;
  customRootDirectory: string;
}

export function listAnalysisSkills(
  options: AnalysisSkillCatalogOptions
): AnalysisSkillSummary[] {
  return [
    ...listAnalysisSkillsFromRoot(
      options.builtInRootDirectory ?? defaultBuiltInAnalysisSkillRoot(),
      "built-in"
    ),
    ...listAnalysisSkillsFromRoot(options.customRootDirectory, "custom")
  ].sort(compareAnalysisSkills);
}

export function getAnalysisSkillById(
  options: AnalysisSkillCatalogOptions,
  skillId: string
): AnalysisSkillSummary | null {
  return listAnalysisSkills(options).find((skill) => skill.id === skillId) ?? null;
}

export async function importAnalysisSkillDirectory(options: {
  sourcePath: string;
  customRootDirectory: string;
}): Promise<AnalysisSkillSummary> {
  await assertAnalysisSkillDirectory(options.sourcePath);

  const skillMarkdown = readFileSync(join(options.sourcePath, "SKILL.md"), "utf8");
  const frontmatter = parseSkillFrontmatter(skillMarkdown);
  const sourceSlug = sanitizeSkillSlug(frontmatter.name || basename(options.sourcePath));
  const slug = `${sourceSlug}-${randomUUID().slice(0, 8)}`;
  const destination = join(options.customRootDirectory, slug);
  const temporaryDestination = join(
    options.customRootDirectory,
    `.tmp-import-${randomUUID()}`
  );

  await mkdir(options.customRootDirectory, { recursive: true });
  await rm(temporaryDestination, { recursive: true, force: true });

  try {
    await cp(options.sourcePath, temporaryDestination, {
      recursive: true,
      force: false,
      errorOnExist: true
    });
    await rm(destination, { recursive: true, force: true });
    await cp(temporaryDestination, destination, {
      recursive: true,
      force: false,
      errorOnExist: true
    });
  } finally {
    await rm(temporaryDestination, { recursive: true, force: true });
  }

  return readAnalysisSkillDirectory(destination, "custom");
}

export async function deleteCustomAnalysisSkill(options: {
  skillId: string;
  customRootDirectory: string;
}): Promise<string> {
  const skill = listAnalysisSkillsFromRoot(
    options.customRootDirectory,
    "custom"
  ).find((candidate) => candidate.id === options.skillId);

  if (!skill) {
    throw new Error(`Custom analysis skill not found: ${options.skillId}`);
  }

  await rm(skill.directory, { recursive: true, force: true });
  return skill.id;
}

export function defaultBuiltInAnalysisSkillRoot(): string {
  const candidates = [
    process.env.MINDMIRROR_ANALYSIS_SKILLS_DIR,
    join(process.cwd(), "resources", "analysis-skills", "built-in"),
    join(process.resourcesPath ?? "", "analysis-skills", "built-in")
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

function listAnalysisSkillsFromRoot(
  rootDirectory: string,
  source: AnalysisSkillSource
): AnalysisSkillSummary[] {
  if (!existsSync(rootDirectory)) {
    return [];
  }

  return readdirSync(rootDirectory)
    .map((entry) => join(rootDirectory, entry))
    .filter((directory) => {
      try {
        return statSync(directory).isDirectory() && existsSync(join(directory, "SKILL.md"));
      } catch {
        return false;
      }
    })
    .map((directory) => readAnalysisSkillDirectory(directory, source));
}

function readAnalysisSkillDirectory(
  directory: string,
  source: AnalysisSkillSource
): AnalysisSkillSummary {
  const skillPath = join(directory, "SKILL.md");
  const markdown = readFileSync(skillPath, "utf8");
  const frontmatter = parseSkillFrontmatter(markdown);
  const slug = basename(directory);
  const directoryStat = statSync(directory);

  return {
    id: `${source}:analysis:${slug}`,
    slug,
    displayName: parseSkillDisplayName(markdown, frontmatter.name || slug),
    description:
      frontmatter.description ||
      `${source === "built-in" ? "Built-in" : "Custom"} analysis skill.`,
    source,
    directory,
    skillPath,
    canDelete: source === "custom",
    createdAt: directoryStat.birthtime.toISOString(),
    updatedAt: directoryStat.mtime.toISOString()
  };
}

async function assertAnalysisSkillDirectory(sourcePath: string): Promise<void> {
  const directory = await lstat(sourcePath).catch(() => null);

  if (!directory?.isDirectory()) {
    throw new Error(`Analysis Skill source must be a directory: ${sourcePath}`);
  }

  const skillFile = await lstat(join(sourcePath, "SKILL.md")).catch(() => null);

  if (!skillFile?.isFile()) {
    throw new Error(`Analysis Skill source is missing SKILL.md: ${sourcePath}`);
  }
}

function parseSkillDisplayName(markdown: string, fallback: string): string {
  const headingMatch = /^#\s+(.+?)\s*$/m.exec(markdown);
  return headingMatch?.[1]?.trim() || fallback;
}

function sanitizeSkillSlug(value: string): string {
  const sanitized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gi, "-")
    .replace(/^-+|-+$/g, "");

  return sanitized || "analysis-skill";
}

function compareAnalysisSkills(
  left: AnalysisSkillSummary,
  right: AnalysisSkillSummary
): number {
  if (left.source !== right.source) {
    return left.source === "built-in" ? -1 : 1;
  }

  return left.displayName.localeCompare(right.displayName);
}
