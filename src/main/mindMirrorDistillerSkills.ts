import { existsSync } from "node:fs";
import { join } from "node:path";

import type { DistillationKind } from "../shared/types";

export const MINDMIRROR_GENERATED_PERSONA_SKILL_SCHEMA =
  "mindmirror.generated-persona-skill.v2";

export const LEGACY_DOT_SKILL_ARTIFACT_CONTRACT_VERSION =
  "legacy-dot-skill-relationship";

export const MINDMIRROR_GENERATED_PERSONA_SKILL_ARTIFACTS = [
  "SKILL.md",
  "profile.md",
  "memory.md",
  "style.md",
  "interaction-rules.md",
  "source-summary.md",
  "manifest.json",
  "meta.json"
] as const;

export interface MindMirrorDistillerSkillSnapshot {
  kind: DistillationKind;
  label: string;
  directoryName: string;
  rootDirectory: string;
  skillPath: string;
}

export type MindMirrorDistillerCatalog = Record<
  DistillationKind,
  MindMirrorDistillerSkillSnapshot
>;

const DISTILLER_DEFINITIONS: Record<
  DistillationKind,
  { label: string; directoryName: string }
> = {
  friend: {
    label: "朋友",
    directoryName: "friend"
  },
  intimate_partner: {
    label: "亲密伴侣",
    directoryName: "intimate-partner"
  },
  colleague: {
    label: "同事",
    directoryName: "colleague"
  },
  celebrity: {
    label: "名人",
    directoryName: "celebrity"
  }
};

export function resolveMindMirrorDistillerSkills(
  rootDirectory = defaultMindMirrorDistillerRoot()
): MindMirrorDistillerCatalog {
  const catalog = Object.fromEntries(
    Object.entries(DISTILLER_DEFINITIONS).map(([kind, definition]) => {
      const distillerRoot = join(rootDirectory, definition.directoryName);
      const skillPath = join(distillerRoot, "SKILL.md");

      if (!existsSync(skillPath)) {
        throw new Error(
          `MindMirror distiller skill is missing ${definition.label}: ${skillPath}`
        );
      }

      return [
        kind,
        {
          kind: kind as DistillationKind,
          label: definition.label,
          directoryName: definition.directoryName,
          rootDirectory: distillerRoot,
          skillPath
        }
      ];
    })
  ) as MindMirrorDistillerCatalog;

  return catalog;
}

export function getMindMirrorDistillerSkill(
  catalog: MindMirrorDistillerCatalog,
  kind: DistillationKind
): MindMirrorDistillerSkillSnapshot {
  return catalog[kind];
}

export function getDistillationKindLabel(kind: DistillationKind): string {
  return DISTILLER_DEFINITIONS[kind].label;
}

export function getDistillationKindDirectory(kind: DistillationKind): string {
  return DISTILLER_DEFINITIONS[kind].directoryName;
}

function defaultMindMirrorDistillerRoot(): string {
  const candidates = [
    process.env.MINDMIRROR_DISTILLER_SKILLS_DIR,
    join(process.cwd(), "resources", "distillation-skills", "mindmirror"),
    join(process.resourcesPath ?? "", "distillation-skills", "mindmirror")
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}
