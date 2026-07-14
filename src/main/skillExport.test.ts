import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation, RuntimeKind } from "../shared/types";
import { ensureAppDataDirectories } from "./appPaths";
import { openCacheStore } from "./cacheStore";
import { createMindMirrorServices } from "./initializeMindMirror";
import { writeBuiltInPersonaFixture } from "./testSupport/builtInPersonaFixture";
import {
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA
} from "./mindMirrorDistillerSkills";
import type { RuntimeAdapter } from "./runtimeAdapter";
import {
  exportGeneratedPersonaSkill,
  GENERATED_PERSONA_SKILL_EXPORT_FILES,
  MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES
} from "./skillExport";

describe("Generated Persona Skill Export", () => {
  it("exports v2 manifest artifacts and excludes raw source material", async () => {
    const root = await makeTempDirectory("mindmirror-skill-export");
    const personasRoot = await makePersonaFixture(root);
    const distillerRoot = await makeDistillerSkillsFixture(root);
    const exportPath = await makeManualExportFile(root);
    const invocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter = makeRuntimeAdapter("codex", invocations);
    const services = await createMindMirrorServices({
      userDataPath: join(root, "user-data"),
      builtInPersonasPath: personasRoot,
      distillerSkillRootPath: distillerRoot,
      codexRuntimeAdapter
    });
    await services.importWeChatManualExport({ sourcePath: exportPath });
    const sourcePackage = await services.createSourceMaterialPackage({
      contactUsername: "alice"
    });
    const distillation = await services.distillFriendPersona({
      runtime: "codex",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });

    if (!distillation.persona) {
      throw new Error("Expected generated persona.");
    }

    const exported = await services.exportGeneratedPersonaSkill(
      distillation.persona.id
    );
    const exportedFiles = (await readdir(exported.directory)).sort();

    expect(exported).toMatchObject({
      personaId: distillation.persona.id,
      personaDisplayName: "Alice Wang",
      sourceSkillDirectory: distillation.distillation.generatedSkillDirectory,
      files: [...MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES]
    });
    expect(exportedFiles).toEqual(
      [...MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES].sort()
    );
    await expect(stat(join(exported.directory, "SKILL.md"))).resolves.toBeTruthy();
    await expect(stat(join(exported.directory, "profile.md"))).resolves.toBeTruthy();
    await expect(
      stat(join(exported.directory, "messages.jsonl"))
    ).rejects.toThrow();
    await expect(
      stat(join(exported.directory, "raw-chat-cache.json"))
    ).rejects.toThrow();
    await expect(
      stat(join(exported.directory, "source-material-package"))
    ).rejects.toThrow();
    await expect(stat(sourcePackage.messagesPath)).resolves.toBeTruthy();
    await expect(stat(sourcePackage.transcriptPath)).resolves.toBeTruthy();
    services.close();
  });

  it("reports v2 manifest artifact failures without damaging generated artifacts", async () => {
    const root = await makeTempDirectory("mindmirror-skill-export-failure");
    const personasRoot = await makePersonaFixture(root);
    const distillerRoot = await makeDistillerSkillsFixture(root);
    const exportPath = await makeManualExportFile(root);
    const invocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter = makeRuntimeAdapter("codex", invocations);
    const services = await createMindMirrorServices({
      userDataPath: join(root, "user-data"),
      builtInPersonasPath: personasRoot,
      distillerSkillRootPath: distillerRoot,
      codexRuntimeAdapter
    });
    await services.importWeChatManualExport({ sourcePath: exportPath });
    const sourcePackage = await services.createSourceMaterialPackage({
      contactUsername: "alice"
    });
    const distillation = await services.distillFriendPersona({
      runtime: "codex",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });

    if (!distillation.persona || !distillation.distillation.generatedSkillDirectory) {
      throw new Error("Expected generated persona.");
    }

    await rm(join(distillation.distillation.generatedSkillDirectory, "style.md"));

    await expect(
      services.exportGeneratedPersonaSkill(distillation.persona.id)
    ).rejects.toThrow("style.md");
    await expect(
      stat(join(distillation.distillation.generatedSkillDirectory, "SKILL.md"))
    ).resolves.toBeTruthy();
    await expect(stat(sourcePackage.messagesPath)).resolves.toBeTruthy();
    services.close();
  });

  it("keeps legacy dot-skill export compatibility and sanitizes slugs", async () => {
    const root = await makeTempDirectory("mindmirror-skill-export-slug");
    const appData = ensureAppDataDirectories(join(root, "user-data"));
    const store = await openCacheStore({
      dbPath: appData.databasePath
    });
    const skillDirectory = join(
      appData.generatedPersonaSkills,
      "dot-skill",
      "relationship",
      "unsafe"
    );
    await writeLegacyGeneratedSkill(skillDirectory, "Unsafe Persona");
    const now = new Date().toISOString();
    const persona = store.upsertGeneratedPersona({
      id: "generated:unsafe",
      slug: "../raw chat cache",
      displayName: "Unsafe Persona",
      description: "Generated relationship Persona Skill.",
      skillPath: join(skillDirectory, "SKILL.md"),
      fidelityPath: null,
      source: "dot-skill-relationship",
      sourceSlug: "../raw chat cache",
      kind: "generated"
    });
    store.saveFriendDistillation({
      id: "friend-distillation:unsafe",
      contactUsername: "unsafe",
      contactDisplayName: "Unsafe Persona",
      packageId: "source-package:unsafe",
      sourceMaterialPackageDirectory: join(appData.sourceMaterialPackages, "unsafe"),
      runtime: "codex",
      status: "ready",
      distillationKind: "friend",
      dotSkillPath: join(root, "dot-skill", "SKILL.md"),
      distillerSkillPath: join(root, "dot-skill", "SKILL.md"),
      artifactContractVersion: "legacy-dot-skill-relationship",
      generatedSkillDirectory: skillDirectory,
      personaId: persona.id,
      skillPath: persona.skillPath,
      errorMessage: null,
      startedAt: now,
      completedAt: now,
      updatedAt: now
    });

    const exported = await exportGeneratedPersonaSkill({
      store,
      appData,
      personaId: persona.id
    });
    const exportRelativePath = relative(appData.exports, exported.directory);

    expect(exported.files).toEqual([...GENERATED_PERSONA_SKILL_EXPORT_FILES]);
    expect((await readdir(exported.directory)).sort()).toEqual(
      [...GENERATED_PERSONA_SKILL_EXPORT_FILES].sort()
    );
    expect(exportRelativePath.startsWith("..")).toBe(false);
    expect(isAbsolute(exportRelativePath)).toBe(false);
    expect(basename(exported.directory)).toMatch(/^raw-chat-cache-/);
    await expect(stat(join(exported.directory, "SKILL.md"))).resolves.toBeTruthy();
    store.close();
  });
});

