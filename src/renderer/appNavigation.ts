export type AppView = "chat" | "analysis" | "settings";

export interface AppNavigationItem {
  view: AppView;
  label: string;
  icon: "messages" | "analysis" | "settings";
}

export const APP_NAVIGATION_ITEMS: readonly AppNavigationItem[] = [
  {
    view: "chat",
    label: "聊天",
    icon: "messages"
  },
  {
    view: "analysis",
    label: "分析",
    icon: "analysis"
  },
  {
    view: "settings",
    label: "设置",
    icon: "settings"
  }
] as const;

export function isAppView(value: unknown): value is AppView {
  return APP_NAVIGATION_ITEMS.some((item) => item.view === value);
}
