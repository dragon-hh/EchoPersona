import "./styles.css";

import type {
  AnalysisRunSummary,
  AnalysisRunStreamEvent,
  AnalysisSkillSummary,
  AnalysisTargetSummary,
  AppSettings,
  AppBootstrapState,
  ChatAttachment,
  DistillationKind,
  FriendProfile,
  FriendDistillationSummary,
  OpenPersonaResult,
  PersonaSummary,
  RuntimeChatStreamEvent,
  RuntimeChatMessage,
  RuntimeKind,
  RuntimeStatus,
  ReferencedChatRecords,
  SourceMaterialPackageResult,
  WeChatConnectorSnapshot,
  WeChatContactSummary
} from "../shared/types";
import {
  appendConversationMessage,
  buildSendChatMessageRequest,
  createRuntimeChatMessage,
  getConversationMessages,
  getLatestConversationPreview,
  markRuntimeAvailableAfterSuccess,
  replaceConversationMessage,
  resolvePersonaFallbackAvatarUrl,
  reconcileRuntimeStatuses,
  resolveInitialChatRoute,
  routeFromOpenedPersona,
  shouldSubmitComposerKey,
  sortPersonasByConversationActivity,
  updateConversationMessageContent,
  type ChatRoute
} from "./chatSurfaceState";
import {
  ANALYSIS_WORKSPACE_TABS,
  filterAnalysisTargetsByTab,
  getAnalysisWorkspaceTabLabel,
  resolveSelectedAnalysisRun,
  selectAnalysisHistoryRun,
  type AnalysisWorkspaceTab
} from "./analysisWorkbenchState";
import { renderAnalysisSkillIcon } from "./analysisSkillIcons";
import {
  APP_NAVIGATION_ITEMS,
  isAppView,
  type AppView
} from "./appNavigation";
import { getBuiltInPersonaAvatarUrl } from "./builtInPersonaAvatars";
import { getBuiltInPersonaIntroduction } from "./builtInPersonaIntroductions";
import { renderChatMessageContent, renderMarkdown } from "./markdown";

const APP_ICON_URL = new URL("../../resources/app-icon.png", import.meta.url).href;

interface RendererState {
  bootstrap: AppBootstrapState | null;
  activeView: AppView;
  runtimeStatuses: RuntimeStatus[];
  selectedRuntime: RuntimeKind;
  settingsDraft: AppSettings | null;
  settingsSaving: boolean;
  testingRuntime: RuntimeKind | null;
  testingWeChat: boolean;
  settingsMessage: string | null;
  settingsError: string | null;
  activeRoute: ChatRoute | null;
  error: string | null;
  isOpeningPersonaId: string | null;
  isHidingPersonaId: string | null;
  pinningConversationId: string | null;
  isRestoringPersonaId: string | null;
  isExportingPersonaId: string | null;
  isSendingConversationId: string | null;
  searchQuery: string;
  weChatAction:
    | "check"
    | "initialize"
    | "contacts"
    | "manual-import-file"
    | "manual-import-directory"
    | null;
  ensuringWeChatContactAvatars: boolean;
  weChatContactAvatarEnsureKey: string | null;
  syncingWeChatContactUsername: string | null;
  buildingSourcePackageContactUsername: string | null;
  distillingFriendContactUsername: string | null;
  cancellingDistillationId: string | null;
  selectedWeChatContactUsernames: Set<string>;
  batchDistilling: boolean;
  batchDistillationMessage: string | null;
  weChatError: string | null;
  manualImportMessage: string | null;
  sourcePackageByContactUsername: Record<string, SourceMaterialPackageResult>;
  sourcePackageErrorByContactUsername: Record<string, string>;
  skillExportMessageByPersonaId: Record<string, string>;
  skillExportErrorByPersonaId: Record<string, string>;
  messagesByConversationId: Record<string, RuntimeChatMessage[]>;
  chatErrorByConversationId: Record<string, string>;
  composerDraftByConversationId: Record<string, string>;
  composerSelectionByConversationId: Record<
    string,
    { start: number; end: number }
  >;
  pendingAttachmentsByConversationId: Record<string, ChatAttachment[]>;
  referencedChatRecordUsernamesByConversationId: Record<string, string[]>;
  selectingAttachmentConversationId: string | null;
  capturingScreenshotConversationId: string | null;
  emojiPickerConversationId: string | null;
  focusComposerAfterRender: boolean;
  activeDialog:
    | "add-friend"
    | "friend-menu"
    | "chat-record-reference"
    | null;
  chatRecordReferenceTab: "friends" | "groups" | "selected";
  chatRecordReferenceConversationId: string | null;
  chatRecordReferenceQuery: string;
  chatRecordReferenceDraftUsernames: Set<string>;
  syncingChatRecordReferenceTargets: boolean;
  chatRecordReferenceMessage: string | null;
  chatRecordReferenceError: string | null;
  addFriendQuery: string;
  addFriendSelectedUsername: string | null;
  addFriendDistillationKind: DistillationKind;
  addingFriendContactUsername: string | null;
  addFriendMessage: string | null;
  addFriendError: string | null;
  friendMenuMessage: string | null;
  friendMenuError: string | null;
  friendProfileRemarkDraft: string;
  friendProfileAvatarDataUrlDraft: string | null;
  analysisWorkspaceTab: AnalysisWorkspaceTab;
  analysisQuery: string;
  selectedAnalysisTargetUsernames: Set<string>;
  selectedAnalysisSkillId: string | null;
  analysisInstructionDraft: string;
  startingAnalysis: boolean;
  syncingAnalysisTargets: boolean;
  selectedAnalysisRunId: string | null;
  cancellingAnalysisRunId: string | null;
  deletingAnalysisRunId: string | null;
  importingAnalysisSkill: boolean;
  deletingAnalysisSkillId: string | null;
  analysisMessage: string | null;
  analysisError: string | null;
}

const appElement = getRequiredAppElement();
const RUNTIME_ORDER: RuntimeKind[] = ["codex", "claude-code"];
const RUNTIME_LABELS: Record<RuntimeKind, string> = {
  codex: "Codex",
  "claude-code": "Claude Code"
};
const DISTILLATION_KIND_ORDER: DistillationKind[] = [
  "friend",
  "intimate_partner",
  "colleague",
  "celebrity"
];
const DISTILLATION_KIND_LABELS: Record<DistillationKind, string> = {
  friend: "朋友",
  intimate_partner: "亲密伴侣",
  colleague: "同事",
  celebrity: "名人"
};
const COMMON_EMOJI = [
  "😀",
  "😄",
  "😁",
  "😊",
  "🙂",
  "😉",
  "😍",
  "😘",
  "😎",
  "🤔",
  "😅",
  "😂",
  "😭",
  "😤",
  "👍",
  "👏",
  "🙏",
  "💪",
  "❤️",
  "🎉",
  "✨",
  "🔥",
  "🌟",
  "🍵"
];
const FRIEND_PROFILE_SAVE_DEBOUNCE_MS = 350;

let friendProfileSaveTimer: ReturnType<typeof setTimeout> | null = null;
let friendProfileSaveQueue: Promise<void> = Promise.resolve();

const state: RendererState = {
  bootstrap: null,
  activeView: "chat",
  runtimeStatuses: [],
  selectedRuntime: "codex",
  settingsDraft: null,
  settingsSaving: false,
  testingRuntime: null,
  testingWeChat: false,
  settingsMessage: null,
  settingsError: null,
  activeRoute: null,
  error: null,
  isOpeningPersonaId: null,
  isHidingPersonaId: null,
  pinningConversationId: null,
  isRestoringPersonaId: null,
  isExportingPersonaId: null,
  isSendingConversationId: null,
  searchQuery: "",
  weChatAction: null,
  ensuringWeChatContactAvatars: false,
  weChatContactAvatarEnsureKey: null,
  syncingWeChatContactUsername: null,
  buildingSourcePackageContactUsername: null,
  distillingFriendContactUsername: null,
  cancellingDistillationId: null,
  selectedWeChatContactUsernames: new Set(),
  batchDistilling: false,
  batchDistillationMessage: null,
  weChatError: null,
  manualImportMessage: null,
  sourcePackageByContactUsername: {},
  sourcePackageErrorByContactUsername: {},
  skillExportMessageByPersonaId: {},
  skillExportErrorByPersonaId: {},
  messagesByConversationId: {},
  chatErrorByConversationId: {},
  composerDraftByConversationId: {},
  composerSelectionByConversationId: {},
  pendingAttachmentsByConversationId: {},
  referencedChatRecordUsernamesByConversationId: {},
  selectingAttachmentConversationId: null,
  capturingScreenshotConversationId: null,
  emojiPickerConversationId: null,
  focusComposerAfterRender: false,
  activeDialog: null,
  chatRecordReferenceTab: "friends",
  chatRecordReferenceConversationId: null,
  chatRecordReferenceQuery: "",
  chatRecordReferenceDraftUsernames: new Set(),
  syncingChatRecordReferenceTargets: false,
  chatRecordReferenceMessage: null,
  chatRecordReferenceError: null,
  addFriendQuery: "",
  addFriendSelectedUsername: null,
  addFriendDistillationKind: "friend",
  addingFriendContactUsername: null,
  addFriendMessage: null,
  addFriendError: null,
  friendMenuMessage: null,
  friendMenuError: null,
  friendProfileRemarkDraft: "",
  friendProfileAvatarDataUrlDraft: null,
  analysisWorkspaceTab: "friends",
  analysisQuery: "",
  selectedAnalysisTargetUsernames: new Set(),
  selectedAnalysisSkillId: null,
  analysisInstructionDraft: "",
  startingAnalysis: false,
  syncingAnalysisTargets: false,
  selectedAnalysisRunId: null,
  cancellingAnalysisRunId: null,
  deletingAnalysisRunId: null,
  importingAnalysisSkill: false,
  deletingAnalysisSkillId: null,
  analysisMessage: null,
  analysisError: null
};

void start();

async function start(): Promise<void> {
  renderLoading();
  window.mindMirror.onRuntimeChatStreamEvent(handleRuntimeChatStreamEvent);
  window.mindMirror.onAnalysisRunStreamEvent(handleAnalysisRunStreamEvent);
  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("keydown", handleDocumentKeyDown);

  try {
    const bootstrap = await window.mindMirror.getBootstrapState();
    state.bootstrap = bootstrap;
    state.messagesByConversationId = bootstrap.messagesByConversationId ?? {};
    state.selectedRuntime = bootstrap.settings.selectedRuntime;
    state.settingsDraft = cloneSettings(bootstrap.settings);
    state.activeRoute = resolveInitialChatRoute(bootstrap);
    state.selectedAnalysisSkillId = bootstrap.analysisSkills[0]?.id ?? null;
    state.selectedAnalysisRunId = bootstrap.analysisRuns[0]?.id ?? null;
    render();
    if (shouldRefreshBackgroundWork(bootstrap)) {
      scheduleBootstrapRefresh();
    }
    void refreshRuntimeStatus();
  } catch (error) {
    state.error = getErrorMessage(error);
    render();
  }
}

function renderLoading(): void {
  appElement.innerHTML = `
    <section class="loading-view" aria-live="polite">
      <div class="loading-mark"></div>
      <p>MindMirror</p>
    </section>
  `;
}

function render(): void {
  if (state.error) {
    appElement.innerHTML = `
      <section class="error-view" role="alert">
        <h1>MindMirror</h1>
        <p>${escapeHtml(state.error)}</p>
      </section>
    `;
    return;
  }

  if (!state.bootstrap) {
    renderLoading();
    return;
  }

  if (state.activeView === "settings") {
    appElement.innerHTML = `
      ${renderRail()}
      ${renderSettingsSurface()}
    `;
    bindRailButtons();
    bindSettingsControls();
    bindWeChatButtons();
    return;
  }

  if (state.activeView === "analysis") {
    appElement.innerHTML = `
      ${renderRail()}
      ${renderAnalysisSurface()}
    `;
    bindRailButtons();
    bindAnalysisControls();
    return;
  }

  appElement.innerHTML = `
    ${renderRail()}
    <section class="chat-list" aria-label="会话列表">
      <header class="chat-list-header">
        <div class="search-box" role="search">
          <input
            type="search"
            aria-label="搜索好友"
            placeholder="搜索"
            value="${escapeHtml(state.searchQuery)}"
          />
        </div>
        <button
          class="add-friend-button"
          type="button"
          aria-label="添加好友"
          title="添加好友"
          data-open-add-friend
        >
          +
        </button>
      </header>
      <div class="friend-list" aria-label="好友">
        ${renderFriendList()}
      </div>
    </section>
    ${renderChatSurface()}
    ${renderActiveDialog()}
  `;

  bindFriendButtons();
  bindRailButtons();
  bindSearchInput();
  bindWeChatButtons();
  bindDialogControls();
  bindComposerForm();
  scrollActiveMessagePane();
  focusPendingComposer();
}

function renderRail(): string {
  return `
    <aside class="rail" aria-label="主导航">
      <div class="rail-brand" aria-label="MindMirror">
        <span class="brand-mark" aria-hidden="true">
          <img src="${escapeHtml(APP_ICON_URL)}" alt="" />
        </span>
        <span class="rail-brand-name">MindMirror</span>
      </div>
      <nav class="rail-navigation" aria-label="页面导航">
        ${APP_NAVIGATION_ITEMS.map(
          (item) => `
            <button
              class="rail-button ${state.activeView === item.view ? "is-active" : ""}"
              type="button"
              title="${escapeHtml(item.label)}"
              aria-label="${escapeHtml(item.label)}"
              aria-current="${state.activeView === item.view ? "page" : "false"}"
              data-app-view="${item.view}"
            >
              ${renderIcon(item.icon)}
              <span>${escapeHtml(item.label)}</span>
            </button>
          `
        ).join("")}
      </nav>
    </aside>
  `;
}

function renderSelectedRuntimePill(): string {
  const status = getRuntimeStatus(state.selectedRuntime);
  const stateClass = !status
    ? "is-checking"
    : status.available
      ? "is-ready"
      : "is-failed";
  const title = status
    ? status.version ?? status.error ?? status.command
    : `${getRuntimeLabel(state.selectedRuntime)} 未测试`;

  return `
    <button
      class="runtime-summary ${stateClass}"
      type="button"
      data-app-view="settings"
      title="${escapeHtml(title)}"
    >
      <span>运行环境：${escapeHtml(getRuntimeLabel(state.selectedRuntime))}</span>
      <span class="runtime-dot" aria-hidden="true"></span>
    </button>
  `;
}

function renderAnalysisSurface(): string {
  return `
    <section class="analysis-surface" aria-label="聊天记录分析">
      <header class="settings-header analysis-header">
        <div class="analysis-header-copy">
          <h1>聊天记录分析</h1>
          <p>洞察对话，理解关系，辅助决策</p>
        </div>
        ${renderSelectedRuntimePill()}
      </header>
      <div class="analysis-content">
        ${renderAnalysisTargetPanel()}
        ${renderAnalysisComposePanel()}
        <section class="analysis-result-column" aria-label="分析结果">
          ${renderSelectedAnalysisRunDetail()}
        </section>
      </div>
    </section>
  `;
}

function renderAnalysisTargetPanel(): string {
  const isHistory = state.analysisWorkspaceTab === "history";
  const targets = getFilteredAnalysisTargets();

  return `
    <section class="analysis-target-panel" aria-label="分析对象与历史">
      <div class="analysis-workspace-tabs" role="tablist" aria-label="分析对象视图">
        ${ANALYSIS_WORKSPACE_TABS.map(
          (tab) => `
            <button
              class="analysis-workspace-tab ${state.analysisWorkspaceTab === tab.id ? "is-active" : ""}"
              type="button"
              role="tab"
              aria-selected="${state.analysisWorkspaceTab === tab.id}"
              data-analysis-workspace-tab="${tab.id}"
            >${escapeHtml(
              getAnalysisWorkspaceTabLabel(
                tab.id,
                state.selectedAnalysisTargetUsernames.size
              )
            )}</button>
          `
        ).join("")}
      </div>
      ${
        isHistory
          ? `
            <div class="analysis-panel-heading">
              <div>
                <h2>分析历史</h2>
                <p>${escapeHtml(String(state.bootstrap?.analysisRuns.length ?? 0))} 条记录</p>
              </div>
            </div>
            <div class="analysis-run-list">
              ${renderAnalysisRunList()}
            </div>
          `
          : `
            <div class="analysis-target-toolbar">
              <div class="analysis-search-box">
                <input
                  type="search"
                  placeholder="搜索${state.analysisWorkspaceTab === "groups" ? "群聊" : "好友"}（名称 / 备注 / 关键词）"
                  aria-label="搜索分析对象"
                  value="${escapeHtml(state.analysisQuery)}"
                  data-analysis-query
                />
              </div>
              <div class="analysis-target-summary">
                <span>共 ${escapeHtml(String(targets.length))} 个对象</span>
                <div class="analysis-target-actions">
                  <span>${escapeHtml(renderSelectedAnalysisTargetCount())}</span>
                  <button
                    class="analysis-sync-button"
                    type="button"
                    data-sync-analysis-targets
                    ${canSyncSelectedAnalysisTargets() ? "" : "disabled"}
                  >${state.syncingAnalysisTargets ? "同步中" : "同步聊天记录"}</button>
                </div>
              </div>
            </div>
            <div class="analysis-target-list">
              ${renderAnalysisTargetList()}
            </div>
            <div class="analysis-target-footer">
              ${renderAnalysisTargetCacheHint()}
              <p>支持多选好友或群聊，分析基于本地缓存数据。</p>
            </div>
          `
      }
    </section>
  `;
}

function renderAnalysisComposePanel(): string {
  const selectedRun = getSelectedAnalysisRun();
  const runningRun = isRunningAnalysisRun(selectedRun) ? selectedRun : null;

  return `
    <section class="analysis-compose" aria-label="创建新分析">
      <div class="analysis-column-header">
        <h2>创建新分析</h2>
      </div>
      <div class="analysis-compose-body">
        <section class="analysis-step">
          <div class="analysis-step-heading">
            <div>
              <span class="analysis-step-number">步骤 1</span>
              <h3>选择分析类型</h3>
              <p>内置 Analysis Skill</p>
            </div>
            <button
              class="analysis-secondary-button"
              type="button"
              data-import-analysis-skill
              ${state.importingAnalysisSkill ? "disabled" : ""}
            >${state.importingAnalysisSkill ? "导入中" : "导入类型"}</button>
          </div>
          ${renderAnalysisSkillSelector()}
        </section>
        <section class="analysis-step analysis-question-step">
          <div class="analysis-step-heading">
            <div>
              <span class="analysis-step-number">步骤 2</span>
              <h3>补充你的具体问题</h3>
              <p>可选但推荐</p>
            </div>
          </div>
          <label class="analysis-instruction-label">
            <span class="sr-only">补充问题</span>
            <textarea
              rows="8"
              maxlength="1000"
              placeholder="${escapeHtml(getAnalysisInstructionPlaceholder())}"
              data-analysis-instruction
            >${escapeHtml(state.analysisInstructionDraft)}</textarea>
            <span class="analysis-instruction-count">${escapeHtml(
              String(state.analysisInstructionDraft.length)
            )} / 1000</span>
          </label>
        </section>
        <div class="analysis-compose-status">
          ${renderDialogStatus(state.analysisMessage, state.analysisError)}
        </div>
      </div>
      <div class="analysis-compose-footer">
        <button
          class="primary-dialog-button analysis-start-button"
          type="button"
          data-start-analysis
          ${canStartAnalysis() ? "" : "disabled"}
        >${state.startingAnalysis ? "正在启动分析" : runningRun ? "分析运行中" : "开始分析"}</button>
        <button
          class="analysis-cancel-button"
          type="button"
          data-cancel-analysis-run-id="${escapeHtml(runningRun?.id ?? "")}"
          ${runningRun && state.cancellingAnalysisRunId !== runningRun.id ? "" : "disabled"}
        >${runningRun && state.cancellingAnalysisRunId === runningRun.id ? "取消中" : "取消分析"}</button>
      </div>
    </section>
  `;
}

