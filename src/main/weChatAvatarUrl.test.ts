import { describe, expect, it } from "vitest";

import {
  decodeWeChatContactAvatarUrl,
  makeWeChatContactAvatarUrl
} from "./weChatAvatarUrl";

describe("WeChat avatar URLs", () => {
  it("round-trips Windows avatar cache paths without exposing file URLs", () => {
    const filePath =
      "C:\\Users\\PC\\AppData\\Roaming\\mindmirror\\wechat-contact-avatars\\avatar.jpg";
    const url = makeWeChatContactAvatarUrl(filePath);

    expect(url).toMatch(/^mindmirror-avatar:\/\/avatar\//);
    expect(url).not.toContain("file://");
    expect(url).not.toContain("C:");
    expect(decodeWeChatContactAvatarUrl(url)).toBe(filePath);
  });

  it("rejects URLs outside the app avatar scheme", () => {
    expect(() =>
      decodeWeChatContactAvatarUrl("file:///C:/Users/PC/avatar.jpg")
    ).toThrow("Invalid WeChat avatar URL");
  });
});
