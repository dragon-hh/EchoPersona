import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  BUILT_IN_PERSONA_AVATAR_URLS,
  getBuiltInPersonaAvatarUrl
} from "./builtInPersonaAvatars";

describe("built-in Persona avatars", () => {
  it("has a checked-in photo mapping for every catalog Persona", async () => {
    const catalog = JSON.parse(
      await readFile(
        join(process.cwd(), "resources", "built-in-personas", "catalog.json"),
        "utf8"
      )
    ) as { personas: Array<{ directory: string }> };

    expect(Object.keys(BUILT_IN_PERSONA_AVATAR_URLS).sort()).toEqual(
      catalog.personas.map((persona) => persona.directory).sort()
    );

    for (const avatarUrl of Object.values(BUILT_IN_PERSONA_AVATAR_URLS)) {
      expect(avatarUrl).toMatch(/\.jpg(?:$|\?)/i);
      const assetName = basename(new URL(avatarUrl).pathname);
      const asset = await stat(
        join(process.cwd(), "src", "renderer", "assets", "avatars", assetName)
      );
      expect(asset.isFile()).toBe(true);
    }
  });

  it("reuses one real-person photo for duplicate Marx Persona Skills", () => {
    expect(BUILT_IN_PERSONA_AVATAR_URLS["karl-marx"]).toBe(
      BUILT_IN_PERSONA_AVATAR_URLS["karlmarx-skill"]
    );
  });

  it("returns null for generated Personas", () => {
    expect(
      getBuiltInPersonaAvatarUrl({
        kind: "generated",
        sourceSlug: "generated-friend"
      })
    ).toBeNull();
  });

  it("fails visibly when a built-in Persona has no photo mapping", () => {
    expect(() =>
      getBuiltInPersonaAvatarUrl({
        kind: "built-in",
        sourceSlug: "missing-persona"
      })
    ).toThrow("Built-in Persona avatar is missing for missing-persona");
  });
});