function renderAnalysisTargetList(): string {
  const targets = getFilteredAnalysisTargets();

  if (targets.length === 0) {
    return `<div class="empty-list-note">没有可分析的缓存对象</div>`;
  }

  return targets.map(renderAnalysisTargetRow).join("");
}

function renderAnalysisTargetRow(target: AnalysisTargetSummary): string {
  const selected = state.selectedAnalysisTargetUsernames.has(target.username);
  const displayName = getWeChatSearchDisplayName(target);
  const preview = target.lastMessagePreview
    ? collapseDescription(target.lastMessagePreview)
    : target.messageCount > 0
      ? `${target.messageCount} 条消息`
      : "未读取消息";

  return `
    <label class="analysis-target-row ${selected ? "is-selected" : ""}">
      <input
        type="checkbox"
        data-analysis-target-username="${escapeHtml(target.username)}"
        ${selected ? "checked" : ""}
        ${state.startingAnalysis ? "disabled" : ""}
      />
      ${renderAvatar(displayName, null, target.avatarUrl, "wechat-avatar")}
      <span class="analysis-target-copy">
        <span class="friend-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
        <span class="friend-preview">${escapeHtml(preview)}</span>
      </span>
      <span class="analysis-target-meta">
        <time>${escapeHtml(formatAnalysisTargetActivity(target.lastMessageAt))}</time>
        <span>${escapeHtml(formatCount(target.messageCount))}</span>
      </span>
    </label>
  `;
}

function renderAnalysisSkillSelector(): string {
  const skills = state.bootstrap?.analysisSkills ?? [];
  const freeSelected = state.selectedAnalysisSkillId === null;

  return `
    <div class="analysis-skill-list" role="radiogroup" aria-label="分析类型">
      <label class="analysis-skill-row ${freeSelected ? "is-selected" : ""}">
        <input
          type="radio"
          name="analysis-skill"
          value=""
          ${freeSelected ? "checked" : ""}
        data-analysis-skill-id=""
      />
        ${renderAnalysisSkillIcon(null)}
        <span class="analysis-skill-copy">
          <span class="analysis-skill-name">自由分析</span>
          <span class="analysis-skill-description">不选择内置类型，直接按你的指令分析</span>
        </span>
      </label>
      ${
        skills.length === 0
          ? `<div class="empty-list-note">暂无分析类型</div>`
          : skills.map(renderAnalysisSkillRow).join("")
      }
    </div>
  `;
}

function renderAnalysisSkillRow(skill: AnalysisSkillSummary): string {
  const selected = state.selectedAnalysisSkillId === skill.id;
  const deleting = state.deletingAnalysisSkillId === skill.id;

  return `
    <label class="analysis-skill-row ${selected ? "is-selected" : ""}">
      <input
        type="radio"
        name="analysis-skill"
        value="${escapeHtml(skill.id)}"
        ${selected ? "checked" : ""}
        data-analysis-skill-id="${escapeHtml(skill.id)}"
      />
      ${renderAnalysisSkillIcon(skill)}
      <span class="analysis-skill-copy">
        <span class="analysis-skill-name">${escapeHtml(skill.displayName)}</span>
        <span class="analysis-skill-description">${escapeHtml(collapseDescription(skill.description))}</span>
      </span>
      ${
        skill.canDelete
          ? `<button
              type="button"
              class="analysis-delete-skill-button"
              data-delete-analysis-skill-id="${escapeHtml(skill.id)}"
              ${deleting ? "disabled" : ""}
            >
              ${deleting ? "删除中" : "删除"}
            </button>`
          : `<span class="persona-kind">内置</span>`
      }
    </label>
  `;
}

function renderAnalysisRunList(): string {
  const runs = state.bootstrap?.analysisRuns ?? [];

  if (runs.length === 0) {
    return `<div class="empty-list-note">暂无分析历史</div>`;
  }

  return runs.map(renderAnalysisRunRow).join("");
}

function renderAnalysisRunRow(run: AnalysisRunSummary): string {
  const selected = getSelectedAnalysisRun()?.id === run.id;
  const title = run.analysisSkillName ?? "自由分析";
  const targetText = formatAnalysisTargets(run.targets);

  return `
    <button
      type="button"
      class="analysis-run-row ${selected ? "is-selected" : ""}"
      data-analysis-run-id="${escapeHtml(run.id)}"
    >
      <span class="analysis-run-title">${escapeHtml(title)}</span>
      <span class="analysis-run-meta">${escapeHtml(targetText)}</span>
      <span class="analysis-run-footer">
        <span class="analysis-run-status is-${run.status}">${escapeHtml(renderAnalysisRunStatusText(run))}</span>
        <time>${escapeHtml(formatDateTime(run.completedAt ?? run.updatedAt))}</time>
      </span>
    </button>
  `;
}

function renderSelectedAnalysisRunDetail(): string {
  const run = getSelectedAnalysisRun();

  if (!run) {
    return `
      <div class="analysis-result-empty">
        <span class="analysis-result-empty-icon">${renderIcon("analysis")}</span>
        <h2>分析结果</h2>
        <p>开始一次分析，或从左侧“历史”中选择记录查看结果。</p>
      </div>
    `;
  }

  const isCancelling = state.cancellingAnalysisRunId === run.id;
  const isDeleting = state.deletingAnalysisRunId === run.id;
  const canCancel = run.status === "running";
  const canDelete = run.status !== "running";
  const result = run.resultText?.trim();
  const completedAt = run.completedAt ?? run.updatedAt;
  const primaryTarget = run.targets[0] ?? null;
  const targetContact = primaryTarget
    ? getWeChatContact(primaryTarget.username)
    : null;

  return `
    <div class="analysis-result-header">
      <div class="analysis-result-title">
        <div class="analysis-result-title-line">
          <h2>${escapeHtml(run.analysisSkillName ?? "自由分析")}</h2>
          <span class="analysis-run-status is-${run.status}">${escapeHtml(renderAnalysisRunStatusText(run))}</span>
        </div>
        <div class="analysis-result-targets">
          ${
            primaryTarget
              ? renderAvatar(
                  primaryTarget.displayName,
                  null,
                  targetContact?.avatarUrl,
                  "analysis-result-avatar"
                )
              : ""
          }
          <span>分析对象：${escapeHtml(formatAnalysisTargets(run.targets) || "未记录")}</span>
          <span>消息数：${escapeHtml(formatCount(run.sourceMessageCount))} 条</span>
        </div>
      </div>
      <div class="analysis-result-completion">
        <time>${run.status === "completed" ? "完成于 " : "更新于 "}${escapeHtml(formatDateTime(completedAt))}</time>
        <div class="analysis-result-actions">
          <button
            class="analysis-secondary-button"
            type="button"
            data-cancel-analysis-run-id="${escapeHtml(run.id)}"
            ${canCancel && !isCancelling ? "" : "disabled"}
          >${isCancelling ? "取消中" : "取消"}</button>
          <button
            class="analysis-delete-run-button"
            type="button"
            data-delete-analysis-run-id="${escapeHtml(run.id)}"
            ${canDelete && !isDeleting ? "" : "disabled"}
          >${isDeleting ? "删除中" : "删除"}</button>
        </div>
      </div>
    </div>
    ${
      run.freeInstruction
        ? `<section class="analysis-result-question"><span>补充问题</span><p>${escapeHtml(run.freeInstruction)}</p></section>`
        : ""
    }
    ${
      run.errorMessage
        ? `<div class="runtime-error" role="alert">${escapeHtml(run.errorMessage)}</div>`
        : ""
    }
    <section class="analysis-result-block analysis-result-output">
      <div class="analysis-result-section-heading">
        <h3>分析结果</h3>
        <span>${escapeHtml(renderAnalysisRunStatusText(run))}</span>
      </div>
      ${
        result
          ? `<div class="analysis-markdown">${renderMarkdown(result)}</div>`
          : `<p class="dialog-muted">${run.status === "running" ? "分析运行中..." : "暂无结果"}</p>`
      }
    </section>
  `;
}

function renderSettingsSurface(): string {
  const settings = getSettingsDraft();

  return `
    <section class="settings-surface" aria-label="设置">
      <header class="settings-header">
        <div>
          <p class="eyebrow">MindMirror</p>
          <h1>设置</h1>
        </div>
        <button
          class="settings-save-button"
          type="button"
          data-settings-save
          ${state.settingsSaving ? "disabled" : ""}
        >
          ${state.settingsSaving ? "保存中" : "保存"}
        </button>
      </header>
      <div class="settings-content">
        ${renderRuntimeSettings(settings)}
        ${renderWeChatSettings(settings)}
        ${renderHiddenFriendsSettings()}
        ${renderSettingsStatus()}
      </div>
    </section>
  `;
}

function renderRuntimeSettings(settings: AppSettings): string {
  return `
    <section class="settings-section" aria-label="Runtime">
      <div class="settings-section-heading">
        <div>
          <p class="eyebrow">Runtime</p>
          <h2>本地 Agent Runtime</h2>
        </div>
      </div>
      <div class="settings-grid">
        ${RUNTIME_ORDER.map((runtime) =>
          renderRuntimeSettingsRow(runtime, settings)
        ).join("")}
      </div>
    </section>
  `;
}

function renderRuntimeSettingsRow(
  runtime: RuntimeKind,
  settings: AppSettings
): string {
  const status = getRuntimeStatus(runtime);
  const isSelected = settings.selectedRuntime === runtime;
  const isTesting = state.testingRuntime === runtime;
  const statusText = status
    ? status.available
      ? status.version ?? "连接成功"
      : status.error ?? "连接失败"
    : "未测试";

  return `
    <div class="settings-row runtime-settings-row">
      <label class="runtime-choice">
        <input
          type="radio"
          name="selected-runtime"
          value="${runtime}"
          ${isSelected ? "checked" : ""}
        />
        <span>${escapeHtml(getRuntimeLabel(runtime))}</span>
      </label>
      <input
        class="settings-input"
        type="text"
        value="${escapeHtml(settings.runtimes[runtime].command)}"
        data-runtime-command="${runtime}"
        aria-label="${escapeHtml(getRuntimeLabel(runtime))} 命令"
      />
      <button
        class="settings-test-button"
        type="button"
        data-test-runtime="${runtime}"
        ${isTesting || state.settingsSaving ? "disabled" : ""}
      >
        ${isTesting ? "测试中" : "测试连接"}
      </button>
      <span
        class="settings-status ${status?.available ? "is-ready" : status ? "is-failed" : ""}"
        title="${escapeHtml(statusText)}"
      >
        ${escapeHtml(collapseDescription(statusText))}
      </span>
    </div>
  `;
}

function renderWeChatSettings(settings: AppSettings): string {
  const connector = state.bootstrap?.weChat.connector;
  const busy = state.weChatAction !== null;
  const statusText = connector
    ? connector.availability.status === "succeeded"
      ? connector.version ?? connector.executablePath ?? "wx-cli 可用"
      : connector.availability.message ?? renderStepLabel(connector.availability.status)
    : "未测试";

  return `
    <section class="settings-section" aria-label="WeChat">
      <div class="settings-section-heading">
        <div>
          <p class="eyebrow">WeChat</p>
          <h2>wx-cli 连接</h2>
        </div>
      </div>
      <div class="settings-row wechat-settings-row">
        <label class="settings-label" for="wechat-executable-path">wx-cli 路径</label>
        <input
          id="wechat-executable-path"
          class="settings-input"
          type="text"
          placeholder="留空则自动探测 PATH / resources"
          value="${escapeHtml(settings.weChat.executablePath ?? "")}"
          data-wechat-executable-path
        />
        <button
          class="settings-test-button"
          type="button"
          data-test-wechat
          ${state.testingWeChat || state.settingsSaving ? "disabled" : ""}
        >
          ${state.testingWeChat ? "测试中" : "测试连接"}
        </button>
        <span
          class="settings-status ${
            connector?.availability.status === "succeeded"
              ? "is-ready"
              : connector?.availability.status === "failed" ||
                  connector?.availability.status === "unavailable"
                ? "is-failed"
                : ""
          }"
          title="${escapeHtml(statusText)}"
        >
          ${escapeHtml(collapseDescription(statusText))}
        </span>
      </div>
      <div class="settings-row wechat-maintenance-row">
        <span class="settings-label">微信数据</span>
        <div class="settings-action-group">
          <button
            class="settings-test-button"
            type="button"
            data-wechat-action="initialize"
            ${busy || state.settingsSaving ? "disabled" : ""}
          >
            ${state.weChatAction === "initialize" ? "初始化中" : "初始化聊天记录"}
          </button>
          <button
            class="settings-test-button"
            type="button"
            data-wechat-action="contacts"
            ${busy || state.settingsSaving ? "disabled" : ""}
          >
            ${state.weChatAction === "contacts" ? "更新中" : "更新联系人"}
          </button>
        </div>
      </div>
      ${connector ? renderConnectorProgress(connector) : ""}
      ${renderDialogStatus(state.manualImportMessage, state.weChatError)}
    </section>
  `;
}

function renderHiddenFriendsSettings(): string {
  const hiddenPersonas = state.bootstrap?.hiddenPersonas ?? [];

  return `
    <section class="settings-section" aria-label="已隐藏好友">
      <div class="settings-section-heading">
        <div>
          <p class="eyebrow">Friends</p>
          <h2>已隐藏好友</h2>
        </div>
      </div>
      ${
        hiddenPersonas.length === 0
          ? `<div class="empty-list-note">暂无隐藏好友</div>`
          : `<div class="hidden-friend-list">
              ${hiddenPersonas.map(renderHiddenFriendRow).join("")}
            </div>`
      }
    </section>
  `;
}

function renderHiddenFriendRow(persona: PersonaSummary): string {
  const profile = getFriendProfile(persona.id);
  const displayName = getFriendDisplayName(persona);
  const isRestoring = state.isRestoringPersonaId === persona.id;

  return `
    <div class="hidden-friend-row">
      ${renderAvatar(displayName, profile, getPersonaFallbackAvatarUrl(persona))}
      <span class="hidden-friend-copy">
        <span class="hidden-friend-name">${escapeHtml(displayName)}</span>
        <span class="hidden-friend-meta">${escapeHtml(
          collapseDescription(persona.description)
        )}</span>
      </span>
      <button
        class="settings-test-button"
        type="button"
        data-restore-persona-id="${escapeHtml(persona.id)}"
        ${isRestoring ? "disabled" : ""}
      >
        ${isRestoring ? "恢复中" : "恢复"}
      </button>
    </div>
  `;
}

function renderSettingsStatus(): string {
  return `
    ${
      state.settingsMessage
        ? `<div class="settings-notice" role="status">${escapeHtml(
            state.settingsMessage
          )}</div>`
        : ""
    }
    ${
      state.settingsError
        ? `<div class="settings-alert" role="alert">${escapeHtml(
            state.settingsError
          )}</div>`
        : ""
    }
  `;
}

function renderFriendList(): string {
  if (!state.bootstrap) {
    return "";
  }

  const friends = sortPersonasByConversationActivity(
    filterFriends(state.bootstrap.personas, state.searchQuery),
    state.bootstrap.conversations,
    state.messagesByConversationId
  );

  return friends.length === 0
    ? `<div class="empty-list-note">没有匹配好友</div>`
    : friends.map(renderFriendListItem).join("");
}

function renderFriendListItem(persona: PersonaSummary): string {
  const isActive = state.activeRoute?.persona.id === persona.id;
  const isOpening = state.isOpeningPersonaId === persona.id;
  const profile = getFriendProfile(persona.id);
  const displayName = getFriendDisplayName(persona);
  const conversation = state.bootstrap?.conversations.find(
    (candidate) => candidate.personaId === persona.id
  );
  const preview = conversation
    ? getLatestConversationPreview(
        getConversationMessages(state.messagesByConversationId, conversation.id)
      )
    : null;
  const previewMarkup = preview
    ? `<span class="friend-preview">${escapeHtml(
        collapseDescription(preview.text)
      )}</span>`
    : "";
  const timeMarkup = preview
    ? `<span class="friend-time">${escapeHtml(
        formatFriendListTime(preview.createdAt)
      )}</span>`
    : "";
  const pinMarkup = conversation?.isPinned
    ? `<span class="friend-pin" aria-label="已置顶" title="已置顶">置顶</span>`
    : "";

  return `
    <div
      class="friend-row ${isActive ? "is-selected" : ""}"
      data-friend-row-id="${escapeHtml(persona.id)}"
    >
      <button
        class="friend-open-button"
        type="button"
        data-friend-id="${escapeHtml(persona.id)}"
        ${isOpening ? "disabled" : ""}
      >
        ${renderAvatar(displayName, profile, getPersonaFallbackAvatarUrl(persona))}
        <span class="friend-copy">
          <span class="friend-name-line">
            ${pinMarkup}
            <span class="friend-name">${escapeHtml(displayName)}</span>
          </span>
          ${previewMarkup}
        </span>
        ${timeMarkup}
      </button>
    </div>
  `;
}

function renderConnectorProgress(
  connector: WeChatConnectorSnapshot["connector"]
): string {
  return `
    <div class="connector-steps" aria-label="微信连接状态">
      <span class="connector-step is-${connector.availability.status}">检测</span>
      <span class="connector-step is-${connector.initialization.status}">初始化</span>
      <span class="connector-step is-${connector.contacts.status}">联系人</span>
      <span class="connector-step is-${connector.messages.status}">消息</span>
    </div>
  `;
}

function renderWeChatContacts(contacts: WeChatContactSummary[]): string {
  if (!state.bootstrap) {
    return "";
  }

  if (contacts.length === 0) {
    return `
      <div class="empty-list-note">
        ${state.searchQuery.trim().length > 0 ? "无匹配联系人" : "暂无联系人"}
      </div>
    `;
  }

  return contacts.map(renderWeChatContactRow).join("");
}

