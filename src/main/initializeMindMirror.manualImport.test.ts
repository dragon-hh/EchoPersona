import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createMindMirrorServices } from "./initializeMindMirror";
import { writeBuiltInPersonaFixture } from "./testSupport/builtInPersonaFixture";

describe("MindMirror Manual Import Fallback services", () => {
  it("imports a structured JSON export into the shared Raw Chat Cache", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const exportPath = await makeManualExportFile(root, "wechat-export.json");
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });

    const result = await services.importWeChatManualExport({ sourcePath: exportPath });

    expect(result.import).toEqual(
      expect.objectContaining({
        ok: true,
        status: "succeeded",
        sourcePath: exportPath,
        format: "mindmirror.wechat.manual-import.v1",
        importedContacts: 1,
        importedConversations: 1,
        importedMessages: 2
      })
    );
    expect(result.weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        displayName: "Alice Wang",
        source: "wx-cli",
        messageCount: 2,
        lastMessagePreview: "可以，我发你图片。"
      })
    ]);
    expect(services.getBootstrapState().weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        messageCount: 2
      })
    ]);
    services.close();
  });

  it("returns unsupported for database exports without changing existing cache", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const exportPath = await makeManualExportFile(root, "wechat-export.json");
    const dbExportPath = join(root, "pywxdump.db");
    await writeFile(dbExportPath, "SQLite format 3", "utf8");
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    await services.importWeChatManualExport({ sourcePath: exportPath });

    const result = await services.importWeChatManualExport({
      sourcePath: dbExportPath
    });

    expect(result.import).toEqual(
      expect.objectContaining({
        ok: false,
        status: "unsupported",
        sourcePath: dbExportPath,
        importedContacts: 0,
        importedMessages: 0
      })
    );
    expect(result.import.message).toContain("not supported");
    expect(services.getBootstrapState().weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        messageCount: 2
      })
    ]);
    services.close();
  });

  it("returns a file-missing failure without changing existing cache", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const exportPath = await makeManualExportFile(root, "wechat-export.json");
    const missingPath = join(root, "missing-export.json");
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    await services.importWeChatManualExport({ sourcePath: exportPath });

    const result = await services.importWeChatManualExport({
      sourcePath: missingPath
    });

    expect(result.import).toEqual(
      expect.objectContaining({
        ok: false,
        status: "failed",
        sourcePath: missingPath,
        importedContacts: 0,
        importedMessages: 0
      })
    );
    expect(result.import.message).toContain("not found");
    expect(services.getBootstrapState().weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        messageCount: 2
      })
    ]);
    services.close();
  });

  it("returns a parsing failure without changing existing cache", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const exportPath = await makeManualExportFile(root, "wechat-export.json");
    const invalidJsonPath = join(root, "broken-export.json");
    await writeFile(invalidJsonPath, "{ not json", "utf8");
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot
    });
    await services.importWeChatManualExport({ sourcePath: exportPath });

    const result = await services.importWeChatManualExport({
      sourcePath: invalidJsonPath
    });

    expect(result.import).toEqual(
      expect.objectContaining({
        ok: false,
        status: "failed",
        sourcePath: invalidJsonPath,
        importedContacts: 0,
        importedMessages: 0
      })
    );
    expect(result.import.message).toContain("Could not parse");
    expect(services.getBootstrapState().weChat.contacts).toEqual([
      expect.objectContaining({
        username: "alice",
        messageCount: 2
      })
    ]);
    services.close();
  });

  it("uses the requested picker kind when no source path is provided", async () => {
    const root = await makeTempDirectory("mindmirror-user-data");
    const personasRoot = await makePersonaFixture();
    const exportPath = await makeManualExportFile(root, "wechat-export.json");
    const pickerKinds: string[] = [];
    const services = await createMindMirrorServices({
      userDataPath: root,
      builtInPersonasPath: personasRoot,
      manualImportSourcePicker: async (sourceKind) => {
        pickerKinds.push(sourceKind);
        return exportPath;
      }
    });

    const result = await services.importWeChatManualExport({
      sourceKind: "directory"
    });

    expect(pickerKinds).toEqual(["directory"]);
    expect(result.import).toEqual(
      expect.objectContaining({
        ok: true,
        importedMessages: 2
      })
    );
    services.close();
  });
});

async function makeManualExportFile(
  root: string,
  filename: string
): Promise<string> {
  const exportPath = join(root, filename);
  await writeFile(
    exportPath,
    JSON.stringify({
      format: "mindmirror.wechat.manual-import.v1",
      contacts: [
        {
          username: "alice",
          displayName: "Alice Wang",
          isGroup: false
        }
      ],
      conversations: [
        {
          contactUsername: "alice",
          messages: [
            {
              localId: "101",
              timestamp: 1783155600,
              timeText: "2026-07-04 10:20",
              senderName: "",
              content: "早，今天看一下方案。",
              messageType: "text"
            },
            {
              localId: "102",
              timestamp: 1783155900,
              timeText: "2026-07-04 10:25",
              senderName: "Alice Wang",
              content: "可以，我发你图片。",
              messageType: "text"
            }
          ]
        }
      ]
    }),
    "utf8"
  );
  return exportPath;
}

async function makePersonaFixture(): Promise<string> {
  const root = await makeTempDirectory("mindmirror-personas");
  await writeBuiltInPersonaFixture(root);
  return root;
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
