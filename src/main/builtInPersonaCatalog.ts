import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import type {
  BuiltInPersonaMetadata,
  PersonaSource
} from "../shared/types";

const BUILT_IN_PERSONA_CATALOG_SCHEMA =
  "mindmirror.built-in-persona-catalog.v2";
const PERSONA_DISPLAY_NAME_DESCRIPTOR_PATTERN =
  /视角|虚构版|操作系统|方法论|批判的武器|式批判|AI Colleague|\b(?:framework|perspective|skill)\b/i;

type BuiltInPersonaSource = Extract<
  PersonaSource,
  "nuwa-skill-example" | "bundled-persona-skill"
>;

interface BuiltInPersonaCatalogEntry {
  directory: string;
  displayName: string;
  introduction: string;
  source: BuiltInPersonaSource;
  repository: string;
  revision: string;
  license: string;
  licenseFile: string;
}

interface BuiltInPersonaCatalogFile {
  schema: typeof BUILT_IN_PERSONA_CATALOG_SCHEMA;
  personas: BuiltInPersonaCatalogEntry[];
}

interface SkillFrontmatter {
  name: string;
  description: string;
}

export async function loadBuiltInPersonaCatalog(
  rootDirectory: string
): Promise<BuiltInPersonaMetadata[]> {
  if (!existsSync(rootDirectory)) {
    throw new Error(
      `Built-in Persona root directory is missing: ${rootDirectory}`
    );
  }

  const catalog = await readBundledCatalog(rootDirectory);
  const rootEntries = await readdir(rootDirectory, { withFileTypes: true });
  validateCatalogDirectoryCoverage(
    catalog,
    rootEntries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  );
  const personas = await Promise.all(
    catalog.personas.map((entry) =>
      loadBuiltInPersona(join(rootDirectory, entry.directory), entry)
    )
  );

  return personas.sort((left, right) =>
    left.displayName.localeCompare(right.displayName)
  );
}

function validateCatalogDirectoryCoverage(
  catalog: BuiltInPersonaCatalogFile,
  directoryNames: string[]
): void {
  const declaredDirectories = catalog.personas.map((entry) => entry.directory);
  const declaredSet = new Set(declaredDirectories);

  if (declaredSet.size !== declaredDirectories.length) {
    throw new Error("Built-in Persona catalog contains duplicate directories");
  }

  const undeclared = directoryNames.filter((name) => !declaredSet.has(name));

  if (undeclared.length > 0) {
    throw new Error(
      `Built-in Persona directories are not declared in catalog.json: ${undeclared.join(", ")}`
    );
  }

  const directorySet = new Set(directoryNames);
  const missing = declaredDirectories.filter((name) => !directorySet.has(name));

  if (missing.length > 0) {
    throw new Error(
      `Built-in Persona catalog entries have no directory: ${missing.join(", ")}`
    );
  }
}

async function loadBuiltInPersona(
  personaDirectory: string,
  entry: BuiltInPersonaCatalogEntry
): Promise<BuiltInPersonaMetadata> {
  const skillPath = join(personaDirectory, "SKILL.md");

  if (!existsSync(skillPath)) {
    throw new Error(`Built-in Persona Skill is missing: ${skillPath}`);
  }

  const skillMarkdown = await readFile(skillPath, "utf8");
  const frontmatter = parseSkillFrontmatter(skillMarkdown);
  const sourceSlug = basename(personaDirectory);
  const slug = frontmatter.name || sourceSlug;
  const fidelityPath = join(personaDirectory, "FIDELITY.md");

  return {
    id: `built-in:${slug}`,
    slug,
    displayName: entry.displayName,
    description: entry.introduction,
    skillPath,
    fidelityPath: existsSync(fidelityPath) ? fidelityPath : null,
    source: entry.source,
    sourceSlug,
    kind: "built-in"
  };
}

