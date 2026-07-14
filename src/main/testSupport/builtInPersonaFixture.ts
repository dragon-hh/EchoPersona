import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function writeBuiltInPersonaFixture(root: string): Promise<void> {
  const directory = "naval-perspective";
  const licenseFile = "LICENSE.example--naval-perspective";
  const personaDirectory = join(root, directory);
  await mkdir(personaDirectory, { recursive: true });
  await Promise.all([
    writeFile(
      join(personaDirectory, "SKILL.md"),
      `---
name: naval-perspective
description: |
  Naval Ravikant's thinking system.
---

# Naval Ravikant · 思维操作系统
`,
      "utf8"
    ),
    writeFile(join(root, licenseFile), "MIT License\n", "utf8"),
    writeFile(
      join(root, "catalog.json"),
      `${JSON.stringify(
        {
          schema: "mindmirror.built-in-persona-catalog.v2",
          personas: [
            {
              directory,
              displayName: "Naval Ravikant",
              introduction:
                "Naval Ravikant 是美国企业家与投资人，以对财富、杠杆、特定知识与幸福的思考受到关注。",
              source: "bundled-persona-skill",
              repository: "https://github.com/example/naval-perspective",
              revision:
                "upstream:0123456789abcdef0123456789abcdef01234567",
              license: "MIT",
              licenseFile
            }
          ]
        },
        null,
        2
      )}\n`,
      "utf8"
    )
  ]);
}
