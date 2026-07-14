import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

import {
  loadBuiltInPersonaCatalog,
  parseSkillFrontmatter
} from "./builtInPersonaCatalog";

describe("Built-in Persona Catalog", () => {
  it("fails when the bundled Persona root directory is missing", async () => {
    const missingRoot = join(
      tmpdir(),
      `mindmirror-missing-catalog-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );

    await expect(loadBuiltInPersonaCatalog(missingRoot)).rejects.toThrow(
      /root directory is missing/i
    );
  });

  it("parses nuwa-skill style frontmatter", () => {
    const parsed = parseSkillFrontmatter(`---
name: munger-perspective
description: |
  Line one.
  Line two.
---

# 查理·芒格 · 思维操作系统
`);

    expect(parsed).toEqual({
      name: "munger-perspective",
      description: "Line one.\nLine two."
    });
  });

  it("loads static Persona Skill metadata from bundled skill directories", async () => {
    const root = await makeTempDirectory();
    const personaDir = join(root, "munger-perspective");
    await mkdir(personaDir, { recursive: true });
    await writeFile(
      join(root, "catalog.json"),
      JSON.stringify(
        {
          schema: "mindmirror.built-in-persona-catalog.v2",
          personas: [
            {
              directory: "munger-perspective",
              displayName: "查理·芒格",
              introduction:
                "查理·芒格是美国投资家，以多元思维模型、逆向思考和对认知偏误的研究闻名。",
              source: "bundled-persona-skill",
              repository: "https://github.com/example/munger-perspective",
              revision:
                "upstream:0123456789abcdef0123456789abcdef01234567",
              license: "MIT",
              licenseFile: "LICENSE.example--munger-perspective"
            }
          ]
        },
        null,
        2
      ),
      "utf8"
    );
    await writeFile(
      join(root, "LICENSE.example--munger-perspective"),
      "MIT License",
      "utf8"
    );
    await writeFile(
      join(personaDir, "SKILL.md"),
      `---
name: munger-perspective
description: |
  Decision support from Munger's perspective.
---

# 查理·芒格 · 思维操作系统
`,
      "utf8"
    );
    await writeFile(join(personaDir, "FIDELITY.md"), "# Fidelity", "utf8");

    const catalog = await loadBuiltInPersonaCatalog(root);

    expect(catalog).toEqual([
      expect.objectContaining({
        id: "built-in:munger-perspective",
        slug: "munger-perspective",
        displayName: "查理·芒格",
        description:
          "查理·芒格是美国投资家，以多元思维模型、逆向思考和对认知偏误的研究闻名。",
        source: "bundled-persona-skill",
        sourceSlug: "munger-perspective",
        kind: "built-in"
      })
    ]);
    expect(catalog[0]?.skillPath).toBe(join(personaDir, "SKILL.md"));
    expect(catalog[0]?.fidelityPath).toBe(join(personaDir, "FIDELITY.md"));
  });

  it("fails when a bundled Persona Skill directory is not declared", async () => {
    const root = await makeTempDirectory();
    const personaDir = join(root, "unlisted-perspective");
    await mkdir(personaDir, { recursive: true });
    await writeFile(
      join(root, "catalog.json"),
      JSON.stringify(
        {
          schema: "mindmirror.built-in-persona-catalog.v2",
          personas: []
        },
        null,
        2
      ),
      "utf8"
    );
    await writeFile(
      join(personaDir, "SKILL.md"),
      "---\nname: unlisted-perspective\ndescription: Unlisted.\n---\n\n# Unlisted",
      "utf8"
    );

    await expect(loadBuiltInPersonaCatalog(root)).rejects.toThrow(
      /not declared.*unlisted-perspective/i
    );
  });

  it("fails when bundled provenance does not identify an immutable revision", async () => {
    const root = await makeTempDirectory();
    const personaDir = join(root, "mutable-perspective");
    await mkdir(personaDir, { recursive: true });
    await writeFile(
      join(root, "catalog.json"),
      JSON.stringify(
        {
          schema: "mindmirror.built-in-persona-catalog.v2",
          personas: [
            {
              directory: "mutable-perspective",
              displayName: "测试人物",
              introduction: "测试人物是一位用于验证不可变来源版本约束的虚构测试对象。",
              source: "bundled-persona-skill",
              repository: "https://github.com/example/mutable-perspective",
              revision: "main",
              license: "MIT",
              licenseFile: "LICENSE.example--mutable-perspective"
            }
          ]
        },
        null,
        2
      ),
      "utf8"
    );
    await writeFile(
      join(root, "LICENSE.example--mutable-perspective"),
      "MIT License",
      "utf8"
    );
    await writeFile(
      join(personaDir, "SKILL.md"),
      "---\nname: mutable-perspective\ndescription: Mutable.\n---\n\n# Mutable",
      "utf8"
    );

    await expect(loadBuiltInPersonaCatalog(root)).rejects.toThrow(
      /invalid revision.*main/i
    );
  });

  it("rejects a display name that contains Persona framework descriptors", async () => {
    const root = await makeTempDirectory();
    const personaDir = join(root, "described-perspective");
    await mkdir(personaDir, { recursive: true });
    await writeFile(
      join(root, "catalog.json"),
      JSON.stringify(
        {
          schema: "mindmirror.built-in-persona-catalog.v2",
          personas: [
            {
              directory: "described-perspective",
              displayName: "测试人物 · 思维操作系统",
              introduction:
                "测试人物是一位用于验证显示名称不得混入框架描述词的测试对象。",
              source: "bundled-persona-skill",
              repository: "https://github.com/example/described-perspective",
              revision:
                "upstream:0123456789abcdef0123456789abcdef01234567",
              license: "MIT",
              licenseFile: "LICENSE.example--described-perspective"
            }
          ]
        },
        null,
        2
      ),
      "utf8"
    );
    await writeFile(
      join(root, "LICENSE.example--described-perspective"),
      "MIT License",
      "utf8"
    );
    await writeFile(
      join(personaDir, "SKILL.md"),
      "---\nname: described-perspective\ndescription: Test.\n---\n\n# Test",
      "utf8"
    );

    await expect(loadBuiltInPersonaCatalog(root)).rejects.toThrow(
      /invalid displayName.*思维操作系统/i
    );
  });

  it("loads every checked-in Built-in Persona with unique ids and correct sources", async () => {
    const root = join(process.cwd(), "resources", "built-in-personas");

    const catalog = await loadBuiltInPersonaCatalog(root);

    expect(catalog).toHaveLength(22);
    expect(new Set(catalog.map((persona) => persona.id)).size).toBe(22);
    expect(
      catalog.filter((persona) => persona.source === "nuwa-skill-example")
    ).toHaveLength(13);
    expect(
      catalog.filter((persona) => persona.source === "bundled-persona-skill")
    ).toHaveLength(9);
    expect(catalog.map((persona) => persona.slug)).toEqual(
      expect.arrayContaining([
        "buffett-perspective",
        "guodegang-perspective",
        "luxun-perspective",
        "zizek"
      ])
    );

    expect(
      Object.fromEntries(
        catalog.map((persona) => [persona.sourceSlug, persona.displayName])
      )
    ).toMatchObject({
      "karlmarx-skill": "KarlMarx",
      "taleb-perspective": "塔勒布"
    });

    const forbiddenDisplayNameDescriptors =
      /视角|虚构版|思维操作系统|操作系统|Framework|Perspective|方法论|AI Colleague|批判的武器|式批判/i;

    for (const persona of catalog) {
      expect(persona.displayName).not.toMatch(forbiddenDisplayNameDescriptors);
      expect(persona.description).toMatch(/[\u3400-\u9fff]/u);
      expect(persona.description.length).toBeGreaterThan(20);
      expect(persona.description.length).toBeLessThan(120);
    }
  });

  it("exposes only the selected self-contained Mao Persona", async () => {
    const root = join(process.cwd(), "resources", "built-in-personas");

    const catalog = await loadBuiltInPersonaCatalog(root);

    expect(
      catalog
        .filter((persona) => persona.displayName === "毛泽东")
        .map((persona) => ({
          id: persona.id,
          sourceSlug: persona.sourceSlug
        }))
    ).toEqual([
      {
        id: "built-in:mao-zedong-perspective",
        sourceSlug: "mao-zedong-perspective"
      }
    ]);
  });
});

async function makeTempDirectory(): Promise<string> {
  const root = join(
    tmpdir(),
    `mindmirror-catalog-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