function makeRuntimeAdapter(
  runtime: RuntimeKind,
  invocations: RuntimeInvocation[]
): RuntimeAdapter {
  return {
    getStatus: async () => ({
      runtime,
      available: true,
      command: `fake-${runtime}`,
      checkedAt: "2026-07-05T00:00:00.000Z",
      version: `${runtime} 1.0.0`,
      error: null
    }),
    invoke: async (invocation) => {
      invocations.push(invocation);

      if (invocation.personaId === "distillation-skill:mindmirror:friend") {
        const contract = parseDistillationContract(invocation);
        await writeV2GeneratedSkill(contract.output.skillDirectory, {
          displayName: "Alice Wang",
          distillationKind: contract.distillationKind,
          sourceMaterialPackageDirectory: contract.sourceMaterialPackage.directory
        });

        return {
          runtime,
          content: "mindmirror distiller completed"
        };
      }

      return {
        runtime,
        content: "generated friend chat reply"
      };
    }
  };
}

function parseDistillationContract(invocation: RuntimeInvocation): any {
  const match =
    /<mindmirror_friend_distillation_contract>\n([\s\S]*?)\n<\/mindmirror_friend_distillation_contract>/.exec(
      invocation.userMessage
    );

  if (!match?.[1]) {
    throw new Error("Missing distillation contract.");
  }

  return JSON.parse(match[1]);
}

