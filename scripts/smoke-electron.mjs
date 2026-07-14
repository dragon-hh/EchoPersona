import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import electronPath from "electron";

const smokeUserDataDirectory = mkdtempSync(
  join(tmpdir(), "mindmirror-electron-smoke-")
);
const smokeCapabilityToken = randomBytes(32).toString("hex");
const smokeSentinelPath = join(
  smokeUserDataDirectory,
  "smoke-capability.sentinel"
);
writeFileSync(smokeSentinelPath, smokeCapabilityToken, {
  encoding: "utf8",
  flag: "wx"
});
let smokeUserDataCleaned = false;
let requestedExitCode = null;
let smokeProcessFinished = false;

function cleanupSmokeUserData() {
  if (smokeUserDataCleaned) {
    return;
  }

  rmSync(smokeUserDataDirectory, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 100
  });
  smokeUserDataCleaned = true;
}

function finishSmokeProcess(exitCode) {
  if (smokeProcessFinished) {
    return;
  }

  cleanupSmokeUserData();
  smokeProcessFinished = true;
  process.exit(exitCode);
}

function requestChildTermination(signal, exitCode) {
  if (requestedExitCode !== null || smokeProcessFinished) {
    return;
  }

  requestedExitCode = exitCode;

  if (!child.kill(signal)) {
    console.error(`Electron smoke child did not accept ${signal}`);
  }
}

const child = spawn(electronPath, ["."], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    MINDMIRROR_SMOKE: "1",
    MINDMIRROR_USER_DATA_DIR: smokeUserDataDirectory,
    MINDMIRROR_SMOKE_CAPABILITY_TOKEN: smokeCapabilityToken,
    MINDMIRROR_SMOKE_SENTINEL_PATH: smokeSentinelPath
  },
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error(`Electron smoke failed to start: ${String(error)}`);
  finishSmokeProcess(requestedExitCode ?? 1);
});

child.on("exit", (code, signal) => {
  if (signal && requestedExitCode === null) {
    console.error(`Electron smoke exited via signal ${signal}`);
  }

  finishSmokeProcess(requestedExitCode ?? (signal ? 1 : (code ?? 0)));
});

process.once("SIGINT", () => {
  requestChildTermination("SIGINT", 130);
});

process.once("SIGTERM", () => {
  requestChildTermination("SIGTERM", 143);
});

process.once("exit", cleanupSmokeUserData);
