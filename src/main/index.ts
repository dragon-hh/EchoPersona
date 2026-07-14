import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import { BrowserWindow, Menu, app, dialog, type OpenDialogOptions } from "electron";

import {
  createMindMirrorServices,
  type AnalysisSkillSourcePicker,
  type ChatAttachmentPicker,
  type ManualImportSourcePicker,
  type MindMirrorServices,
  type PersonaSkillSourcePicker
} from "./initializeMindMirror";
import { ensureAppDataDirectories } from "./appPaths";
import { createChatScreenshotCapture } from "./chatScreenshotCapture";
import { registerIpcHandlers, removeIpcHandlers } from "./ipc";
import {
  registerWeChatAvatarProtocol,
  registerWeChatAvatarScheme
} from "./weChatAvatarProtocol";
import {
  createSmokeWxCliConnectorAdapter,
  seedSmokeAnalysisFixture
} from "./smokeAnalysisFixture";

let mainWindow: BrowserWindow | null = null;
let services: MindMirrorServices | null = null;

const NATIVE_CANVAS_COLOR = "#f7f9f7";
const NATIVE_PANEL_COLOR = "#ffffff";
const isSmoke = process.env.MINDMIRROR_SMOKE === "1";
const isolatedUserDataPath = process.env.MINDMIRROR_USER_DATA_DIR;
const defaultLiveUserDataPath = app.getPath("userData");

if (isolatedUserDataPath) {
  app.setPath("userData", isolatedUserDataPath);
}

registerWeChatAvatarScheme();

function getUserDataPath(): string {
  return process.env.MINDMIRROR_USER_DATA_DIR ?? app.getPath("userData");
}

function getBuiltInPersonasPath(): string {
  const candidates = [
    process.env.MINDMIRROR_BUILT_IN_PERSONAS_DIR,
    join(process.cwd(), "resources", "built-in-personas"),
    join(process.resourcesPath, "built-in-personas")
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

function getAppIconPath(): string {
  const candidates = [
    join(process.cwd(), "resources", "app-icon.png"),
    join(process.resourcesPath, "app-icon.png")
  ];

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
}

async function boot(): Promise<void> {
  logSmoke("boot:start");
  const userDataPath = getUserDataPath();
  const appData = ensureAppDataDirectories(userDataPath);

  if (isSmoke) {
    await seedSmokeAnalysisFixture({
      userDataPath,
      smokeMode: true,
      defaultLiveUserDataPath
    });
    logSmoke("boot:synthetic-analysis-fixture-ready");
  }

  services = await createMindMirrorServices({
    userDataPath,
    builtInPersonasPath: getBuiltInPersonasPath(),
    manualImportSourcePicker: pickManualImportSource,
    personaSkillSourcePicker: pickPersonaSkillSource,
    analysisSkillSourcePicker: pickAnalysisSkillSource,
    chatAttachmentPicker: isSmoke ? pickSmokeChatAttachments : pickChatAttachments,
    chatScreenshotCapture: createChatScreenshotCapture({
      getParentWindow: () => mainWindow,
      outputDirectory: appData.attachments,
      smokeMode: isSmoke
    }),
    ...(isSmoke
      ? { wxCliConnectorAdapter: createSmokeWxCliConnectorAdapter() }
      : {})
  });
  logSmoke(`boot:services-ready personas=${services.getBootstrapState().personas.length}`);
  registerWeChatAvatarProtocol(
    services.getBootstrapState().appData.weChatContactAvatars
  );
  registerIpcHandlers(services);
  createWindow();
}

function createWindow(): void {
  logSmoke("window:create");
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 940,
    minHeight: 620,
    autoHideMenuBar: true,
    icon: getAppIconPath(),
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: NATIVE_PANEL_COLOR,
      symbolColor: "#2f3438",
      height: 34
    },
    show: !isSmoke,
    title: "MindMirror",
    backgroundColor: NATIVE_CANVAS_COLOR,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  mainWindow.setMenu(null);
  mainWindow.setMenuBarVisibility(false);

  if (process.env.ELECTRON_RENDERER_URL) {
    logSmoke(`window:load-url ${process.env.ELECTRON_RENDERER_URL}`);
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    logSmoke(`window:load-file ${join(__dirname, "../renderer/index.html")}`);
    void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }

  if (isSmoke) {
    const timeout = setTimeout(() => {
      console.error("[mindmirror-smoke] timed out waiting for renderer load");
      app.exit(1);
    }, 15000);

    mainWindow.webContents.once("did-finish-load", () => {
      clearTimeout(timeout);
      void finishSmokeCheck();
    });
    mainWindow.webContents.once("did-fail-load", (_event, code, description) => {
      console.error(`[mindmirror-smoke] load failed ${code}: ${description}`);
      app.exit(1);
    });
  }
}

const pickManualImportSource: ManualImportSourcePicker = async (sourceKind) => {
  const properties: OpenDialogOptions["properties"] =
    sourceKind === "directory" ? ["openDirectory"] : ["openFile"];
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, {
        title:
          sourceKind === "directory" ? "选择微信导出目录" : "选择微信导出文件",
        properties
      })
    : await dialog.showOpenDialog({
        title:
          sourceKind === "directory" ? "选择微信导出目录" : "选择微信导出文件",
        properties
      });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0] ?? null;
};