function renderBatchDistillationBar(contacts: WeChatContactSummary[]): string {
  const selectedCount = [...state.selectedWeChatContactUsernames].filter((username) =>
    contacts.some((contact) => contact.username === username && !contact.isGroup)
  ).length;
  const availableCount = contacts.filter((contact) => !contact.isGroup).length;

  if (availableCount === 0) {
    return "";
  }

  return `
    <div class="batch-distillation-bar" aria-label="批量蒸馏">
      <span>${selectedCount > 0 ? `已选 ${selectedCount}` : "可多选好友批量蒸馏"}</span>
      <button
        type="button"
        data-batch-distill-selected
        ${selectedCount === 0 || state.batchDistilling ? "disabled" : ""}
      >
        ${state.batchDistilling ? "提交中" : "批量蒸馏"}
      </button>
    </div>
    ${
      state.batchDistillationMessage
        ? `<div class="connector-notice" role="status"><p>${escapeHtml(
            state.batchDistillationMessage
          )}</p></div>`
        : ""
    }
  `;
}

function renderWeChatContactRow(contact: WeChatContactSummary): string {
  const isSyncing = state.syncingWeChatContactUsername === contact.username;
  const isBuildingPackage =
    state.buildingSourcePackageContactUsername === contact.username;
  const isDistilling = state.distillingFriendContactUsername === contact.username;
  const isSelected = state.selectedWeChatContactUsernames.has(contact.username);
  const sourcePackage = state.sourcePackageByContactUsername[contact.username];
  const sourcePackageError =
    state.sourcePackageErrorByContactUsername[contact.username];
  const distillation = getLatestFriendDistillation(contact.username);
  const isQueuedDistillation = isRunnableDistillation(distillation);
  const lastMessage = contact.lastMessagePreview
    ? collapseDescription(contact.lastMessagePreview)
    : contact.messageCount > 0
      ? `${contact.messageCount} 条消息`
      : "未读取消息";
  const description = isDistilling
    ? "蒸馏中"
    : distillation
      ? renderDistillationStatusText(distillation)
      : sourcePackage
        ? `材料 ${sourcePackage.metadata.messageCount} 条`
        : sourcePackageError
          ? `材料失败：${sourcePackageError}`
          : lastMessage;
  const descriptionTitle =
    distillation?.errorMessage ??
    distillation?.generatedSkillDirectory ??
    sourcePackage?.directory ??
    sourcePackageError ??
    description;

  return `
    <div class="wechat-contact-row">
      ${
        contact.isGroup
          ? '<span class="wechat-select-spacer" aria-hidden="true"></span>'
          : `<input
              class="wechat-contact-select"
              type="checkbox"
              aria-label="选择 ${escapeHtml(contact.displayName)}"
              data-wechat-contact-select-username="${escapeHtml(contact.username)}"
              ${isSelected ? "checked" : ""}
              ${state.batchDistilling ? "disabled" : ""}
            />`
      }
      ${renderAvatar(contact.displayName, null, contact.avatarUrl, "wechat-avatar")}
      <span class="persona-copy">
        <span class="persona-name">${escapeHtml(contact.displayName)}</span>
        <span class="persona-description" title="${escapeHtml(descriptionTitle)}">${escapeHtml(
          collapseDescription(description)
        )}</span>
      </span>
      <div class="wechat-contact-actions">
        ${contact.isGroup ? '<span class="persona-kind">群</span>' : ""}
        <button
          type="button"
          data-wechat-message-username="${escapeHtml(contact.username)}"
          ${isSyncing ? "disabled" : ""}
        >
          ${isSyncing ? "读取中" : "消息"}
        </button>
        ${
          contact.isGroup
            ? ""
            : `<button
                type="button"
                data-source-package-username="${escapeHtml(contact.username)}"
                ${isBuildingPackage || isQueuedDistillation ? "disabled" : ""}
              >
                ${isBuildingPackage ? "生成中" : "材料"}
              </button>`
        }
        ${
          contact.isGroup
            ? ""
            : `<button
                type="button"
                data-distill-friend-username="${escapeHtml(contact.username)}"
                ${!sourcePackage || isDistilling || isQueuedDistillation ? "disabled" : ""}
              >
                ${isDistilling ? "蒸馏中" : "蒸馏"}
              </button>`
        }
      </div>
    </div>
  `;
}

function renderChatSurface(): string {
  const route = state.activeRoute;

  if (!route) {
    return `
      <section class="chat-surface empty-chat" aria-label="聊天界面">
        <div class="empty-chat-panel">
          <div class="empty-chat-mark">M</div>
          <p>选择一个 Persona</p>
        </div>
      </section>
    `;
  }

  const messages = getConversationMessages(
    state.messagesByConversationId,
    route.conversation.id
  );
  const chatError = state.chatErrorByConversationId[route.conversation.id];
  const selectedRuntimeLabel = getRuntimeLabel(state.selectedRuntime);
  const selectedRuntimeStatus = getRuntimeStatus(state.selectedRuntime);
  const friendDisplayName = getFriendDisplayName(route.persona);
  const runtimeUnavailable =
    selectedRuntimeStatus && !selectedRuntimeStatus.available
      ? selectedRuntimeStatus.error ??
        `${selectedRuntimeLabel} runtime is unavailable.`
      : null;
  const isSending = state.isSendingConversationId === route.conversation.id;
  const skillExportMessage = state.skillExportMessageByPersonaId[route.persona.id];
  const skillExportError = state.skillExportErrorByPersonaId[route.persona.id];
  const composerDraft =
    state.composerDraftByConversationId[route.conversation.id] ?? "";
  const pendingAttachments =
    state.pendingAttachmentsByConversationId[route.conversation.id] ?? [];
  const referencedChatRecordUsernames =
    state.referencedChatRecordUsernamesByConversationId[
      route.conversation.id
    ] ?? [];
  const hasComposerDraft =
    composerDraft.trim().length > 0 || pendingAttachments.length > 0;
  const isEmojiPickerOpen =
    state.emojiPickerConversationId === route.conversation.id;
  const isSelectingAttachment =
    state.selectingAttachmentConversationId === route.conversation.id;
  const isCapturingScreenshot =
    state.capturingScreenshotConversationId === route.conversation.id;
  const composerDisabled = isSending;

  return `
    <section class="chat-surface" aria-label="${escapeHtml(friendDisplayName)}">
      <header class="conversation-header">
        <div>
          <h2>${escapeHtml(friendDisplayName)}</h2>
        </div>
        <div class="conversation-header-actions">
          <button class="header-icon-button" type="button" title="消息" aria-label="消息">☰</button>
          <button class="header-icon-button" type="button" title="语音" aria-label="语音">☎</button>
          <button
            class="header-icon-button"
            type="button"
            title="好友管理"
            aria-label="好友管理"
            data-open-friend-menu
          >
            ⋯
          </button>
        </div>
      </header>
      <div class="message-pane" aria-live="polite">
        <div class="date-divider">今天</div>
        ${
          skillExportMessage
            ? `<div class="runtime-notice" role="status">${escapeHtml(
                skillExportMessage
              )}</div>`
            : ""
        }
        ${
          skillExportError
            ? `<div class="runtime-error" role="alert">导出失败：${escapeHtml(
                skillExportError
              )}</div>`
            : ""
        }
        ${
          messages.length === 0
            ? `<div class="empty-message-note">输入消息开始聊天</div>`
            : ""
        }
        ${messages.map(renderMessage).join("")}
        ${
          isSending
            ? `<div class="runtime-pending" role="status">${escapeHtml(
                selectedRuntimeLabel
              )} 正在回复...</div>`
            : ""
        }
        ${
          runtimeUnavailable && !isSending
            ? `<div class="runtime-error" role="alert">${escapeHtml(
                selectedRuntimeLabel
              )} 不可用：${escapeHtml(
                runtimeUnavailable
              )}</div>`
            : ""
        }
        ${
          chatError
            ? `<div class="runtime-error" role="alert">${escapeHtml(
                selectedRuntimeLabel
              )} 调用失败：${escapeHtml(
                chatError
              )}</div>`
            : ""
        }
      </div>
      <form
        class="composer ${hasComposerDraft ? "has-draft" : ""}"
        aria-label="输入消息"
        data-conversation-id="${escapeHtml(route.conversation.id)}"
      >
        <div class="composer-editor">
          <textarea rows="4" aria-label="输入消息" ${composerDisabled ? "disabled" : ""}>${escapeHtml(composerDraft)}</textarea>
        </div>
        ${renderReferencedChatRecordChips(referencedChatRecordUsernames)}
        ${renderPendingAttachments(pendingAttachments)}
        ${isEmojiPickerOpen ? renderEmojiPicker() : ""}
        <div class="composer-toolbar">
          <div class="composer-tools">
            <button
              class="composer-reference-button ${referencedChatRecordUsernames.length > 0 ? "is-active" : ""}"
              type="button"
              data-open-chat-record-reference
              ${composerDisabled ? "disabled" : ""}
            >引用聊天记录${
              referencedChatRecordUsernames.length > 0
                ? ` (${referencedChatRecordUsernames.length})`
                : ""
            }</button>
            <button
              class="composer-tool-button ${isEmojiPickerOpen ? "is-active" : ""}"
              type="button"
              title="表情"
              aria-label="表情"
              aria-expanded="${isEmojiPickerOpen ? "true" : "false"}"
              data-toggle-emoji-picker
              ${composerDisabled ? "disabled" : ""}
            >
              ${renderIcon("smile")}
            </button>
            <button
              class="composer-tool-button ${isCapturingScreenshot ? "is-active" : ""}"
              type="button"
              title="截图"
              aria-label="截图"
              data-capture-chat-screenshot
              ${composerDisabled || isCapturingScreenshot || isSelectingAttachment ? "disabled" : ""}
            >
              ${renderIcon("scissors")}
            </button>
            <button
              class="composer-tool-button ${isSelectingAttachment ? "is-active" : ""}"
              type="button"
              title="添加文件"
              aria-label="添加文件"
              data-add-chat-attachment
              ${composerDisabled || isSelectingAttachment ? "disabled" : ""}
            >
              ${renderIcon("plus")}
            </button>
          </div>
          <div class="composer-send-group">
            <button
              class="composer-tool-button composer-voice-button"
              type="button"
              title="语音暂未启用"
              aria-label="语音暂未启用"
              disabled
            >
              ${renderIcon("mic")}
            </button>
            <button
              class="composer-send-button"
              type="submit"
              ${composerDisabled || !hasComposerDraft ? "disabled" : ""}
            >发送</button>
          </div>
        </div>
      </form>
    </section>
  `;
}

function renderMessage(message: RuntimeChatMessage): string {
  const attachments = message.attachments ?? [];
  const trimmedContent = message.content.trim();
  const content = trimmedContent
    ? renderChatMessageContent(message.role, trimmedContent)
    : message.role === "assistant" || attachments.length === 0
      ? `<span class="message-placeholder">正在连接...</span>`
      : "";

  return `
    <article class="message-row is-${message.role}">
      <div class="message-bubble">
        ${
          content
            ? `<div class="message-text${message.role === "assistant" ? " is-markdown" : ""}">${content}</div>`
            : ""
        }
        ${renderMessageAttachments(attachments)}
        ${renderMessageReferencedChatRecords(message.referencedChatRecords)}
      </div>
    </article>
  `;
}

function renderMessageReferencedChatRecords(
  referencedChatRecords: ReferencedChatRecords | undefined
): string {
  if (!referencedChatRecords || referencedChatRecords.targets.length === 0) {
    return "";
  }

  const targetNames = referencedChatRecords.targets
    .map((target) => escapeHtml(target.displayName))
    .join("、");
  const packageDirectory = referencedChatRecords.sourcePackage?.directory;

  return `
    <div
      class="message-chat-record-references"
      ${packageDirectory ? `title="${escapeHtml(packageDirectory)}"` : ""}
    >
      <span>${renderIcon("messages")}</span>
      <span>引用聊天记录：${targetNames}</span>
    </div>
  `;
}

