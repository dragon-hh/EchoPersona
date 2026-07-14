import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { RuntimeKind } from "../shared/types";
import { ClaudeCodeRuntimeAdapter } from "./claudeCodeRuntimeAdapter";
import { CodexRuntimeAdapter } from "./codexRuntimeAdapter";
import { createMindMirrorServices } from "./initializeMindMirror";
import { MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES } from "./skillExport";
import {
  WxCliWeChatConnectorAdapter,
  type WxCliCommandRunner
} from "./wxCliConnector";

interface AcceptanceFriend {
  username: string;
  displayName: string;
  generatedSourceSlug: string;
  generatedPersonaId: string;
  messages: AcceptanceWxMessage[];
}

interface AcceptanceWxMessage {
  local_id: string;
  timestamp: number;
  time: string;
  sender: string;
  content: string;
  type: "text";
}

interface RuntimeHarness {
  scriptPath: string;
  invocationLogPath: string;
  eventLogPath: string;
  overlapPath: string;
  env: NodeJS.ProcessEnv;
}

interface LoggedRuntimeInvocation {
  runtime: RuntimeKind;
  args: string[];
  stdin: string;
  payload: {
    runtime: RuntimeKind;
    personaId: string;
    personaSkillPath: string;
    conversation: {
      id: string;
      title: string;
    };
    invocationKind: "persona-chat" | "analysis" | "artifact-task";
    context: Array<{
      role: string;
      content: string;
      createdAt: string;
    }>;
    userMessage: string;
  };
}

interface RuntimeEvent {
  type: "distillation-start" | "distillation-end";
  targetUsername: string;
  at: number;
}

interface AcceptanceDistillationContract {
  task: "mindmirror.wechat-friend-distillation.v2";
  distillationKind: "friend";
  sourceMaterialPackage: {
    targetContact: {
      username: string;
      displayName: string;
    };
  };
  distillerSkill: {
    skillPath: string;
  };
  output: {
    expectedArtifacts: string[];
    skillDirectory: string;
  };
}

const ACCEPTANCE_FRIENDS: AcceptanceFriend[] = [
  {
    username: "alice",
    displayName: "Alice Wang",
    generatedSourceSlug: "wechat-YWxpY2U",
    generatedPersonaId: "generated:mindmirror:wechat-YWxpY2U",
    messages: [
      {
        local_id: "a-1",
        timestamp: 1783155600,
        time: "2026-07-04 10:20",
        sender: "",
        content: "Morning, can you review the outline?",
        type: "text"
      },
      {
        local_id: "a-2",
        timestamp: 1783155900,
        time: "2026-07-04 10:25",
        sender: "Alice Wang",
        content: "Sure. Send it over and I will mark the risky parts.",
        type: "text"
      }
    ]
  },
  {
    username: "bob",
    displayName: "Bob Lee",
    generatedSourceSlug: "wechat-Ym9i",
    generatedPersonaId: "generated:mindmirror:wechat-Ym9i",
    messages: [
      {
        local_id: "b-1",
        timestamp: 1783156200,
        time: "2026-07-04 10:30",
        sender: "",
        content: "Do you still prefer a short voice-note style?",
        type: "text"
      },
      {
        local_id: "b-2",
        timestamp: 1783156500,
        time: "2026-07-04 10:35",
        sender: "Bob Lee",
        content: "Yes, concise and practical. No long preface.",
        type: "text"
      }
    ]
  }
];

