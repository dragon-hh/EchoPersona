export const WECHAT_AVATAR_SCHEME = "mindmirror-avatar";
export const WECHAT_AVATAR_HOST = "avatar";

export function makeWeChatContactAvatarUrl(filePath: string): string {
  const encodedPath = Buffer.from(filePath, "utf8").toString("base64url");

  return `${WECHAT_AVATAR_SCHEME}://${WECHAT_AVATAR_HOST}/${encodedPath}`;
}

export function decodeWeChatContactAvatarUrl(url: string): string {
  const parsed = new URL(url);

  if (
    parsed.protocol !== `${WECHAT_AVATAR_SCHEME}:` ||
    parsed.hostname !== WECHAT_AVATAR_HOST
  ) {
    throw new Error(`Invalid WeChat avatar URL: ${url}`);
  }

  const encodedPath = parsed.pathname.slice(1);

  if (!encodedPath) {
    throw new Error("WeChat avatar URL is missing its file token.");
  }

  return Buffer.from(encodedPath, "base64url").toString("utf8");
}
