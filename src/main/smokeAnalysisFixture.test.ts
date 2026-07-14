import {
  mkdtemp,
  rm,
  symlink,
  unlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { seedSmokeAnalysisFixture } from "./smokeAnalysisFixture";

const CAPABILITY_TOKEN = "ab".repeat(32);
const SMOKE_ENV_KEYS = [
  "MINDMIRROR_SMOKE",
  "MINDMIRROR_USER_DATA_DIR",
  "MINDMIRROR_SMOKE_CAPABILITY_TOKEN",
  "MINDMIRROR_SMOKE_SENTINEL_PATH"
] as const;
const originalEnvironment = new Map<string, string | undefined>();
const cleanupPaths = new Set<string>();

for (const key of SMOKE_ENV_KEYS) {
  originalEnvironment.set(key, process.env[key]);
}

afterEach(async () => {
  for (const key of SMOKE_ENV_KEYS) {
    const original = originalEnvironment.get(key);

    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }

  for (const path of [...cleanupPaths].reverse()) {
    await rm(path, { recursive: true, force: true });
  }
  cleanupPaths.clear();
});

describe("smoke analysis fixture isolation", () => {
  it("seeds only with the complete isolated capability contract", async () => {
    const fixture = await makeFixture();

    await expect(seedSmokeAnalysisFixture(fixture.options)).resolves.toBeUndefined();
  });

  it("rejects smokeMode=false", async () => {
    const fixture = await makeFixture();

    await expect(
      seedSmokeAnalysisFixture({ ...fixture.options, smokeMode: false })
    ).rejects.toThrow("explicit smoke mode");
  });

  it("rejects a missing smoke environment flag", async () => {
    const fixture = await makeFixture();
    delete process.env.MINDMIRROR_SMOKE;

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "MINDMIRROR_SMOKE=1"
    );
  });

  it("rejects a missing capability token", async () => {
    const fixture = await makeFixture();
    delete process.env.MINDMIRROR_SMOKE_CAPABILITY_TOKEN;

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "capability token"
    );
  });

  it("rejects a token that does not match the sentinel", async () => {
    const fixture = await makeFixture();
    process.env.MINDMIRROR_SMOKE_CAPABILITY_TOKEN = "cd".repeat(32);

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "sentinel capability"
    );
  });

  it("rejects a missing sentinel file", async () => {
    const fixture = await makeFixture();
    await unlink(fixture.sentinelPath);

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "sentinel"
    );
  });

  it("rejects a sentinel from a different temp root", async () => {
    const fixture = await makeFixture();
    const otherRoot = await trackedTempDirectory("mindmirror-other-smoke-");
    const otherSentinel = join(otherRoot, "smoke-capability.sentinel");
    await writeFile(otherSentinel, CAPABILITY_TOKEN, "utf8");
    process.env.MINDMIRROR_SMOKE_SENTINEL_PATH = otherSentinel;

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "sentinel path"
    );
  });

  it("rejects a requested path that differs from the smoke user-data contract", async () => {
    const fixture = await makeFixture();
    const otherRoot = await trackedTempDirectory("mindmirror-other-user-data-");

    await expect(
      seedSmokeAnalysisFixture({
        ...fixture.options,
        userDataPath: otherRoot
      })
    ).rejects.toThrow("user-data path mismatch");
  });

  it("rejects a live-looking path outside the canonical OS temp directory", async () => {
    const root = await trackedTempDirectory(
      ".mindmirror-smoke-non-temp-",
      process.cwd()
    );
    const fixture = await makeFixture({ userDataPath: root });

    await expect(seedSmokeAnalysisFixture(fixture.options)).rejects.toThrow(
      "canonical OS temp directory"
    );
  });

  it("rejects the captured default live Electron userData path", async () => {
    const fixture = await makeFixture();

    await expect(
      seedSmokeAnalysisFixture({
        ...fixture.options,
        defaultLiveUserDataPath: fixture.userDataPath
      })
    ).rejects.toThrow("default live Electron userData path");
  });

  it("rejects a canonical directory alias when the platform supports it", async () => {
    const fixture = await makeFixture();
    const aliasPath = join(
      tmpdir(),
      `mindmirror-smoke-alias-${Date.now()}-${Math.random().toString(16).slice(2)}`
    );

    try {
      await symlink(fixture.userDataPath, aliasPath, "junction");
    } catch (error) {
      if (isUnsupportedLinkError(error)) {
        return;
      }
      throw error;
    }
    cleanupPaths.add(aliasPath);

    const aliasedSentinel = join(aliasPath, basename(fixture.sentinelPath));
    process.env.MINDMIRROR_USER_DATA_DIR = aliasPath;
    process.env.MINDMIRROR_SMOKE_SENTINEL_PATH = aliasedSentinel;

    await expect(
      seedSmokeAnalysisFixture({
        ...fixture.options,
        userDataPath: aliasPath
      })
    ).rejects.toThrow("canonical alias mismatch");
  });
});

interface FixtureOptions {
  userDataPath: string;
  smokeMode: boolean;
  defaultLiveUserDataPath: string;
}

interface FixtureContext {
  options: FixtureOptions;
  userDataPath: string;
  sentinelPath: string;
}

async function makeFixture(
  overrides: { userDataPath?: string } = {}
): Promise<FixtureContext> {
  const userDataPath =
    overrides.userDataPath ??
    (await trackedTempDirectory("mindmirror-smoke-isolation-"));
  const defaultLiveUserDataPath = await trackedTempDirectory(
    "mindmirror-live-user-data-"
  );
  const sentinelPath = join(userDataPath, "smoke-capability.sentinel");
  await writeFile(sentinelPath, CAPABILITY_TOKEN, "utf8");

  process.env.MINDMIRROR_SMOKE = "1";
  process.env.MINDMIRROR_USER_DATA_DIR = userDataPath;
  process.env.MINDMIRROR_SMOKE_CAPABILITY_TOKEN = CAPABILITY_TOKEN;
  process.env.MINDMIRROR_SMOKE_SENTINEL_PATH = sentinelPath;

  return {
    options: {
      userDataPath,
      smokeMode: true,
      defaultLiveUserDataPath
    },
    userDataPath,
    sentinelPath
  };
}

async function trackedTempDirectory(
  prefix: string,
  parent = tmpdir()
): Promise<string> {
  const path = await mkdtemp(join(parent, prefix));
  cleanupPaths.add(path);
  return path;
}

function isUnsupportedLinkError(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) {
    return false;
  }

  return ["EPERM", "EACCES", "ENOTSUP", "EINVAL"].includes(
    String(error.code)
  );
}
