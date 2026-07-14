import type { PersonaSummary } from "../shared/types";

type PersonaAvatarInput = Pick<PersonaSummary, "kind" | "sourceSlug">;

export const BUILT_IN_PERSONA_AVATAR_URLS: Readonly<Record<string, string>> =
  Object.freeze({
    "andrej-karpathy-perspective": new URL(
      "./assets/avatars/andrej-karpathy.jpg",
      import.meta.url
    ).href,
    "buffett-perspective": new URL(
      "./assets/avatars/buffett.jpg",
      import.meta.url
    ).href,
    "elon-musk-perspective": new URL(
      "./assets/avatars/elon-musk.jpg",
      import.meta.url
    ).href,
    "feynman-perspective": new URL(
      "./assets/avatars/feynman.jpg",
      import.meta.url
    ).href,
    "guodegang-perspective": new URL(
      "./assets/avatars/guodegang.jpg",
      import.meta.url
    ).href,
    "huchenfeng-perspective": new URL(
      "./assets/avatars/huchenfeng.jpg",
      import.meta.url
    ).href,
    "ilya-sutskever-perspective": new URL(
      "./assets/avatars/ilya-sutskever.jpg",
      import.meta.url
    ).href,
    "karl-marx": new URL(
      "./assets/avatars/karl-marx.jpg",
      import.meta.url
    ).href,
    "karlmarx-skill": new URL(
      "./assets/avatars/karl-marx.jpg",
      import.meta.url
    ).href,
    "luxun-perspective": new URL(
      "./assets/avatars/luxun.jpg",
      import.meta.url
    ).href,
    "mao-zedong-perspective": new URL(
      "./assets/avatars/mao-zedong.jpg",
      import.meta.url
    ).href,
    "mises-perspective": new URL(
      "./assets/avatars/mises.jpg",
      import.meta.url
    ).href,
    "mrbeast-perspective": new URL(
      "./assets/avatars/mrbeast.jpg",
      import.meta.url
    ).href,
    "munger-perspective": new URL(
      "./assets/avatars/munger.jpg",
      import.meta.url
    ).href,
    "naval-perspective": new URL(
      "./assets/avatars/naval.jpg",
      import.meta.url
    ).href,
    "paul-graham-perspective": new URL(
      "./assets/avatars/paul-graham.jpg",
      import.meta.url
    ).href,
    "steve-jobs-perspective": new URL(
      "./assets/avatars/steve-jobs.jpg",
      import.meta.url
    ).href,
    "sun-yuchen-perspective": new URL(
      "./assets/avatars/sun-yuchen.jpg",
      import.meta.url
    ).href,
    "taleb-perspective": new URL(
      "./assets/avatars/taleb.jpg",
      import.meta.url
    ).href,
    "trump-perspective": new URL(
      "./assets/avatars/trump.jpg",
      import.meta.url
    ).href,
    "zhang-yiming-perspective": new URL(
      "./assets/avatars/zhang-yiming.jpg",
      import.meta.url
    ).href,
    zizek: new URL("./assets/avatars/zizek.jpg", import.meta.url).href
  });

export function getBuiltInPersonaAvatarUrl(
  persona: PersonaAvatarInput
): string | null {
  if (persona.kind !== "built-in") {
    return null;
  }

  const avatarUrl = BUILT_IN_PERSONA_AVATAR_URLS[persona.sourceSlug];

  if (!avatarUrl) {
    throw new Error(
      `Built-in Persona avatar is missing for ${persona.sourceSlug}.`
    );
  }

  return avatarUrl;
}
