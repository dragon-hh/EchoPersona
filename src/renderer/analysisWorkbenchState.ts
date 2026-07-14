import type {
  AnalysisRunSummary,
  AnalysisTargetSummary
} from "../shared/types";

export type AnalysisWorkspaceTab =
  | "friends"
  | "groups"
  | "selected"
  | "history";

export interface AnalysisWorkspaceTabDefinition {
  id: AnalysisWorkspaceTab;
  label: string;
}

export const ANALYSIS_WORKSPACE_TABS: readonly AnalysisWorkspaceTabDefinition[] = [
  { id: "friends", label: "好友" },
  { id: "groups", label: "群聊" },
  { id: "selected", label: "已选" },
  { id: "history", label: "历史" }
] as const;

export function getAnalysisWorkspaceTabLabel(
  tab: AnalysisWorkspaceTab,
  selectedCount: number
): string {
  const definition = ANALYSIS_WORKSPACE_TABS.find((item) => item.id === tab);

  if (!definition) {
    throw new Error(`Unknown analysis workspace tab: ${tab}`);
  }

  return tab === "selected"
    ? `${definition.label}(${selectedCount})`
    : definition.label;
}

export function filterAnalysisTargetsByTab(
  targets: AnalysisTargetSummary[],
  tab: AnalysisWorkspaceTab,
  selectedUsernames: ReadonlySet<string>
): AnalysisTargetSummary[] {
  switch (tab) {
    case "friends":
      return targets.filter((target) => target.targetType === "friend");
    case "groups":
      return targets.filter((target) => target.targetType === "group");
    case "selected":
      return targets.filter((target) => selectedUsernames.has(target.username));
    case "history":
      return [];
  }
}

export function resolveSelectedAnalysisRun(
  runs: AnalysisRunSummary[],
  selectedRunId: string | null
): AnalysisRunSummary | null {
  return runs.find((run) => run.id === selectedRunId) ?? runs[0] ?? null;
}

export function selectAnalysisHistoryRun(runId: string): {
  tab: AnalysisWorkspaceTab;
  selectedRunId: string;
} {
  return {
    tab: "history",
    selectedRunId: runId
  };
}