function renderReferencedChatRecordChips(usernames: string[]): string {
  if (usernames.length === 0) {
    return "";
  }

  const targetsByUsername = new Map(
    getAnalysisTargets().map((target) => [target.username, target] as const)
  );

  return `
    <div class="composer-chat-record-references" aria-label="已引用聊天记录">
      <span class="composer-reference-label">引用：</span>
      ${usernames
        .map((username) => {
          const target = targetsByUsername.get(username);
          const displayName = target
            ? getWeChatSearchDisplayName(target)
            : username;
          return `
            <span class="composer-reference-chip">
              <span>${escapeHtml(displayName)}</span>
              <button
                type="button"
                data-remove-chat-record-reference="${escapeHtml(username)}"
                aria-label="移除引用 ${escapeHtml(displayName)}"
              >×</button>
            </span>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderPendingAttachments(attachments: ChatAttachment[]): string {
  if (attachments.length === 0) {
    return "";
  }

  return `
    <div class="composer-attachments" aria-label="待发送附件">
      ${attachments
        .map(
          (attachment) => `
            <div class="composer-attachment-chip">
              ${renderIcon("file")}
              <span class="attachment-copy">
                <span class="attachment-name">${escapeHtml(attachment.name)}</span>
                <span class="attachment-size">${escapeHtml(formatFileSize(attachment.size))}</span>
              </span>
              <button
                class="attachment-remove-button"
                type="button"
                title="移除附件"
                aria-label="移除附件 ${escapeHtml(attachment.name)}"
                data-remove-chat-attachment="${escapeHtml(attachment.id)}"
              >
                ${renderIcon("x")}
              </button>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderMessageAttachments(attachments: ChatAttachment[]): string {
  if (attachments.length === 0) {
    return "";
  }

  return `
    <div class="message-attachments" aria-label="附件">
      ${attachments
        .map(
          (attachment) => `
            <div class="message-attachment">
              ${renderIcon("file")}
              <span>
                <span class="attachment-name">${escapeHtml(attachment.name)}</span>
                <span class="attachment-size">${escapeHtml(formatFileSize(attachment.size))}</span>
              </span>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderEmojiPicker(): string {
  return `
    <div class="emoji-picker" role="dialog" aria-label="选择表情">
      ${COMMON_EMOJI.map(
        (emoji) => `
          <button
            class="emoji-option"
            type="button"
            aria-label="插入 ${escapeHtml(emoji)}"
            data-emoji-value="${escapeHtml(emoji)}"
          >${escapeHtml(emoji)}</button>
        `
      ).join("")}
    </div>
  `;
}

function renderIcon(
  name:
    | "messages"
    | "analysis"
    | "settings"
    | "smile"
    | "plus"
    | "scissors"
    | "mic"
    | "file"
    | "x"
): string {
  const common = `viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"`;

  switch (name) {
    case "messages":
      return `<svg class="rail-icon rail-icon-messages" viewBox="0 0 28 28" aria-hidden="true" focusable="false"><path fill="currentColor" d="M10.2 7.2c-4 0-7.2 2.7-7.2 6.1 0 1.8.9 3.4 2.4 4.5l-.8 3.1 3.5-1.7c.7.2 1.4.3 2.1.3 4 0 7.2-2.7 7.2-6.2s-3.2-6.1-7.2-6.1Z"></path><path fill="currentColor" d="M17.2 9.4c3.4.4 5.8 2.7 5.8 5.6 0 1.6-.8 3-2 4l.7 2.6-3-1.4c-.6.2-1.2.2-1.8.2-2 0-3.8-.7-5-1.8 4-.6 7.1-3.5 7.1-7 0-.8-.2-1.5-.5-2.2h-1.3Z"></path></svg>`;
    case "analysis":
      return `<svg class="rail-icon rail-icon-analysis" ${common}><path d="M4 19h16"></path><path d="M7 16V9"></path><path d="M12 16V5"></path><path d="M17 16v-4"></path><path d="m6.5 6.5 2-2 3 3 5-5"></path></svg>`;
    case "settings":
      return `<svg class="rail-icon rail-icon-settings" ${common}><circle cx="12" cy="12" r="3.2"></circle><path d="M12 2.8v2.1"></path><path d="M12 19.1v2.1"></path><path d="m4.9 4.9 1.5 1.5"></path><path d="m17.6 17.6 1.5 1.5"></path><path d="M2.8 12h2.1"></path><path d="M19.1 12h2.1"></path><path d="m4.9 19.1 1.5-1.5"></path><path d="m17.6 6.4 1.5-1.5"></path></svg>`;
    case "smile":
      return `<svg ${common}><circle cx="12" cy="12" r="9"></circle><path d="M8.6 10h.01"></path><path d="M15.4 10h.01"></path><path d="M8.8 14.2c1.8 1.7 4.6 1.7 6.4 0"></path></svg>`;
    case "plus":
      return `<svg ${common}><circle cx="12" cy="12" r="9"></circle><path d="M12 8v8"></path><path d="M8 12h8"></path></svg>`;
    case "scissors":
      return `<svg ${common}><circle cx="6" cy="7" r="2"></circle><circle cx="6" cy="17" r="2"></circle><path d="M8 8.5 19 17"></path><path d="M8 15.5 19 7"></path></svg>`;
    case "mic":
      return `<svg ${common}><rect x="9" y="3.5" width="6" height="11" rx="3"></rect><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"></path><path d="M12 18v3"></path></svg>`;
    case "file":
      return `<svg ${common}><path d="M7 3.5h6l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20z"></path><path d="M13 3.5V8h4"></path></svg>`;
    case "x":
      return `<svg ${common}><path d="M7 7l10 10"></path><path d="M17 7 7 17"></path></svg>`;
  }
}

function renderActiveDialog(): string {
  if (state.activeDialog === "add-friend") {
    return renderAddFriendDialog();
  }

  if (state.activeDialog === "friend-menu") {
    return renderFriendMenuDialog();
  }

  if (state.activeDialog === "chat-record-reference") {
    return renderChatRecordReferenceDialog();
  }

  return "";
}

function renderChatRecordReferenceDialog(): string {
  const targets = getFilteredChatRecordReferenceTargets();
  const selectedTargets = getAnalysisTargets().filter((target) =>
    state.chatRecordReferenceDraftUsernames.has(target.username)
  );
  const selectedMessageCount = selectedTargets.reduce(
    (total, target) => total + target.messageCount,
    0
  );
  const tabs = ANALYSIS_WORKSPACE_TABS.filter(
    (tab): tab is { id: "friends" | "groups" | "selected"; label: string } =>
      tab.id !== "history"
  );

  return `
    <div class="dialog-backdrop" role="presentation">
      <section class="wechat-dialog chat-record-reference-dialog" role="dialog" aria-modal="true" aria-label="引用聊天记录">
        <header class="dialog-header">
          <div>
            <h2>引用聊天记录</h2>
            <p>只把本地材料包路径交给 runtime，不内联聊天正文。</p>
          </div>
          <button
            type="button"
            class="dialog-close-button"
            data-close-dialog
            aria-label="关闭"
            ${state.syncingChatRecordReferenceTargets ? "disabled" : ""}
          >×</button>
        </header>
        <div class="chat-record-reference-body">
          <div class="analysis-workspace-tabs chat-record-reference-tabs" role="tablist" aria-label="聊天记录类型">
            ${tabs
              .map(
                (tab) => `
                  <button
                    class="analysis-workspace-tab ${state.chatRecordReferenceTab === tab.id ? "is-active" : ""}"
                    type="button"
                    role="tab"
                    aria-selected="${state.chatRecordReferenceTab === tab.id}"
                    data-chat-record-reference-tab="${tab.id}"
                  >${escapeHtml(
                    getAnalysisWorkspaceTabLabel(
                      tab.id,
                      state.chatRecordReferenceDraftUsernames.size
                    )
                  )}</button>
                `
              )
              .join("")}
          </div>
          <div class="analysis-target-toolbar">
            <div class="analysis-search-box">
              <input
                type="search"
                placeholder="搜索好友或群聊"
                aria-label="搜索可引用聊天记录"
                value="${escapeHtml(state.chatRecordReferenceQuery)}"
                data-chat-record-reference-query
              />
            </div>
            <div class="analysis-target-summary">
              <span data-chat-record-reference-total>共 ${escapeHtml(String(targets.length))} 个对象</span>
              <div class="analysis-target-actions">
                <span>已选 ${escapeHtml(String(selectedTargets.length))} · ${escapeHtml(String(selectedMessageCount))} 条消息</span>
                <button
                  class="analysis-sync-button"
                  type="button"
                  data-sync-chat-record-reference-targets
                  ${canSyncSelectedChatRecordReferenceTargets() ? "" : "disabled"}
                >${state.syncingChatRecordReferenceTargets ? "同步中" : "同步聊天记录"}</button>
              </div>
            </div>
          </div>
          <div class="analysis-target-list chat-record-reference-list">
            ${
              targets.length > 0
                ? targets.map(renderChatRecordReferenceRow).join("")
                : `<div class="empty-list-note">没有可引用的缓存聊天记录</div>`
            }
          </div>
          <div class="chat-record-reference-feedback">
            ${renderChatRecordReferenceCacheHint()}
            ${renderDialogStatus(
              state.chatRecordReferenceMessage,
              state.chatRecordReferenceError
            )}
          </div>
        </div>
        <footer class="dialog-footer">
          <button
            type="button"
            class="secondary-dialog-button"
            data-close-dialog
            ${state.syncingChatRecordReferenceTargets ? "disabled" : ""}
          >取消</button>
          <button
            type="button"
            class="primary-dialog-button"
            data-confirm-chat-record-references
            ${canConfirmChatRecordReferences() ? "" : "disabled"}
          >
            ${selectedTargets.length > 0 ? `引用 ${selectedTargets.length} 条聊天记录` : "清除引用"}
          </button>
        </footer>
      </section>
    </div>
  `;
}

function renderChatRecordReferenceRow(target: AnalysisTargetSummary): string {
  const selected = state.chatRecordReferenceDraftUsernames.has(target.username);
  const displayName = getWeChatSearchDisplayName(target);
  const missingCache = target.messageCount === 0;
  const preview = target.lastMessagePreview
    ? collapseDescription(target.lastMessagePreview)
    : missingCache
      ? "未同步聊天记录"
      : `${target.messageCount} 条消息`;

  return `
    <label class="analysis-target-row ${selected ? "is-selected" : ""} ${missingCache ? "is-missing-cache" : ""}">
      <input
        type="checkbox"
        data-chat-record-reference-username="${escapeHtml(target.username)}"
        ${selected ? "checked" : ""}
        ${state.syncingChatRecordReferenceTargets ? "disabled" : ""}
      />
      ${renderAvatar(displayName, null, target.avatarUrl, "wechat-avatar")}
      <span class="analysis-target-copy">
        <span class="friend-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
        <span class="friend-preview">${escapeHtml(preview)}</span>
      </span>
      <span class="analysis-target-meta">
        <time>${escapeHtml(formatAnalysisTargetActivity(target.lastMessageAt))}</time>
        <span>${escapeHtml(formatCount(target.messageCount))}</span>
      </span>
    </label>
  `;
}

function renderAddFriendDialog(): string {
  if (!state.bootstrap) {
    return "";
  }

  const contacts = getFilteredAddFriendContacts();
  const selectedContact = getSelectedAddFriendContact(contacts);

  return `
    <div class="dialog-backdrop" role="presentation">
      <section class="wechat-dialog add-friend-dialog" role="dialog" aria-modal="true" aria-label="添加好友">
        <header class="dialog-header">
          <h2>添加好友</h2>
          <button type="button" class="dialog-close-button" data-close-dialog aria-label="关闭">×</button>
        </header>
        <div class="dialog-body">
          <section class="dialog-section">
            <div class="dialog-section-heading">
              <div>
                <p class="eyebrow">WeChat</p>
                <h3>从微信好友添加</h3>
              </div>
            </div>
            ${renderDialogStatus(state.addFriendMessage, state.addFriendError ?? state.weChatError)}
            <div class="dialog-search-box">
              <input
                type="search"
                placeholder="搜索微信好友"
                aria-label="搜索微信好友"
                value="${escapeHtml(state.addFriendQuery)}"
                data-add-friend-query
              />
            </div>
            ${renderDistillationKindSelector()}
            <div class="add-contact-list">
              ${renderAddContactList(contacts)}
            </div>
          </section>
          <section class="dialog-section import-skill-section">
            <div class="dialog-section-heading">
              <div>
                <p class="eyebrow">Skill</p>
                <h3>导入某个人</h3>
              </div>
            </div>
            <p class="dialog-muted">选择一个包含 SKILL.md 的文件夹；导入后会作为好友出现在左侧列表。</p>
            <button
              type="button"
              class="secondary-dialog-button"
              data-import-persona-skill
              ${state.addingFriendContactUsername ? "disabled" : ""}
            >
              导入 Skill 文件夹
            </button>
          </section>
        </div>
        <footer class="dialog-footer">
          <button type="button" class="secondary-dialog-button" data-close-dialog>取消</button>
          ${renderAddFriendConfirmButton(selectedContact)}
        </footer>
      </section>
    </div>
  `;
}

function getFilteredAddFriendContacts(): WeChatContactSummary[] {
  if (!state.bootstrap) {
    return [];
  }

  return filterWeChatContacts(
    state.bootstrap.weChat.contacts.filter((contact) => !contact.isGroup),
    state.addFriendQuery
  );
}

function getSelectedAddFriendContact(
  contacts = getFilteredAddFriendContacts()
): WeChatContactSummary | null {
  return (
    contacts.find((contact) => contact.username === state.addFriendSelectedUsername) ??
    null
  );
}

function renderAddContactList(contacts: WeChatContactSummary[]): string {
  return contacts.length === 0
    ? `<div class="empty-list-note">没有可添加的微信好友</div>`
    : contacts.map(renderAddContactRow).join("");
}

function renderAddFriendConfirmButton(
  selectedContact: WeChatContactSummary | null
): string {
  const selectedKindLabel =
    DISTILLATION_KIND_LABELS[state.addFriendDistillationKind];
  return `
    <button
      type="button"
      class="primary-dialog-button"
      data-confirm-add-wechat-friend
      ${!selectedContact || state.addingFriendContactUsername ? "disabled" : ""}
    >
      ${
        state.addingFriendContactUsername
          ? "添加中"
          : selectedContact
            ? `添加 ${escapeHtml(selectedContact.displayName)} 为${escapeHtml(selectedKindLabel)}`
            : "选择好友"
      }
    </button>
  `;
}

function renderDistillationKindSelector(): string {
  return `
    <div class="distillation-kind-selector" role="radiogroup" aria-label="蒸馏类型">
      ${DISTILLATION_KIND_ORDER.map((kind) => {
        const checked = state.addFriendDistillationKind === kind;
        return `
          <label class="distillation-kind-option ${checked ? "is-selected" : ""}">
            <input
              type="radio"
              name="add-friend-distillation-kind"
              value="${kind}"
              ${checked ? "checked" : ""}
              data-add-friend-distillation-kind
            />
            <span>${escapeHtml(DISTILLATION_KIND_LABELS[kind])}</span>
          </label>
        `;
      }).join("")}
    </div>
  `;
}

function renderAddContactRow(contact: WeChatContactSummary): string {
  const selected = state.addFriendSelectedUsername === contact.username;
  const existingDistillation = getDistillationForContact(contact.username);
  const disabled = Boolean(existingDistillation?.personaId);
  const displayName = getWeChatSearchDisplayName(contact);
  const preview = contact.lastMessagePreview
    ? collapseDescription(contact.lastMessagePreview)
    : contact.messageCount > 0
      ? `${contact.messageCount} 条消息已入库`
      : "确认添加后会拉取聊天记录并自动蒸馏";

  return `
    <button
      type="button"
      class="add-contact-row ${selected ? "is-selected" : ""}"
      data-add-contact-username="${escapeHtml(contact.username)}"
      aria-label="${escapeHtml(displayName)}"
      ${disabled || state.addingFriendContactUsername ? "disabled" : ""}
    >
      ${renderAvatar(displayName, null, contact.avatarUrl, "wechat-avatar")}
      <span class="friend-copy">
        <span class="friend-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
        <span class="friend-preview">${escapeHtml(preview)}</span>
      </span>
      <span class="add-contact-state">${disabled ? "已添加" : selected ? "已选" : ""}</span>
    </button>
  `;
}

function renderFriendMenuDialog(): string {
  const route = state.activeRoute;

  if (!state.bootstrap || !route) {
    return "";
  }

  const persona = route.persona;
  const conversation = state.bootstrap.conversations.find(
    (candidate) => candidate.personaId === persona.id
  );
  const profile = getFriendProfile(persona.id);
  const distillation = getDistillationForPersona(persona.id);
  const contact = distillation?.contactUsername
    ? getWeChatContact(distillation.contactUsername)
    : null;
  const canUseWeChatActions = Boolean(contact && !contact.isGroup);
  const canExportSkill =
    persona.kind === "generated" && distillation?.status === "ready";
  const hasActiveDistillation = isRunnableDistillation(distillation);
  const isCancellingDistillation =
    distillation?.id === state.cancellingDistillationId;
  const isHiding = state.isHidingPersonaId === persona.id;
  const isPinning = state.pinningConversationId === conversation?.id;
  const lastDistilled = distillation?.completedAt
    ? formatDateTime(distillation.completedAt)
    : "无";
  const distillationKind = distillation
    ? DISTILLATION_KIND_LABELS[distillation.distillationKind]
    : "朋友";
  const runtimeSession = distillation?.runtimeSessionId
    ? `已建立 ${distillation.runtimeSessionId}`
    : "无";
  const progress = distillation?.runtimeProgress
    ? collapseDescription(distillation.runtimeProgress)
    : null;
  const draftProfile: FriendProfile = {
    personaId: persona.id,
    remark: normalizeFriendProfileRemark(state.friendProfileRemarkDraft),
    avatarDataUrl: state.friendProfileAvatarDataUrlDraft,
    updatedAt: profile?.updatedAt ?? new Date().toISOString()
  };
  const displayName = draftProfile.remark ?? persona.displayName;
  const introduction =
    persona.kind === "built-in"
      ? getBuiltInPersonaIntroduction(persona)
      : null;

  return `
    <div class="dialog-backdrop" role="presentation">
      <aside class="wechat-dialog friend-menu-dialog" role="dialog" aria-modal="true" aria-label="好友管理">
        <header class="dialog-header">
          <h2>好友管理</h2>
          <button type="button" class="dialog-close-button" data-close-dialog aria-label="关闭">×</button>
        </header>
        <div class="friend-profile-card">
          <label class="friend-avatar-picker" title="点击修改头像" aria-label="修改头像">
            ${renderAvatar(displayName, draftProfile, getPersonaFallbackAvatarUrl(persona))}
            <input type="file" accept="image/*" data-friend-avatar-file />
          </label>
          <div class="friend-profile-card-copy">
            <strong>${escapeHtml(displayName)}</strong>
            <span>${escapeHtml(persona.displayName)}</span>
          </div>
        </div>
        <div class="dialog-body">
          <section class="dialog-section">
            <div class="profile-editor">
              <label>
                备注
                <input
                  type="text"
                  value="${escapeHtml(state.friendProfileRemarkDraft)}"
                  placeholder="${escapeHtml(persona.displayName)}"
                  data-friend-remark-input
                />
              </label>
              ${
                state.friendProfileAvatarDataUrlDraft
                  ? `<div class="profile-action-row">
                      <button
                        type="button"
                        class="secondary-dialog-button"
                        data-clear-friend-avatar
                      >
                        清除头像
                      </button>
                    </div>`
                  : ""
              }
            </div>
            ${renderDialogStatus(state.friendMenuMessage, state.friendMenuError)}
          </section>
          ${
            introduction
              ? `<section class="dialog-section friend-introduction" aria-labelledby="friend-introduction-title">
                  <h3 id="friend-introduction-title">简介</h3>
                  <p>${escapeHtml(introduction)}</p>
                </section>`
              : `<section class="dialog-section">
                  <dl class="friend-meta-list">
                    <div><dt>蒸馏类型</dt><dd>${escapeHtml(distillationKind)}</dd></div>
                    <div><dt>蒸馏状态</dt><dd>${escapeHtml(distillation ? renderDistillationStatusText(distillation) : "未蒸馏")}</dd></div>
                    <div><dt>上次蒸馏</dt><dd>${escapeHtml(lastDistilled)}</dd></div>
                    <div><dt>Runtime 会话</dt><dd>${escapeHtml(runtimeSession)}</dd></div>
                    <div><dt>微信记录</dt><dd>${escapeHtml(contact ? `${contact.messageCount} 条` : "无")}</dd></div>
                  </dl>
                  ${
                    progress
                      ? `<div class="connector-notice friend-runtime-progress" role="status"><p>${escapeHtml(progress)}</p></div>`
                      : ""
                  }
                </section>`
          }
          <section class="friend-action-list" aria-label="好友操作">
            ${
              conversation
                ? `<button type="button" data-set-conversation-pinned="${String(!conversation.isPinned)}" ${isPinning ? "disabled" : ""}>
                    ${isPinning ? "处理中" : conversation.isPinned ? "取消置顶" : "置顶聊天"}
                  </button>`
                : ""
            }
            ${
              canUseWeChatActions
                ? `<button type="button" data-refresh-friend-messages ${state.syncingWeChatContactUsername ? "disabled" : ""}>
                    刷新聊天记录
                  </button>
                  <button type="button" data-export-friend-chat ${state.buildingSourcePackageContactUsername ? "disabled" : ""}>
                    导出微信聊天记录
                  </button>
                  <button type="button" data-redistill-friend ${state.distillingFriendContactUsername || hasActiveDistillation ? "disabled" : ""}>
                    重新蒸馏
                  </button>`
                : ""
            }
            ${
              hasActiveDistillation
                ? `<button type="button" data-cancel-friend-distillation ${isCancellingDistillation ? "disabled" : ""}>
                    ${isCancellingDistillation ? "取消中" : "取消蒸馏"}
                  </button>`
                : ""
            }
            ${
              canExportSkill
                ? `<button type="button" data-export-generated-persona-id="${escapeHtml(persona.id)}" ${state.isExportingPersonaId ? "disabled" : ""}>
                    导出蒸馏 Skill
                  </button>`
                : ""
            }
            <button type="button" data-hide-persona-id="${escapeHtml(persona.id)}" ${isHiding ? "disabled" : ""}>
              ${isHiding ? "隐藏中" : "隐藏好友"}
            </button>
          </section>
        </div>
      </aside>
    </div>
  `;
}

function renderDialogStatus(message: string | null, error: string | null): string {
  return `
    ${message ? `<div class="connector-notice" role="status"><p>${escapeHtml(message)}</p></div>` : ""}
    ${error ? `<div class="connector-alerts" role="alert"><p>${escapeHtml(error)}</p></div>` : ""}
  `;
}

function bindRailButtons(): void {
  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-app-view]"
  )) {
    button.addEventListener("click", () => {
      const view = button.dataset.appView;

      if (isAppView(view)) {
        state.activeView = view;
        state.settingsMessage = null;
        state.settingsError = null;
        state.analysisMessage = null;
        state.analysisError = null;
        render();

        if (view === "analysis") {
          void ensureWeChatContactAvatars("analysis");
        }
      }
    });
  }
}

function bindFriendButtons(): void {
  for (const row of appElement.querySelectorAll<HTMLElement>(
    "[data-friend-row-id]"
  )) {
    row.addEventListener("click", () => {
      const personaId = row.dataset.friendRowId;

      if (personaId) {
        void openPersona(personaId);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    ".friend-open-button[data-friend-id]"
  )) {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const personaId = button.dataset.friendId;

      if (personaId) {
        void openPersona(personaId);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-hide-persona-id]"
  )) {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const personaId = button.dataset.hidePersonaId;

      if (personaId) {
        void hideFriendFromChatList(personaId);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-export-generated-persona-id]"
  )) {
    button.addEventListener("click", () => {
      const personaId = button.dataset.exportGeneratedPersonaId;

      if (personaId) {
        void exportGeneratedPersonaSkill(personaId);
      }
    });
  }
}

function bindSearchInput(): void {
  const input = appElement.querySelector<HTMLInputElement>(".search-box input");

  if (!input) {
    return;
  }

  input.addEventListener("input", () => {
    state.searchQuery = input.value;
    refreshFriendListSearchResults();
  });
}

function refreshFriendListSearchResults(): void {
  const list = appElement.querySelector<HTMLElement>(".friend-list");

  if (!list) {
    return;
  }

  list.innerHTML = renderFriendList();
  bindFriendButtons();
}

function refreshAddFriendSearchResults(): void {
  const list = appElement.querySelector<HTMLElement>(".add-contact-list");
  const confirmButton = appElement.querySelector<HTMLButtonElement>(
    "[data-confirm-add-wechat-friend]"
  );

  if (!list || !confirmButton) {
    return;
  }

  const contacts = getFilteredAddFriendContacts();

  if (
    state.addFriendSelectedUsername &&
    !contacts.some((contact) => contact.username === state.addFriendSelectedUsername)
  ) {
    state.addFriendSelectedUsername = null;
  }

  const selectedContact = getSelectedAddFriendContact(contacts);
  list.innerHTML = renderAddContactList(contacts);
  confirmButton.outerHTML = renderAddFriendConfirmButton(selectedContact);
  bindAddFriendContactControls();
}

function refreshAddFriendConfirmButton(): void {
  const confirmButton = appElement.querySelector<HTMLButtonElement>(
    "[data-confirm-add-wechat-friend]"
  );

  if (!confirmButton) {
    return;
  }

  confirmButton.outerHTML = renderAddFriendConfirmButton(
    getSelectedAddFriendContact()
  );
  bindAddFriendContactControls();
}

