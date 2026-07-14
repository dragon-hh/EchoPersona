import { EventEmitter } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeChild extends EventEmitter {
  kill(signal: NodeJS.Signals): boolean;
}

const harness = vi.hoisted(() => ({
  child: null as FakeChild | null,
  events: [] as string[],
  removalOptions: null as {
    maxRetries?: number;
    retryDelay?: number;
  } | null
}));

vi.mock("node:child_process", () => ({
  spawn: () => {
    const child = new EventEmitter() as FakeChild;
    child.kill = (signal) => {
      harness.events.push(`kill:${signal}`);
      return true;
    };
    harness.child = child;
    return child;
  }
}));

vi.mock("node:crypto", () => ({
  randomBytes: () => Buffer.alloc(32, 0xab)
}));

vi.mock("node:fs", () => ({
  mkdtempSync: () => "C:/Temp/mindmirror-electron-smoke-test",
  rmSync: (
    _path: string,
    options: { maxRetries?: number; retryDelay?: number }
  ) => {
    harness.removalOptions = options;
    harness.events.push("cleanup");
  },
  writeFileSync: () => {
    harness.events.push("sentinel");
  }
}));

vi.mock("node:os", () => ({
  tmpdir: () => "C:/Temp"
}));

vi.mock("electron", () => ({
  default: "C:/fake/electron.exe"
}));

const originalListeners = new Map<string, Set<(...args: never[]) => unknown>>();
let exitSpy: ReturnType<typeof vi.spyOn> | null = null;

beforeEach(() => {
  harness.child = null;
  harness.events.length = 0;
  harness.removalOptions = null;
  originalListeners.clear();

  for (const event of ["SIGINT", "SIGTERM", "exit"]) {
    originalListeners.set(
      event,
      new Set(process.listeners(event) as Array<(...args: never[]) => unknown>)
    );
  }

  exitSpy = vi.spyOn(process, "exit").mockImplementation((code) => {
    harness.events.push(`exit:${String(code)}`);
    return undefined as never;
  });
});

afterEach(() => {
  for (const event of ["SIGINT", "SIGTERM", "exit"]) {
    const originals = originalListeners.get(event) ?? new Set();

    for (const listener of process.listeners(event)) {
      if (!originals.has(listener as (...args: never[]) => unknown)) {
        process.removeListener(event, listener);
      }
    }
  }

  exitSpy?.mockRestore();
  exitSpy = null;
  vi.resetModules();
});

describe("Electron smoke process lifecycle", () => {
  it.each([
    { signal: "SIGINT", exitCode: 130 },
    { signal: "SIGTERM", exitCode: 143 }
  ] as const)(
    "stops the child before cleanup for $signal and exits only after child exit",
    async ({ signal, exitCode }) => {
      await loadSmokeLauncher();
      harness.events.length = 0;

      process.emit(signal);

      expect(harness.events).toEqual([`kill:${signal}`]);

      harness.child?.emit("exit", null, signal);
      process.emit("exit", exitCode);

      expect(harness.events).toEqual([
        `kill:${signal}`,
        "cleanup",
        `exit:${exitCode}`
      ]);
      expect(harness.removalOptions).toEqual(
        expect.objectContaining({ maxRetries: 3, retryDelay: 100 })
      );
    }
  );

  it("cleans exactly once when child error and exit both occur", async () => {
    await loadSmokeLauncher();
    harness.events.length = 0;

    harness.child?.emit("error", new Error("synthetic spawn failure"));
    harness.child?.emit("exit", 1, null);
    process.emit("exit", 1);

    expect(harness.events).toEqual(["cleanup", "exit:1"]);
  });
});

async function loadSmokeLauncher(): Promise<void> {
  const launcherUrl = pathToFileURL(
    join(process.cwd(), "scripts", "smoke-electron.mjs")
  );
  launcherUrl.searchParams.set("test", `${Date.now()}-${Math.random()}`);
  await import(launcherUrl.href);
}
