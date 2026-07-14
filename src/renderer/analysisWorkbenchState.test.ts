import { describe, expect, it } from "vitest";

import type {
  AnalysisRunSummary,
  AnalysisTargetSummary
} from "../shared/types";
import {
  ANALYSIS_WORKSPACE_TABS,
  filterAnalysisTargetsByTab,
  getAnalysisWorkspaceTabLabel,
  resolveSelectedAnalysisRun,
  selectAnalysisHistoryRun
} from "./analysisWorkbenchState";

describe("analysis workbench state", () => {
  it("keeps the local tabs in the required order", () => {
    expect(ANALYSIS_WORKSPACE_TABS.map((tab) => tab.label)).toEqual([
      "好友",
      "群聊",
      "已选",
      "历史"
    ]);
    expect(getAnalysisWorkspaceTabLabel("selected", 3)).toBe("已选(3)");
  });

  it("filters real targets for friend, group, and selected tabs", () => {
    const targets = [
      makeTarget("alice", "friend"),
      makeTarget("team@chatroom", "group"),
      makeTarget("bob", "friend")
    ];
    const selected = new Set(["bob", "team@chatroom"]);

    expect(
      filterAnalysisTargetsByTab(targets, "friends", selected).map(
        (target) => target.username
      )
    ).toEqual(["alice", "bob"]);
    expect(
      filterAnalysisTargetsByTab(targets, "groups", selected).map(
        (target) => target.username
      )
    ).toEqual(["team@chatroom"]);
    expect(
      filterAnalysisTargetsByTab(targets, "selected", selected).map(
        (target) => target.username
      )
    ).toEqual(["team@chatroom", "bob"]);
    expect(filterAnalysisTargetsByTab(targets, "history", selected)).toEqual([]);
  });

  it("opens a history record in the shared result column", () => {
    const first = makeRun("run:first");
    const second = makeRun("run:second");
    const selection = selectAnalysisHistoryRun(second.id);

    expect(selection).toEqual({
      tab: "history",
      selectedRunId: "run:second"
    });
    expect(
      resolveSelectedAnalysisRun([first, second], selection.selectedRunId)
    ).toBe(second);
    expect(resolveSelectedAnalysisRun([first, second], "missing")).toBe(first);
  });
});

function makeTarget(
  username: string,
  targetType: AnalysisTargetSummary["targetType"]
): AnalysisTargetSummary {
  return {
    id: `target:${username}`,
    username,
    displayName: username,
    targetType,
    avatarUrl: null,
    source: "wx-cli",
    searchText: username,
    messageCount: 10,
    lastMessageAt: null,
    lastMessagePreview: null,
    updatedAt: "2026-07-10T00:00:00.000Z"
  };
}

function makeRun(id: string): AnalysisRunSummary {
  return {
    id,
    runtime: "codex",
    status: "completed",
    targets: [],
    analysisSkillId: "purchase-intent",
    analysisSkillName: "购买意图分析",
    analysisSkillSource: "built-in",
    analysisSkillPath: "C:/MindMirror/SKILL.md",
    freeInstruction: null,
    sourcePackageId: "package:one",
    sourcePackageDirectory: "C:/MindMirror/source",
    sourceMessageCount: 10,
    sourceSummary: null,
    resultText: "# 结论",
    errorMessage: null,
    runtimeSessionId: "thread:one",
    startedAt: "2026-07-10T00:00:00.000Z",
    completedAt: "2026-07-10T00:01:00.000Z",
    updatedAt: "2026-07-10T00:01:00.000Z"
  };
}