function bindDialogControls(): void {
  appElement
    .querySelector<HTMLButtonElement>("[data-open-add-friend]")
    ?.addEventListener("click", () => {
      state.activeDialog = "add-friend";
      state.addFriendMessage = null;
      state.addFriendError = null;
      render();
      void ensureWeChatContactAvatars("add-friend");
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-open-friend-menu]")
    ?.addEventListener("click", () => {
      openFriendMenuDialog();
    });

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-close-dialog]"
  )) {
    button.addEventListener("click", () => {
      state.activeDialog = null;
      state.chatRecordReferenceConversationId = null;
      state.addFriendError = null;
      state.friendMenuError = null;
      render();
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-chat-record-reference-tab]"
  )) {
    button.addEventListener("click", () => {
      const tab = button.dataset.chatRecordReferenceTab;

      if (tab === "friends" || tab === "groups" || tab === "selected") {
        state.chatRecordReferenceTab = tab;
        render();
      }
    });
  }

  appElement
    .querySelector<HTMLInputElement>("[data-chat-record-reference-query]")
    ?.addEventListener("input", (event) => {
      state.chatRecordReferenceQuery = (event.target as HTMLInputElement).value;
      refreshChatRecordReferenceTargetList();
    });

  bindChatRecordReferenceCheckboxes();

  appElement
    .querySelector<HTMLButtonElement>(
      "[data-sync-chat-record-reference-targets]"
    )
    ?.addEventListener("click", () => {
      void syncSelectedChatRecordReferenceTargets();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-confirm-chat-record-references]")
    ?.addEventListener("click", () => {
      confirmChatRecordReferences();
    });

  appElement
    .querySelector<HTMLInputElement>("[data-add-friend-query]")
    ?.addEventListener("input", (event) => {
      state.addFriendQuery = (event.target as HTMLInputElement).value;
      refreshAddFriendSearchResults();
    });

  for (const input of appElement.querySelectorAll<HTMLInputElement>(
    "[data-add-friend-distillation-kind]"
  )) {
    input.addEventListener("change", () => {
      if (isDistillationKind(input.value)) {
        state.addFriendDistillationKind = input.value;
        for (const option of appElement.querySelectorAll<HTMLElement>(
          ".distillation-kind-option"
        )) {
          const optionInput = option.querySelector<HTMLInputElement>(
            "[data-add-friend-distillation-kind]"
          );
          option.classList.toggle(
            "is-selected",
            optionInput?.value === state.addFriendDistillationKind
          );
        }
        refreshAddFriendConfirmButton();
      }
    });
  }

  bindAddFriendContactControls();

  appElement
    .querySelector<HTMLButtonElement>("[data-import-persona-skill]")
    ?.addEventListener("click", () => {
      void importPersonaSkill();
    });

  const remarkInput = appElement.querySelector<HTMLInputElement>(
    "[data-friend-remark-input]"
  );
  remarkInput?.addEventListener("input", () => {
    state.friendProfileRemarkDraft = remarkInput.value;
    scheduleActiveFriendProfileSave();
  });
  remarkInput?.addEventListener("blur", () => {
    if (friendProfileSaveTimer) {
      void saveActiveFriendProfile();
    }
  });

  appElement
    .querySelector<HTMLInputElement>("[data-friend-avatar-file]")
    ?.addEventListener("change", (event) => {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];

      if (file) {
        void updateActiveFriendAvatar(file);
      }

      input.value = "";
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-clear-friend-avatar]")
    ?.addEventListener("click", () => {
      state.friendProfileAvatarDataUrlDraft = null;
      void saveActiveFriendProfile({ renderAfterLocalUpdate: true });
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-set-conversation-pinned]")
    ?.addEventListener("click", (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      void setActiveConversationPinned(
        button.dataset.setConversationPinned === "true"
      );
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-refresh-friend-messages]")
    ?.addEventListener("click", () => {
      void refreshActiveFriendMessages();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-export-friend-chat]")
    ?.addEventListener("click", () => {
      void exportActiveFriendChat();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-redistill-friend]")
    ?.addEventListener("click", () => {
      void redistillActiveFriend();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-cancel-friend-distillation]")
    ?.addEventListener("click", () => {
      void cancelActiveFriendDistillation();
    });
}

function bindAddFriendContactControls(): void {
  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-add-contact-username]"
  )) {
    button.addEventListener("click", () => {
      state.addFriendSelectedUsername = button.dataset.addContactUsername ?? null;
      refreshAddFriendSearchResults();
    });
  }

  appElement
    .querySelector<HTMLButtonElement>("[data-confirm-add-wechat-friend]")
    ?.addEventListener("click", () => {
      void addSelectedWeChatFriend();
    });
}

function refreshChatRecordReferenceTargetList(): void {
  const targets = getFilteredChatRecordReferenceTargets();
  const list = appElement.querySelector<HTMLElement>(
    ".chat-record-reference-list"
  );
  const total = appElement.querySelector<HTMLElement>(
    "[data-chat-record-reference-total]"
  );

  if (list) {
    list.innerHTML =
      targets.length > 0
        ? targets.map(renderChatRecordReferenceRow).join("")
        : `<div class="empty-list-note">没有可引用的缓存聊天记录</div>`;
    bindChatRecordReferenceCheckboxes();
  }

  if (total) {
    total.textContent = `共 ${targets.length} 个对象`;
  }
}

function bindChatRecordReferenceCheckboxes(): void {
  for (const checkbox of appElement.querySelectorAll<HTMLInputElement>(
    "[data-chat-record-reference-username]"
  )) {
    checkbox.addEventListener("change", () => {
      const username = checkbox.dataset.chatRecordReferenceUsername;

      if (!username) {
        return;
      }

      if (checkbox.checked) {
        state.chatRecordReferenceDraftUsernames.add(username);
      } else {
        state.chatRecordReferenceDraftUsernames.delete(username);
      }

      render();
    });
  }
}

function bindSettingsControls(): void {
  for (const input of appElement.querySelectorAll<HTMLInputElement>(
    'input[name="selected-runtime"]'
  )) {
    input.addEventListener("change", () => {
      if (isRuntimeKind(input.value)) {
        getSettingsDraft().selectedRuntime = input.value;
        state.settingsMessage = null;
        state.settingsError = null;
        render();
      }
    });
  }

  for (const input of appElement.querySelectorAll<HTMLInputElement>(
    "[data-runtime-command]"
  )) {
    input.addEventListener("input", () => {
      const runtime = input.dataset.runtimeCommand;

      if (isRuntimeKind(runtime)) {
        getSettingsDraft().runtimes[runtime].command = input.value;
        state.settingsMessage = null;
        state.settingsError = null;
      }
    });
  }

  const weChatPathInput = appElement.querySelector<HTMLInputElement>(
    "[data-wechat-executable-path]"
  );
  weChatPathInput?.addEventListener("input", () => {
    getSettingsDraft().weChat.executablePath = weChatPathInput.value;
    state.settingsMessage = null;
    state.settingsError = null;
  });

  appElement
    .querySelector<HTMLButtonElement>("[data-settings-save]")
    ?.addEventListener("click", () => {
      void saveSettingsFromDraft();
    });

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-test-runtime]"
  )) {
    button.addEventListener("click", () => {
      const runtime = button.dataset.testRuntime;

      if (isRuntimeKind(runtime)) {
        void testRuntimeConnection(runtime);
      }
    });
  }

  appElement
    .querySelector<HTMLButtonElement>("[data-test-wechat]")
    ?.addEventListener("click", () => {
      void testWeChatConnection();
    });

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-restore-persona-id]"
  )) {
    button.addEventListener("click", () => {
      const personaId = button.dataset.restorePersonaId;

      if (personaId) {
        void restoreFriendToChatList(personaId);
      }
    });
  }
}

function bindAnalysisControls(): void {
  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-analysis-workspace-tab]"
  )) {
    button.addEventListener("click", () => {
      const tab = button.dataset.analysisWorkspaceTab;
      const definition = ANALYSIS_WORKSPACE_TABS.find((item) => item.id === tab);

      if (!definition) {
        return;
      }

      state.analysisWorkspaceTab = definition.id;
      state.analysisError = null;
      render();
    });
  }

  const analysisQueryInput = appElement.querySelector<HTMLInputElement>(
    "[data-analysis-query]"
  );

  analysisQueryInput?.addEventListener("focus", () => {
    void ensureWeChatContactAvatars("analysis");
  });
  analysisQueryInput?.addEventListener("input", (event) => {
    state.analysisQuery = (event.target as HTMLInputElement).value;
    refreshAnalysisTargetSearchResults();
    void ensureWeChatContactAvatars("analysis");
  });

  bindAnalysisTargetCheckboxes();

  for (const input of appElement.querySelectorAll<HTMLInputElement>(
    "[data-analysis-skill-id]"
  )) {
    input.addEventListener("change", () => {
      state.selectedAnalysisSkillId =
        input.value.trim().length > 0 ? input.value : null;
      state.analysisError = null;
      render();
    });
  }

  appElement
    .querySelector<HTMLTextAreaElement>("[data-analysis-instruction]")
    ?.addEventListener("input", (event) => {
      state.analysisInstructionDraft = (event.target as HTMLTextAreaElement).value;
      state.analysisError = null;
      refreshAnalysisComposerControls();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-start-analysis]")
    ?.addEventListener("click", () => {
      void startChatAnalysis();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-sync-analysis-targets]")
    ?.addEventListener("click", () => {
      void syncSelectedAnalysisTargets();
    });

  appElement
    .querySelector<HTMLButtonElement>("[data-import-analysis-skill]")
    ?.addEventListener("click", () => {
      void importAnalysisSkill();
    });

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-delete-analysis-skill-id]"
  )) {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const skillId = button.dataset.deleteAnalysisSkillId;

      if (skillId) {
        void deleteAnalysisSkill(skillId);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-analysis-run-id]"
  )) {
    button.addEventListener("click", () => {
      const runId = button.dataset.analysisRunId;

      if (!runId) {
        return;
      }

      const selection = selectAnalysisHistoryRun(runId);
      state.analysisWorkspaceTab = selection.tab;
      state.selectedAnalysisRunId = selection.selectedRunId;
      render();
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-cancel-analysis-run-id]"
  )) {
    button.addEventListener("click", () => {
      const runId = button.dataset.cancelAnalysisRunId;

      if (runId) {
        void cancelChatAnalysis(runId);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-delete-analysis-run-id]"
  )) {
    button.addEventListener("click", () => {
      const runId = button.dataset.deleteAnalysisRunId;

      if (runId) {
        void deleteAnalysisRun(runId);
      }
    });
  }
}

function refreshAnalysisComposerControls(): void {
  const count = appElement.querySelector<HTMLElement>(
    ".analysis-instruction-count"
  );
  const startButton = appElement.querySelector<HTMLButtonElement>(
    "[data-start-analysis]"
  );

  if (count) {
    count.textContent = `${state.analysisInstructionDraft.length} / 1000`;
  }

  if (startButton) {
    startButton.disabled = !canStartAnalysis();
  }
}

function refreshAnalysisTargetSearchResults(): void {
  const list = appElement.querySelector<HTMLElement>(".analysis-target-list");

  if (!list) {
    return;
  }

  list.innerHTML = renderAnalysisTargetList();
  bindAnalysisTargetCheckboxes();
}

function bindAnalysisTargetCheckboxes(): void {
  for (const checkbox of appElement.querySelectorAll<HTMLInputElement>(
    "[data-analysis-target-username]"
  )) {
    checkbox.addEventListener("change", () => {
      const username = checkbox.dataset.analysisTargetUsername;

      if (!username) {
        return;
      }

      if (checkbox.checked) {
        state.selectedAnalysisTargetUsernames.add(username);
      } else {
        state.selectedAnalysisTargetUsernames.delete(username);
      }

      state.analysisError = null;
      render();
    });
  }
}

function bindWeChatButtons(): void {
  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-wechat-action]"
  )) {
    button.addEventListener("click", () => {
      const action = button.dataset.wechatAction;

      if (
        action === "check" ||
        action === "initialize" ||
        action === "contacts" ||
        action === "manual-import-file" ||
        action === "manual-import-directory"
      ) {
        void runWeChatAction(action);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-wechat-message-username]"
  )) {
    button.addEventListener("click", () => {
      const username = button.dataset.wechatMessageUsername;

      if (username) {
        void syncWeChatMessages(username);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-source-package-username]"
  )) {
    button.addEventListener("click", () => {
      const username = button.dataset.sourcePackageUsername;

      if (username) {
        void createSourceMaterialPackage(username);
      }
    });
  }

  for (const button of appElement.querySelectorAll<HTMLButtonElement>(
    "[data-distill-friend-username]"
  )) {
    button.addEventListener("click", () => {
      const username = button.dataset.distillFriendUsername;

      if (username) {
        void distillFriendPersona(username);
      }
    });
  }

  for (const checkbox of appElement.querySelectorAll<HTMLInputElement>(
    "[data-wechat-contact-select-username]"
  )) {
    checkbox.addEventListener("change", () => {
      const username = checkbox.dataset.wechatContactSelectUsername;

      if (!username) {
        return;
      }

      if (checkbox.checked) {
        state.selectedWeChatContactUsernames.add(username);
      } else {
        state.selectedWeChatContactUsernames.delete(username);
      }

      render();
    });
  }

  const batchButton = appElement.querySelector<HTMLButtonElement>(
    "[data-batch-distill-selected]"
  );
  batchButton?.addEventListener("click", () => {
    void enqueueSelectedFriendDistillations();
  });
}

function bindComposerForm(): void {
  const form = appElement.querySelector<HTMLFormElement>(".composer");

  if (!form) {
    return;
  }

  const conversationId = form.dataset.conversationId;
  const textarea = form.querySelector<HTMLTextAreaElement>("textarea");
  const submitButton = form.querySelector<HTMLButtonElement>(".composer-send-button");
  const syncDraftState = (): void => {
    if (conversationId && textarea) {
      state.composerDraftByConversationId[conversationId] = textarea.value;
    }
  };
  const syncSelectionState = (): void => {
    if (!conversationId || !textarea) {
      return;
    }

    state.composerSelectionByConversationId[conversationId] = {
      start: textarea.selectionStart ?? textarea.value.length,
      end: textarea.selectionEnd ?? textarea.value.length
    };
  };
  const syncSubmitState = (): void => {
    const hasDraft = Boolean(textarea?.value.trim()) || Boolean(
      conversationId &&
        (state.pendingAttachmentsByConversationId[conversationId]?.length ?? 0) > 0
    );
    form.classList.toggle("has-draft", hasDraft);

    if (textarea && submitButton && !textarea.disabled) {
      submitButton.disabled = !hasDraft;
    }
  };
  const syncComposerState = (): void => {
    syncDraftState();
    syncSelectionState();
    syncSubmitState();
  };

  textarea?.addEventListener("input", syncComposerState);
  textarea?.addEventListener("keydown", (event) => {
    syncSelectionState();

    if (!shouldSubmitComposerKey(event)) {
      return;
    }

    event.preventDefault();

    if (!textarea.disabled && !submitButton?.disabled) {
      void sendActiveMessage(form);
    }
  });
  textarea?.addEventListener("click", syncSelectionState);
  textarea?.addEventListener("keyup", syncSelectionState);
  textarea?.addEventListener("select", syncSelectionState);
  syncSubmitState();

  const emojiToggleButton = form.querySelector<HTMLButtonElement>(
    "[data-toggle-emoji-picker]"
  );

  emojiToggleButton?.addEventListener("mousedown", syncSelectionState);
  emojiToggleButton?.addEventListener("click", (event) => {
    event.stopPropagation();

    if (!conversationId) {
      return;
    }

    state.emojiPickerConversationId =
      state.emojiPickerConversationId === conversationId ? null : conversationId;
    state.focusComposerAfterRender = true;
    render();
  });

  form.querySelectorAll<HTMLButtonElement>("[data-emoji-value]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      insertEmojiAtCursor(button.dataset.emojiValue ?? "");
    });
  });

  form
    .querySelector<HTMLButtonElement>("[data-open-chat-record-reference]")
    ?.addEventListener("click", () => {
      if (conversationId) {
        openChatRecordReferenceDialog(conversationId);
      }
    });

  form
    .querySelectorAll<HTMLButtonElement>(
      "[data-remove-chat-record-reference]"
    )
    .forEach((button) => {
      button.addEventListener("click", () => {
        if (!conversationId) {
          return;
        }

        removeChatRecordReference(
          conversationId,
          button.dataset.removeChatRecordReference ?? ""
        );
      });
    });

  form
    .querySelector<HTMLButtonElement>("[data-capture-chat-screenshot]")
    ?.addEventListener("click", () => {
      if (!conversationId) {
        return;
      }

      void captureChatScreenshot(conversationId);
    });

  form
    .querySelector<HTMLButtonElement>("[data-add-chat-attachment]")
    ?.addEventListener("click", () => {
      if (!conversationId) {
        return;
      }

      void selectChatAttachments(conversationId);
    });

  form
    .querySelectorAll<HTMLButtonElement>("[data-remove-chat-attachment]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        if (!conversationId) {
          return;
        }

        removePendingAttachment(
          conversationId,
          button.dataset.removeChatAttachment ?? ""
        );
      });
    });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void sendActiveMessage(form);
  });
}

function handleDocumentClick(event: MouseEvent): void {
  if (!state.emojiPickerConversationId) {
    return;
  }

  const target = event.target;

  if (!(target instanceof Element)) {
    return;
  }

  if (target.closest(".emoji-picker") || target.closest("[data-toggle-emoji-picker]")) {
    return;
  }

  state.emojiPickerConversationId = null;
  render();
}

function handleDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== "Escape" || !state.emojiPickerConversationId) {
    return;
  }

  state.emojiPickerConversationId = null;
  state.focusComposerAfterRender = true;
  render();
}

