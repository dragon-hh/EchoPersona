import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { resolveVendoredDotSkill } from "./vendoredDotSkill";

describe("Vendored dot-skill snapshot", () => {
  it("locates the fixed relationship entry, prompt, and tool resources bundled with the app", () => {
    const root = join(process.cwd(), "resources", "distillation-skills", "dot-skill");
    const snapshot = resolveVendoredDotSkill(root);

    expect(snapshot).toMatchObject({
      rootDirectory: root,
      skillPath: join(root, "SKILL.md"),
      snapshotPath: join(root, "snapshot.json"),
      relationship: {
        intakePromptPath: join(root, "prompts", "relationship", "intake.md"),
        personaAnalyzerPromptPath: join(
          root,
          "prompts",
          "relationship",
          "persona_analyzer.md"
        ),
        personaBuilderPromptPath: join(
          root,
          "prompts",
          "relationship",
          "persona_builder.md"
        ),
        mergerPromptPath: join(root, "prompts", "relationship", "merger.md"),
        workAnalyzerPromptPath: join(root, "prompts", "work_analyzer.md"),
        workBuilderPromptPath: join(root, "prompts", "work_builder.md")
      },
      tools: {
        skillWriterPath: join(root, "tools", "skill_writer.py"),
        skillPresetsPath: join(root, "tools", "skill_presets.py"),
        skillSchemaPath: join(root, "tools", "skill_schema.py")
      }
    });
  });
});
