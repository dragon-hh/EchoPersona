import { describe, expect, it } from "vitest";

import { APP_NAVIGATION_ITEMS, isAppView } from "./appNavigation";

describe("app navigation", () => {
  it("keeps chat, analysis, and settings as global page navigation", () => {
    expect(APP_NAVIGATION_ITEMS).toEqual([
      { view: "chat", label: "聊天", icon: "messages" },
      { view: "analysis", label: "分析", icon: "analysis" },
      { view: "settings", label: "设置", icon: "settings" }
    ]);
  });

  it("accepts only real app views", () => {
    expect(isAppView("chat")).toBe(true);
    expect(isAppView("analysis")).toBe(true);
    expect(isAppView("settings")).toBe(true);
    expect(isAppView("history")).toBe(false);
  });
});