const pickPersonaSkillSource: PersonaSkillSourcePicker = async () => {
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, {
        title: "选择 Persona Skill 文件夹",
        properties: ["openDirectory"]
      })
    : await dialog.showOpenDialog({
        title: "选择 Persona Skill 文件夹",
        properties: ["openDirectory"]
      });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0] ?? null;
};

const pickAnalysisSkillSource: AnalysisSkillSourcePicker = async () => {
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, {
        title: "选择 Analysis Skill 文件夹",
        properties: ["openDirectory"]
      })
    : await dialog.showOpenDialog({
        title: "选择 Analysis Skill 文件夹",
        properties: ["openDirectory"]
      });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0] ?? null;
};

const pickChatAttachments: ChatAttachmentPicker = async () => {
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, {
        title: "选择要发送的文件",
        properties: ["openFile", "multiSelections"]
      })
    : await dialog.showOpenDialog({
        title: "选择要发送的文件",
        properties: ["openFile", "multiSelections"]
      });

  if (result.canceled) {
    return [];
  }

  return Promise.all(
    result.filePaths.map(async (filePath) => {
      const fileStat = await stat(filePath);

      return {
        id: `attachment:${randomUUID()}`,
        name: basename(filePath),
        path: filePath,
        size: fileStat.size
      };
    })
  );
};

const pickSmokeChatAttachments: ChatAttachmentPicker = async () => [
  {
    id: "attachment:smoke",
    name: "smoke-note.txt",
    path: "C:/MindMirror/smoke-note.txt",
    size: 1536
  }
];