async function readBundledCatalog(
  rootDirectory: string
): Promise<BuiltInPersonaCatalogFile> {
  const catalogPath = join(rootDirectory, "catalog.json");
  let parsed: unknown;

  try {
    parsed = JSON.parse(await readFile(catalogPath, "utf8"));
  } catch (error) {
    throw new Error(`Failed to read built-in Persona catalog: ${catalogPath}`, {
      cause: error
    });
  }

  if (!isRecord(parsed) || parsed.schema !== BUILT_IN_PERSONA_CATALOG_SCHEMA) {
    throw new Error(
      `Built-in Persona catalog must use schema ${BUILT_IN_PERSONA_CATALOG_SCHEMA}: ${catalogPath}`
    );
  }

  if (!Array.isArray(parsed.personas)) {
    throw new Error(`Built-in Persona catalog has no personas array: ${catalogPath}`);
  }

  const personas = parsed.personas.map((entry, index) =>
    parseCatalogEntry(entry, index, rootDirectory, catalogPath)
  );

  return {
    schema: BUILT_IN_PERSONA_CATALOG_SCHEMA,
    personas
  };
}

function parseCatalogEntry(
  value: unknown,
  index: number,
  rootDirectory: string,
  catalogPath: string
): BuiltInPersonaCatalogEntry {
  if (!isRecord(value)) {
    throw new Error(`Built-in Persona catalog entry ${index} is invalid: ${catalogPath}`);
  }

  const source = value.source;

  if (source !== "nuwa-skill-example" && source !== "bundled-persona-skill") {
    throw new Error(
      `Built-in Persona catalog entry ${index} has invalid source: ${String(source)}`
    );
  }

  const entry: BuiltInPersonaCatalogEntry = {
    directory: requireNonEmptyString(value.directory, "directory", index),
    displayName: requireNonEmptyString(value.displayName, "displayName", index),
    introduction: requireNonEmptyString(
      value.introduction,
      "introduction",
      index
    ),
    source,
    repository: requireNonEmptyString(value.repository, "repository", index),
    revision: requireNonEmptyString(value.revision, "revision", index),
    license: requireNonEmptyString(value.license, "license", index),
    licenseFile: requireNonEmptyString(value.licenseFile, "licenseFile", index)
  };

  if (PERSONA_DISPLAY_NAME_DESCRIPTOR_PATTERN.test(entry.displayName)) {
    throw new Error(
      `Built-in Persona catalog entry ${entry.directory} has invalid displayName: ${entry.displayName}`
    );
  }

  if (!/[\u3400-\u9fff]/u.test(entry.introduction)) {
    throw new Error(
      `Built-in Persona catalog entry ${entry.directory} must have a Chinese introduction`
    );
  }

  if (
    !/^(?:upstream:[0-9a-f]{40}|legacy-snapshot:echo-persona@[0-9a-f]{40})$/.test(
      entry.revision
    )
  ) {
    throw new Error(
      `Built-in Persona catalog entry ${entry.directory} has invalid revision: ${entry.revision}`
    );
  }

  const licensePath = join(rootDirectory, entry.licenseFile);

  if (!existsSync(licensePath)) {
    throw new Error(
      `Built-in Persona catalog entry ${entry.directory} is missing its license file: ${licensePath}`
    );
  }

  return entry;
}

function requireNonEmptyString(
  value: unknown,
  field: string,
  index: number
): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      `Built-in Persona catalog entry ${index} has invalid ${field}`
    );
  }

  return value.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSkillFrontmatter(markdown: string): SkillFrontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);

  if (!match?.[1]) {
    return {
      name: "",
      description: ""
    };
  }

  const lines = match[1].split(/\r?\n/);
  let name = "";
  const descriptionLines: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const nameMatch = /^name:\s*(.+)\s*$/.exec(line);

    if (nameMatch?.[1]) {
      name = trimYamlValue(nameMatch[1]);
      continue;
    }

    if (/^description:\s*\|\s*$/.test(line)) {
      index += 1;

      while (index < lines.length) {
        const descriptionLine = lines[index] ?? "";

        if (/^\S/.test(descriptionLine)) {
          index -= 1;
          break;
        }

        descriptionLines.push(descriptionLine.replace(/^\s{2}/, ""));
        index += 1;
      }

      continue;
    }

    const descriptionMatch = /^description:\s*(.+)\s*$/.exec(line);

    if (descriptionMatch?.[1]) {
      descriptionLines.push(trimYamlValue(descriptionMatch[1]));
    }
  }

  return {
    name,
    description: descriptionLines.join("\n").trim()
  };
}

function trimYamlValue(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "");
}
