import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  BrowserWindow,
  desktopCapturer,
  nativeImage,
  screen,
  type Display,
  type NativeImage
} from "electron";

import type { ChatAttachment } from "../shared/types";
import type { ChatScreenshotCapture } from "./initializeMindMirror";

export interface ChatScreenshotCaptureOptions {
  getParentWindow: () => BrowserWindow | null;
  outputDirectory: string;
  smokeMode?: boolean;
}

interface ScreenshotRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

const OVERLAY_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      * { box-sizing: border-box; }
      html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; user-select: none; }
      body { background: #111; font-family: "Microsoft YaHei", "Segoe UI", sans-serif; }
      #stage { position: fixed; inset: 0; cursor: crosshair; overflow: hidden; }
      #screen { width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
      #selection {
        position: fixed;
        display: none;
        border: 2px solid #16a34a;
        box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.48);
        pointer-events: none;
      }
      #size {
        position: absolute;
        left: -2px;
        top: -30px;
        min-width: max-content;
        border-radius: 4px;
        background: rgba(17, 24, 39, 0.88);
        color: white;
        font-size: 12px;
        line-height: 24px;
        padding: 0 8px;
      }
      #hint {
        position: fixed;
        left: 50%;
        top: 18px;
        transform: translateX(-50%);
        border-radius: 6px;
        background: rgba(17, 24, 39, 0.86);
        color: white;
        font-size: 13px;
        padding: 8px 12px;
        pointer-events: none;
      }
      #toolbar {
        position: fixed;
        display: none;
        align-items: center;
        gap: 8px;
        border: 1px solid rgba(255, 255, 255, 0.22);
        border-radius: 7px;
        background: rgba(17, 24, 39, 0.94);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        padding: 6px;
        cursor: default;
      }
      button {
        height: 30px;
        border: 0;
        border-radius: 5px;
        color: white;
        font: inherit;
        padding: 0 13px;
        cursor: pointer;
      }
      #cancel { background: #4b5563; }
      #confirm { background: #16a34a; }
    </style>
  </head>
  <body>
    <div id="stage">
      <img id="screen" alt="屏幕截图" />
      <div id="selection"><span id="size"></span></div>
      <div id="hint">拖拽选择截图区域 · Enter 完成 · Esc 取消</div>
      <div id="toolbar">
        <button id="cancel" type="button">取消</button>
        <button id="confirm" type="button">完成</button>
      </div>
    </div>
    <script>
      (() => {
        let selectionPromise = null;
        window.mindMirrorBeginScreenshotSelection = () => {
          if (selectionPromise) return true;
          selectionPromise = new Promise((resolve) => {
            const stage = document.querySelector('#stage');
            const selection = document.querySelector('#selection');
            const size = document.querySelector('#size');
            const toolbar = document.querySelector('#toolbar');
            const confirm = document.querySelector('#confirm');
            const cancel = document.querySelector('#cancel');
            let start = null;
            let region = null;
            let dragging = false;
            let finished = false;

            const finish = (value) => {
              if (finished) return;
              finished = true;
              resolve(value);
            };
            const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
            const draw = (nextRegion, finalized) => {
              region = nextRegion;
              selection.style.display = 'block';
              selection.style.left = nextRegion.x + 'px';
              selection.style.top = nextRegion.y + 'px';
              selection.style.width = nextRegion.width + 'px';
              selection.style.height = nextRegion.height + 'px';
              size.textContent = Math.round(nextRegion.width) + ' × ' + Math.round(nextRegion.height);

              if (!finalized) {
                toolbar.style.display = 'none';
                return;
              }

              const toolbarWidth = 132;
              const toolbarHeight = 44;
              const left = clamp(
                nextRegion.x + nextRegion.width - toolbarWidth,
                8,
                window.innerWidth - toolbarWidth - 8
              );
              const below = nextRegion.y + nextRegion.height + 8;
              const top = below + toolbarHeight <= window.innerHeight
                ? below
                : clamp(nextRegion.y - toolbarHeight - 8, 8, window.innerHeight - toolbarHeight - 8);
              toolbar.style.left = left + 'px';
              toolbar.style.top = top + 'px';
              toolbar.style.display = 'flex';
            };

            stage.addEventListener('pointerdown', (event) => {
              if (event.target.closest('button')) return;
              event.preventDefault();
              dragging = true;
              region = null;
              start = {
                x: clamp(event.clientX, 0, window.innerWidth),
                y: clamp(event.clientY, 0, window.innerHeight)
              };
              draw({ x: start.x, y: start.y, width: 1, height: 1 }, false);
            });
            stage.addEventListener('pointermove', (event) => {
              if (!dragging || !start) return;
              const currentX = clamp(event.clientX, 0, window.innerWidth);
              const currentY = clamp(event.clientY, 0, window.innerHeight);
              draw({
                x: Math.min(start.x, currentX),
                y: Math.min(start.y, currentY),
                width: Math.abs(currentX - start.x),
                height: Math.abs(currentY - start.y)
              }, false);
            });
            stage.addEventListener('pointerup', (event) => {
              if (!dragging || !start) return;
              dragging = false;
              const currentX = clamp(event.clientX, 0, window.innerWidth);
              const currentY = clamp(event.clientY, 0, window.innerHeight);
              const nextRegion = {
                x: Math.min(start.x, currentX),
                y: Math.min(start.y, currentY),
                width: Math.abs(currentX - start.x),
                height: Math.abs(currentY - start.y)
              };
              start = null;

              if (nextRegion.width < 4 || nextRegion.height < 4) {
                region = null;
                selection.style.display = 'none';
                toolbar.style.display = 'none';
                return;
              }

              draw(nextRegion, true);
            });
            confirm.addEventListener('click', () => {
              if (region) finish(region);
            });
            cancel.addEventListener('click', () => finish(null));
            window.addEventListener('keydown', (event) => {
              if (event.key === 'Escape') finish(null);
              if (event.key === 'Enter' && region) finish(region);
            });
          });
          return true;
        };
        window.mindMirrorWaitForScreenshotSelection = () => selectionPromise;
      })();
    </script>
  </body>
