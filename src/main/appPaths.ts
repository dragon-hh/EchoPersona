import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { AppDataDirectories } from "../shared/types";

export function ensureAppDataDirectories(root: string): AppDataDirectories {
  const directories: AppDataDirectories = {
    root,
    cache: join(root, "cache"),
    builtInPersonaSkills: join(root, "persona-skills", "built-in"),
    generatedPersonaSkills: join(root, "persona-skills", "generated"),
    sourceMaterialPackages: join(root, "source-material-packages"),
    analysisSourcePackages: join(root, "analysis-source-packages"),
    customAnalysisSkills: join(root, "analysis-skills", "custom"),
    exports: join(root, "exports"),
    attachments: join(root, "attachments"),
    weChatContactAvatars: join(root, "wechat-contact-avatars"),
    logs: join(root, "logs"),
    databasePath: join(root, "cache", "mindmirror.sqlite")
  };

  for (const directory of [
    directories.root,
    directories.cache,
    directories.builtInPersonaSkills,
    directories.generatedPersonaSkills,
    directories.sourceMaterialPackages,
    directories.analysisSourcePackages,
    directories.customAnalysisSkills,
    directories.exports,
    directories.attachments,
    directories.weChatContactAvatars,
    directories.logs
  ]) {
    mkdirSync(directory, { recursive: true });
  }

  return directories;
}