async function finishSmokeCheck(): Promise<void> {
  try {
    const renderer = await mainWindow?.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const deadline = Date.now() + 5000;

        function fail(message) {
          reject(new Error(message));
        }

        function verifyComputedPalette(page, checks) {
          const evidence = {};

          for (const check of checks) {
            const element = document.querySelector(check.selector);

            if (!element) {
              fail(page + ' palette selector did not render: ' + check.selector);
              return null;
            }

            const actual = getComputedStyle(element).getPropertyValue(check.property).trim();

            if (actual !== check.expected) {
              fail(
                page +
                  ' palette mismatch for ' +
                  check.key +
                  ' (' +
                  check.selector +
                  ' ' +
                  check.property +
                  '): expected ' +
                  check.expected +
                  ', got ' +
                  actual
              );
              return null;
            }

            evidence[check.key] = actual;
          }

          return evidence;
        }

        function waitForFriendRows() {
          const firstFriend = document.querySelector(
            '[data-friend-row-id="built-in:andrej-karpathy-perspective"]'
          );

          if (firstFriend) {
            firstFriend.click();
            waitForChatSurface();
            return;
          }

          if (Date.now() > deadline) {
            fail('Andrej Karpathy friend row did not render');
            return;
          }

          setTimeout(waitForFriendRows, 50);
        }

        function waitForChatSurface() {
          const title = document.querySelector('.conversation-header h2');
          const composer = document.querySelector('.composer textarea');

          if (title && composer) {
            verifyComposerControls(title, composer);
            return;
          }

          if (Date.now() > deadline) {
            fail('chat surface did not render');
            return;
          }

          setTimeout(waitForChatSurface, 50);
        }

        function verifyComposerControls(title, composer) {
          const shellChrome = verifyShellChrome();

          if (!shellChrome) {
            return;
          }

          const emojiButton = document.querySelector('[data-toggle-emoji-picker]');

          if (!emojiButton) {
            fail('emoji button did not render');
            return;
          }

          const messageBubbleHeight = verifyMessageBubbleSizing();

          if (messageBubbleHeight === null) {
            return;
          }

          const friendMenuLayout = verifyFriendMenuLayout();

          if (!friendMenuLayout) {
            return;
          }

          const liveComposer = document.querySelector('.composer textarea');

          if (!liveComposer) {
            fail('composer disappeared after friend menu check');
            return;
          }

          composer = liveComposer;

          composer.value = 'ab';
          composer.setSelectionRange(1, 1);
          composer.dispatchEvent(new Event('input', { bubbles: true }));
          emojiButton.click();

          const emojiOption = document.querySelector('[data-emoji-value]');
          const textarea = document.querySelector('.composer textarea');

          if (!emojiOption || !textarea) {
            fail('emoji picker did not open');
            return;
          }

          const emojiValue = emojiOption.dataset.emojiValue;
          emojiOption.click();

          if (!emojiValue || textarea.value !== 'a' + emojiValue + 'b') {
            fail('emoji option did not insert at the composer cursor');
            return;
          }

          const baseComposerHeight = document.querySelector('.composer')?.getBoundingClientRect().height ?? 0;

          if (baseComposerHeight > 150) {
            fail('composer rendered too tall: ' + baseComposerHeight);
            return;
          }

          verifyChatRecordReference((chatRecordReferenceName) => {
            friendMenuLayout.chatRecordReferenceName = chatRecordReferenceName;
            verifyChatScreenshot((screenshotAttachmentName) => {
              friendMenuLayout.screenshotAttachmentName = screenshotAttachmentName;
              const attachmentButton = document.querySelector('[data-add-chat-attachment]');

              if (!attachmentButton) {
                fail('attachment button did not render');
                return;
              }

              attachmentButton.click();
              waitForAttachmentChip(
                title,
                emojiValue,
                baseComposerHeight,
                messageBubbleHeight,
                friendMenuLayout,
                shellChrome
              );
            });
          });
        }

        function verifyChatScreenshot(onComplete) {
          const screenshotButton = document.querySelector(
            '[data-capture-chat-screenshot]'
          );

          if (!screenshotButton || screenshotButton.disabled) {
            fail('chat screenshot button did not render as actionable');
            return;
          }

          screenshotButton.click();
          waitForCondition(
            () => Array.from(
              document.querySelectorAll('.composer-attachment-chip .attachment-name')
            ).some((element) => element.textContent?.trim().endsWith('.png')),
            () => {
              const screenshotName = Array.from(
                document.querySelectorAll('.composer-attachment-chip .attachment-name')
              ).map((element) => element.textContent?.trim()).find(
                (name) => name?.endsWith('.png')
              );

              if (!screenshotName) {
                fail('chat screenshot capture did not create a PNG attachment');
                return;
              }

              onComplete(screenshotName);
            },
            'chat screenshot capture did not create a PNG attachment'
          );
        }

        function verifyChatRecordReference(onComplete) {
          const openButton = document.querySelector('[data-open-chat-record-reference]');

          if (!openButton) {
            fail('chat-record reference button did not render');
            return;
          }

          openButton.click();
          const dialog = document.querySelector('.chat-record-reference-dialog');
          const checkbox = document.querySelector(
            '[data-chat-record-reference-username="smoke:unsynced"]'
          );

          if (!dialog || !checkbox || checkbox.disabled) {
            fail('chat-record reference dialog did not allow selecting an unsynced target');
            return;
          }

          checkbox.click();
          const syncButton = document.querySelector(
            '[data-sync-chat-record-reference-targets]'
          );
          const confirmButton = document.querySelector(
            '[data-confirm-chat-record-references]'
          );

          if (
            !syncButton ||
            syncButton.disabled ||
            !confirmButton ||
            !confirmButton.disabled
          ) {
            fail('unsynced chat-record selection did not expose the sync-first controls');
            return;
          }

          syncButton.click();
          const closeButtons = Array.from(
            document.querySelectorAll('.chat-record-reference-dialog [data-close-dialog]')
          );

          if (
            closeButtons.length !== 2 ||
            closeButtons.some((button) => !button.disabled)
          ) {
            fail('chat-record reference dialog remained dismissible during sync');
            return;
          }

          waitForCondition(
            () => {
              const currentConfirmButton = document.querySelector(
                '[data-confirm-chat-record-references]'
              );
              return Boolean(currentConfirmButton && !currentConfirmButton.disabled);
            },
            () => {
              const currentConfirmButton = document.querySelector(
                '[data-confirm-chat-record-references]'
              );
              currentConfirmButton?.click();
              waitForCondition(
                () => Boolean(document.querySelector('.composer-reference-chip span')),
                () => {
                  const chip = document.querySelector('.composer-reference-chip span');

                  if (!chip?.textContent?.trim()) {
                    fail('synced chat-record reference did not render in the composer');
                    return;
                  }

                  onComplete(chip.textContent.trim());
                },
                'synced chat-record reference did not render in the composer'
              );
            },
            'chat-record reference sync did not make the selected target referenceable'
          );
        }

        function verifyShellChrome() {
          const titlebarName = document.querySelector('.window-titlebar-name');
          const chatIcon = document.querySelector('.rail-button[data-app-view="chat"] svg');
          const settingsIcon = document.querySelector('.rail-button[data-app-view="settings"] svg');

          if (!titlebarName || !chatIcon || !settingsIcon) {
            fail('shell chrome did not render');
            return null;
          }

          const titleFits = titlebarName.scrollWidth <= titlebarName.clientWidth;
          const chatIconRect = chatIcon.getBoundingClientRect();
          const settingsIconRect = settingsIcon.getBoundingClientRect();

          if (titlebarName.textContent !== 'MindMirror' || !titleFits) {
            fail(
              'titlebar app name is clipped: ' +
                titlebarName.clientWidth +
                '/' +
                titlebarName.scrollWidth
            );
            return null;
          }

          if (chatIconRect.width < 28 || chatIconRect.height < 28) {
            fail('chat rail icon rendered too small: ' + chatIconRect.width + 'x' + chatIconRect.height);
            return null;
          }

          if (settingsIconRect.width < 26 || settingsIconRect.height < 26) {
            fail(
              'settings rail icon rendered too small: ' +
                settingsIconRect.width +
                'x' +
                settingsIconRect.height
            );
            return null;
          }

          return {
            titlebarNameWidth: titlebarName.clientWidth,
            titlebarNameScrollWidth: titlebarName.scrollWidth,
            chatRailIconWidth: chatIconRect.width,
            settingsRailIconWidth: settingsIconRect.width
          };
        }

        function verifyMessageBubbleSizing() {
          const pane = document.querySelector('.message-pane');

          if (!pane) {
            fail('message pane did not render');
            return null;
          }

          const row = document.createElement('article');
          row.className = 'message-row is-user';
          row.innerHTML = \`
            <div class="message-bubble">
              <div class="message-text">短消息</div>
            </div>
          \`;
          pane.appendChild(row);

          const bubble = row.querySelector('.message-bubble');
          const bubbleHeight = bubble?.getBoundingClientRect().height ?? 0;
          row.remove();

          if (bubbleHeight > 70) {
            fail('message bubble rendered too tall: ' + bubbleHeight);
            return null;
          }

          return bubbleHeight;
        }

        function verifyFriendMenuLayout() {
          const openButton = document.querySelector('[data-open-friend-menu]');

          if (!openButton) {
            fail('friend menu button did not render');
            return null;
          }

          openButton.click();

          const card = document.querySelector('.friend-profile-card');
          const avatar = document.querySelector('.friend-profile-card .avatar');
          const avatarPicker = document.querySelector('.friend-avatar-picker [data-friend-avatar-file]');
          const name = document.querySelector('.friend-profile-card strong');
          const remarkInput = document.querySelector('[data-friend-remark-input]');
          const saveButton = document.querySelector('[data-save-friend-profile]');
          const introduction = document.querySelector('.friend-introduction p');
          const introductionTitle = document.querySelector('.friend-introduction h3');
          const distillationMetadata = document.querySelector('.friend-meta-list');

          if (
            !card ||
            !avatar ||
            !avatarPicker ||
            !name ||
            !remarkInput ||
            !introduction
          ) {
            fail('friend menu profile controls did not render');
            return null;
          }

          if (
            introductionTitle?.textContent?.trim() !== '简介' ||
            !introduction.textContent?.includes('人工智能研究者与教育者') ||
            distillationMetadata
          ) {
            fail('built-in friend menu did not replace distillation metadata with the celebrity introduction');
            return null;
          }

          if (saveButton) {
            fail('friend menu still renders a manual save button');
            return null;
          }

          const cardRect = card.getBoundingClientRect();
          const avatarRect = avatar.getBoundingClientRect();
          const nameRect = name.getBoundingClientRect();
          const remarkRect = remarkInput.getBoundingClientRect();
          const profileGap = remarkRect.top - cardRect.bottom;

          if (nameRect.left < avatarRect.right) {
            fail('friend menu name overlaps avatar');
            return null;
          }

          if (profileGap < 8) {
            fail('friend menu editor overlaps profile card: ' + profileGap);
            return null;
          }

          const unavailableBuiltInActions = [
            '[data-clear-friend-avatar]',
            '[data-refresh-friend-messages]',
            '[data-export-friend-chat]',
            '[data-redistill-friend]',
            '[data-cancel-friend-distillation]',
            '[data-export-generated-persona-id]'
          ].filter((selector) => document.querySelector(selector));
          const hideButton = document.querySelector('[data-hide-persona-id]');
          const pinButton = document.querySelector('[data-set-conversation-pinned]');

          if (unavailableBuiltInActions.length > 0) {
            fail(
              'built-in friend menu still renders unavailable actions: ' +
                unavailableBuiltInActions.join(', ')
            );
            return null;
          }

          if (
            !pinButton ||
            pinButton.disabled ||
            pinButton.textContent?.trim() !== '置顶聊天'
          ) {
            fail('friend menu did not render an enabled pin-conversation action');
            return null;
          }

          if (
            !hideButton ||
            hideButton.disabled ||
            hideButton.textContent?.trim() !== '隐藏好友'
          ) {
            fail('built-in friend menu did not render an enabled hide action');
            return null;
          }

          const closeButton = document.querySelector('.friend-menu-dialog [data-close-dialog]');
          closeButton?.click();

          return {
            friendMenuNameGap: nameRect.left - avatarRect.right,
            friendMenuProfileGap: profileGap,
            friendMenuAvatarClickEdits: true,
            friendMenuUnavailableActionsHidden: true,
            friendMenuPinActionLabel: pinButton.textContent.trim(),
            friendMenuHideActionLabel: hideButton.textContent.trim(),
            friendMenuIntroductionTitle: introductionTitle.textContent.trim(),
            friendMenuIntroductionText: introduction.textContent.trim()
          };
        }

        function waitForAttachmentChip(
          title,
          emojiValue,
          baseComposerHeight,
          messageBubbleHeight,
          friendMenuLayout,
          shellChrome
        ) {
          const chipName = Array.from(
            document.querySelectorAll('.composer-attachment-chip .attachment-name')
          ).find((element) => element.textContent?.trim() === 'smoke-note.txt');

          if (chipName) {
            const friendRows = document.querySelectorAll('.friend-row').length;
            const builtInAvatarImages = Array.from(
              document.querySelectorAll('.friend-row .image-avatar img')
            );

            if (builtInAvatarImages.length !== friendRows) {
              fail(
                'not every built-in friend row rendered an image avatar: rows=' +
                  friendRows +
                  ' images=' +
                  builtInAvatarImages.length
              );
              return;
            }

            const unloadedAvatar = builtInAvatarImages.find(
              (image) =>
                !image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0
            );

            if (unloadedAvatar) {
              fail('built-in avatar image failed to load: ' + unloadedAvatar.src);
              return;
            }

            verifyWeChatAvatarImages({
              friendRows,
              builtInAvatarImages: builtInAvatarImages.length,
              chatTitle: title.textContent,
              composerDisabled: document.querySelector('.composer textarea')?.disabled ?? true,
              composerHeight: baseComposerHeight,
              messageBubbleHeight,
              ...friendMenuLayout,
              ...shellChrome,
              emojiInserted: emojiValue,
              attachmentName: chipName.textContent
            });
            return;
          }

          if (Date.now() > deadline) {
            const errorText = document.querySelector('.runtime-error')?.textContent ?? '';
            const addButton = document.querySelector('[data-add-chat-attachment]');
            fail(
              'attachment chip did not render' +
                (errorText ? ': ' + errorText : '') +
                (addButton ? ' addButtonDisabled=' + addButton.disabled : ' addButtonMissing')
            );
            return;
          }

          setTimeout(
            () =>
              waitForAttachmentChip(
                title,
                emojiValue,
                baseComposerHeight,
                messageBubbleHeight,
                friendMenuLayout,
                shellChrome
              ),
            50
          );
        }

        function verifyWeChatAvatarImages(result) {
          const openButton = document.querySelector('[data-open-add-friend]');

          if (!openButton) {
            verifyAnalysisSearch({
              ...result,
              weChatAvatarCheck: 'skipped-no-add-friend-button'
            });
            return;
          }

          openButton.click();
          setTimeout(() => {
            const addFriendDialogPalette = verifyComputedPalette('add-friend-dialog', [
              { key: 'input', selector: '.add-friend-dialog .dialog-search-box input', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'border', selector: '.add-friend-dialog .dialog-search-box input', property: 'border-top-color', expected: 'rgb(226, 232, 227)' },
              { key: 'text', selector: '.add-friend-dialog .dialog-search-box input', property: 'color', expected: 'rgb(21, 27, 23)' }
            ]);

            if (!addFriendDialogPalette) {
              return;
            }

            const images = Array.from(
              document.querySelectorAll('.add-contact-list .image-avatar img')
            );

            if (images.length === 0) {
              document.querySelector('.add-friend-dialog [data-close-dialog]')?.click();
              verifyAnalysisSearch({
                ...result,
                addFriendDialogPalette,
                weChatAvatarCheck: 'skipped-no-cached-avatar'
              });
              return;
            }

            const image = images[0];
            const finish = () => {
              if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) {
                fail('wechat avatar image failed to load: ' + image.src);
                return;
              }

              document.querySelector('.add-friend-dialog [data-close-dialog]')?.click();
              verifyAnalysisSearch({
                ...result,
                addFriendDialogPalette,
                weChatAvatarCheck: 'loaded',
                weChatAvatarProtocol: new URL(image.src).protocol,
                weChatAvatarNaturalWidth: image.naturalWidth,
                weChatAvatarNaturalHeight: image.naturalHeight
              });
            };

            if (image.complete) {
              finish();
              return;
            }

            image.addEventListener('load', finish, { once: true });
            image.addEventListener(
              'error',
              () => fail('wechat avatar image failed to load: ' + image.src),
              { once: true }
            );
          }, 250);
        }

        function verifyAnalysisSearch(result) {
          const analysisButton = document.querySelector('[data-app-view="analysis"]');

          if (!analysisButton) {
            fail('analysis rail button did not render');
            return;
          }

          analysisButton.click();
          setTimeout(() => {
            const navigationLabels = Array.from(
              document.querySelectorAll('.rail-button[data-app-view]')
            ).map((button) => button.textContent?.trim());
            const expectedNavigationLabels = ['聊天', '分析', '设置'];

            if (JSON.stringify(navigationLabels) !== JSON.stringify(expectedNavigationLabels)) {
              fail('global navigation order changed: ' + JSON.stringify(navigationLabels));
              return;
            }

            const tabLabels = Array.from(
              document.querySelectorAll('[data-analysis-workspace-tab]')
            ).map((button) => button.textContent?.trim());

            if (
              tabLabels.length !== 4 ||
              tabLabels[0] !== '好友' ||
              tabLabels[1] !== '群聊' ||
              !tabLabels[2]?.startsWith('已选(') ||
              tabLabels[3] !== '历史'
            ) {
              fail('analysis workspace tab order changed: ' + JSON.stringify(tabLabels));
              return;
            }

            const analysisSkillIconElements = Array.from(
              document.querySelectorAll('[data-analysis-skill-icon]')
            );
            const analysisSkillIcons = [];
            const analysisSkillIconVisibility = [];

            for (const icon of analysisSkillIconElements) {
              const name = icon.getAttribute('data-analysis-skill-icon');
              const svg = icon.querySelector('svg');

              if (!svg) {
                fail('analysis skill icon is missing its svg: ' + String(name));
                return;
              }

              const computed = getComputedStyle(icon);
              const svgComputed = getComputedStyle(svg);
              const rect = icon.getBoundingClientRect();
              const svgRect = svg.getBoundingClientRect();
              const visible =
                computed.display !== 'none' &&
                computed.visibility !== 'hidden' &&
                Number.parseFloat(computed.opacity) !== 0 &&
                svgComputed.display !== 'none' &&
                svgComputed.visibility !== 'hidden' &&
                Number.parseFloat(svgComputed.opacity) !== 0 &&
                rect.width > 0 &&
                rect.height > 0 &&
                svgRect.width > 0 &&
                svgRect.height > 0;

              if (!visible) {
                fail(
                  'analysis skill icon is not visibly rendered: ' +
                    JSON.stringify({
                      name,
                      display: computed.display,
                      visibility: computed.visibility,
                      opacity: computed.opacity,
                      svgDisplay: svgComputed.display,
                      svgVisibility: svgComputed.visibility,
                      svgOpacity: svgComputed.opacity,
                      width: rect.width,
                      height: rect.height,
                      svgWidth: svgRect.width,
                      svgHeight: svgRect.height
                    })
                );
                return;
              }

              analysisSkillIcons.push(name);
              analysisSkillIconVisibility.push({
                name,
                display: computed.display,
                visibility: computed.visibility,
                opacity: computed.opacity,
                svgDisplay: svgComputed.display,
                svgVisibility: svgComputed.visibility,
                svgOpacity: svgComputed.opacity,
                width: rect.width,
                height: rect.height,
                svgWidth: svgRect.width,
                svgHeight: svgRect.height
              });
            }

            if (
              analysisSkillIcons.length !== 3 ||
              new Set(analysisSkillIcons).size !== 3
            ) {
              fail(
                'analysis skill icons are not three distinct visible choices: ' +
                  JSON.stringify(analysisSkillIcons)
              );
              return;
            }

            for (const tabId of ['groups', 'selected', 'friends']) {
              const tab = document.querySelector(
                '[data-analysis-workspace-tab="' + tabId + '"]'
              );

              if (!tab) {
                fail('analysis workspace tab missing: ' + tabId);
                return;
              }

              tab.click();
              const activeTab = document.querySelector(
                '[data-analysis-workspace-tab="' + tabId + '"]'
              );

              if (activeTab?.getAttribute('aria-selected') !== 'true') {
                fail('analysis workspace tab did not activate: ' + tabId);
                return;
              }
            }

            const historyTab = document.querySelector(
              '[data-analysis-workspace-tab="history"]'
            );

            if (!historyTab) {
              fail('analysis history tab did not render');
              return;
            }

            historyTab.click();

            if (historyTab.getAttribute('aria-selected') === 'true') {
              fail('analysis history tab reused a detached element after render');
              return;
            }

            const activeHistoryTab = document.querySelector(
              '[data-analysis-workspace-tab="history"]'
            );

            if (activeHistoryTab?.getAttribute('aria-selected') !== 'true') {
              fail('analysis workspace tab did not activate: history');
              return;
            }

            const initialResultHeading = document.querySelector(
              '.analysis-result-title-line h2'
            )?.textContent?.trim();
            const linkedRun = document.querySelector(
              '[data-analysis-run-id="smoke:analysis:linked"]'
            );

            if (!linkedRun) {
              fail('synthetic linked analysis history row did not render');
              return;
            }

            linkedRun.click();

            const linkedResultHeading = document.querySelector(
              '.analysis-result-title-line h2'
            )?.textContent?.trim();
            const linkedResultText = document.querySelector(
              '.analysis-result-output'
            )?.textContent;

            if (
              initialResultHeading === linkedResultHeading ||
              linkedResultHeading !== 'Smoke Linked Result' ||
              !linkedResultText?.includes('SMOKE_LINKED_RESULT_MARKER')
            ) {
              fail(
                'analysis history did not switch the result to the seeded run: ' +
                  initialResultHeading +
                  ' -> ' +
                  linkedResultHeading
              );
              return;
            }

            if (document.querySelector('.analysis-run-meta-list')) {
              fail('analysis result still renders runtime/material metadata panel');
              return;
            }

            verifySyntheticAnalysisCancellation({
              ...result,
              globalNavigationLabels: navigationLabels,
              analysisWorkspaceTabs: tabLabels,
              analysisSkillIcons,
              analysisSkillIconVisibility,
              analysisHistoryResultId: 'smoke:analysis:linked'
            });
          }, 50);
        }

        function waitForCondition(check, onReady, failureMessage) {
          let ready = false;

          try {
            ready = Boolean(check());
          } catch (error) {
            fail(failureMessage + ': ' + String(error));
            return;
          }

          if (ready) {
            onReady();
            return;
          }

          if (Date.now() > deadline) {
            fail(failureMessage);
            return;
          }

          setTimeout(() => waitForCondition(check, onReady, failureMessage), 50);
        }

        function verifySyntheticAnalysisCancellation(result) {
          const runningRun = document.querySelector(
            '[data-analysis-run-id="smoke:analysis:running"]'
          );

          if (!runningRun) {
            fail('synthetic running analysis row did not render');
            return;
          }

          runningRun.click();

          const cancelButton = document.querySelector(
            '[data-cancel-analysis-run-id="smoke:analysis:running"]'
          );

          if (!cancelButton || cancelButton.disabled) {
            fail('synthetic running analysis cancel control was not actionable');
            return;
          }

          cancelButton.click();
          waitForCondition(
            () =>
              document
                .querySelector(
                  '[data-analysis-run-id="smoke:analysis:running"] .analysis-run-status'
                )
                ?.textContent?.trim() === '已取消',
            () =>
              verifySyntheticAnalysisDeletion({
                ...result,
                analysisCancelledRunId: 'smoke:analysis:running'
              }),
            'synthetic analysis cancellation did not reach cancelled state'
          );
        }

        function verifySyntheticAnalysisDeletion(result) {
          const deletableRun = document.querySelector(
            '[data-analysis-run-id="smoke:analysis:delete"]'
          );

          if (!deletableRun) {
            fail('synthetic deletable analysis row did not render');
            return;
          }

          deletableRun.click();

          const deleteButton = document.querySelector(
            '[data-delete-analysis-run-id="smoke:analysis:delete"]'
          );

          if (!deleteButton || deleteButton.disabled) {
            fail('synthetic analysis delete control was not actionable');
            return;
          }

          deleteButton.click();
          waitForCondition(
            () =>
              !document.querySelector(
                '[data-analysis-run-id="smoke:analysis:delete"]'
              ),
            () =>
              verifyAnalysisControlBindings({
                ...result,
                analysisDeletedRunId: 'smoke:analysis:delete'
              }),
            'synthetic analysis delete control did not remove the run'
          );
        }

        function verifyAnalysisControlBindings(result) {
            const friendsTab = document.querySelector(
              '[data-analysis-workspace-tab="friends"]'
            );

            if (!friendsTab) {
              fail('analysis friends tab did not render after history actions');
              return;
            }

            friendsTab.click();
            const search = document.querySelector('[data-analysis-query]');

            if (!search) {
              fail('analysis search input did not render');
              return;
            }

            search.focus();
            search.value = 'Alice';
            search.dispatchEvent(new Event('input', { bubbles: true }));

            const currentSearch = document.querySelector('[data-analysis-query]');

            if (currentSearch !== search) {
              fail('analysis search input was replaced during typing');
              return;
            }

            if (document.activeElement !== search || search.value !== 'Alice') {
              fail('analysis search input lost focus or value during typing');
              return;
            }

            const targetCheckbox = document.querySelector(
              '[data-analysis-target-username="smoke:alice"]'
            );

            if (!targetCheckbox || targetCheckbox.checked) {
              fail('synthetic analysis target was not available for selection');
              return;
            }

            targetCheckbox.click();

            const selectedTabLabel = document
              .querySelector('[data-analysis-workspace-tab="selected"]')
              ?.textContent?.trim();
            const syncButton = document.querySelector('[data-sync-analysis-targets]');

            if (selectedTabLabel !== '已选(1)' || !syncButton || syncButton.disabled) {
              fail('analysis target selection did not update dependent controls');
              return;
            }

            const freeSkill = document.querySelector(
              '[data-analysis-skill-id=""]'
            );

            if (!freeSkill) {
              fail('free analysis control did not render');
              return;
            }

            freeSkill.click();

            const instruction = document.querySelector(
              '[data-analysis-instruction]'
            );

            if (!instruction || !instruction.placeholder.startsWith('必填')) {
              fail('free analysis selection did not update instruction state');
              return;
            }

            instruction.value = 'Smoke fixture question';
            instruction.dispatchEvent(new Event('input', { bubbles: true }));

            const instructionCount = document
              .querySelector('.analysis-instruction-count')
              ?.textContent?.trim();
            const startButton = document.querySelector('[data-start-analysis]');

            if (instructionCount !== '22 / 1000' || !startButton || startButton.disabled) {
              fail('analysis instruction binding did not enable the safe start state');
              return;
            }

            const analysisPalette = verifyComputedPalette('analysis', [
              { key: 'canvas', selector: '.analysis-surface', property: 'background-color', expected: 'rgb(247, 249, 247)' },
              { key: 'panel', selector: '.analysis-target-panel', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'input', selector: '.analysis-search-box', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'selected', selector: '.analysis-target-row.is-selected', property: 'background-color', expected: 'rgb(241, 250, 244)' },
              { key: 'border', selector: '.analysis-target-panel', property: 'border-top-color', expected: 'rgb(226, 232, 227)' },
              { key: 'primaryText', selector: '.analysis-column-header h2', property: 'color', expected: 'rgb(21, 27, 23)' },
              { key: 'secondaryText', selector: '.analysis-step-heading p', property: 'color', expected: 'rgb(104, 115, 107)' },
              { key: 'green', selector: '.analysis-start-button', property: 'background-color', expected: 'rgb(17, 135, 72)' },
              { key: 'softGreen', selector: '.analysis-header .runtime-summary', property: 'background-color', expected: 'rgb(237, 248, 241)' }
            ]);

            if (!analysisPalette) {
              return;
            }

            const chatButton = document.querySelector('[data-app-view="chat"]');

            if (!chatButton) {
              fail('chat navigation control disappeared');
              return;
            }

            chatButton.click();

            if (!document.querySelector('.chat-list')) {
              fail('chat navigation did not restore the chat page');
              return;
            }

            if (document.querySelector('.analysis-surface')) {
              fail('chat navigation left the analysis page mounted');
              return;
            }

            const chatPalette = verifyComputedPalette('chat', [
              { key: 'canvas', selector: '.chat-surface', property: 'background-color', expected: 'rgb(247, 249, 247)' },
              { key: 'panel', selector: '.chat-list', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'input', selector: '.composer', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'selected', selector: '.friend-row.is-selected', property: 'background-color', expected: 'rgb(241, 250, 244)' },
              { key: 'border', selector: '.chat-list', property: 'border-right-color', expected: 'rgb(226, 232, 227)' },
              { key: 'primaryText', selector: '.conversation-header h2', property: 'color', expected: 'rgb(21, 27, 23)' },
              { key: 'secondaryText', selector: '.date-divider', property: 'color', expected: 'rgb(104, 115, 107)' },
              { key: 'green', selector: '.rail-button.is-active', property: 'background-color', expected: 'rgb(17, 135, 72)' },
              { key: 'softGreen', selector: '.date-divider', property: 'background-color', expected: 'rgb(237, 248, 241)' }
            ]);

            if (!chatPalette) {
              return;
            }

            const settingsButton = document.querySelector('[data-app-view="settings"]');

            if (!settingsButton) {
              fail('settings navigation control disappeared');
              return;
            }

            settingsButton.click();

            if (!document.querySelector('.settings-surface')) {
              fail('settings navigation did not render the settings page');
              return;
            }

            if (document.querySelector('.chat-surface')) {
              fail('settings navigation left the chat page mounted');
              return;
            }

            const settingsPalette = verifyComputedPalette('settings', [
              { key: 'canvas', selector: '.settings-surface', property: 'background-color', expected: 'rgb(247, 249, 247)' },
              { key: 'panel', selector: '.settings-section', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'input', selector: '.settings-input', property: 'background-color', expected: 'rgb(255, 255, 255)' },
              { key: 'border', selector: '.settings-section', property: 'border-top-color', expected: 'rgb(226, 232, 227)' },
              { key: 'primaryText', selector: '.settings-header h1', property: 'color', expected: 'rgb(21, 27, 23)' },
              { key: 'secondaryText', selector: '.settings-header .eyebrow', property: 'color', expected: 'rgb(104, 115, 107)' },
              { key: 'green', selector: '.settings-save-button', property: 'background-color', expected: 'rgb(17, 135, 72)' }
            ]);

            if (!settingsPalette) {
              return;
            }

            const analysisButton = document.querySelector(
              '[data-app-view="analysis"]'
            );

            if (!analysisButton) {
              fail('analysis navigation control disappeared');
              return;
            }

            analysisButton.click();

            if (!document.querySelector('.analysis-surface')) {
              fail('analysis navigation did not restore the analysis page');
              return;
            }

            const restoredSearch = document.querySelector('[data-analysis-query]');

            if (!restoredSearch || restoredSearch.value !== 'Alice') {
              fail('analysis query state did not survive page navigation');
              return;
            }

            resolve({
              ...result,
              analysisControlStateTransitions: [
                'target-selection',
                'free-skill-selection',
                'instruction-draft'
              ],
              analysisNavigationTransitions: [
                'chat-to-analysis',
                'analysis-to-chat',
                'chat-to-settings',
                'settings-to-analysis'
              ],
              analysisSearchValue: search.value,
              analysisSearchKeptFocus: true,
              brightPaletteVerified: true,
              brightPalette: {
                analysis: analysisPalette,
                chat: chatPalette,
                settings: settingsPalette,
                addFriendDialog: result.addFriendDialogPalette
              }
            });
        }

        waitForFriendRows();
      });
    `);
    const state = services?.getBootstrapState();
    const screenshotAttachmentName = renderer &&
      typeof renderer === "object" &&
      "screenshotAttachmentName" in renderer &&
      typeof renderer.screenshotAttachmentName === "string"
      ? renderer.screenshotAttachmentName
      : null;

    if (!state || !screenshotAttachmentName) {
      throw new Error("Electron smoke did not return a screenshot attachment name.");
    }

    const screenshotPath = join(
      state.appData.attachments,
      screenshotAttachmentName
    );
    const screenshotPng = await readFile(screenshotPath);

    if (
      screenshotPng.length < 8 ||
      !screenshotPng.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      )
    ) {
      throw new Error(
        `Electron smoke screenshot attachment is not a valid PNG: ${screenshotPath}`
      );
    }

    console.log(
      `[mindmirror-smoke] loaded personas=${state?.personas.length ?? 0} db=${state?.appData.databasePath ?? ""}`
    );
    console.log(`[mindmirror-smoke] renderer ${JSON.stringify(renderer)}`);
    const smokeWindow = mainWindow;

    if (smokeWindow && !smokeWindow.isDestroyed()) {
      await new Promise<void>((resolve) => {
        smokeWindow.once("closed", resolve);
        smokeWindow.destroy();
      });
    }
    app.quit();
  } catch (error) {
    console.error(`[mindmirror-smoke] renderer check failed: ${String(error)}`);
    app.exit(1);
  }
}

function logSmoke(message: string): void {
  if (isSmoke) {
    console.log(`[mindmirror-smoke] ${message}`);
  }
}

app.whenReady().then(boot).catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on("will-quit", () => {
  removeIpcHandlers();
  services?.close();
  services = null;
});
