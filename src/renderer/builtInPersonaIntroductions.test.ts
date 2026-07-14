import { describe, expect, it } from "vitest";

import { getBuiltInPersonaIntroduction } from "./builtInPersonaIntroductions";

describe("built-in Persona introductions", () => {
  it("returns the catalog-backed Chinese introduction", () => {
    expect(
      getBuiltInPersonaIntroduction({
        id: "built-in:andrej-karpathy-perspective",
        kind: "built-in",
        description:
          "Andrej Karpathy 是人工智能研究者与教育者，以神经网络教学和工程实践广为人知。"
      })
    ).toBe(
      "Andrej Karpathy 是人工智能研究者与教育者，以神经网络教学和工程实践广为人知。"
    );
  });

  it("rejects an English-only introduction instead of exposing Skill metadata", () => {
    expect(() =>
      getBuiltInPersonaIntroduction({
        id: "built-in:future-persona",
        kind: "built-in",
        description: "Decision support from a public figure's perspective."
      })
    ).toThrow("Chinese introduction is missing for built-in:future-persona");
  });

  it("rejects a missing introduction", () => {
    expect(() =>
      getBuiltInPersonaIntroduction({
        id: "built-in:future-persona",
        kind: "built-in",
        description: ""
      })
    ).toThrow("Chinese introduction is missing for built-in:future-persona");
  });

  it("rejects generated Personas because their details use distillation metadata", () => {
    expect(() =>
      getBuiltInPersonaIntroduction({
        id: "generated:friend",
        kind: "generated",
        description: "Generated friend"
      })
    ).toThrow("Built-in Persona introduction requested for generated:friend");
  });
});