describe("MVP Acceptance Flow", () => {
  it("runs the full V1 loop from built-in chat through WeChat distillation, generated chat, runtime adapters, and Skill Export", async () => {
    const userDataPath = await makeTempDirectory("mindmirror-mvp-acceptance");
    const builtInPersonasPath = join(process.cwd(), "resources", "built-in-personas");
    const runtimeHarness = await makeRuntimeHarness(userDataPath);
    const alice = getAcceptanceFriend("alice");
    const bob = getAcceptanceFriend("bob");
    const services = await createMindMirrorServices({
      userDataPath,
      builtInPersonasPath,
      wxCliConnectorAdapter: new WxCliWeChatConnectorAdapter({
        executablePath: "C:/tools/wx.exe",
        candidates: [],
        runner: makeAcceptanceWxRunner(),
        timeoutMs: 1000
      }),
      codexRuntimeAdapter: new CodexRuntimeAdapter({
        command: process.execPath,
        baseArgs: [runtimeHarness.scriptPath, "codex"],
        cwd: process.cwd(),
        env: runtimeHarness.env,
        outputDirectory: join(userDataPath, "logs"),
        timeoutMs: 5000,
        useShell: false
      }),
      claudeCodeRuntimeAdapter: new ClaudeCodeRuntimeAdapter({
        command: process.execPath,
        baseArgs: [runtimeHarness.scriptPath, "claude-code"],
        cwd: process.cwd(),
        env: runtimeHarness.env,
        timeoutMs: 5000,
        useShell: false
      })
    });

    try {
      const runtimeStatuses = await services.getRuntimeStatus();
      expect(runtimeStatuses).toEqual([
        expect.objectContaining({
          runtime: "codex",
          available: true,
          command: process.execPath,
          version: "fake-codex 1.0.0"
        }),
        expect.objectContaining({
          runtime: "claude-code",
          available: true,
          command: process.execPath,
          version: "fake-claude-code 1.0.0"
        })
      ]);

      const bootstrap = services.getBootstrapState();
      const builtInPersona = bootstrap.personas.find(
        (persona) => persona.kind === "built-in"
      );
      expect(builtInPersona).toBeDefined();

      const builtInChat = services.openPersona(builtInPersona!.id);
      const builtInReply = await services.sendChatMessage({
        runtime: "codex",
        personaId: builtInChat.persona.id,
        conversationId: builtInChat.conversation.id,
        userMessage: "Give me a useful first-principles reply.",
        context: []
      });
      expect(builtInReply).toMatchObject({
        runtime: "codex",
        message: {
          role: "assistant",
          content: expect.stringContaining("Codex reply")
        }
      });

      await expect(services.checkWeChatConnector()).resolves.toEqual(
        expect.objectContaining({
          connector: expect.objectContaining({
            availability: expect.objectContaining({ status: "succeeded" }),
            version: "wx 0.3.0"
          })
        })
      );
      await expect(services.initializeWeChatConnector()).resolves.toEqual(
        expect.objectContaining({
          connector: expect.objectContaining({
            initialization: expect.objectContaining({ status: "succeeded" })
          })
        })
      );
      const contacts = await services.syncWeChatContacts();
      expect(contacts.contacts).toEqual(
        ACCEPTANCE_FRIENDS.map((friend) =>
          expect.objectContaining({
            username: friend.username,
            displayName: friend.displayName,
            isGroup: false
          })
        )
      );

      const aliceMessages = await services.syncWeChatMessages(alice.username);
      const bobMessages = await services.syncWeChatMessages(bob.username);
      expect(aliceMessages).toMatchObject({
        connector: {
          messages: expect.objectContaining({ status: "succeeded" })
        },
        contact: expect.objectContaining({
          username: alice.username,
          messageCount: alice.messages.length
        }),
        messages: alice.messages.map((message) =>
          expect.objectContaining({ content: message.content })
        )
      });
      expect(bobMessages.contact).toEqual(
        expect.objectContaining({
          username: bob.username,
          messageCount: bob.messages.length
        })
      );

      const sourcePackage = await services.createSourceMaterialPackage({
        contactUsername: alice.username
      });
      const transcript = await readFile(sourcePackage.transcriptPath, "utf8");
      const messagesJsonl = await readFile(sourcePackage.messagesPath, "utf8");
      expect(sourcePackage.metadata).toMatchObject({
        targetContact: {
          username: alice.username,
          displayName: alice.displayName,
          source: "wx-cli"
        },
        options: {
          includeSharedGroupChats: false,
          groupContactUsernames: []
        },
        messageCount: alice.messages.length
      });
      expect(transcript).toContain(`Private chat with ${alice.displayName}`);
      expect(messagesJsonl.trim().split("\n")).toHaveLength(alice.messages.length);

      const queued = await services.enqueueFriendDistillations({
        runtime: "codex",
        contactUsernames: ACCEPTANCE_FRIENDS.map((friend) => friend.username),
        distillationKind: "friend"
      });
      expect(queued.jobs).toHaveLength(ACCEPTANCE_FRIENDS.length);
      expect(queued.jobs.map((job) => job.status)).toEqual(["queued", "queued"]);

      await waitFor(() =>
        services
          .getBootstrapState()
          .friendDistillations.some((job) => job.status === "distilling")
      );
      expect(
        services
          .getBootstrapState()
          .friendDistillations.filter((job) => job.status === "distilling")
      ).toHaveLength(1);

      await waitFor(() => {
        const jobs = services.getBootstrapState().friendDistillations;
        return ACCEPTANCE_FRIENDS.every((friend) =>
          jobs.some(
            (job) => job.contactUsername === friend.username && job.status === "ready"
          )
        );
      });

      const readyJobs = services
        .getBootstrapState()
        .friendDistillations.filter((job) => job.status === "ready");
      expect(readyJobs).toEqual(
        expect.arrayContaining(
          ACCEPTANCE_FRIENDS.map((friend) =>
            expect.objectContaining({
              contactUsername: friend.username,
              runtime: "codex",
              packageId: expect.any(String),
              sourceMaterialPackageDirectory: expect.stringContaining(
                join("source-material-packages", "wechat", "wx-cli")
              ),
              generatedSkillDirectory: expect.stringContaining(
                join("persona-skills", "generated", "mindmirror", "friend")
              ),
              distillationKind: "friend",
              personaId: friend.generatedPersonaId
            })
          )
        )
      );

      const generatedAlice = services
        .getBootstrapState()
        .personas.find(
          (persona) =>
            persona.kind === "generated" &&
            persona.sourceSlug === alice.generatedSourceSlug
        );
      expect(generatedAlice).toEqual(
        expect.objectContaining({
          displayName: alice.displayName,
          source: "mindmirror-distiller",
          skillPath: expect.stringContaining("SKILL.md")
        })
      );
      await expect(stat(generatedAlice!.skillPath)).resolves.toBeTruthy();

      const generatedChat = services.openPersona(generatedAlice!.id);
      const generatedReply = await services.sendChatMessage({
        runtime: "claude-code",
        personaId: generatedChat.persona.id,
        conversationId: generatedChat.conversation.id,
        userMessage: "Reply like this friend would.",
        context: [
          {
            id: "message:previous",
            role: "user",
            content: "Last turn",
            createdAt: "2026-07-06T00:00:00.000Z"
          }
        ]
      });
      expect(generatedReply).toMatchObject({
        runtime: "claude-code",
        message: {
          role: "assistant",
          content: expect.stringContaining("Claude Code reply")
        }
      });

      const exported = await services.exportGeneratedPersonaSkill(generatedAlice!.id);
      expect(exported).toMatchObject({
        personaId: generatedAlice!.id,
        personaDisplayName: alice.displayName,
        files: [...MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES]
      });
      expect((await readdir(exported.directory)).sort()).toEqual(
        [...MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES].sort()
      );
      expect(exported.files).not.toEqual(
        expect.arrayContaining([
          "transcript.md",
          "messages.jsonl",
          "metadata.json",
          "mindmirror.sqlite"
        ])
      );

      const loggedInvocations = await readJsonl<LoggedRuntimeInvocation>(
        runtimeHarness.invocationLogPath
      );
      const distillationInvocations = loggedInvocations.filter(
        (invocation) =>
          invocation.payload.personaId ===
          "distillation-skill:mindmirror:friend"
      );
      const runtimeEvents = await readJsonl<RuntimeEvent>(runtimeHarness.eventLogPath);

      expect(distillationInvocations).toHaveLength(ACCEPTANCE_FRIENDS.length);
      expect(distillationInvocations.map(parseDistillationContract)).toEqual(
        expect.arrayContaining(
          ACCEPTANCE_FRIENDS.map((friend) =>
            expect.objectContaining({
              task: "mindmirror.wechat-friend-distillation.v2",
              distillationKind: "friend",
              sourceMaterialPackage: expect.objectContaining({
                targetContact: expect.objectContaining({
                  username: friend.username
                })
              }),
              distillerSkill: expect.objectContaining({
                skillPath: expect.stringContaining(
                  join("resources", "distillation-skills", "mindmirror", "friend", "SKILL.md")
                )
              }),
              output: expect.objectContaining({
                expectedArtifacts: [...MINDMIRROR_GENERATED_PERSONA_SKILL_EXPORT_FILES]
              })
            })
          )
        )
      );
      expect(runtimeEvents.map((event) => `${event.type}:${event.targetUsername}`)).toEqual([
        `distillation-start:${alice.username}`,
        `distillation-end:${alice.username}`,
        `distillation-start:${bob.username}`,
        `distillation-end:${bob.username}`
      ]);
      expect(existsSync(runtimeHarness.overlapPath)).toBe(false);
      expect(loggedInvocations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            runtime: "codex",
            args: expect.arrayContaining(["--sandbox", "danger-full-access"]),
            stdin:
              `[$${builtInPersona!.slug}](${builtInPersona!.skillPath}) ` +
              "Give me a useful first-principles reply.",
            payload: expect.objectContaining({
              personaId: builtInPersona!.id,
              personaSkillPath: builtInPersona!.skillPath,
              invocationKind: "persona-chat"
            })
          }),
          expect.objectContaining({
            runtime: "codex",
            args: expect.arrayContaining(["--sandbox", "danger-full-access"]),
            payload: expect.objectContaining({
              personaId: "distillation-skill:mindmirror:friend",
              invocationKind: "artifact-task"
            })
          }),
          expect.objectContaining({
            runtime: "claude-code",
            args: expect.arrayContaining([
              "--dangerously-skip-permissions",
              "--print",
              "--output-format",
              "text"
            ]),
            payload: expect.objectContaining({
              personaId: generatedAlice!.id,
              personaSkillPath: generatedAlice!.skillPath
            })
          })
        ])
      );
    } finally {
      services.close();
    }
  });
});

