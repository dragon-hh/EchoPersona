import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve } from "node:path";

import { protocol } from "electron";
import {
  decodeWeChatContactAvatarUrl,
  WECHAT_AVATAR_SCHEME
} from "./weChatAvatarUrl";

let registeredAvatarRoot: string | null = null;

export function registerWeChatAvatarScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: WECHAT_AVATAR_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true
      }
    }
  ]);
}

export function registerWeChatAvatarProtocol(rootDirectory: string): void {
  const root = resolve(rootDirectory);

  if (registeredAvatarRoot) {
    if (registeredAvatarRoot !== root) {
      throw new Error(
        `WeChat avatar protocol already registered for ${registeredAvatarRoot}.`
      );
    }

    return;
  }

  protocol.handle(WECHAT_AVATAR_SCHEME, async (request) => {
    const filePath = decodeWeChatContactAvatarUrl(request.url);
    assertWithinAvatarRoot(root, filePath);
    const data = await readFile(filePath);

    return new Response(data, {
      headers: {
        "content-type": mediaTypeForAvatarPath(filePath),
        "cache-control": "no-store"
      }
    });
  });
  registeredAvatarRoot = root;
}

function assertWithinAvatarRoot(rootDirectory: string, filePath: string): void {
  const resolvedFilePath = resolve(filePath);
  const relativePath = relative(rootDirectory, resolvedFilePath);

  if (
    !relativePath ||
    relativePath.startsWith("..") ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`Refusing to load avatar outside cache: ${filePath}`);
  }
}

function mediaTypeForAvatarPath(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "application/octet-stream";
  }
}
