import type { PersonaSummary } from "../shared/types";

type PersonaIntroductionInput = Pick<
  PersonaSummary,
  "id" | "kind" | "description"
>;

export function getBuiltInPersonaIntroduction(
  persona: PersonaIntroductionInput
): string {
  if (persona.kind !== "built-in") {
    throw new Error(
      `Built-in Persona introduction requested for ${persona.id}.`
    );
  }

  const introduction = persona.description.trim();

  if (!introduction || !/[\u3400-\u9fff]/u.test(introduction)) {
    throw new Error(`Chinese introduction is missing for ${persona.id}.`);
  }

  return introduction;
}
