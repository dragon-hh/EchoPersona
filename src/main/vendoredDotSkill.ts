import { existsSync } from "node:fs";
import { join } from "node:path";

export interface VendoredDotSkillSnapshot {
  rootDirectory: string;
  skillPath: string;
  snapshotPath: string;
  relationship: {
    intakePromptPath: string;
    personaAnalyzerPromptPath: string;
    personaBuilderPromptPath: string;
    mergerPromptPath: string;
    workAnalyzerPromptPath: string;
    workBuilderPromptPath: string;
  };
  tools: {
    skillWriterPath: string;
    skillPresetsPath: string;
    skillSchemaPath: string;
  };
}

export function resolveVendoredDotSkill(
  rootDirectory = defaultVendoredDotSkillRoot()
): VendoredDotSkillSnapshot {
  const snapshot: VendoredDotSkillSnapshot = {
    rootDirectory,
    skillPath: join(rootDirectory, "SKILL.md"),
    snapshotPath: join(rootDirectory, "snapshot.json"),
    relationship: {
      intakePromptPath: join(rootDirectory, "prompts", "relationship", "intake.md"),
      personaAnalyzerPromptPath: join(
        rootDirectory,
        "prompts",
        "relationship",
        "persona_analyzer.md"
      ),
      personaBuilderPromptPath: join(
        rootDirectory,
        "prompts",
        "relationship",
        "persona_builder.md"
      ),
      mergerPromptPath: join(rootDirectory, "prompts", "relationship", "merger.md"),
      workAnalyzerPromptPath: join(rootDirectory, "prompts", "work_analyzer.md"),
      workBuilderPromptPath: join(rootDirectory, "prompts", "work_builder.md")
    },
    tools: {
      skillWriterPath: join(rootDirectory, "tools", "skill_writer.py"),
      skillPresetsPath: join(rootDirectory, "tools", "skill_presets.py"),
      skillSchemaPath: join(rootDirectory, "tools", "skill_schema.py")
    }
  };

  for (const [label, path] of Object.entries(flattenSnapshotPaths(snapshot))) {
    if (!existsSync(path)) {
      throw new Error(`Vendored dot-skill snapshot is missing ${label}: ${path}`);
    }
  }

  return snapshot;
}

function defaultVendoredDotSkillRoot(): string {
  const candidates = [
    process.env.MINDMIRROR_DOT_SKILL_DIR,
    join(process.cwd(), "resources", "distillation-skills", "dot-skill"),
    join(process.resourcesPath ?? "", "distillation-skills", "dot-skill")
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

function flattenSnapshotPaths(
  snapshot: VendoredDotSkillSnapshot
): Record<string, string> {
  return {
    "entry SKILL.md": snapshot.skillPath,
    "snapshot metadata": snapshot.snapshotPath,
    "relationship intake prompt": snapshot.relationship.intakePromptPath,
    "relationship persona analyzer prompt":
      snapshot.relationship.personaAnalyzerPromptPath,
    "relationship persona builder prompt":
      snapshot.relationship.personaBuilderPromptPath,
    "relationship merger prompt": snapshot.relationship.mergerPromptPath,
    "shared work analyzer prompt": snapshot.relationship.workAnalyzerPromptPath,
    "shared work builder prompt": snapshot.relationship.workBuilderPromptPath,
    "skill writer tool": snapshot.tools.skillWriterPath,
    "skill presets tool": snapshot.tools.skillPresetsPath,
    "skill schema tool": snapshot.tools.skillSchemaPath
  };
}