</html>`;

export function createChatScreenshotCapture(
  options: ChatScreenshotCaptureOptions
): ChatScreenshotCapture {
  let captureInProgress = false;

  return async () => {
    if (captureInProgress) {
      throw new Error("A chat screenshot capture is already in progress.");
    }

    const parentWindow = options.getParentWindow();

    if (!parentWindow || parentWindow.isDestroyed()) {
      throw new Error("Cannot capture a chat screenshot without the app window.");
    }

    captureInProgress = true;
    const restoreParentWindow = parentWindow.isVisible();

    try {
      if (restoreParentWindow) {
        await hideWindowForScreenshot(parentWindow);
      }

      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const image = options.smokeMode
        ? createSyntheticSmokeImage()
        : await captureDisplay(display);

      console.info(
        `[chat-screenshot] capture:start display=${display.id} bounds=${display.bounds.x},${display.bounds.y},${display.bounds.width}x${display.bounds.height} scaleFactor=${display.scaleFactor} image=${image.getSize().width}x${image.getSize().height}`
      );

      const region = await selectScreenshotRegion({
        image,
        display,
        showOverlay: !options.smokeMode,
        automateSelection: options.smokeMode === true
      });

      if (!region) {
        console.info("[chat-screenshot] capture:cancelled");
        return null;
      }

      const pixelCrop = calculateScreenshotPixelCrop(
        region,
        display.bounds,
        image.getSize()
      );
      const png = image.crop(pixelCrop).toPNG();

      if (png.length === 0) {
        throw new Error("Screenshot crop produced an empty PNG.");
      }

      await mkdir(options.outputDirectory, { recursive: true });
      const fileName = makeScreenshotFileName();
      const filePath = join(options.outputDirectory, fileName);
      await writeFile(filePath, png, { flag: "wx" });

      console.info(
        `[chat-screenshot] capture:saved path=${filePath} region=${region.x},${region.y},${region.width}x${region.height} pixels=${pixelCrop.x},${pixelCrop.y},${pixelCrop.width}x${pixelCrop.height} bytes=${png.length}`
      );

      return {
        id: `attachment:${randomUUID()}`,
        name: fileName,
        path: filePath,
        size: png.length
      };
    } catch (error) {
      console.error("[chat-screenshot] capture:failed", error);
      throw error;
    } finally {
      captureInProgress = false;

      if (
        restoreParentWindow &&
        !parentWindow.isDestroyed()
      ) {
        parentWindow.show();
        parentWindow.focus();
      }
    }
  };
}

export function calculateScreenshotPixelCrop(
  region: ScreenshotRegion,
  viewport: { width: number; height: number },
  imageSize: { width: number; height: number }
): PixelCrop {
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    imageSize.width <= 0 ||
    imageSize.height <= 0 ||
    region.width <= 0 ||
    region.height <= 0
  ) {
    throw new Error("Screenshot crop dimensions must be positive.");
  }

  const scaleX = imageSize.width / viewport.width;
  const scaleY = imageSize.height / viewport.height;
  const x = clamp(Math.floor(region.x * scaleX), 0, imageSize.width - 1);
  const y = clamp(Math.floor(region.y * scaleY), 0, imageSize.height - 1);
  const right = clamp(
    Math.ceil((region.x + region.width) * scaleX),
    x + 1,
    imageSize.width
  );
  const bottom = clamp(
    Math.ceil((region.y + region.height) * scaleY),
    y + 1,
    imageSize.height
  );

  return {
    x,
    y,
    width: right - x,
    height: bottom - y
  };
}

async function captureDisplay(display: Display): Promise<NativeImage> {
  const targetSize = {
    width: Math.max(1, Math.round(display.bounds.width * display.scaleFactor)),
    height: Math.max(1, Math.round(display.bounds.height * display.scaleFactor))
  };
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: targetSize,
    fetchWindowIcons: false
  });
  const matchingSources = sources.filter(
    (source) => source.display_id === String(display.id)
  );

  if (matchingSources.length !== 1) {
    throw new Error(
      `Expected exactly one desktop capture source for display ${display.id}, found ${matchingSources.length}.`
    );
  }

  const image = matchingSources[0]!.thumbnail;

  if (image.isEmpty()) {
    throw new Error(`Desktop capture source for display ${display.id} was empty.`);
  }

  return image;
}

async function selectScreenshotRegion(input: {
  image: NativeImage;
  display: Display;
  showOverlay: boolean;
  automateSelection: boolean;
}): Promise<ScreenshotRegion | null> {
  const overlay = new BrowserWindow({
    x: input.display.bounds.x,
    y: input.display.bounds.y,
    width: input.display.bounds.width,
    height: input.display.bounds.height,
    useContentSize: true,
    frame: false,
    transparent: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#111111",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  overlay.setMenu(null);
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  try {
    const htmlUrl = `data:text/html;base64,${Buffer.from(OVERLAY_HTML).toString("base64")}`;
    await overlay.loadURL(htmlUrl);
    const imageDataUrl = JSON.stringify(input.image.toDataURL());
    await overlay.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const image = document.querySelector('#screen');
        image.addEventListener('load', () => resolve(true), { once: true });
        image.addEventListener('error', () => reject(new Error('Screenshot image failed to load.')), { once: true });
        image.src = ${imageDataUrl};
        if (image.complete && image.naturalWidth > 0) resolve(true);
      })
    `);
    await overlay.webContents.executeJavaScript(
      "window.mindMirrorBeginScreenshotSelection()"
    );
    const closedPromise = new Promise<null>((resolve) => {
      overlay.once("closed", () => resolve(null));
    });
    const selectionPromise = overlay.webContents
      .executeJavaScript("window.mindMirrorWaitForScreenshotSelection()")
      .then(parseScreenshotRegion)
      .catch((error: unknown) => {
        if (overlay.isDestroyed()) {
          return null;
        }
        throw error;
      });

    if (input.showOverlay) {
      overlay.show();
      overlay.focus();
    }

    if (input.automateSelection) {
      await overlay.webContents.executeJavaScript(`
        (() => {
          const stage = document.querySelector('#stage');
          const pointer = (type, x, y) => stage.dispatchEvent(new PointerEvent(type, {
            bubbles: true,
            clientX: x,
            clientY: y,
            pointerId: 1,
            pointerType: 'mouse',
            buttons: type === 'pointerup' ? 0 : 1
          }));
          const startX = Math.max(8, Math.round(window.innerWidth * 0.1));
          const startY = Math.max(8, Math.round(window.innerHeight * 0.1));
          const endX = Math.max(startX + 8, Math.round(window.innerWidth * 0.6));
          const endY = Math.max(startY + 8, Math.round(window.innerHeight * 0.6));
          pointer('pointerdown', startX, startY);
          pointer('pointermove', endX, endY);
          pointer('pointerup', endX, endY);
          document.querySelector('#confirm').click();
          return true;
        })()
      `);
    }

    return await Promise.race([selectionPromise, closedPromise]);
  } finally {
    if (!overlay.isDestroyed()) {
      overlay.destroy();
    }
  }
}