function makeAcceptanceWxRunner(): WxCliCommandRunner {
  const outputs = new Map<string, string>([
    ["--version", "wx 0.3.0\n"],
    ["daemon status", "wx-daemon 运行中 (PID 12345)\n"],
    ["init", "wx init completed\n"],
    [
      "contacts",
      JSON.stringify(
        ACCEPTANCE_FRIENDS.map((friend) => ({
          username: friend.username,
          display: friend.displayName
        }))
      )
    ],
    ...ACCEPTANCE_FRIENDS.map(
      (friend) => [`history:${friend.username}`, JSON.stringify(friend.messages)] as const
    )
  ]);

  return async (_executablePath, args) => {
    if (args[0] === "avatars") {
      const usernames = args.filter(
        (arg) => arg !== "avatars" && arg !== "--json"
      );
      return success(
        JSON.stringify(
          usernames.map((username) => ({
            username,
            available: true,
            media_type: "image/png",
            data_base64: "iVBORw0KGgo=",
            md5: `${username}-avatar-md5`,
            update_time: 1700000000
          }))
        )
      );
    }

    const key = args[0] === "history" ? `history:${args[1]}` : args[0] ?? "";
    const output = outputs.get(args.join(" ")) ?? outputs.get(key);

    if (output !== undefined) {
      return success(output);
    }

    return {
      exitCode: 1,
      signal: null,
      stdout: "",
      stderr: `unexpected wx command: ${args.join(" ")}`
    };
  };
}

