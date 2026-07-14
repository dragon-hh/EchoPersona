import { readFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep
} from "node:path";

import type { AnalysisRunSummary, AnalysisTarget } from "../shared/types";
import { ensureAppDataDirectories } from "./appPaths";
import { openCacheStore } from "./cacheStore";
import { WxCliWeChatConnectorAdapter } from "./wxCliConnector";

interface SeedSmokeAnalysisFixtureOptions {
  userDataPath: string;
  smokeMode: boolean;
  defaultLiveUserDataPath: string;
}

const SMOKE_ANALYSIS_TARGET: AnalysisTarget = {
  id: "wechat-contact:smoke:alice",
  username: "smoke:alice",
  displayName: "Smoke Alice",
  targetType: "friend",
  source: "wx-cli",
  messageCount: 1
};

const SMOKE_UNSYNCED_TARGET = {
  username: "smoke:unsynced",
  displayName: "Smoke Unsynced"
} as const;

export function createSmokeWxCliConnectorAdapter(): WxCliWeChatConnectorAdapter {
  return new WxCliWeChatConnectorAdapter({
    executablePath: "smoke-wx",
    candidates: [],
    runner: async (_executablePath, args) => {
      if (args.join(" ") === "--version") {
        return smokeCommandSuccess("wx smoke 1.0.0\n");
      }

      if (args.join(" ") === "daemon status") {
        return smokeCommandSuccess("wx-daemon 运行中 (PID 12345)\n");
      }

      if (args[0] === "history" && args[1] === SMOKE_UNSYNCED_TARGET.username) {
        return smokeCommandSuccess(
          JSON.stringify([
            {
              timestamp: 1783649100,
              time: "2026-07-10 08:45",
              sender: SMOKE_UNSYNCED_TARGET.displayName,
              content: "Synced by the isolated Electron smoke adapter.",
              type: "text",
              local_id: 2
            }
          ])
        );
      }

      return {
        exitCode: 1,
        signal: null,
        stdout: "",
        stderr: `Unexpected smoke wx command: ${args.join(" ")}`
      };
    },
    timeoutMs: 1_000
  });
}

function smokeCommandSuccess(stdout: string) {
  return {
    exitCode: 0,
    signal: null,
    stdout,
    stderr: ""
  };
}

export async function seedSmokeAnalysisFixture(
  options: SeedSmokeAnalysisFixtureOptions
): Promise<void> {
  await assertSmokeFixtureIsolation(options);

  const appData = ensureAppDataDirectories(options.userDataPath);
  const store = await openCacheStore({ dbPath: appData.databasePath });

  try {
    store.upsertWeChatContacts([
      {
        username: SMOKE_ANALYSIS_TARGET.username,
        displayName: SMOKE_ANALYSIS_TARGET.displayName,
        isGroup: false,
        raw: {
          username: SMOKE_ANALYSIS_TARGET.username,
          display: SMOKE_ANALYSIS_TARGET.displayName,
          fixture: "electron-smoke"
        }
      },
      {
        username: SMOKE_UNSYNCED_TARGET.username,
        displayName: SMOKE_UNSYNCED_TARGET.displayName,
        isGroup: false,
        raw: {
          username: SMOKE_UNSYNCED_TARGET.username,
          display: SMOKE_UNSYNCED_TARGET.displayName,
          fixture: "electron-smoke-unsynced"
        }
      }
    ]);
    store.upsertWeChatMessages(SMOKE_ANALYSIS_TARGET.username, [
      {
        localId: "smoke-message-1",
        timestamp: 1783648800,
        timeText: "2026-07-10 08:40",
        senderName: SMOKE_ANALYSIS_TARGET.displayName,
        content: "Synthetic message for the isolated Electron smoke database.",
        messageType: "text",
        raw: {
          fixture: "electron-smoke"
        }
      }
    ]);

    for (const run of makeSmokeAnalysisRuns()) {
      store.saveAnalysisRun(run);
    }
  } finally {
    store.close();
  }
}

async function assertSmokeFixtureIsolation(
  options: SeedSmokeAnalysisFixtureOptions
): Promise<void> {
  if (!options.smokeMode) {
    throw new Error("Smoke fixture isolation requires explicit smoke mode.");
  }

  if (process.env.MINDMIRROR_SMOKE !== "1") {
    throw new Error("Smoke fixture isolation requires MINDMIRROR_SMOKE=1.");
  }

  const contractedUserDataPath = process.env.MINDMIRROR_USER_DATA_DIR;
  const capabilityToken = process.env.MINDMIRROR_SMOKE_CAPABILITY_TOKEN;
  const sentinelPath = process.env.MINDMIRROR_SMOKE_SENTINEL_PATH;

  if (!contractedUserDataPath) {
    throw new Error("Smoke fixture user-data path mismatch: contract is missing.");
  }

  if (!capabilityToken || !/^[0-9a-f]{64}$/.test(capabilityToken)) {
    throw new Error(
      "Smoke fixture isolation requires a 256-bit hexadecimal capability token."
    );
  }

  if (!sentinelPath) {
    throw new Error("Smoke fixture isolation requires a sentinel path.");
  }

  const logicalTempPath = resolve(tmpdir());
  const canonicalTempPath = await realpath(logicalTempPath);
  const canonicalUserDataPath = await requireCanonicalPath(
    options.userDataPath,
    "user-data"
  );
  const canonicalContractedUserDataPath = await requireCanonicalPath(
    contractedUserDataPath,
    "contracted user-data"
  );
  const canonicalSentinelPath = await requireCanonicalPath(
    sentinelPath,
    "sentinel"
  );

  assertNoCanonicalAlias(
    options.userDataPath,
    canonicalUserDataPath,
    logicalTempPath,
    canonicalTempPath
  );
  assertNoCanonicalAlias(
    contractedUserDataPath,
    canonicalContractedUserDataPath,
    logicalTempPath,
    canonicalTempPath
  );
  assertNoCanonicalAlias(
    sentinelPath,
    canonicalSentinelPath,
    logicalTempPath,
    canonicalTempPath
  );

  if (!pathsEqual(canonicalUserDataPath, canonicalContractedUserDataPath)) {
    throw new Error(
      "Smoke fixture user-data path mismatch after canonical resolution."
    );
  }

  if (!isPathInside(canonicalTempPath, canonicalUserDataPath)) {
    throw new Error(
      "Smoke fixture user-data must be inside the canonical OS temp directory."
    );
  }

  const canonicalDefaultLiveUserDataPath = await canonicalizeProspectivePath(
    options.defaultLiveUserDataPath
  );

  if (pathsEqual(canonicalUserDataPath, canonicalDefaultLiveUserDataPath)) {
    throw new Error(
      "Smoke fixture user-data must differ from the default live Electron userData path."
    );
  }

  if (!pathsEqual(dirname(canonicalSentinelPath), canonicalUserDataPath)) {
    throw new Error(
      "Smoke fixture sentinel path must be directly inside the isolated user-data directory."
    );
  }

  const sentinelCapability = await readFile(canonicalSentinelPath, "utf8");

  if (sentinelCapability !== capabilityToken) {
    throw new Error(
      "Smoke fixture sentinel capability does not match the launcher token."
    );
  }
}

