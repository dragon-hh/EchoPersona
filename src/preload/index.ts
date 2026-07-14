import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import type { MindMirrorApi } from "../shared/api";
import type {
  AnalysisRunStreamEvent,
  RuntimeChatStreamEvent
} from "../shared/types";
import { IPC_CHANNELS } from "../shared/ipcChannels";

const api: MindMirrorApi = {
  getBootstrapState: () => ipcRenderer.invoke(IPC_CHANNELS.getBootstrapState),
  getAppSettings: () => ipcRenderer.invoke(IPC_CHANNELS.getAppSettings),
  saveAppSettings: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveAppSettings, request),
  getRuntimeStatus: () => ipcRenderer.invoke(IPC_CHANNELS.getRuntimeStatus),
  testRuntimeConnection: (runtime) =>
    ipcRenderer.invoke(IPC_CHANNELS.testRuntimeConnection, runtime),
  openPersona: (personaId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.openPersona, personaId),
  setConversationPinned: (conversationId, isPinned) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.setConversationPinned,
      conversationId,
      isPinned
    ),
  saveFriendProfile: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.saveFriendProfile, request),
  hideFriendFromChatList: (personaId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.hideFriendFromChatList, personaId),
  restoreFriendToChatList: (personaId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.restoreFriendToChatList, personaId),
  sendChatMessage: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.sendChatMessage, request),
  sendChatMessageStream: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.sendChatMessageStream, request),
  selectChatAttachments: () =>
    ipcRenderer.invoke(IPC_CHANNELS.selectChatAttachments),
  captureChatScreenshot: () =>
    ipcRenderer.invoke(IPC_CHANNELS.captureChatScreenshot),
  onRuntimeChatStreamEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, payload: RuntimeChatStreamEvent) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.runtimeChatStreamEvent, handler);

    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.runtimeChatStreamEvent, handler);
    };
  },
  onAnalysisRunStreamEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, payload: AnalysisRunStreamEvent) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.analysisRunStreamEvent, handler);

    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.analysisRunStreamEvent, handler);
    };
  },
  checkWeChatConnector: () =>
    ipcRenderer.invoke(IPC_CHANNELS.checkWeChatConnector),
  initializeWeChatConnector: () =>
    ipcRenderer.invoke(IPC_CHANNELS.initializeWeChatConnector),
  syncWeChatContacts: () => ipcRenderer.invoke(IPC_CHANNELS.syncWeChatContacts),
  syncWeChatMessages: (contactUsername: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.syncWeChatMessages, contactUsername),
  listAnalysisTargets: () =>
    ipcRenderer.invoke(IPC_CHANNELS.listAnalysisTargets),
  listAnalysisSkills: () => ipcRenderer.invoke(IPC_CHANNELS.listAnalysisSkills),
  importAnalysisSkill: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.importAnalysisSkill, request),
  deleteAnalysisSkill: (skillId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteAnalysisSkill, skillId),
  startChatAnalysis: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.startChatAnalysis, request),
  cancelChatAnalysis: (runId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.cancelChatAnalysis, runId),
  deleteAnalysisRun: (runId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.deleteAnalysisRun, runId),
  listAnalysisRuns: () => ipcRenderer.invoke(IPC_CHANNELS.listAnalysisRuns),
  getAnalysisRun: (runId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.getAnalysisRun, runId),
  importWeChatManualExport: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.importWeChatManualExport, request),
  createSourceMaterialPackage: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.createSourceMaterialPackage, request),
  addWeChatFriend: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.addWeChatFriend, request),
  distillFriendPersona: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.distillFriendPersona, request),
  enqueueFriendDistillations: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.enqueueFriendDistillations, request),
  cancelFriendDistillation: (distillationId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.cancelFriendDistillation, distillationId),
  exportGeneratedPersonaSkill: (personaId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.exportGeneratedPersonaSkill, personaId),
  importPersonaSkill: (request) =>
    ipcRenderer.invoke(IPC_CHANNELS.importPersonaSkill, request)
};

contextBridge.exposeInMainWorld("mindMirror", api);