function getAcceptanceFriend(username: string): AcceptanceFriend {
  const friend = ACCEPTANCE_FRIENDS.find(
    (candidate) => candidate.username === username
  );

  if (!friend) {
    throw new Error(`Missing acceptance friend fixture: ${username}`);
  }

  return friend;
}

async function makeRuntimeHarness(root: string): Promise<RuntimeHarness> {
  const harnessRoot = join(root, "acceptance-runtime");
  const scriptPath = join(harnessRoot, "fake-runtime-cli.cjs");
  const invocationLogPath = join(harnessRoot, "invocations.jsonl");
  const eventLogPath = join(harnessRoot, "events.jsonl");
  const lockPath = join(harnessRoot, "distillation.lock");
  const overlapPath = join(harnessRoot, "overlap.txt");

  await mkdir(harnessRoot, { recursive: true });
  await writeFile(scriptPath, renderFakeRuntimeCliScript(), "utf8");

  return {
    scriptPath,
    invocationLogPath,
    eventLogPath,
    overlapPath,
    env: {
      MINDMIRROR_ACCEPTANCE_INVOCATION_LOG: invocationLogPath,
      MINDMIRROR_ACCEPTANCE_EVENT_LOG: eventLogPath,
      MINDMIRROR_ACCEPTANCE_LOCK_PATH: lockPath,
      MINDMIRROR_ACCEPTANCE_OVERLAP_PATH: overlapPath
    }
  };
}