function parseScreenshotRegion(value: unknown): ScreenshotRegion | null {
  if (value === null) {
    return null;
  }

  if (
    typeof value !== "object" ||
    value === null ||
    !("x" in value) ||
    !("y" in value) ||
    !("width" in value) ||
    !("height" in value) ||
    typeof value.x !== "number" ||
    typeof value.y !== "number" ||
    typeof value.width !== "number" ||
    typeof value.height !== "number"
  ) {
    throw new Error("Screenshot overlay returned an invalid selection region.");
  }

  return {
    x: value.x,
    y: value.y,
    width: value.width,
    height: value.height
  };
}

function createSyntheticSmokeImage(): NativeImage {
  const width = 480;
  const height = 270;
  const bitmap = Buffer.alloc(width * height * 4);

  for (let offset = 0; offset < bitmap.length; offset += 4) {
    bitmap[offset] = 0x75;
    bitmap[offset + 1] = 0x93;
    bitmap[offset + 2] = 0x4f;
    bitmap[offset + 3] = 0xff;
  }

  const image = nativeImage.createFromBitmap(bitmap, {
    width,
    height,
    scaleFactor: 1
  });

  if (image.isEmpty()) {
    throw new Error("Synthetic screenshot smoke image was empty.");
  }

  return image;
}

function makeScreenshotFileName(): string {
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace("T", "-")
    .replace(/\.\d{3}Z$/, "");
  return `截图-${timestamp}-${randomUUID().slice(0, 8)}.png`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

async function hideWindowForScreenshot(window: BrowserWindow): Promise<void> {
  if (!window.isVisible()) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void): void => {
      if (settled) {
        return;
      }

      settled = true;
      window.removeListener("hide", handleHide);
      window.removeListener("closed", handleClosed);
      callback();
    };
    const handleHide = (): void => finish(resolve);
    const handleClosed = (): void =>
      finish(() => reject(new Error("App window closed before screenshot capture.")));

    window.once("hide", handleHide);
    window.once("closed", handleClosed);
    window.hide();

    if (!window.isVisible()) {
      finish(resolve);
    }
  });

  if (window.isVisible()) {
    throw new Error("App window remained visible after the screenshot hide event.");
  }

  console.info("[chat-screenshot] capture:parent-hidden");
}