async function requireCanonicalPath(
  path: string,
  label: string
): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    throw new Error(
      `Smoke fixture ${label} path is not a real existing path: ${path}`,
      { cause: error }
    );
  }
}

async function canonicalizeProspectivePath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (!isFileNotFoundError(error)) {
      throw error;
    }

    const canonicalParent = await realpath(dirname(path));
    return join(canonicalParent, basename(path));
  }
}

function assertNoCanonicalAlias(
  logicalPath: string,
  canonicalPath: string,
  logicalTempPath: string,
  canonicalTempPath: string
): void {
  const absoluteLogicalPath = resolve(logicalPath);
  const relativeToLogicalTemp = relative(logicalTempPath, absoluteLogicalPath);
  const expectedCanonicalPath = isSafeRelativePath(relativeToLogicalTemp)
    ? resolve(canonicalTempPath, relativeToLogicalTemp)
    : absoluteLogicalPath;

  if (!pathsEqual(expectedCanonicalPath, canonicalPath)) {
    throw new Error(
      `Smoke fixture canonical alias mismatch: ${logicalPath} resolves to ${canonicalPath}.`
    );
  }
}

function isPathInside(parentPath: string, childPath: string): boolean {
  const childRelativePath = relative(parentPath, childPath);
  return isSafeRelativePath(childRelativePath) && childRelativePath.length > 0;
}

function isSafeRelativePath(path: string): boolean {
  return (
    !isAbsolute(path) &&
    path !== ".." &&
    !path.startsWith(`..${sep}`)
  );
}

function pathsEqual(left: string, right: string): boolean {
  const normalizedLeft = resolve(left);
  const normalizedRight = resolve(right);

  return process.platform === "win32"
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function isFileNotFoundError(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    String(error.code) === "ENOENT"
  );
}

function makeSmokeAnalysisRuns(): AnalysisRunSummary[] {
  return [
    makeSmokeAnalysisRun({
      id: "smoke:analysis:default",
      analysisSkillName: "Smoke Default Result",
      resultText: "SMOKE_DEFAULT_RESULT_MARKER",
      updatedAt: "2026-07-10T04:00:00.000Z"
    }),
    makeSmokeAnalysisRun({
      id: "smoke:analysis:linked",
      analysisSkillName: "Smoke Linked Result",
      resultText: "SMOKE_LINKED_RESULT_MARKER",
      updatedAt: "2026-07-10T03:00:00.000Z"
    }),
    makeSmokeAnalysisRun({
      id: "smoke:analysis:running",
      analysisSkillName: "Smoke Running Result",
      resultText: null,
      status: "running",
      completedAt: null,
      updatedAt: "2026-07-10T02:00:00.000Z"
    }),
    makeSmokeAnalysisRun({
      id: "smoke:analysis:delete",
      analysisSkillName: "Smoke Deletable Result",
      resultText: "SMOKE_DELETABLE_RESULT_MARKER",
      updatedAt: "2026-07-10T01:00:00.000Z"
    })
  ];
}

function makeSmokeAnalysisRun(
  overrides: Pick<
    AnalysisRunSummary,
    "id" | "analysisSkillName" | "resultText" | "updatedAt"
  > &
    Partial<Pick<AnalysisRunSummary, "status" | "completedAt">>
): AnalysisRunSummary {
  const status = overrides.status ?? "completed";

  return {
    id: overrides.id,
    runtime: "codex",
    status,
    targets: [SMOKE_ANALYSIS_TARGET],
    analysisSkillId: null,
    analysisSkillName: overrides.analysisSkillName,
    analysisSkillSource: null,
    analysisSkillPath: null,
    freeInstruction: "Synthetic Electron smoke fixture.",
    sourcePackageId: null,
    sourcePackageDirectory: null,
    sourceMessageCount: SMOKE_ANALYSIS_TARGET.messageCount,
    sourceSummary: null,
    resultText: overrides.resultText,
    errorMessage: null,
    runtimeSessionId: null,
    startedAt: "2026-07-10T00:00:00.000Z",
    completedAt:
      overrides.completedAt ??
      (status === "running" ? null : overrides.updatedAt),
    updatedAt: overrides.updatedAt
  };
}