function insertEmojiAtCursor(emoji: string): void {
  if (!emoji || !state.activeRoute) {
    return;
  }

  const conversationId = state.activeRoute.conversation.id;
  const textarea = appElement.querySelector<HTMLTextAreaElement>(".composer textarea");

  if (!textarea || textarea.disabled) {
    return;
  }

  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const nextValue = `${textarea.value.slice(0, start)}${emoji}${textarea.value.slice(end)}`;
  const nextCursor = start + emoji.length;

  textarea.value = nextValue;
  state.composerDraftByConversationId[conversationId] = nextValue;
  state.composerSelectionByConversationId[conversationId] = {
    start: nextCursor,
    end: nextCursor
  };
  textarea.focus();
  textarea.setSelectionRange(nextCursor, nextCursor);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function openChatRecordReferenceDialog(conversationId: string): void {
  state.chatRecordReferenceConversationId = conversationId;
  state.chatRecordReferenceDraftUsernames = new Set(
    state.referencedChatRecordUsernamesByConversationId[conversationId] ?? []
  );
  state.chatRecordReferenceTab = "friends";
  state.chatRecordReferenceQuery = "";
  state.chatRecordReferenceMessage = null;
  state.chatRecordReferenceError = null;
  state.activeDialog = "chat-record-reference";
  render();
  void ensureWeChatContactAvatars("chat-reference");
}

async function syncSelectedChatRecordReferenceTargets(): Promise<void> {
  if (!state.bootstrap || !canSyncSelectedChatRecordReferenceTargets()) {
    return;
  }

  const targets = getSelectedChatRecordReferenceTargets();
  state.syncingChatRecordReferenceTargets = true;
  state.chatRecordReferenceMessage = `正在同步 ${targets.length} 个对象的聊天记录`;
  state.chatRecordReferenceError = null;
  render();

  try {
    const failures = await syncWeChatMessageTargets(targets);

    if (failures.length > 0) {
      state.chatRecordReferenceMessage =
        failures.length < targets.length ? "部分聊天记录已同步" : null;
      state.chatRecordReferenceError = failures.join("；");
    } else {
      state.chatRecordReferenceMessage = `已同步 ${targets.length} 个对象的聊天记录`;
    }
  } finally {
    state.syncingChatRecordReferenceTargets = false;
    render();
  }
}

function confirmChatRecordReferences(): void {
  const conversationId = state.chatRecordReferenceConversationId;

  if (!conversationId) {
    throw new Error("Chat-record reference dialog has no conversation.");
  }

  const usernames = [...state.chatRecordReferenceDraftUsernames];

  if (usernames.length > 0) {
    state.referencedChatRecordUsernamesByConversationId[conversationId] =
      usernames;
  } else {
    delete state.referencedChatRecordUsernamesByConversationId[conversationId];
  }

  state.chatRecordReferenceConversationId = null;
  state.activeDialog = null;
  state.focusComposerAfterRender = true;
  render();
}

function removeChatRecordReference(
  conversationId: string,
  username: string
): void {
  const usernames =
    state.referencedChatRecordUsernamesByConversationId[conversationId] ?? [];
  const nextUsernames = usernames.filter((candidate) => candidate !== username);

  if (nextUsernames.length > 0) {
    state.referencedChatRecordUsernamesByConversationId[conversationId] =
      nextUsernames;
  } else {
    delete state.referencedChatRecordUsernamesByConversationId[conversationId];
  }

  state.focusComposerAfterRender = true;
  render();
}

async function selectChatAttachments(conversationId: string): Promise<void> {
  state.selectingAttachmentConversationId = conversationId;
  delete state.chatErrorByConversationId[conversationId];
  render();

  try {
    const result = await window.mindMirror.selectChatAttachments();

    if (result.attachments.length > 0) {
      state.pendingAttachmentsByConversationId[conversationId] = mergeAttachments(
        state.pendingAttachmentsByConversationId[conversationId] ?? [],
        result.attachments
      );
    }
  } catch (error) {
    state.chatErrorByConversationId[conversationId] = getErrorMessage(error);
  } finally {
    state.selectingAttachmentConversationId = null;
    state.focusComposerAfterRender = true;
    render();
  }
}

function removePendingAttachment(conversationId: string, attachmentId: string): void {
  const attachments = state.pendingAttachmentsByConversationId[conversationId] ?? [];
  const nextAttachments = attachments.filter(
    (attachment) => attachment.id !== attachmentId
  );

  if (nextAttachments.length > 0) {
    state.pendingAttachmentsByConversationId[conversationId] = nextAttachments;
  } else {
    delete state.pendingAttachmentsByConversationId[conversationId];
  }

  state.focusComposerAfterRender = true;
  render();
}

function mergeAttachments(
  existing: ChatAttachment[],
  incoming: ChatAttachment[]
): ChatAttachment[] {
  const byPath = new Map(existing.map((attachment) => [attachment.path, attachment]));

  for (const attachment of incoming) {
    byPath.set(attachment.path, attachment);
  }

  return [...byPath.values()];
}

async function runWeChatAction(
  action: NonNullable<RendererState["weChatAction"]>
): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.weChatAction = action;
  state.weChatContactAvatarEnsureKey = null;
  state.weChatError = null;
  state.manualImportMessage = null;

  if (isManualImportAction(action)) {
    state.manualImportMessage =
      action === "manual-import-directory" ? "正在导入目录..." : "正在导入文件...";
  } else {
    if (action === "initialize") {
      markWeChatStepRunning("contacts", "验证联系人缓存");
    }

    markWeChatStepRunning(
      action === "check"
        ? "availability"
        : action === "initialize"
          ? "initialization"
          : "contacts",
      action === "check"
        ? "检测 wx-cli"
        : action === "initialize"
          ? "初始化 wx-cli"
          : "更新联系人"
    );
  }
  render();

  try {
    if (isManualImportAction(action)) {
      const result = await window.mindMirror.importWeChatManualExport({
        sourceKind: action === "manual-import-directory" ? "directory" : "file"
      });

      applyWeChatSnapshot(result.weChat);

      if (result.import.status === "cancelled") {
        state.manualImportMessage = null;
        return;
      }

      if (result.import.ok) {
        state.manualImportMessage = result.import.message;
      } else {
        state.weChatError = result.import.message;
      }

      return;
    }

    const snapshot =
      action === "check"
        ? await window.mindMirror.checkWeChatConnector()
        : action === "initialize"
          ? await window.mindMirror.initializeWeChatConnector()
          : await window.mindMirror.syncWeChatContacts();
    applyWeChatSnapshot(snapshot);
  } catch (error) {
    state.weChatError = getErrorMessage(error);
  } finally {
    state.weChatAction = null;
    render();
  }
}

async function ensureWeChatContactAvatars(
  reason: "add-friend" | "analysis" | "chat-reference"
): Promise<void> {
  const missingAvatarUsernames = getMissingWeChatAvatarUsernames();

  if (
    missingAvatarUsernames.length === 0 ||
    state.ensuringWeChatContactAvatars
  ) {
    return;
  }

  const ensureKey = missingAvatarUsernames.join("\n");

  if (
    state.weChatAction !== null ||
    state.weChatContactAvatarEnsureKey === ensureKey
  ) {
    return;
  }

  state.weChatContactAvatarEnsureKey = ensureKey;
  state.ensuringWeChatContactAvatars = true;
  let shouldRender = false;

  try {
    const snapshot = await window.mindMirror.syncWeChatContacts();
    applyWeChatSnapshot(snapshot);
  } catch (error) {
    const message = `微信头像同步失败：${getErrorMessage(error)}`;
    console.warn(`[wechat-avatar-sync] ${message}`);

    if (reason === "add-friend" && state.activeDialog === "add-friend") {
      state.addFriendError = message;
      shouldRender = true;
    } else if (reason === "analysis" && state.activeView === "analysis") {
      state.analysisError = message;
      shouldRender = true;
    }
  } finally {
    state.ensuringWeChatContactAvatars = false;

    if (shouldRender) {
      render();
    } else {
      refreshWeChatContactSearchSurfaces();
    }
  }
}

function getMissingWeChatAvatarUsernames(): string[] {
  const contacts = state.bootstrap?.weChat.contacts ?? [];

  return contacts
    .filter((contact) => !contact.avatarUrl && isUsableWeChatSearchItem(contact))
    .map((contact) => contact.username)
    .sort((left, right) => left.localeCompare(right));
}

function refreshWeChatContactSearchSurfaces(): void {
  if (state.activeDialog === "add-friend") {
    refreshAddFriendSearchResults();
  }

  if (state.activeView === "analysis") {
    refreshAnalysisTargetSearchResults();
  }

  if (state.activeDialog === "chat-record-reference") {
    refreshChatRecordReferenceTargetList();
  }
}

async function captureChatScreenshot(conversationId: string): Promise<void> {
  state.capturingScreenshotConversationId = conversationId;
  delete state.chatErrorByConversationId[conversationId];
  render();

  try {
    const result = await window.mindMirror.captureChatScreenshot();

    if (result.attachments.length > 0) {
      state.pendingAttachmentsByConversationId[conversationId] = mergeAttachments(
        state.pendingAttachmentsByConversationId[conversationId] ?? [],
        result.attachments
      );
    }
  } catch (error) {
    state.chatErrorByConversationId[conversationId] = getErrorMessage(error);
  } finally {
    state.capturingScreenshotConversationId = null;
    state.focusComposerAfterRender = true;
    render();
  }
}

async function refreshRuntimeStatus(): Promise<void> {
  const runtimeStatuses = await window.mindMirror
    .getRuntimeStatus()
    .catch(makeUnavailableRuntimeStatuses);
  state.runtimeStatuses = reconcileRuntimeStatuses(
    state.runtimeStatuses,
    Array.isArray(runtimeStatuses)
      ? runtimeStatuses
      : makeUnavailableRuntimeStatuses("No runtime status returned.")
  );
  render();
}

async function saveSettingsFromDraft(): Promise<AppSettings | null> {
  if (!state.bootstrap) {
    return null;
  }

  const draft = getSettingsDraft();
  state.settingsSaving = true;
  state.settingsError = null;
  render();

  try {
    const settings = await window.mindMirror.saveAppSettings({
      selectedRuntime: draft.selectedRuntime,
      runtimes: {
        codex: {
          command: draft.runtimes.codex.command
        },
        "claude-code": {
          command: draft.runtimes["claude-code"].command
        }
      },
      weChat: {
        executablePath: draft.weChat.executablePath
      }
    });
    state.bootstrap.settings = settings;
    state.settingsDraft = cloneSettings(settings);
    state.selectedRuntime = settings.selectedRuntime;
    state.weChatContactAvatarEnsureKey = null;
    state.settingsMessage = "设置已保存";
    return settings;
  } catch (error) {
    state.settingsError = getErrorMessage(error);
    return null;
  } finally {
    state.settingsSaving = false;
    render();
  }
}

async function testRuntimeConnection(runtime: RuntimeKind): Promise<void> {
  const saved = await saveSettingsFromDraft();

  if (!saved) {
    return;
  }

  state.testingRuntime = runtime;
  state.settingsError = null;
  state.settingsMessage = `正在测试 ${getRuntimeLabel(runtime)}...`;
  render();

  try {
    const status = await window.mindMirror.testRuntimeConnection(runtime);
    state.runtimeStatuses = reconcileRuntimeStatuses(
      state.runtimeStatuses,
      [status]
    );
    state.settingsMessage = status.available
      ? `${getRuntimeLabel(runtime)} 连接成功`
      : `${getRuntimeLabel(runtime)} 连接失败`;
  } catch (error) {
    state.settingsError = getErrorMessage(error);
  } finally {
    state.testingRuntime = null;
    render();
  }
}

async function testWeChatConnection(): Promise<void> {
  const saved = await saveSettingsFromDraft();

  if (!saved || !state.bootstrap) {
    return;
  }

  state.testingWeChat = true;
  state.settingsError = null;
  state.settingsMessage = "正在测试 wx-cli...";
  render();

  try {
    const snapshot = await window.mindMirror.checkWeChatConnector();
    state.bootstrap.weChat = snapshot;
    state.settingsMessage =
      snapshot.connector.availability.status === "succeeded"
        ? "wx-cli 连接成功"
        : "wx-cli 连接失败";
  } catch (error) {
    state.settingsError = getErrorMessage(error);
  } finally {
    state.testingWeChat = false;
    render();
  }
}

async function importAnalysisSkill(): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.importingAnalysisSkill = true;
  state.analysisMessage = "正在导入 Analysis Skill...";
  state.analysisError = null;
  render();

  try {
    const result = await window.mindMirror.importAnalysisSkill();
    state.bootstrap.analysisSkills = result.skills;
    state.selectedAnalysisSkillId = result.skill.id;
    state.analysisMessage = `已导入 ${result.skill.displayName}`;
  } catch (error) {
    state.analysisError = getErrorMessage(error);
  } finally {
    state.importingAnalysisSkill = false;
    render();
  }
}

async function deleteAnalysisSkill(skillId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.deletingAnalysisSkillId = skillId;
  state.analysisMessage = null;
  state.analysisError = null;
  render();

  try {
    const result = await window.mindMirror.deleteAnalysisSkill(skillId);
    state.bootstrap.analysisSkills = result.skills;

    if (state.selectedAnalysisSkillId === result.deletedSkillId) {
      state.selectedAnalysisSkillId = result.skills[0]?.id ?? null;
    }

    state.analysisMessage = "分析类型已删除";
  } catch (error) {
    state.analysisError = getErrorMessage(error);
  } finally {
    state.deletingAnalysisSkillId = null;
    render();
  }
}

async function startChatAnalysis(): Promise<void> {
  if (!state.bootstrap || !canStartAnalysis()) {
    return;
  }

  const targetUsernames = [...state.selectedAnalysisTargetUsernames];
  state.startingAnalysis = true;
  state.analysisMessage = "已提交分析任务";
  state.analysisError = null;
  render();

  try {
    const run = await window.mindMirror.startChatAnalysis({
      runtime: state.selectedRuntime,
      targetUsernames,
      analysisSkillId: state.selectedAnalysisSkillId,
      freeInstruction: state.analysisInstructionDraft
    });
    state.bootstrap.analysisRuns = mergeAnalysisRuns(
      state.bootstrap.analysisRuns,
      [run]
    );
    state.selectedAnalysisRunId = run.id;
    state.analysisMessage = "分析正在运行";
    scheduleBootstrapRefresh();
  } catch (error) {
    state.analysisError = getErrorMessage(error);
  } finally {
    state.startingAnalysis = false;
    render();
  }
}

async function cancelChatAnalysis(runId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.cancellingAnalysisRunId = runId;
  state.analysisError = null;
  render();

  try {
    const cancelled = await window.mindMirror.cancelChatAnalysis(runId);
    state.bootstrap.analysisRuns = mergeAnalysisRuns(
      state.bootstrap.analysisRuns,
      [cancelled]
    );
    state.selectedAnalysisRunId = cancelled.id;
    state.analysisMessage = "分析已取消";
  } catch (error) {
    state.analysisError = getErrorMessage(error);
  } finally {
    state.cancellingAnalysisRunId = null;
    render();
  }
}

async function deleteAnalysisRun(runId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.deletingAnalysisRunId = runId;
  state.analysisError = null;
  render();

  try {
    const result = await window.mindMirror.deleteAnalysisRun(runId);
    state.bootstrap.analysisRuns = result.runs;

    if (state.selectedAnalysisRunId === result.deletedRunId) {
      state.selectedAnalysisRunId = result.runs[0]?.id ?? null;
    }

    state.analysisMessage = "分析历史已删除";
  } catch (error) {
    state.analysisError = getErrorMessage(error);
  } finally {
    state.deletingAnalysisRunId = null;
    render();
  }
}

async function syncSelectedAnalysisTargets(): Promise<void> {
  if (!state.bootstrap || !canSyncSelectedAnalysisTargets()) {
    return;
  }

  const targets = getSelectedAnalysisTargets();
  state.syncingAnalysisTargets = true;
  state.analysisMessage = `正在同步 ${targets.length} 个对象的聊天记录`;
  state.analysisError = null;
  render();

  try {
    const failures = await syncWeChatMessageTargets(targets);

    if (failures.length > 0) {
      state.analysisMessage =
        failures.length < targets.length ? "部分聊天记录已同步" : null;
      state.analysisError = failures.join("；");
    } else {
      state.analysisMessage = `已同步 ${targets.length} 个对象的聊天记录`;
    }
  } finally {
    state.syncingAnalysisTargets = false;
    render();
  }
}

async function syncWeChatMessageTargets(
  targets: AnalysisTargetSummary[]
): Promise<string[]> {
  if (!state.bootstrap) {
    throw new Error("Cannot sync WeChat message targets before bootstrap.");
  }

  const failures: string[] = [];

  for (const target of targets) {
    try {
      const result = await window.mindMirror.syncWeChatMessages(target.username);
      state.bootstrap.weChat.connector = result.connector;

      if (result.contact) {
        state.bootstrap.weChat.contacts = upsertWeChatContact(
          state.bootstrap.weChat.contacts,
          result.contact
        );
      }
    } catch (error) {
      failures.push(`${target.displayName}: ${getErrorMessage(error)}`);
    }
  }

  return failures;
}

async function addSelectedWeChatFriend(): Promise<void> {
  if (!state.bootstrap || !state.addFriendSelectedUsername) {
    return;
  }

  const contact = state.bootstrap.weChat.contacts.find(
    (candidate) => candidate.username === state.addFriendSelectedUsername
  );

  if (!contact) {
    state.addFriendError = "没有找到这个微信好友，请先更新联系人。";
    render();
    return;
  }

  state.addingFriendContactUsername = contact.username;
  state.addFriendError = null;
  state.addFriendMessage = "正在添加好友并读取聊天记录...";
  render();

  try {
    const result = await window.mindMirror.addWeChatFriend({
      runtime: state.selectedRuntime,
      contactUsername: contact.username,
      distillationKind: state.addFriendDistillationKind
    });
    state.bootstrap = await window.mindMirror.getBootstrapState();
    state.bootstrap.weChat = result.weChat;
    state.addFriendMessage = null;
    state.activeDialog = null;
    state.addFriendSelectedUsername = null;
    state.addFriendDistillationKind = "friend";
    state.addFriendQuery = "";
    state.searchQuery = "";

    const opened = await window.mindMirror.openPersona(result.persona.id);
    applyOpenPersonaResult(opened);
    state.focusComposerAfterRender = true;

    if (isRunnableDistillation(result.distillation)) {
      scheduleBootstrapRefresh();
    }
  } catch (error) {
    state.addFriendError = getErrorMessage(error);
  } finally {
    state.addingFriendContactUsername = null;
    render();
  }
}

async function importPersonaSkill(): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.addFriendMessage = "正在导入 Persona Skill...";
  state.addFriendError = null;
  render();

  try {
    const result = await window.mindMirror.importPersonaSkill();
    state.bootstrap = await window.mindMirror.getBootstrapState();
    state.activeDialog = null;
    const opened = await window.mindMirror.openPersona(result.persona.id);
    applyOpenPersonaResult(opened);
    state.focusComposerAfterRender = true;
  } catch (error) {
    state.addFriendError = getErrorMessage(error);
  } finally {
    state.addFriendMessage = null;
    render();
  }
}

function openFriendMenuDialog(): void {
  const persona = state.activeRoute?.persona;

  if (!persona) {
    return;
  }

  const profile = getFriendProfile(persona.id);
  state.friendProfileRemarkDraft = profile?.remark ?? "";
  state.friendProfileAvatarDataUrlDraft = profile?.avatarDataUrl ?? null;
  state.friendMenuMessage = null;
  state.friendMenuError = null;
  state.activeDialog = "friend-menu";
  render();
}

function scheduleActiveFriendProfileSave(): void {
  if (friendProfileSaveTimer) {
    clearTimeout(friendProfileSaveTimer);
  }

  const persona = state.activeRoute?.persona;

  if (!persona) {
    return;
  }

  const remark = state.friendProfileRemarkDraft;
  const avatarDataUrl = state.friendProfileAvatarDataUrlDraft;
  applyFriendProfileDraftLocally(persona, remark, avatarDataUrl);
  updateFriendProfileDisplay(persona, remark, avatarDataUrl);
  friendProfileSaveTimer = setTimeout(() => {
    friendProfileSaveTimer = null;
    void saveFriendProfileDraft(persona, remark, avatarDataUrl);
  }, FRIEND_PROFILE_SAVE_DEBOUNCE_MS);
}

async function updateActiveFriendAvatar(file: File): Promise<void> {
  const avatarDataUrl = await readImageFileAsDataUrl(file);

  if (!avatarDataUrl) {
    return;
  }

  state.friendProfileAvatarDataUrlDraft = avatarDataUrl;
  await saveActiveFriendProfile({ renderAfterLocalUpdate: true });
}

async function saveActiveFriendProfile(
  options: { renderAfterLocalUpdate?: boolean } = {}
): Promise<void> {
  const persona = state.activeRoute?.persona;

  if (!state.bootstrap || !persona) {
    return;
  }

  if (friendProfileSaveTimer) {
    clearTimeout(friendProfileSaveTimer);
    friendProfileSaveTimer = null;
  }

  await saveFriendProfileDraft(
    persona,
    state.friendProfileRemarkDraft,
    state.friendProfileAvatarDataUrlDraft,
    options
  );
}