async function writeV2GeneratedSkill(
  skillDirectory: string,
  options: {
    displayName: string;
    distillationKind: string;
    sourceMaterialPackageDirectory: string;
  }
): Promise<void> {
  await mkdir(skillDirectory, { recursive: true });
  const artifacts = [...MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS];
  await Promise.all([
    writeFile(
      join(skillDirectory, "SKILL.md"),
      `---
name: alice-wang
description: Generated MindMirror Persona Skill for Alice Wang.
user-invocable: true
---

# ${options.displayName}
`,
      "utf8"
    ),
    writeFile(join(skillDirectory, "profile.md"), "Profile content.\n", "utf8"),
    writeFile(join(skillDirectory, "memory.md"), "Memory content.\n", "utf8"),
    writeFile(join(skillDirectory, "style.md"), "Style content.\n", "utf8"),
    writeFile(
      join(skillDirectory, "interaction-rules.md"),
      "Interaction rules.\n",
      "utf8"
    ),
    writeFile(
      join(skillDirectory, "source-summary.md"),
      "Source summary.\n",
      "utf8"
    ),
    writeFile(
      join(skillDirectory, "manifest.json"),
      `${JSON.stringify(
        {
          schema: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
          distillationKind: options.distillationKind,
          sourceMaterialPackageDirectory: options.sourceMaterialPackageDirectory,
          artifacts,
          generatedAt: "2026-07-05T00:00:00.000Z"
        },
        null,
        2
      )}\n`,
      "utf8"
    ),
    writeFile(join(skillDirectory, "meta.json"), "{}\n", "utf8"),
    writeFile(join(skillDirectory, "messages.jsonl"), "{\"raw\":true}\n", "utf8"),
    writeFile(
      join(skillDirectory, "raw-chat-cache.json"),
      "{\"raw\":true}\n",
      "utf8"
    )
  ]);
  await mkdir(join(skillDirectory, "source-material-package"), { recursive: true });
  await writeFile(
    join(skillDirectory, "source-material-package", "transcript.md"),
    "raw transcript\n",
    "utf8"
  );
}

async function writeLegacyGeneratedSkill(
  skillDirectory: string,
  displayName: string
): Promise<void> {
  await mkdir(skillDirectory, { recursive: true });
  await Promise.all([
    writeFile(
      join(skillDirectory, "SKILL.md"),
      `---
name: legacy-persona
description: Generated relationship Persona Skill.
user-invocable: true
---

# ${displayName}
`,
      "utf8"
    ),
    writeFile(join(skillDirectory, "work.md"), "Work content.\n", "utf8"),
    writeFile(join(skillDirectory, "persona.md"), "Persona content.\n", "utf8"),
    writeFile(join(skillDirectory, "work_skill.md"), "Work skill.\n", "utf8"),
    writeFile(join(skillDirectory, "persona_skill.md"), "Persona skill.\n", "utf8"),
    writeFile(join(skillDirectory, "manifest.json"), "{}\n", "utf8"),
    writeFile(join(skillDirectory, "meta.json"), "{}\n", "utf8")
  ]);
}

async function makeDistillerSkillsFixture(root: string): Promise<string> {
  const distillerRoot = join(root, "distillers");
  const files = new Map<string, string>([
    ["friend/SKILL.md", "---\nname: mindmirror-friend-distiller\n---\n"],
    [
      "intimate-partner/SKILL.md",
      "---\nname: mindmirror-intimate-partner-distiller\n---\n"
    ],
    ["colleague/SKILL.md", "---\nname: mindmirror-colleague-distiller\n---\n"],
    ["celebrity/SKILL.md", "---\nname: mindmirror-celebrity-distiller\n---\n"]
  ]);

  for (const [relativePath, content] of files) {
    const filePath = join(distillerRoot, relativePath);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content, "utf8");
  }

  return distillerRoot;
}

async function makeManualExportFile(root: string): Promise<string> {
  const exportPath = join(root, "wechat-export.json");
  await writeFile(
    exportPath,
    JSON.stringify({
      format: "mindmirror.wechat.manual-import.v1",
      contacts: [
        {
          username: "alice",
          displayName: "Alice Wang",
          isGroup: false
        }
      ],
      conversations: [
        {
          contactUsername: "alice",
          messages: [
            {
              localId: "101",
              timestamp: 1783155600,
              timeText: "2026-07-04 10:20",
              senderName: "",
              content: "早，今天看一下方案。",
              messageType: "text"
            },
            {
              localId: "102",
              timestamp: 1783155900,
              timeText: "2026-07-04 10:25",
              senderName: "Alice Wang",
              content: "可以，我发你图片。",
              messageType: "text"
            }
          ]
        }
      ]
    }),
    "utf8"
  );
  return exportPath;
}

async function makePersonaFixture(root: string): Promise<string> {
  const personasRoot = join(root, "built-in-personas");
  await writeBuiltInPersonaFixture(personasRoot);
  return personasRoot;
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
