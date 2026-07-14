import { mkdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeInvocation, RuntimeKind } from "../shared/types";
import { createMindMirrorServices } from "./initializeMindMirror";
import { writeBuiltInPersonaFixture } from "./testSupport/builtInPersonaFixture";
import {
  MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS,
  MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA
} from "./mindMirrorDistillerSkills";
import type { RuntimeAdapter } from "./runtimeAdapter";

describe("Single Friend MindMirror Distillation", () => {
  it("invokes the friend distiller and records v2 generated Persona Skill artifacts", async () => {
    const root = await makeTempDirectory("mindmirror-friend-distillation");
    const personasRoot = await makePersonaFixture(root);
    const distillerRoot = await makeDistillerSkillsFixture(root);
    const exportPath = await makeManualExportFile(root);
    const invocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter = makeRuntimeAdapter("codex", invocations, {
      onDistillation: async (invocation) => {
        const contract = parseDistillationContract(invocation);
        await writeGeneratedSkill(contract.output.skillDirectory, {
          displayName: "Alice Wang",
          distillationKind: contract.distillationKind,
          sourceMaterialPackageDirectory: contract.sourceMaterialPackage.directory
        });
        return "mindmirror distiller completed";
      }
    });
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

    const result = await services.distillFriendPersona({
      runtime: "codex",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });

    const distillationInvocation = invocations[0];
    if (!distillationInvocation || !result.persona) {
      throw new Error("Expected distillation invocation and generated persona.");
    }

    const contract = parseDistillationContract(distillationInvocation);
    expect(distillationInvocation).toMatchObject({
      runtime: "codex",
      invocationKind: "artifact-task",
      personaId: "distillation-skill:mindmirror:friend",
      personaSkillPath: join(distillerRoot, "friend", "SKILL.md")
    });
    expect(distillationInvocation.userMessage).toContain(
      `[$mindmirror-friend-distiller](${join(distillerRoot, "friend", "SKILL.md")})`
    );
    expect(contract).toMatchObject({
      task: "mindmirror.wechat-friend-distillation.v2",
      distillationKind: "friend",
      artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
      sourceMaterialPackage: {
        packageId: sourcePackage.packageId,
        directory: sourcePackage.directory,
        transcriptMarkdown: sourcePackage.transcriptPath,
        messagesJsonl: sourcePackage.messagesPath,
        metadataJson: sourcePackage.metadataPath,
        targetContact: {
          username: "alice",
          displayName: "Alice Wang"
        }
      },
      distillerSkill: {
        kind: "friend",
        label: "朋友",
        skillPath: join(distillerRoot, "friend", "SKILL.md")
      },
      output: {
        baseDir: join(
          root,
          "user-data",
          "persona-skills",
          "generated",
          "mindmirror",
          "friend"
        ),
        slug: "wechat-YWxpY2U",
        expectedArtifacts: [...MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS]
      }
    });
    await expect(stat(join(contract.output.skillDirectory, "SKILL.md"))).resolves.toBeTruthy();
    await expect(stat(join(contract.output.skillDirectory, "profile.md"))).resolves.toBeTruthy();
    expect(result.distillation).toMatchObject({
      status: "ready",
      contactUsername: "alice",
      contactDisplayName: "Alice Wang",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend",
      distillerSkillPath: join(distillerRoot, "friend", "SKILL.md"),
      artifactContractVersion: MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA,
      generatedSkillDirectory: contract.output.skillDirectory,
      errorMessage: null,
      runtimeSessionId: "thread:fake-distillation",
      runtimeProgress: "mindmirror progress"
    });
    expect(result.persona).toMatchObject({
      id: "generated:mindmirror:wechat-YWxpY2U",
      displayName: "Alice Wang",
      kind: "generated",
      source: "mindmirror-distiller",
      skillPath: join(contract.output.skillDirectory, "SKILL.md")
    });
    expect(services.getBootstrapState().personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona.id,
          displayName: "Alice Wang",
          kind: "generated"
        })
      ])
    );

    const opened = services.openPersona(result.persona.id);
    await services.sendChatMessage({
      runtime: "codex",
      personaId: opened.persona.id,
      conversationId: opened.conversation.id,
      userMessage: "你还记得昨天聊什么吗？",
      context: []
    });

    const chatInvocation = invocations[1];
    expect(chatInvocation).toMatchObject({
      runtime: "codex",
      personaId: result.persona.id,
      personaSkillPath: result.persona.skillPath
    });
    const hiddenState = services.hideFriendFromChatList(result.persona.id);
    expect(hiddenState.personas).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({
          id: result.persona.id
        })
      ])
    );
    expect(hiddenState.hiddenPersonas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona.id,
          displayName: "Alice Wang"
        })
      ])
    );
    expect(hiddenState.friendDistillations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.distillation.id,
          personaId: result.persona.id,
          sourceMaterialPackageDirectory: sourcePackage.directory,
          generatedSkillDirectory: contract.output.skillDirectory,
          skillPath: result.persona.skillPath
        })
      ])
    );
    await expect(stat(sourcePackage.transcriptPath)).resolves.toBeTruthy();
    await expect(stat(sourcePackage.messagesPath)).resolves.toBeTruthy();
    await expect(stat(sourcePackage.metadataPath)).resolves.toBeTruthy();
    await expect(stat(result.persona.skillPath)).resolves.toBeTruthy();
    const restoredState = services.restoreFriendToChatList(
      result.persona.id
    );
    expect(restoredState.personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona.id,
          displayName: "Alice Wang"
        })
      ])
    );
    expect(restoredState.hiddenPersonas).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({
          id: result.persona.id
        })
      ])
    );
    services.close();
  });

  it("rejects non-colleague v2 skills that contain work-template terms", async () => {
    const root = await makeTempDirectory("mindmirror-friend-distillation-terms");
    const personasRoot = await makePersonaFixture(root);
    const distillerRoot = await makeDistillerSkillsFixture(root);
    const exportPath = await makeManualExportFile(root);
    const codexRuntimeAdapter = makeRuntimeAdapter("codex", [], {
      onDistillation: async (invocation) => {
        const contract = parseDistillationContract(invocation);
        await writeGeneratedSkill(contract.output.skillDirectory, {
          displayName: "Alice Wang",
          distillationKind: contract.distillationKind,
          sourceMaterialPackageDirectory: contract.sourceMaterialPackage.directory,
          skillBody: "## Code Review\n这是不该出现在朋友类型里的工作模板。"
        });
        return "bad skill completed";
      }
    });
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

    const result = await services.distillFriendPersona({
      runtime: "codex",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });

    expect(result.distillation).toMatchObject({
      status: "failed",
      distillationKind: "friend",
      errorMessage: expect.stringContaining("Code Review")
    });
    expect(result.persona).toMatchObject({
      id: "generated:mindmirror:wechat-YWxpY2U",
      kind: "generated"
    });
    services.close();
  });

  it("keeps an added friend visible when MindMirror distillation fails", async () => {
    const root = await makeTempDirectory("mindmirror-friend-distillation-failure");
    const personasRoot = await makePersonaFixture(root);
    const distillerRoot = await makeDistillerSkillsFixture(root);
    const exportPath = await makeManualExportFile(root);
    const invocations: RuntimeInvocation[] = [];
    const codexRuntimeAdapter = makeRuntimeAdapter("codex", invocations, {
      onDistillation: async () => {
        throw new Error("mindmirror friend distiller failed intentionally");
      }
    });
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

    const result = await services.distillFriendPersona({
      runtime: "codex",
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });

    expect(result.persona).toMatchObject({
      id: "generated:mindmirror:wechat-YWxpY2U",
      displayName: "Alice Wang",
      kind: "generated",
      skillPath: expect.stringContaining(join("mindmirror", "friend", "wechat-YWxpY2U", "SKILL.md"))
    });
    expect(result.distillation).toMatchObject({
      status: "failed",
      personaId: result.persona?.id,
      skillPath: result.persona?.skillPath,
      distillationKind: "friend"
    });
    expect(result.distillation.errorMessage).toContain(
      "mindmirror friend distiller failed intentionally"
    );
    expect(services.getBootstrapState().personas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: result.persona?.id,
          displayName: "Alice Wang",
          kind: "generated"
        })
      ])
    );
    expect(invocations[0]).toMatchObject({
      personaSkillPath: join(distillerRoot, "friend", "SKILL.md"),
      invocationKind: "artifact-task"
    });
    services.close();
  });
});

interface RuntimeAdapterOptions {
  onDistillation: (invocation: RuntimeInvocation) => Promise<string>;
}

function makeRuntimeAdapter(
  runtime: RuntimeKind,
  invocations: RuntimeInvocation[],
  options: RuntimeAdapterOptions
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
    invoke: async (invocation, observer) => {
      invocations.push(invocation);

      if (invocation.personaId.startsWith("distillation-skill:mindmirror:")) {
        observer?.({
          type: "session",
          runtime,
          sessionId: "thread:fake-distillation"
        });
        observer?.({
          type: "content",
          runtime,
          content: "mindmirror progress",
          mode: "replace"
        });
        return {
          runtime,
          content: await options.onDistillation(invocation),
          sessionId: "thread:fake-distillation"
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

async function writeGeneratedSkill(
  skillDirectory: string,
  options: {
    displayName: string;
    distillationKind: string;
    sourceMaterialPackageDirectory: string;
    skillBody?: string;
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

${options.skillBody ?? "基于聊天材料生成的朋友式对话规则。"}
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