function renderFakeRuntimeCliScript(): string {
  return String.raw`const fs = require("node:fs/promises");
const path = require("node:path");

const mode = process.argv[2];
const args = process.argv.slice(3);
const invocationLogPath = process.env.MINDMIRROR_ACCEPTANCE_INVOCATION_LOG;
const eventLogPath = process.env.MINDMIRROR_ACCEPTANCE_EVENT_LOG;
const lockPath = process.env.MINDMIRROR_ACCEPTANCE_LOCK_PATH;
const overlapPath = process.env.MINDMIRROR_ACCEPTANCE_OVERLAP_PATH;

if (args.includes("--version")) {
  console.log(mode === "codex" ? "fake-codex 1.0.0" : "fake-claude-code 1.0.0");
  process.exit(0);
}

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
});
process.stdin.on("end", () => {
  run().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
});

async function run() {
  const payload = parseRuntimeInvocation(input, mode);
  await appendJson(invocationLogPath, {
    runtime: mode,
    args,
    stdin: input,
    payload
  });

  if (payload.personaId === "distillation-skill:mindmirror:friend") {
    const contract = parseDistillationContract(payload.userMessage);
    const username = contract.sourceMaterialPackage.targetContact.username;
    await appendJson(eventLogPath, {
      type: "distillation-start",
      targetUsername: username,
      at: Date.now()
    });

    let lockHandle = null;
    try {
      lockHandle = await fs.open(lockPath, "wx");
    } catch {
      await fs.writeFile(overlapPath, "overlap\n", "utf8");
    }

    try {
      await delay(250);
      await writeGeneratedSkillArtifacts(
        contract.output.skillDirectory,
        contract.sourceMaterialPackage.targetContact.displayName,
        contract.distillationKind,
        contract.sourceMaterialPackage.directory
      );
    } finally {
      if (lockHandle) {
        await lockHandle.close();
        await fs.rm(lockPath, { force: true });
      }
    }

    await appendJson(eventLogPath, {
      type: "distillation-end",
      targetUsername: username,
      at: Date.now()
    });
    await respond("Distilled " + contract.sourceMaterialPackage.targetContact.displayName);
    return;
  }

  await respond(
    mode === "codex"
      ? "Codex reply from the selected Persona Skill."
      : "Claude Code reply from the selected Persona Skill."
  );
}

function parseRuntimeInvocation(value, runtime) {
  if (runtime === "codex") {
    const skillMatch = /^\[\$([^\]]+)\]\((.+?SKILL\.md)\)(?: |\n|$)([\s\S]*)$/.exec(value);

    if (!skillMatch) {
      return {
        runtime: "codex",
        personaId: "analysis:free",
        personaSkillPath: "",
        conversation: { id: "", title: "" },
        invocationKind: "analysis",
        context: [],
        userMessage: value
      };
    }

    const skillName = skillMatch[1];
    const skillPath = skillMatch[2];
    return {
      runtime: "codex",
      personaId: skillName === "mindmirror-friend-distiller"
        ? "distillation-skill:mindmirror:friend"
        : "built-in:" + skillName,
      personaSkillPath: skillPath,
      conversation: { id: "", title: "" },
      invocationKind: value.includes("<mindmirror_friend_distillation_contract>")
        ? "artifact-task"
        : value.includes("<mindmirror_chat_analysis_contract>")
          ? "analysis"
          : "persona-chat",
      context: [],
      userMessage: value
    };
  }

  const match = /<runtime_invocation>\n([\s\S]*?)\n<\/runtime_invocation>/.exec(value);

  if (!match || !match[1]) {
    throw new Error("Missing runtime invocation payload.");
  }

  return JSON.parse(match[1]);
}

function parseDistillationContract(value) {
  const match =
    /<mindmirror_friend_distillation_contract>\n([\s\S]*?)\n<\/mindmirror_friend_distillation_contract>/.exec(
      value
    );

  if (!match || !match[1]) {
    throw new Error("Missing MindMirror Friend Distillation contract.");
  }

  return JSON.parse(match[1]);
}

async function writeGeneratedSkillArtifacts(
  skillDirectory,
  displayName,
  distillationKind,
  sourceMaterialPackageDirectory
) {
  const artifacts = [
    "SKILL.md",
    "profile.md",
    "memory.md",
    "style.md",
    "interaction-rules.md",
    "source-summary.md",
    "manifest.json",
    "meta.json"
  ];
  const files = new Map([
    [
      "SKILL.md",
      [
        "---",
        "name: " + sanitizeSkillName(displayName),
        "description: Generated MindMirror Persona Skill for " + displayName + ".",
        "---",
        "",
        "# " + displayName,
        ""
      ].join("\n")
    ],
    ["profile.md", "# Profile\n\nObservable profile for " + displayName + ".\n"],
    ["memory.md", "# Memory\n\nMemory cues from the source material.\n"],
    ["style.md", "# Style\n\nConcise observed chat style.\n"],
    ["interaction-rules.md", "# Interaction Rules\n\nStay evidence-based.\n"],
    ["source-summary.md", "# Source Summary\n\nGenerated from WeChat source material.\n"],
    [
      "manifest.json",
      JSON.stringify(
        {
          schema: "mindmirror.generated-persona-skill.v2",
          distillationKind,
          sourceMaterialPackageDirectory,
          artifacts,
          generatedAt: "2026-07-05T00:00:00.000Z",
          displayName,
          compatible_runtimes: ["codex", "claude-code"]
        },
        null,
        2
      ) + "\n"
    ],
    ["meta.json", JSON.stringify({ displayName }, null, 2) + "\n"]
  ]);

  for (const [relativePath, content] of files) {
    const filePath = path.join(skillDirectory, relativePath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, "utf8");
  }
}

async function respond(content) {
  if (mode === "codex") {
    const outputIndex = args.indexOf("--output-last-message");
    const outputPath = outputIndex >= 0 ? args[outputIndex + 1] : null;

    if (outputPath) {
      await fs.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.writeFile(outputPath, content + "\n", "utf8");
    }
  }

  console.log(content);
}

async function appendJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, JSON.stringify(value) + "\n", "utf8");
}

function sanitizeSkillName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
`;
}

function success(stdout: string) {
  return {
    exitCode: 0,
    signal: null,
    stdout,
    stderr: ""
  };
}

function parseDistillationContract(
  invocation: LoggedRuntimeInvocation
): AcceptanceDistillationContract {
  const match =
    /<mindmirror_friend_distillation_contract>\n([\s\S]*?)\n<\/mindmirror_friend_distillation_contract>/.exec(
      invocation.payload.userMessage
    );

  if (!match?.[1]) {
    throw new Error("Missing MindMirror Friend Distillation contract.");
  }

  return JSON.parse(match[1]) as AcceptanceDistillationContract;
}

async function readJsonl<T>(path: string): Promise<T[]> {
  const content = await readFile(path, "utf8");
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as T);
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 3000) {
    if (predicate()) {
      return;
    }

    await delay(20);
  }

  throw new Error("Timed out waiting for MVP acceptance condition.");
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function makeTempDirectory(prefix: string): Promise<string> {
  const root = join(
    tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  await mkdir(root, { recursive: true });
  return root;
}