async function saveFriendProfileDraft(
  persona: PersonaSummary,
  remark: string,
  avatarDataUrl: string | null,
  options: { renderAfterLocalUpdate?: boolean } = {}
): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  const request = {
    personaId: persona.id,
    remark,
    avatarDataUrl
  };

  applyFriendProfileDraftLocally(persona, remark, avatarDataUrl);
  state.friendMenuError = null;

  if (options.renderAfterLocalUpdate) {
    render();
  }

  const saveJob = friendProfileSaveQueue.catch(() => undefined).then(async () => {
    const profile = await window.mindMirror.saveFriendProfile({
      personaId: request.personaId,
      remark: request.remark,
      avatarDataUrl: request.avatarDataUrl
    });

    upsertFriendProfile(profile);
  });
  friendProfileSaveQueue = saveJob.catch(() => undefined);

  try {
    await saveJob;
  } catch (error) {
    state.friendMenuError = getErrorMessage(error);
  } finally {
    if (state.friendMenuError) {
      render();
    }
  }
}

function applyFriendProfileDraftLocally(
  persona: PersonaSummary,
  remark: string,
  avatarDataUrl: string | null
): void {
  upsertFriendProfile({
    personaId: persona.id,
    remark: normalizeFriendProfileRemark(remark),
    avatarDataUrl,
    updatedAt: new Date().toISOString()
  });
}

function upsertFriendProfile(profile: FriendProfile): void {
  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.friendProfiles = [
    profile,
    ...state.bootstrap.friendProfiles.filter(
      (candidate) => candidate.personaId !== profile.personaId
    )
  ];
}

function normalizeFriendProfileRemark(remark: string): string | null {
  const trimmed = remark.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function updateFriendProfileDisplay(
  persona: PersonaSummary,
  remark: string,
  avatarDataUrl: string | null
): void {
  const displayName = normalizeFriendProfileRemark(remark) ?? persona.displayName;
  const activeFriendName = appElement.querySelector<HTMLElement>(
    ".friend-row.is-selected .friend-name"
  );
  const conversationTitle = appElement.querySelector<HTMLElement>(
    ".conversation-header h2"
  );
  const profileName = appElement.querySelector<HTMLElement>(
    ".friend-profile-card strong"
  );
  const profileTextAvatar = appElement.querySelector<HTMLElement>(
    ".friend-profile-card .avatar:not(.image-avatar)"
  );

  if (activeFriendName) {
    activeFriendName.textContent = displayName;
  }

  if (conversationTitle) {
    conversationTitle.textContent = displayName;
  }

  if (profileName) {
    profileName.textContent = displayName;
  }

  if (profileTextAvatar && !avatarDataUrl) {
    profileTextAvatar.textContent = getAvatarText(displayName);
  }
}

async function refreshActiveFriendMessages(): Promise<void> {
  const contact = getActiveFriendContact();

  if (!contact) {
    state.friendMenuError = "这个好友没有关联微信聊天记录。";
    render();
    return;
  }

  state.friendMenuMessage = "正在刷新聊天记录...";
  state.friendMenuError = null;
  render();
  await syncWeChatMessages(contact.username);
  state.friendMenuMessage = "聊天记录已刷新";
  render();
}

async function exportActiveFriendChat(): Promise<void> {
  const contact = getActiveFriendContact();

  if (!contact) {
    state.friendMenuError = "这个好友没有可导出的微信聊天记录。";
    render();
    return;
  }

  state.buildingSourcePackageContactUsername = contact.username;
  state.friendMenuMessage = "正在导出聊天记录...";
  state.friendMenuError = null;
  render();

  try {
    const sourcePackage = await window.mindMirror.createSourceMaterialPackage({
      contactUsername: contact.username
    });
    state.sourcePackageByContactUsername = {
      ...state.sourcePackageByContactUsername,
      [contact.username]: sourcePackage
    };
    state.friendMenuMessage = `已导出到 ${sourcePackage.directory}`;
  } catch (error) {
    state.friendMenuError = getErrorMessage(error);
  } finally {
    state.buildingSourcePackageContactUsername = null;
    render();
  }
}

async function redistillActiveFriend(): Promise<void> {
  const contact = getActiveFriendContact();

  if (!contact) {
    state.friendMenuError = "这个好友没有关联微信聊天记录。";
    render();
    return;
  }

  const activeDistillation = getLatestFriendDistillation(contact.username);
  const redistillationKind = activeDistillation?.distillationKind ?? "friend";
  if (isRunnableDistillation(activeDistillation)) {
    state.friendMenuError = "这个好友已有蒸馏任务在运行。";
    render();
    return;
  }

  state.distillingFriendContactUsername = contact.username;
  state.friendMenuMessage = "正在刷新聊天记录并创建蒸馏任务...";
  state.friendMenuError = null;
  render();

  try {
    const messages = await window.mindMirror.syncWeChatMessages(contact.username);
    state.bootstrap!.weChat.connector = messages.connector;
    if (messages.contact) {
      upsertLocalWeChatContact(messages.contact);
    }

    const result = await window.mindMirror.enqueueFriendDistillations({
      runtime: state.selectedRuntime,
      contactUsernames: [contact.username],
      distillationKind: redistillationKind
    });
    state.bootstrap!.friendDistillations = mergeFriendDistillations(
      state.bootstrap!.friendDistillations,
      result.jobs
    );
    state.friendMenuMessage = "已创建长期蒸馏任务";
    scheduleBootstrapRefresh();
  } catch (error) {
    state.friendMenuError = getErrorMessage(error);
  } finally {
    state.distillingFriendContactUsername = null;
    render();
  }
}

async function cancelActiveFriendDistillation(): Promise<void> {
  if (!state.bootstrap || !state.activeRoute) {
    return;
  }

  const distillation = getDistillationForPersona(state.activeRoute.persona.id);

  if (!isRunnableDistillation(distillation)) {
    return;
  }

  state.cancellingDistillationId = distillation.id;
  state.friendMenuMessage = "正在取消蒸馏...";
  state.friendMenuError = null;
  render();

  try {
    const cancelled = await window.mindMirror.cancelFriendDistillation(
      distillation.id
    );
    state.bootstrap.friendDistillations = mergeFriendDistillations(
      state.bootstrap.friendDistillations,
      [cancelled]
    );
    state.friendMenuMessage = "蒸馏已取消";
    scheduleBootstrapRefresh();
  } catch (error) {
    state.friendMenuError = getErrorMessage(error);
  } finally {
    state.cancellingDistillationId = null;
    render();
  }
}

function readImageFileAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      resolve(typeof reader.result === "string" ? reader.result : null);
    });
    reader.addEventListener("error", () => {
      state.friendMenuError = "头像读取失败";
      render();
      resolve(null);
    });
    reader.readAsDataURL(file);
  });
}

async function syncWeChatMessages(contactUsername: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.syncingWeChatContactUsername = contactUsername;
  state.weChatError = null;
  markWeChatStepRunning("messages", "读取聊天记录");
  render();

  try {
    const result = await window.mindMirror.syncWeChatMessages(contactUsername);
    state.bootstrap.weChat.connector = result.connector;

    if (result.contact) {
      state.bootstrap.weChat.contacts = upsertWeChatContact(
        state.bootstrap.weChat.contacts,
        result.contact
      );
    }
  } catch (error) {
    state.weChatError = getErrorMessage(error);
  } finally {
    state.syncingWeChatContactUsername = null;
    render();
  }
}

async function createSourceMaterialPackage(contactUsername: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.buildingSourcePackageContactUsername = contactUsername;
  delete state.sourcePackageErrorByContactUsername[contactUsername];
  render();

  try {
    const result = await window.mindMirror.createSourceMaterialPackage({
      contactUsername
    });
    state.sourcePackageByContactUsername = {
      ...state.sourcePackageByContactUsername,
      [contactUsername]: result
    };
  } catch (error) {
    state.sourcePackageErrorByContactUsername = {
      ...state.sourcePackageErrorByContactUsername,
      [contactUsername]: getErrorMessage(error)
    };
  } finally {
    state.buildingSourcePackageContactUsername = null;
    render();
  }
}

async function distillFriendPersona(contactUsername: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  const sourcePackage = state.sourcePackageByContactUsername[contactUsername];

  if (!sourcePackage) {
    state.sourcePackageErrorByContactUsername = {
      ...state.sourcePackageErrorByContactUsername,
      [contactUsername]: "请先生成 Source Material Package"
    };
    render();
    return;
  }

  state.distillingFriendContactUsername = contactUsername;
  render();

  try {
    await window.mindMirror.distillFriendPersona({
      runtime: state.selectedRuntime,
      sourceMaterialPackageDirectory: sourcePackage.directory,
      distillationKind: "friend"
    });
    state.bootstrap = await window.mindMirror.getBootstrapState();
  } catch (error) {
    state.sourcePackageErrorByContactUsername = {
      ...state.sourcePackageErrorByContactUsername,
      [contactUsername]: getErrorMessage(error)
    };
  } finally {
    state.distillingFriendContactUsername = null;
    render();
  }
}

async function enqueueSelectedFriendDistillations(): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  const contactUsernames = [...state.selectedWeChatContactUsernames].filter(
    (username) =>
      state.bootstrap?.weChat.contacts.some(
        (contact) => contact.username === username && !contact.isGroup
      )
  );

  if (contactUsernames.length === 0) {
    return;
  }

  state.batchDistilling = true;
  state.batchDistillationMessage = null;
  state.weChatError = null;
  render();

  try {
    const result = await window.mindMirror.enqueueFriendDistillations({
      runtime: state.selectedRuntime,
      contactUsernames,
      distillationKind: "friend"
    });
    state.bootstrap.friendDistillations = mergeFriendDistillations(
      state.bootstrap.friendDistillations,
      result.jobs
    );
    state.selectedWeChatContactUsernames.clear();
    state.batchDistillationMessage = `已创建 ${result.jobs.length} 个蒸馏任务`;
    scheduleBootstrapRefresh();
  } catch (error) {
    state.weChatError = getErrorMessage(error);
  } finally {
    state.batchDistilling = false;
    render();
  }
}

async function openPersona(personaId: string): Promise<void> {
  state.isOpeningPersonaId = personaId;
  render();

  try {
    const result = await window.mindMirror.openPersona(personaId);
    applyOpenPersonaResult(result);
    state.focusComposerAfterRender = true;
    state.error = null;
  } catch (error) {
    state.error = getErrorMessage(error);
  } finally {
    state.isOpeningPersonaId = null;
    render();
  }
}

async function hideFriendFromChatList(personaId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.isHidingPersonaId = personaId;
  render();

  try {
    const bootstrap = await window.mindMirror.hideFriendFromChatList(personaId);
    state.bootstrap = bootstrap;
    state.activeDialog = null;

    if (
      state.activeRoute?.persona.id === personaId ||
      (state.activeRoute &&
        !bootstrap.personas.some(
          (persona) => persona.id === state.activeRoute?.persona.id
        ))
    ) {
      state.activeRoute = resolveInitialChatRoute(bootstrap);
    }

    state.error = null;
  } catch (error) {
    state.error = getErrorMessage(error);
  } finally {
    state.isHidingPersonaId = null;
    render();
  }
}

async function restoreFriendToChatList(personaId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.isRestoringPersonaId = personaId;
  state.settingsMessage = null;
  state.settingsError = null;
  render();

  try {
    const bootstrap = await window.mindMirror.restoreFriendToChatList(personaId);
    state.bootstrap = bootstrap;
    state.messagesByConversationId = bootstrap.messagesByConversationId ?? {};
    state.settingsMessage = "好友已恢复到会话列表";
    state.error = null;
  } catch (error) {
    state.settingsError = getErrorMessage(error);
  } finally {
    state.isRestoringPersonaId = null;
    render();
  }
}

async function exportGeneratedPersonaSkill(personaId: string): Promise<void> {
  if (!state.bootstrap) {
    return;
  }

  state.isExportingPersonaId = personaId;
  delete state.skillExportMessageByPersonaId[personaId];
  delete state.skillExportErrorByPersonaId[personaId];
  render();

  try {
    const result = await window.mindMirror.exportGeneratedPersonaSkill(personaId);
    state.skillExportMessageByPersonaId = {
      ...state.skillExportMessageByPersonaId,
      [personaId]: `已导出到 ${result.directory}`
    };
  } catch (error) {
    state.skillExportErrorByPersonaId = {
      ...state.skillExportErrorByPersonaId,
      [personaId]: getErrorMessage(error)
    };
  } finally {
    state.isExportingPersonaId = null;
    render();
  }
}

async function sendActiveMessage(form: HTMLFormElement): Promise<void> {
  const route = state.activeRoute;
  const textarea = form.querySelector<HTMLTextAreaElement>("textarea");
  const userMessage = textarea?.value.trim() ?? "";
  const pendingAttachments = route
    ? state.pendingAttachmentsByConversationId[route.conversation.id] ?? []
    : [];
  const referencedChatRecordUsernames = route
    ? state.referencedChatRecordUsernamesByConversationId[
        route.conversation.id
      ] ?? []
    : [];

  if (!route || (userMessage.length === 0 && pendingAttachments.length === 0)) {
    return;
  }

  const context = getConversationMessages(
    state.messagesByConversationId,
    route.conversation.id
  );
  const referencedChatRecords = buildPendingReferencedChatRecords(
    referencedChatRecordUsernames
  );
  const localUserMessage = createRuntimeChatMessage(
    "user",
    userMessage,
    new Date().toISOString(),
    pendingAttachments,
    referencedChatRecords
  );
  const localAssistantMessage = createRuntimeChatMessage("assistant", "");
  const streamId = createClientId("stream");
  state.messagesByConversationId = appendConversationMessage(
    appendConversationMessage(
      state.messagesByConversationId,
      route.conversation.id,
      localUserMessage
    ),
    route.conversation.id,
    localAssistantMessage
  );
  delete state.chatErrorByConversationId[route.conversation.id];
  delete state.composerDraftByConversationId[route.conversation.id];
  delete state.composerSelectionByConversationId[route.conversation.id];
  delete state.pendingAttachmentsByConversationId[route.conversation.id];
  state.emojiPickerConversationId = null;
  state.isSendingConversationId = route.conversation.id;
  render();

  try {
    const result = await window.mindMirror.sendChatMessageStream(
      {
        ...buildSendChatMessageRequest(
          route,
          state.selectedRuntime,
          userMessage,
          context,
          pendingAttachments,
          localUserMessage.id,
          referencedChatRecordUsernames
        ),
        streamId,
        assistantMessageId: localAssistantMessage.id
      }
    );
    state.messagesByConversationId = replaceConversationMessage(
      state.messagesByConversationId,
      route.conversation.id,
      result.message
    );
    delete state.referencedChatRecordUsernamesByConversationId[
      route.conversation.id
    ];
  } catch (error) {
    state.chatErrorByConversationId[route.conversation.id] = getErrorMessage(error);
  } finally {
    state.isSendingConversationId = null;
    render();
  }
}

function handleRuntimeChatStreamEvent(payload: RuntimeChatStreamEvent): void {
  const { conversationId, assistantMessageId, event } = payload;

  if (event.type === "content") {
    state.messagesByConversationId = updateConversationMessageContent(
      state.messagesByConversationId,
      conversationId,
      assistantMessageId,
      event.content,
      event.mode
    );
    render();
    return;
  }

  if (event.type === "completed") {
    state.runtimeStatuses = markRuntimeAvailableAfterSuccess(
      state.runtimeStatuses,
      event.runtime,
      getSettingsDraft().runtimes[event.runtime].command
    );
    state.messagesByConversationId = updateConversationMessageContent(
      state.messagesByConversationId,
      conversationId,
      assistantMessageId,
      event.content,
      "replace"
    );
    render();
    return;
  }

  if (event.type === "failed") {
    state.chatErrorByConversationId[conversationId] = event.error;
    render();
  }
}

function handleAnalysisRunStreamEvent(payload: AnalysisRunStreamEvent): void {
  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.analysisRuns = mergeAnalysisRuns(
    state.bootstrap.analysisRuns,
    [payload.run]
  );

  if (!state.selectedAnalysisRunId) {
    state.selectedAnalysisRunId = payload.runId;
  }

  if (
    state.selectedAnalysisRunId === payload.runId &&
    payload.run.status === "running" &&
    payload.run.resultText?.trim()
  ) {
    state.analysisMessage = "分析正在输出";
  }

  render();
}

function applyOpenPersonaResult(result: OpenPersonaResult): void {
  state.activeRoute = routeFromOpenedPersona(result);

  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.lastOpenPersonaId = result.persona.id;
  state.bootstrap.conversations = [
    result.conversation,
    ...state.bootstrap.conversations.filter(
      (conversation) => conversation.id !== result.conversation.id
    )
  ];
}

function applyWeChatSnapshot(snapshot: WeChatConnectorSnapshot): void {
  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.weChat = snapshot;
}

function markWeChatStepRunning(
  step: "availability" | "initialization" | "contacts" | "messages",
  message: string
): void {
  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.weChat.connector = {
    ...state.bootstrap.weChat.connector,
    [step]: {
      status: "running",
      message,
      updatedAt: new Date().toISOString()
    }
  };
}

function filterFriends(
  personas: AppBootstrapState["personas"],
  query: string
): AppBootstrapState["personas"] {
  const normalizedQuery = normalizeQuery(query);

  if (!normalizedQuery) {
    return personas;
  }

  return personas.filter((persona) => {
    const profile = getFriendProfile(persona.id);
    return normalizeQuery(
      `${getFriendDisplayName(persona)} ${profile?.remark ?? ""} ${persona.displayName} ${persona.description} ${persona.sourceSlug}`
    ).includes(normalizedQuery);
  });
}

function getFriendProfile(personaId: string): FriendProfile | null {
  return (
    state.bootstrap?.friendProfiles.find(
      (profile) => profile.personaId === personaId
    ) ?? null
  );
}

function getFriendDisplayName(persona: PersonaSummary): string {
  return getFriendProfile(persona.id)?.remark ?? persona.displayName;
}

function getWeChatContact(username: string): WeChatContactSummary | null {
  return (
    state.bootstrap?.weChat.contacts.find(
      (contact) => contact.username === username
    ) ?? null
  );
}

function getDistillationForPersona(personaId: string): FriendDistillationSummary | null {
  return (
    state.bootstrap?.friendDistillations.find(
      (distillation) => distillation.personaId === personaId
    ) ?? null
  );
}

function getDistillationForContact(
  contactUsername: string
): FriendDistillationSummary | null {
  return (
    state.bootstrap?.friendDistillations.find(
      (distillation) =>
        distillation.contactUsername === contactUsername && distillation.personaId
    ) ?? null
  );
}

function getActiveFriendContact(): WeChatContactSummary | null {
  const personaId = state.activeRoute?.persona.id;
  const distillation = personaId ? getDistillationForPersona(personaId) : null;
  return distillation?.contactUsername
    ? getWeChatContact(distillation.contactUsername)
    : null;
}

function upsertLocalWeChatContact(contact: WeChatContactSummary): void {
  if (!state.bootstrap) {
    return;
  }

  state.bootstrap.weChat.contacts = [
    contact,
    ...state.bootstrap.weChat.contacts.filter(
      (candidate) => candidate.username !== contact.username
    )
  ].sort((left, right) => left.displayName.localeCompare(right.displayName));
}

function renderAvatar(
  displayName: string,
  profile: FriendProfile | null,
  fallbackAvatarUrl?: string | null,
  className = ""
): string {
  const avatarUrl = profile?.avatarDataUrl ?? fallbackAvatarUrl;
  const baseClassName = ["avatar", className].filter(Boolean).join(" ");
  const imageClassName = ["avatar", "image-avatar", className]
    .filter(Boolean)
    .join(" ");

  if (avatarUrl) {
    return `
      <span class="${imageClassName}">
        <img src="${escapeHtml(avatarUrl)}" alt="" />
      </span>
    `;
  }

  return `<span class="${baseClassName}">${escapeHtml(getAvatarText(displayName))}</span>`;
}

function formatFriendListTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function formatDateTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}

function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size <= 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"] as const;
  let value = size;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const precision = value >= 10 || unitIndex === 0 ? 0 : 1;

  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

function filterWeChatContacts(
  contacts: WeChatContactSummary[],
  query: string
): WeChatContactSummary[] {
  const normalizedQuery = normalizeQuery(query);
  const usableContacts = contacts.filter(isUsableWeChatSearchItem);

  if (!normalizedQuery) {
    return usableContacts.sort(compareWeChatSearchItems);
  }

  return usableContacts
    .filter((contact) =>
      normalizeQuery(
        `${getWeChatSearchDisplayName(contact)} ${contact.username} ${contact.searchText}`
      ).includes(normalizedQuery)
    )
    .sort(compareWeChatSearchItems);
}

function upsertWeChatContact(
  contacts: WeChatContactSummary[],
  contact: WeChatContactSummary
): WeChatContactSummary[] {
  return [
    contact,
    ...contacts.filter((candidate) => candidate.username !== contact.username)
  ].sort((left, right) => left.displayName.localeCompare(right.displayName));
}

function getAnalysisTargets(): AnalysisTargetSummary[] {
  return (state.bootstrap?.weChat.contacts ?? []).map((contact) => ({
    id: contact.id,
    username: contact.username,
    displayName: contact.displayName,
    targetType: contact.isGroup ? "group" : "friend",
    avatarUrl: contact.avatarUrl,
    source: contact.source,
    searchText: contact.searchText,
    messageCount: contact.messageCount,
    lastMessageAt: contact.lastMessageAt,
    lastMessagePreview: contact.lastMessagePreview,
    updatedAt: contact.updatedAt
  }));
}

function getSelectedAnalysisTargets(): AnalysisTargetSummary[] {
  const selectedUsernames = state.selectedAnalysisTargetUsernames;
  return getAnalysisTargets().filter((target) =>
    selectedUsernames.has(target.username)
  );
}

function getFilteredAnalysisTargets(): AnalysisTargetSummary[] {
  const normalizedQuery = normalizeQuery(state.analysisQuery);
  const targets = getAnalysisTargets().filter(isUsableWeChatSearchItem);
  const visibleTargets = filterAnalysisTargetsByTab(
    targets,
    state.analysisWorkspaceTab,
    state.selectedAnalysisTargetUsernames
  );

  if (!normalizedQuery) {
    return visibleTargets.sort(compareWeChatSearchItems);
  }

  return visibleTargets
    .filter((target) =>
      normalizeQuery(
        `${getWeChatSearchDisplayName(target)} ${target.username} ${target.searchText}`
      ).includes(normalizedQuery)
    )
    .sort(compareWeChatSearchItems);
}

async function setActiveConversationPinned(isPinned: boolean): Promise<void> {
  const personaId = state.activeRoute?.persona.id;
  const conversation = state.bootstrap?.conversations.find(
    (candidate) => candidate.personaId === personaId
  );

  if (!state.bootstrap) {
    state.error = "无法更新置顶状态：应用数据尚未加载。";
    render();
    return;
  }

  if (!conversation) {
    state.friendMenuError = `无法更新置顶状态：没有找到 Persona ${personaId ?? "unknown"} 的聊天。`;
    render();
    return;
  }

  state.pinningConversationId = conversation.id;
  state.friendMenuMessage = null;
  state.friendMenuError = null;
  render();

  try {
    const updated = await window.mindMirror.setConversationPinned(
      conversation.id,
      isPinned
    );
    state.bootstrap.conversations = state.bootstrap.conversations.map(
      (candidate) => (candidate.id === updated.id ? updated : candidate)
    );
    state.friendMenuMessage = updated.isPinned ? "聊天已置顶" : "已取消置顶";
  } catch (error) {
    state.friendMenuError = getErrorMessage(error);
  } finally {
    state.pinningConversationId = null;
    render();
  }
}

function getPersonaFallbackAvatarUrl(persona: PersonaSummary): string | null {
  return resolvePersonaFallbackAvatarUrl(
    persona.id,
    getBuiltInPersonaAvatarUrl(persona),
    state.bootstrap?.friendDistillations ?? [],
    state.bootstrap?.weChat.contacts ?? []
  );
}

function buildPendingReferencedChatRecords(
  usernames: string[]
): ReferencedChatRecords | undefined {
  if (usernames.length === 0) {
    return undefined;
  }

  const targetsByUsername = new Map(
    getAnalysisTargets().map((target) => [target.username, target] as const)
  );

  return {
    targets: usernames.map((username) => {
      const target = targetsByUsername.get(username);

      if (!target) {
        throw new Error(`Referenced chat record target not found: ${username}`);
      }

      return {
        id: target.id,
        username: target.username,
        displayName: target.displayName,
        targetType: target.targetType,
        source: target.source,
        messageCount: target.messageCount
      };
    }),
    sourcePackage: null
  };
}

function getFilteredChatRecordReferenceTargets(): AnalysisTargetSummary[] {
  const normalizedQuery = normalizeQuery(state.chatRecordReferenceQuery);
  const visibleTargets = filterAnalysisTargetsByTab(
    getAnalysisTargets().filter(isUsableWeChatSearchItem),
    state.chatRecordReferenceTab,
    state.chatRecordReferenceDraftUsernames
  );

  if (!normalizedQuery) {
    return visibleTargets.sort(compareWeChatSearchItems);
  }

  return visibleTargets
    .filter((target) =>
      normalizeQuery(
        `${getWeChatSearchDisplayName(target)} ${target.username} ${target.searchText}`
      ).includes(normalizedQuery)
    )
    .sort(compareWeChatSearchItems);
}

function getSelectedChatRecordReferenceTargets(): AnalysisTargetSummary[] {
  return getAnalysisTargets().filter((target) =>
    state.chatRecordReferenceDraftUsernames.has(target.username)
  );
}

function canSyncSelectedChatRecordReferenceTargets(): boolean {
  return (
    !state.syncingChatRecordReferenceTargets &&
    getSelectedChatRecordReferenceTargets().length > 0
  );
}

function canConfirmChatRecordReferences(): boolean {
  const targets = getSelectedChatRecordReferenceTargets();

  return (
    !state.syncingChatRecordReferenceTargets &&
    (targets.length === 0 || targets.every((target) => target.messageCount > 0))
  );
}

function renderChatRecordReferenceCacheHint(): string {
  const emptyTargets = getSelectedChatRecordReferenceTargets().filter(
    (target) => target.messageCount === 0
  );

  if (emptyTargets.length === 0) {
    return "";
  }

  return `<p class="dialog-muted">请先同步：${escapeHtml(
    emptyTargets.map((target) => target.displayName).join("、")
  )}</p>`;
}

type WeChatSearchItem = Pick<
  WeChatContactSummary,
  "displayName" | "username" | "searchText" | "avatarUrl" | "messageCount"
>;

function getWeChatSearchDisplayName(item: WeChatSearchItem): string {
  const displayName = item.displayName.trim();
  return displayName.length > 0 ? displayName : item.username;
}

function isUsableWeChatSearchItem(item: WeChatSearchItem): boolean {
  const displayName = getWeChatSearchDisplayName(item);

  if (isPlaceholderWeChatName(displayName)) {
    return false;
  }

  return !isRawWeChatUsername(displayName, item.username);
}

function isPlaceholderWeChatName(value: string): boolean {
  const normalized = value.trim();

  return (
    normalized.length === 0 ||
    /^[-_.,，。'"`~·、\s]+$/.test(normalized)
  );
}

function isRawWeChatUsername(displayName: string, username: string): boolean {
  if (displayName.trim() !== username.trim()) {
    return false;
  }

  return (
    username.startsWith("wxid_") ||
    username.startsWith("gh_") ||
    username.startsWith("biz_") ||
    username.startsWith("@")
  );
}

function compareWeChatSearchItems(
  left: WeChatSearchItem,
  right: WeChatSearchItem
): number {
  return (
    getWeChatSearchItemRank(left) - getWeChatSearchItemRank(right) ||
    getWeChatSearchDisplayName(left).localeCompare(
      getWeChatSearchDisplayName(right),
      "zh-CN"
    ) ||
    left.username.localeCompare(right.username)
  );
}

function getWeChatSearchItemRank(item: WeChatSearchItem): number {
  let rank = 0;

  if (!item.avatarUrl) {
    rank += 10;
  }

  if (item.messageCount <= 0) {
    rank += 1;
  }

  return rank;
}

function renderSelectedAnalysisTargetCount(): string {
  const targets = getSelectedAnalysisTargets();
  const selectedCount = targets.length;
  const messageCount = targets.reduce(
    (sum, target) => sum + target.messageCount,
    0
  );

  return selectedCount > 0
    ? `已选 ${selectedCount} · ${messageCount} 条消息`
    : "未选择";
}

function renderAnalysisTargetCacheHint(): string {
  const targets = getSelectedAnalysisTargets();

  if (targets.length === 0) {
    return "";
  }

  const emptyTargets = targets.filter((target) => target.messageCount === 0);

  if (emptyTargets.length === targets.length) {
    return `<p class="dialog-muted">所选对象暂无已缓存聊天记录，请先同步所选记录。</p>`;
  }

  if (emptyTargets.length > 0) {
    return `<p class="dialog-muted">部分所选对象暂无聊天记录：${escapeHtml(
      emptyTargets.map((target) => target.displayName).join("、")
    )}</p>`;
  }

  return "";
}

function canStartAnalysis(): boolean {
  const targets = getSelectedAnalysisTargets();
  const hasTargets = targets.length > 0;
  const hasCachedMessagesForEveryTarget = targets.every(
    (target) => target.messageCount > 0
  );
  const hasSkill = Boolean(state.selectedAnalysisSkillId);
  const hasInstruction = state.analysisInstructionDraft.trim().length > 0;

  return (
    !state.startingAnalysis &&
    !state.syncingAnalysisTargets &&
    hasTargets &&
    hasCachedMessagesForEveryTarget &&
    (hasSkill || hasInstruction)
  );
}

function canSyncSelectedAnalysisTargets(): boolean {
  return (
    !state.startingAnalysis &&
    !state.syncingAnalysisTargets &&
    getSelectedAnalysisTargets().length > 0
  );
}

function getAnalysisInstructionPlaceholder(): string {
  return state.selectedAnalysisSkillId
    ? "可选：补充你的具体问题或输出偏好"
    : "必填：输入你想让 runtime 如何分析这些聊天记录";
}

function getSelectedAnalysisRun(): AnalysisRunSummary | null {
  const runs = state.bootstrap?.analysisRuns ?? [];
  return resolveSelectedAnalysisRun(runs, state.selectedAnalysisRunId);
}

function formatAnalysisTargetActivity(value: number | null): string {
  if (!value) {
    return "—";
  }

  const timestamp = value > 10_000_000_000 ? value : value * 1000;
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();

  return sameDay
    ? date.toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      })
    : date.toLocaleDateString("zh-CN", {
        month: "2-digit",
        day: "2-digit"
      });
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("zh-CN").format(value);
}

function formatAnalysisTargets(targets: AnalysisRunSummary["targets"]): string {
  return targets
    .map((target) =>
      `${target.displayName}${target.targetType === "group" ? "（群）" : ""}`
    )
    .join("、");
}

function collapseDescription(description: string): string {
  return description.replace(/\s+/g, " ").trim();
}

function getAvatarText(displayName: string): string {
  const trimmed = displayName.trim();

  return trimmed.length > 0 ? Array.from(trimmed)[0] ?? "M" : "M";
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createClientId(prefix: string): string {
  return `${prefix}:${
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  }`;
}

function makeUnavailableRuntimeStatuses(error: unknown): RuntimeStatus[] {
  const checkedAt = new Date().toISOString();
  const message = getErrorMessage(error);
  const settings = getSettingsDraft();

  return RUNTIME_ORDER.map((runtime) => ({
    runtime,
    available: false,
    command: settings.runtimes[runtime].command,
    checkedAt,
    version: null,
    error: message
  }));
}

function getSettingsDraft(): AppSettings {
  if (state.settingsDraft) {
    return state.settingsDraft;
  }

  const settings = state.bootstrap?.settings ?? makeFallbackSettings();
  state.settingsDraft = cloneSettings(settings);
  return state.settingsDraft;
}

function cloneSettings(settings: AppSettings): AppSettings {
  return {
    selectedRuntime: settings.selectedRuntime,
    runtimes: {
      codex: {
        command: settings.runtimes.codex.command
      },
      "claude-code": {
        command: settings.runtimes["claude-code"].command
      }
    },
    weChat: {
      executablePath: settings.weChat.executablePath
    },
    updatedAt: settings.updatedAt
  };
}

function makeFallbackSettings(): AppSettings {
  return {
    selectedRuntime: "codex",
    runtimes: {
      codex: {
        command: "codex"
      },
      "claude-code": {
        command: "claude"
      }
    },
    weChat: {
      executablePath: null
    },
    updatedAt: null
  };
}

function getRuntimeStatus(runtime: RuntimeKind): RuntimeStatus | null {
  return state.runtimeStatuses.find((status) => status.runtime === runtime) ?? null;
}

function getLatestFriendDistillation(
  contactUsername: string
): FriendDistillationSummary | null {
  return (
    state.bootstrap?.friendDistillations.find(
      (distillation) => distillation.contactUsername === contactUsername
    ) ?? null
  );
}

function isRunnableDistillation(
  distillation: FriendDistillationSummary | null
): distillation is FriendDistillationSummary {
  return (
    distillation?.status === "queued" ||
    distillation?.status === "extracting" ||
    distillation?.status === "distilling"
  );
}

function isRunningAnalysisRun(run: AnalysisRunSummary | null): run is AnalysisRunSummary {
  return run?.status === "running";
}

function renderDistillationStatusText(
  distillation: FriendDistillationSummary
): string {
  switch (distillation.status) {
    case "queued":
      return "排队中";
    case "extracting":
      return "提取材料中";
    case "distilling":
      return "蒸馏中";
    case "ready":
      return "已生成 Persona Skill";
    case "failed":
      return `蒸馏失败：${distillation.errorMessage ?? "未知错误"}`;
    case "cancelled":
      return "已取消";
  }
}

function renderAnalysisRunStatusText(run: AnalysisRunSummary): string {
  switch (run.status) {
    case "running":
      return "分析中";
    case "completed":
      return "已完成";
    case "failed":
      return `失败：${run.errorMessage ?? "未知错误"}`;
    case "cancelled":
      return "已取消";
  }
}

function mergeFriendDistillations(
  existing: FriendDistillationSummary[],
  incoming: FriendDistillationSummary[]
): FriendDistillationSummary[] {
  const byId = new Map(existing.map((distillation) => [distillation.id, distillation]));

  for (const distillation of incoming) {
    byId.set(distillation.id, distillation);
  }

  return [...byId.values()].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt)
  );
}

function mergeAnalysisRuns(
  existing: AnalysisRunSummary[],
  incoming: AnalysisRunSummary[]
): AnalysisRunSummary[] {
  const byId = new Map(existing.map((run) => [run.id, run]));

  for (const run of incoming) {
    byId.set(run.id, run);
  }

  return [...byId.values()].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt)
  );
}

function shouldRefreshBackgroundWork(bootstrap: AppBootstrapState): boolean {
  return (
    bootstrap.friendDistillations.some(isRunnableDistillation) ||
    bootstrap.analysisRuns.some(isRunningAnalysisRun)
  );
}

function scheduleBootstrapRefresh(): void {
  window.setTimeout(() => {
    void refreshBootstrapState();
  }, 750);
}

async function refreshBootstrapState(): Promise<void> {
  try {
    const bootstrap = await window.mindMirror.getBootstrapState();
    state.bootstrap = bootstrap;
    if (!state.isSendingConversationId) {
      state.messagesByConversationId = bootstrap.messagesByConversationId ?? {};
    }
    if (
      state.selectedAnalysisSkillId &&
      !bootstrap.analysisSkills.some(
        (skill) => skill.id === state.selectedAnalysisSkillId
      )
    ) {
      state.selectedAnalysisSkillId = bootstrap.analysisSkills[0]?.id ?? null;
    }
    if (
      state.selectedAnalysisRunId &&
      !bootstrap.analysisRuns.some((run) => run.id === state.selectedAnalysisRunId)
    ) {
      state.selectedAnalysisRunId = bootstrap.analysisRuns[0]?.id ?? null;
    }
    render();

    if (shouldRefreshBackgroundWork(bootstrap)) {
      scheduleBootstrapRefresh();
    }
  } catch (error) {
    state.weChatError = getErrorMessage(error);
    render();
  }
}

function getRuntimeLabel(runtime: RuntimeKind): string {
  return RUNTIME_LABELS[runtime];
}

function isRuntimeKind(value: unknown): value is RuntimeKind {
  return value === "codex" || value === "claude-code";
}

function isDistillationKind(value: unknown): value is DistillationKind {
  return (
    value === "friend" ||
    value === "intimate_partner" ||
    value === "colleague" ||
    value === "celebrity"
  );
}

function isManualImportAction(
  value: NonNullable<RendererState["weChatAction"]>
): value is "manual-import-file" | "manual-import-directory" {
  return value === "manual-import-file" || value === "manual-import-directory";
}

function renderStepLabel(status: WeChatConnectorSnapshot["connector"]["availability"]["status"]): string {
  switch (status) {
    case "succeeded":
      return "可用";
    case "failed":
      return "失败";
    case "unavailable":
      return "不可用";
    case "running":
      return "运行中";
    case "idle":
      return "未检测";
  }
}

function normalizeQuery(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function scrollActiveMessagePane(): void {
  const pane = appElement.querySelector<HTMLDivElement>(".message-pane");

  if (pane) {
    pane.scrollTop = pane.scrollHeight;
  }
}

function focusPendingComposer(): void {
  if (!state.focusComposerAfterRender) {
    return;
  }

  state.focusComposerAfterRender = false;
  const textarea = appElement.querySelector<HTMLTextAreaElement>(".composer textarea");

  if (!textarea) {
    return;
  }

  textarea.focus();

  const conversationId = state.activeRoute?.conversation.id;
  const selection = conversationId
    ? state.composerSelectionByConversationId[conversationId]
    : null;

  if (selection) {
    textarea.setSelectionRange(selection.start, selection.end);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getRequiredAppElement(): HTMLDivElement {
  const element = document.querySelector<HTMLDivElement>("#app");

  if (!element) {
    throw new Error("Missing #app root.");
  }

  return element;
}
